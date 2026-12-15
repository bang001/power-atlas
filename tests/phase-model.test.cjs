const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const browser = vm.createContext({});
browser.window = browser;
const dist = file => path.join(__dirname, "../dist", file);
vm.runInContext(readFileSync(dist("models.js"), "utf8"), browser);
// Capture the application's calculation entry points before its first DOM write.
const app = readFileSync(dist("app.js"), "utf8");
vm.runInContext(app.replace('put("workControls",PAWork.renderControls());',
  "window.fixture = {make, scenario}; return;"), browser);
const {make, scenario} = browser.fixture;
vm.runInContext(readFileSync(dist("phase-model.js"), "utf8"), browser);
const phase = browser.PAPhaseModel;

function run(settings, mode = "acLimit") {
  const s = {...make(settings.profile), model: "llama", ...settings};
  const q = scenario(s);
  const map = phase.build(s, q, mode, scenario);
  const cell = map.cells[map.y.values.indexOf(map.y.current)][map.x.values.indexOf(map.x.current)];
  return {s, q, map, cell};
}

test("each platform sweeps only its applicable form controls", () => {
  for (const profile of ["eight", "liquid", "nvl"]) {
    const s = make(profile);
    const keys = Array.from(phase.modes(s), m => m.key);
    for (const key of keys) assert.equal(typeof s[key], "number", key);
    for (const key of ["acLimit", "massLimit", "airBudget", "rkOversub"]) assert.ok(keys.includes(key));
    assert.equal(keys.includes("spaceLimit"), profile !== "nvl");
    assert.equal(keys.includes("rkShelves"), profile === "liquid");
    assert.equal(keys.includes("coolUnits"), profile !== "eight");
    assert.equal(keys.includes("branchFlow"), profile !== "eight");
    assert.equal(keys.includes("secondarySupply"), profile !== "eight");
    assert.equal(keys.includes("cduRowKW"), profile !== "eight");
    assert.ok(!keys.includes("cduRackKW"));
    assert.deepEqual(Array.from(run({profile}, "rkOversub").map.y.values), [1, 2, 4]);
  }
  const keys = phase.modes({...make("liquid"), cduPlace: "rack"}).map(m => m.key);
  assert.ok(keys.includes("cduRackKW") && !keys.includes("cduRowKW"));
});

test("fixed OEM cabinets vary the rack count and retain exact clipped or fractional inputs", () => {
  for (const [mode, value, min, max] of [
    ["acLimit", 0.01, 0.01, 5000], ["massLimit", 100000, 1, 100000],
    ["branchFlow", 145.1234567890123, 0, 5000], ["airBudget", 0, 0, 1000]
  ]) {
    const {map, cell} = run({profile: "nvl", racks: 128, [mode]: value}, mode);
    assert.equal(map.x.key, "racks");
    assert.equal(cell.x, 128);
    assert.equal(cell.y, value);
    assert.equal(map.y.current, value);
    assert.ok(map.y.values.every((v,i,a) => v >= min && v <= max && (!i || a[i-1] < v)));
    assert.ok(map.x.values.every((v,i,a) => v >= 1 && v <= 128 && (!i || a[i-1] + 1 === v)));
    assert.ok(map.y.values.length * map.x.values.length <= 156);
  }
  const {map, cell} = run({profile: "liquid", nodes: 40, spaceLimit: 149.5}, "spaceLimit");
  assert.equal(map.x.key, "nodes");
  assert.equal(cell.x, 40);
  assert.ok(map.y.values.every(y => y % 0.5 === 0));
  assert.equal(cell.y, 149.5);
});

test("every plotted cell matches a fresh canonical evaluation and reuses the unchanged workload", () => {
  const s = {...make("liquid"), model: "llama", rkShelves: 3, spaceLimit: 45, massLimit: 1800};
  const q = scenario(s);
  const seen = new Set();
  const map = phase.build(s, q, "rkShelves", (candidate, w) => {
    assert.equal(w, q.w);
    assert.equal(candidate.racks, s.racks);
    const pair = [candidate.nodes, candidate.rkShelves].join(",");
    assert.ok(!seen.has(pair));
    seen.add(pair);
    return scenario(candidate, w);
  });
  assert.equal(seen.size, map.x.values.length * map.y.values.length - 1);
  for (const [rowIndex, row] of map.cells.entries()) for (const [colIndex, cell] of row.entries()) {
    assert.equal(cell.x, map.x.values[colIndex]);
    assert.equal(cell.y, map.y.values[rowIndex]);
    const expected = scenario({...s, nodes: cell.x, rkShelves: cell.y});
    const concerns = expected.base.filter(check => check.state !== "pass");
    assert.deepEqual(Array.from(cell.issues, issue => issue.key), Array.from(concerns, check => check.key));
    const highest = ["fail", "unknown", "watch"].find(state => concerns.some(c => c.state === state));
    assert.equal(cell.state, highest || "pass");
    assert.equal(cell.siteUnknown, 5);
  }
});

