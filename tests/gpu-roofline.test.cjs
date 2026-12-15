const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const browser = vm.createContext({});
browser.window = browser;
for (const name of ["models", "gpu-roofline"]) {
  vm.runInContext(readFileSync(path.join(__dirname, "../dist", name + ".js"), "utf8"), browser);
}
const {PAWork, PAGpuRoofline} = browser;
function evaluate(input) {
  const settings = {...PAWork.defaults, profile: "nvl", ...input};
  const work = PAWork.analyze(settings);
  return {work, graph: PAGpuRoofline.calculate(settings, work)};
}
function close(a, b) {
  assert.ok(Math.abs(a - b) <= Math.abs(b) * 1e-10, a + " differs from " + b);
}

test("HBM and compute ceilings meet at the knee and bound both modeled phases", () => {
  const {work, graph} = evaluate({model: "deepseek"});
  close(graph.knee * graph.bandwidth, graph.compute);
  for (const point of graph.points) {
    const phase = point.key === "prefill" ? work.pre : work.decode;
    const flops = phase.rows.reduce((sum, r) => sum + r.flop, 0);
    const bytes = phase.rows.reduce((sum, r) => sum + r.hbm, 0);
    close(point.intensity, flops / bytes);
    close(point.rate, flops / phase.elapsed / 1e12);
    close(point.roof, Math.min(graph.compute, point.intensity * graph.bandwidth));
    assert.ok(point.rate <= point.roof * (1 + 1e-10));
  }
  assert.equal(graph.points[0].bound, "compute");
  assert.equal(graph.points[1].bound, "hbm");
});

test("phase timing reflects the energy cap even when FLOPs and bytes are fixed", () => {
  const {graph} = evaluate({model: "deepseek"});
  const {graph: capped} = evaluate({model: "deepseek", calFlop: 50});
  for (let i = 0; i < graph.points.length; i++) {
    close(capped.points[i].roof, graph.points[i].roof);
    close(capped.points[i].intensity, graph.points[i].intensity);
    assert.ok(capped.points[i].rate < graph.points[i].rate);
  }
});

test("mixed operation preserves phase rates and uses time shares including endpoints", () => {
  const {graph} = evaluate({});
  for (const mixPrefill of [0, 25, 100]) {
    const {graph: mixed} = evaluate({phase: "mix", mixPrefill});
    assert.equal(mixed.points.length, 2);
    close(mixed.points[0].rate, graph.points[0].rate);
    close(mixed.points[1].intensity, graph.points[1].intensity);
    assert.equal(mixed.points[0].share, mixPrefill);
    assert.equal(mixed.points[1].share, 100 - mixPrefill);
  }
});

test("idle, memory, partition and context constraints suppress operating points", () => {
  for (const [input, message] of [
    [{phase: "idle"}, /유휴/],
    [{profile: "eight", model: "deepseek"}, /HBM/],
    [{shards: 5}, /도메인/],
    [{model: "qwen", contextTokens: 65536}, /문맥/]
  ]) {
    const {graph} = evaluate(input);
    assert.equal(graph.points.length, 0);
    assert.match(graph.notice, message);
    assert.ok(graph.knee > 0);
  }
});
