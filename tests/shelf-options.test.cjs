const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const browser = vm.createContext({});
browser.window = browser;
vm.runInContext(readFileSync(path.join(__dirname, "../dist/models.js"), "utf8"), browser);
const {PARack, PAWork} = browser;

function rack(profile, settings = {}) {
  const input = {...PAWork.defaults, ...PARack.presets[profile], profile,
    racks: 4, nodes: 9, phase: "prefill", model: "llama", ...settings};
  return PARack.evaluate(input, PAWork.analyze(input));
}

test("three shelves support different N−1 loads at the same design and operating draw", () => {
  const baseline = rack("liquid", {rkShelves: 3});
  for (const [rating, survivingKW] of [[18, 36], [33, 66], [70, 140]]) {
    const result = rack("liquid", {rkShelves: 3, rkShelfKW: rating});
    const outage = result.checks.find(check => check.key === "customShelf");
    assert.equal(outage.cap, survivingKW);
    assert.equal(outage.need.toFixed(2), "66.97");
    assert.equal(outage.need <= outage.cap, rating === 70);
    assert.equal(result.rackDesign, baseline.rackDesign);
    assert.equal(result.rackOp, baseline.rackOp);
    assert.equal(result.airDesign, baseline.airDesign);
    assert.equal(result.liquidDesign, baseline.liquidDesign);
  }
  const legacyOutage = baseline.checks.find(check => check.key === "customShelf");
  assert.equal((legacyOutage.need - legacyOutage.cap).toFixed(2), "0.97");
  assert.equal(rack("liquid", {rkShelves: 1, rkShelfKW: 70}).shelfCap, 0);
});

test("each installed shelf uses the configured mounting space and operating mass", () => {
  const settings = {rkShelves: 3, rkShelfKW: 70, rkShelfOU: 2.5, rkShelfKg: 48.5};
  const result = rack("liquid", settings);
  assert.equal(result.shelfOu, 7.5);
  assert.equal(result.space, 49.5);
  assert.equal(result.mass, 1799.5);
  const bom = result.bom.find(([name]) => name === "전원 셸프");
  assert.equal(bom[1], 3);
  assert.match(bom[2], /70 kW DC/);
  assert.match(bom[2], /2\.5 OU/);
  assert.match(bom[2], /48\.5 kg/);
  const legacy = rack("liquid", {rkShelves: 3});
  assert.equal(legacy.space, 45);
  assert.equal(legacy.mass, 1738);
});

test("OEM racks keep their integrated power topology and mechanics", () => {
  for (const profile of ["eight", "nvl"]) {
    const custom = rack(profile, {rkShelves: 1, rkShelfKW: 70, rkShelfOU: 4, rkShelfKg: 80});
    assert.deepEqual(custom, rack(profile));
    assert.equal(custom.shelfCap, profile === "nvl" ? 132 : null);
  }
});