test("missing site data is counted separately while a known zero site budget can fail", () => {
  const settings = {profile: "eight", nodes: 1, racks: 1};
  const {cell, q} = run(settings);
  assert.equal(cell.state, "pass");
  assert.equal(cell.siteUnknown, 5);
  const atLimit = run({...settings, singleFeed: q.rackDesign});
  assert.equal(atLimit.cell.state, "pass");
  assert.equal(atLimit.cell.siteUnknown, 4);
  const failed = run({...settings, singleFeed: 0, netDemand: 0, netAvail: 0});
  assert.equal(failed.cell.state, "fail");
  assert.equal(failed.cell.group, "site");
  assert.equal(failed.cell.siteUnknown, 3);
  const issue = failed.cell.issues.find(c => c.key === "feed1");
  assert.equal(issue.limit, 0);
  assert.equal(issue.need, q.rackDesign);
});

test("unknown cooling curves, OEM advisories and domain placement retain canonical states", () => {
  const unknown = run({profile: "nvl", racks: 1, primaryIn: 19});
  assert.equal(unknown.cell.state, "unknown");
  assert.equal(unknown.cell.group, "cooling");
  assert.ok(unknown.cell.issues.some(c => c.key === "cool-hx" && c.limit === null));
  const watch = run({profile: "eight", racks: 1, nodes: 5, airBudget: 100,
    acLimit: 100, spaceLimit: 64, massLimit: 4000});
  assert.equal(watch.cell.state, "watch");
  assert.equal(watch.cell.group, "mechanical");
  const invalid = run({profile: "nvl", shards: 8, weightBits: 16, model: "deepseek",
    batch: 4096, primaryIn: 28, secondarySupply: 28});
  assert.equal(invalid.cell.state, "fail");
  assert.equal(invalid.cell.group, "workload");
  assert.ok(invalid.cell.issues.some(c => c.key === "cool-direction" && c.state === "fail" && c.need === c.limit));
  assert.ok(invalid.cell.issues.some(c => c.key === "cool-hx" && c.state === "unknown"));
  const domain = run({profile: "eight", nodes: 1, racks: 1, shards: 12});
  assert.ok(domain.cell.issues.some(c => c.key === "domain" && c.state === "fail"));
});

test("increasing branch flow can resolve a thermal failure and then exceed the pump head", () => {
  const {map} = run({profile: "liquid", nodes: 8, racks: 1, coolUnits: 1, cduPlace: "rack",
    massLimit: 4000, rkShelves: 4, spaceLimit: 100, acLimit: 140, branchFlow: 125}, "branchFlow");
  const at = flow => map.cells[map.y.values.indexOf(flow)][map.x.values.indexOf(8)];
  assert.ok(at(50).issues.some(i => i.key === "cool-branch" && i.state === "fail"));
  assert.equal(at(100).state, "pass");
  assert.ok(at(150).issues.some(i => i.key === "cool-dp" && i.state === "fail"));
  assert.ok(at(175).issues.some(i => i.key === "cool-dp" && i.state === "unknown"));
});

test("the cabinet slot prohibition keeps its scope and explanation without inventing an amount", () => {
  const {cell} = run({profile: "nvl", cduPlace: "rack"});
  const issue = cell.issues.find(i => i.key === "oem-cdu");
  assert.equal(issue.state, "fail");
  assert.equal(issue.group, "mechanical");
  assert.equal(issue.need, null);
  assert.equal(issue.limit, null);
  assert.ok(issue.scope && issue.detail);
});

test("utilization selects the highest defined physical ratio and preserves the underlying check", () => {
  const {q} = run({profile: "nvl", racks: 1, singleFeed: 20, netDemand: 10, netAvail: 2});
  const usage = phase.usage(q);
  const power = usage.find(g => g.key === "power");
  assert.equal(power.check, q.site.find(c => c.key === "feed1"));
  assert.equal(power.ratio, power.check.need / 20);
  assert.equal(usage.find(g => g.key === "network").ratio, 5);
  assert.equal(usage.find(g => g.key === "mechanical").check.key, "mass");
  for (const c of q.checks.filter(c => c.key === "domain" || c.key === "space" || c.unit === "°C"))
    assert.equal(phase.utilizationRatio(c), null);
  assert.equal(phase.groupFor(q.site.find(c => c.key === "foot")), "mechanical");
  const zero = {...power.check, limit: 0, state: "fail"};
  const equalPass = {...power.check, need: 2, limit: 2, state: "pass"};
  const equalWatch = {...equalPass, state: "watch"};
  assert.equal(phase.utilizationRatio(zero), null);
  assert.equal(phase.utilizationRatio({...zero, need: 0, limit: 2, state: "pass"}), 0);
  assert.equal(phase.utilizationRatio({...zero, need: Infinity}), null);
  const edge = phase.usage({...q, checks: [zero, equalPass, equalWatch]});
  assert.equal(edge.find(g => g.key === "power").check, equalWatch);
  assert.equal(edge.find(g => g.key === "network").ratio, null);
});

