const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const browser = {window: {}, TextEncoder, TextDecoder, URLSearchParams, btoa, atob};
vm.runInNewContext(readFileSync(path.join(__dirname, "../dist/scenarios.js"), "utf8"), browser);
const {encodeInputs, decodeInputs, readUrl} = browser.window.PowerAtlasScenarios;
const tokenFor = payload => Buffer.from(JSON.stringify(payload)).toString("base64url");

test("v1 share links restore the historical model and Top-K independently", () => {
  for (const [profile, overrides, model, sparseTopK] of [
    ["nvl", {}, "deepseek", 2048],
    ["eight", {model: "llama"}, "llama", 2048],
    ["liquid", {sparseTopK: 1024}, "deepseek", 1024],
    ["nvl", {model: "qwen", sparseTopK: 512}, "qwen", 512]
  ]) {
    const token = tokenFor({v: 1, profile, phase: "decode", ...overrides});
    assert.deepEqual({...readUrl("?s=" + token)}, {profile, phase: "decode", model, sparseTopK});
  }
});

test("v2 links preserve the selected model and Top-K across changes to defaults", () => {
  const defaults = {profile: "nvl", model: "deepseek_v41_flash", sparseTopK: 512, batch: 8};
  for (const overrides of [{}, {model: "deepseek", sparseTopK: 1024, phase: "decode"}]) {
    const inputs = {...defaults, ...overrides};
    const token = encodeInputs(inputs, () => defaults);
    const expected = {profile: "nvl", model: inputs.model, sparseTopK: inputs.sparseTopK, ...overrides};
    assert.deepEqual(JSON.parse(Buffer.from(token, "base64url")), {v: 2, ...expected});
    assert.deepEqual({...decodeInputs(token)}, expected);
  }
});

test("incomplete v2 links and unknown versions are rejected", () => {
  for (const payload of [
    {v: 2, profile: "nvl", model: "deepseek"},
    {v: 2, profile: "nvl", sparseTopK: 2048},
    {v: 3, profile: "nvl", model: "deepseek", sparseTopK: 2048}
  ]) {
    assert.equal(decodeInputs(tokenFor(payload)), null);
  }
});
