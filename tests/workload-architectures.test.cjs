const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const browser = {window: {}};
vm.runInNewContext(readFileSync(path.join(__dirname, "../dist/models.js"), "utf8"), browser);
const {analyze} = browser.window.PAWork;

test("gpt-oss charges full and windowed layers their respective KV reads", () => {
  const result = analyze({model:"gpt_oss_120b", contextTokens:32768, batch:16, shards:2, kvBits:8});
  assert.equal(result.decode.rows[2].hbm * 2 / 16, 606790656);
  const pre = analyze({model:"gpt_oss_120b", contextTokens:256}).pre;
  const expectedWindow = Array.from({length:256}, (_, i) => Math.min(i + 1, 128))
    .reduce((total, keys) => total + keys, 0) / 256;
  assert.equal(pre.selected, (128.5 + expectedWindow) / 2);
});

test("V4-Pro indexes only ratio-4 CSA and attends all ratio-128 HCA entries plus local windows", () => {
  const inputs = {model:"deepseek_v4_pro", contextTokens:32768, batch:1, shards:1, sparseTopK:1024};
  const {decode} = analyze(inputs);
  assert.equal(decode.rows[3].flop, 2 * 64 * 128 * 30 * 8192);
  const layerKeys = 30 * (128 + 1024) + 31 * (128 + 256);
  assert.equal(decode.rows[2].flop, 2 * 128 * (512 + 512) * layerKeys);
  const short = analyze({...inputs, contextTokens:3});
  assert.equal(short.pre.rows[3].flop, 0);
  assert.equal(short.pre.rows[2].flop, 3 * 2 * 128 * (512 + 512) * 61 * 2);
});

test("Flash allocates the published FP4 global cache and its separate bounded FP8 window", () => {
  const inputs = {model:"deepseek_v41_flash", contextTokens:32768, batch:1, shards:1, kvBits:4};
  const {mem} = analyze(inputs);
  assert.equal(mem.perTok, 890);
  assert.equal(mem.index, 32768 * 170 / 1e9);
  assert.equal(mem.main, (32768 * 720 + 40 * 128 * 528) / 1e9);
  assert.equal(analyze({...inputs, contextTokens:65536}).mem.window, mem.window);
});

test("Flash accounts for both its backbone and its FP8-resident Engram tables", () => {
  const {mem, ok} = analyze({profile:"eight", model:"deepseek_v41_flash", weightBits:8, shards:8});
  assert.equal(mem.engram, 196 * 1.02 / 8);
  assert.ok(mem.used > 103);
  assert.equal(ok, false);
});

test("Flash scales source-layer indexing with context and caps only downstream candidate scans", () => {
  for (const q of [4096, 131072, 1048576]) {
    const {decode} = analyze({model:"deepseek_v41_flash", contextTokens:q, batch:1, shards:1, sparseTopK:512});
    const scans = 3 * (q / 2) + q + 4 * Math.min(q, 2048 * 8);
    assert.equal(decode.rows[3].flop, 2 * 32 * 128 * scans);
  }
});

test("direct workload evaluation uses model-specific Top-K and honors explicit overrides", () => {
  for (const [model, sparseTopK] of [["deepseek_v41_flash",512], ["deepseek_v4_pro",1024]]) {
    const implicit = analyze({model});
    assert.equal(implicit.decode.selected, analyze({model,sparseTopK}).decode.selected);
    assert.ok(implicit.decode.selected < analyze({model,sparseTopK:2048}).decode.selected);
  }
});
