const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const read = file => readFileSync(path.join(__dirname, "../dist", file), "utf8");
const button = {setAttribute(key, value) { this[key] = value; }};
const dot = {dataset: {fit: "mi355x"}, closest: () => button};
const browser = vm.createContext({
  document: {querySelectorAll: selector => selector === "[data-fit]" ? [dot] : []}
});
browser.window = browser;
for (const file of ["models.js", "phase-model.js", "gpu-roofline.js"]) vm.runInContext(read(file), browser);
const app = read("app.js");
vm.runInContext(app.slice(0, app.indexOf('put("workControls"')) +
  app.slice(app.indexOf("function numericCheck"), app.indexOf("function renderConstraints")) +
  "window.fixture = {make, scenario, difference, updateProfileFits};})();", browser);
const {make, scenario, difference, updateProfileFits} = browser.fixture;
const {PAPhaseModel, PAGpuRoofline, PAWork, PARack, PACool} = browser;

test("a partly filled multi-node replica cannot be recommended as a fully utilized cluster", () => {
  const s = {...make("mi355x"), racks: 1, nodes: 3, shards: 16};
  const q = scenario(s);
  assert.equal(q.workloadOk, false);
  assert.match(q.inventoryIssue, /24.*8 GPU 유휴/);
  const domain = q.workload.find(check => check.key === "domain");
  assert.equal(domain.limit, 24);
  assert.match(difference(domain), /8 GPU 유휴/);
  assert.match(PAWork.renderResult(s, q.w, q.inventoryIssue), /8 GPU 유휴/);
  assert.equal(PAGpuRoofline.calculate(s, q.w, q.inventoryIssue).points.length, 0);
  const map = PAPhaseModel.build(s, q, "acLimit", scenario);
  const row = map.cells[map.y.values.indexOf(100)];
  assert.equal(row[map.x.values.indexOf(3)].sysOp, null);
  assert.equal(row[map.x.values.indexOf(4)].state, "pass");
  assert.equal(PAPhaseModel.bestSpot(map, {objective: "power"}).eligible, 0);
  // The same node count across two racks holds three complete replicas.
  const pair = scenario({...s, racks: 2}, q.w);
  assert.equal(pair.workloadOk, true);
  assert.match(difference(pair.workload.find(check => check.key === "domain")), /3개/);
});

test("rack and cooling summaries distinguish hypothetical results when placement fails", () => {
  for (const s of [make("eight"), {...make("mi355x"), nodes: 1, racks: 1, shards: 16}]) {
    const q = scenario(s);
    assert.equal(q.workloadOk, false);
    for (const module of [PARack, PACool]) {
      assert.match(module.renderResult(s, q.r, q.c, q.workloadOk), /배치 불가.*가상/);
    }
  }
  const q = scenario(make("mi355x"));
  for (const module of [PARack, PACool]) {
    assert.doesNotMatch(module.renderResult(q.s, q.r, q.c, q.workloadOk), /배치 불가/);
  }
});

test("platform selection describes equipment warnings and actual placement failures to assistive technology", () => {
  for (const [inputs, state, reason] of [
    [{primaryIn: 19}, "warn", /확인 대기.*CDU/],
    [{airBudget: 13.5}, "warn", /검토 필요.*공랭/],
    [{acLimit: 10}, "warn", /초과.*AC/],
    [{singleFeed: 1}, "warn", /현장.*초과.*피드/],
    [{model: "qwen", contextTokens: 32769}, "fail", /배치 불가.*문맥/],
    [{}, "ok", /충족/]
  ]) {
    updateProfileFits({...make("mi355x"), ...inputs});
    assert.equal(dot.dataset.fitState, state);
    assert.match(button["aria-description"] || "", reason);
    assert.equal(button.title, button["aria-description"]);
  }
});

test("decimal temperature inputs keep the rated CDU curve endpoints without extrapolation", () => {
  for (const [primaryIn, secondarySupply, capacity] of [
    [15.4, 19.4, 816], [15.1, 23.1, 1536], [15.4, 19.3999, null], [15.1, 23.1001, null]
  ]) {
    const {c} = scenario({...make("mi355x"), primaryIn, secondarySupply});
    if (capacity === null) assert.equal(c.hxCap, null);
    else {
      assert.ok(Math.abs(c.hxCap - capacity) < 1e-8);
      assert.equal(c.state, "pass");
    }
  }
});

test("power-cap speed uses rated elapsed time when calibration already saturates the rated board", () => {
  const s = {...make("gb300"), model: "llama", calFlop: 5};
  const rated = PAWork.analyze(s);
  assert.ok(rated.pre.elapsed > rated.pre.stageTime);
  assert.equal(rated.capRatio, 1);
  const capped = PAWork.analyze({...s, gpuPowerCapW: 700});
  assert.ok(Math.abs(capped.capRatio - rated.pre.elapsed / capped.pre.elapsed) < 1e-10);
  assert.ok(Math.abs(capped.boardOp - 700) < 1e-8);
});
