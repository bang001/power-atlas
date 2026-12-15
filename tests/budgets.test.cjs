const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const browser = vm.createContext({});
browser.window = browser;
vm.runInContext(readFileSync(path.join(__dirname, "../dist/models.js"), "utf8"), browser);
const {PAWork, PARack, PACool} = browser;

function evaluate(profile, settings) {
  const s = {...PAWork.defaults, ...PARack.defaults, ...PACool.defaults,
    ...PARack.presets[profile], profile, racks: 4, phase: "prefill", ...settings};
  const work = PAWork.analyze(s);
  const rack = PARack.evaluate(s, work);
  const cooling = PACool.evaluate(s, rack);
  return {work, rack, cooling};
}

test("NVL72 row power counts shared fabric and the in-row CDU once", () => {
  const {rack, cooling} = evaluate("nvl", {model: "deepseek"});
  const op = 4 * (rack.rackOp + cooling.rackAux) + rack.sharedOp + cooling.rowAux;
  const design = 4 * (rack.rackDesign + cooling.rackAuxDesign) + rack.sharedDesign + cooling.rowAuxDesign;
  assert.equal(op.toFixed(2), "280.07");
  assert.ok(Math.abs(design - 519.385) < 1e-8);
  assert.ok(Math.abs(design - cooling.qAirRow - cooling.qRow) < 1e-8);
});

test("custom tray shelf failure and wet mechanical limits use separate budgets", () => {
  const {rack} = evaluate("liquid", {model: "llama", nodes: 9, rkShelves: 3});
  const shelf = rack.checks.find(check => check.key === "customShelf");
  assert.equal((shelf.need - shelf.cap).toFixed(2), "0.97");
  const expanded = evaluate("liquid", {model: "llama", nodes: 9, rkShelves: 4, cduPlace: "rack", coolUnits: 2});
  assert.equal(expanded.rack.space + expanded.cooling.occOU, 56);
  assert.equal(expanded.rack.mass + expanded.cooling.occKg, 2006);
});

test("an out-of-range CDU curve remains unknown; a chassis outage reduces available heat exchange", () => {
  const unknown = evaluate("nvl", {model: "deepseek", primaryIn: 19});
  const hx = unknown.cooling.checks.find(check => check.key === "cool-hx");
  assert.equal(hx.state, "unknown");
  assert.equal(hx.limit, null);
  const outage = evaluate("nvl", {model: "deepseek", coolFault: "unit", cduRowKW: 300});
  const failed = outage.cooling.checks.find(check => check.key === "cool-hx");
  assert.equal(failed.state, "fail");
  assert.equal((failed.need - failed.limit).toFixed(2), "114.38");
});