test("the optimizer recommends a sampled point satisfying all known constraints and the tightest power path", () => {
  const {map, q} = run({profile:"liquid", nodes:9, rkShelves:3, racks:4}, "rkShelves");
  const target = map.cells.flat().find(c => c.x === 9 && c.y === 3);
  assert.equal(target.sysOp, q.sysOp);
  assert.ok(target.powerReserve < 0 && target.powerReserveCheck.includes("셸프"));
  const {cell,eligible} = phase.bestSpot(map,{objective:"capacity",reservePct:10});
  assert.ok(cell && eligible > 0 && cell.powerReserve >= 10);
  const independent = map.cells.flat().filter(c => (c.state === "watch" || c.state === "pass") && c.powerReserve >= 10);
  assert.equal(eligible,independent.length);
  assert.equal(cell.x,Math.max(...independent.map(c => c.x)));
  assert.ok(cell.siteUnknown > 0);
});

test("minimum system power holds the installed scale fixed and ties preserve the nearer input", () => {
  const {map,q,s} = run({profile:"liquid",nodes:8,racks:4},"branchFlow");
  const best = phase.bestSpot(map,{objective:"power",reservePct:0});
  const candidates=map.cells.flat().filter(c => c.x===s.nodes && ["pass","watch"].includes(c.state) && c.powerReserve>=0);
  assert.equal(best.eligible,candidates.length);
  assert.equal(best.cell.x,s.nodes);
  assert.equal(best.cell.sysOp,Math.min(...candidates.map(c=>c.sysOp)));
  assert.ok(best.cell.sysOp <= q.sysOp);
  const tied = run({profile:"liquid",nodes:8,racks:4,rkShelves:4},"rkShelves").map;
  assert.equal(phase.bestSpot(tied,{objective:"power",reservePct:0}).cell.y,4);
});

test("unknown cooling, impossible workload and unknown or zero active power paths cannot yield a recommended spot", () => {
  for(const mode of [{primaryIn:19},{weightBits:16, shards:1},{singleFeed:0}]){
    const {map} = run({profile:"nvl",model:"deepseek",...mode},"rkOversub");
    const found=phase.bestSpot(map,{objective:"capacity",reservePct:0});
    assert.equal(found.cell,null);
    assert.equal(found.eligible,0);
  }
  const {map}=run({profile:"eight",nodes:5,racks:1,airBudget:100,acLimit:100,spaceLimit:64,massLimit:4000},"acLimit");
  assert.ok(phase.bestSpot(map,{objective:"capacity",reservePct:0}).cell.x<=4);
  assert.equal(phase.bestSpot(map,{objective:"power",reservePct:0}).cell,null);
});

test("a known site feed sets the design power reserve and equality qualifies at precisely that threshold", () => {
  const {q}=run({profile:"liquid",nodes:8});
  const {cell,map}=run({profile:"liquid",nodes:8,singleFeed:q.rackDesign/0.95},"rkShelves");
  assert.ok(Math.abs(cell.powerReserve-5)<1e-8);
  assert.ok(cell.powerReserveCheck.includes("단일 피드"));
  assert.ok(phase.bestSpot(map,{objective:"power",reservePct:5}).cell);
  assert.equal(phase.bestSpot(map,{objective:"power",reservePct:6}).cell,null);
});

test("the rating sweep moves the recommended scale as the power reserve changes", () => {
  const {map,s}=run({profile:"liquid",model:"llama",nodes:9,rkShelves:3},"rkShelfKW");
  assert.deepEqual(Array.from(map.y.values),[18,33,70]);
  for (const [reservePct,expectedX] of [[0,10],[10,9],[30,7]]) {
    const {cell}=phase.bestSpot(map,{objective:"capacity",reservePct});
    assert.deepEqual([cell.x,cell.y],[expectedX,70]);
    const canonical=scenario({...s,nodes:cell.x,rkShelfKW:cell.y});
    assert.equal(canonical.fail.length,0);
    assert.equal(cell.sysOp,canonical.sysOp);
  }
  assert.equal(phase.bestSpot(map,{objective:"power",reservePct:30}).eligible,0);
});
