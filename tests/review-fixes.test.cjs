const assert = require("node:assert/strict");
const {readFileSync, existsSync} = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const dist = file => path.join(__dirname, "../dist", file);

function loadContext() {
  const browser = vm.createContext({
    TextEncoder, TextDecoder, URLSearchParams, btoa, atob, Intl
  });
  browser.window = browser;
  for (const file of ["models.js", "scenarios.js", "phase-model.js", "gpu-roofline.js"]) {
    vm.runInContext(readFileSync(dist(file), "utf8"), browser);
  }
  const appSrc = readFileSync(dist("app.js"), "utf8");
  const initIdx = appSrc.indexOf('put("workControls"');
  const renderIdx = appSrc.indexOf("function ensureGraphViews");
  const pureApp = appSrc.slice(0, initIdx) + "\n" +
    appSrc.slice(appSrc.indexOf("function numericCheck"), renderIdx) +
    "\nwindow.appFixture = {make, scenario, difference, capacity, rackElevation, rackDiagram, statLabels};})();";
  vm.runInContext(pureApp, browser);
  return browser;
}

const ctx = loadContext();
const {PAWork, PARack, PACool, PAPhaseModel, PAGpuRoofline, PowerAtlasScenarios, PATerms} = ctx;
const {make, scenario, difference, capacity, rackElevation} = ctx.appFixture;

test("2-tier fabric stays port- and uplink-consistent when leaves per rail exceed 64", () => {
  for (const tc of [
    {profile: "liquid", nodes: 8, racks: 128, rkOversub: 1},
    {profile: "nvl", nodes: 18, racks: 128, rkOversub: 1}
  ]) {
    const s = {...make(tc.profile), ...tc};
    const q = scenario(s);
    const net = q.r.net;
    assert.ok(net.leavesPerRail > 64);
    assert.ok(net.upLinks >= net.rails * net.leavesPerRail * net.spinesPerRail);
    const fabricWidth = q.equipment.find(c => c.key === "fabricWidth");
    assert.equal(fabricWidth.state, "fail");
    if (tc.profile === "nvl") {
      const leafPorts = q.equipment.find(c => c.key === "leafPorts");
      assert.ok(leafPorts.need > leafPorts.limit);
      assert.equal(leafPorts.state, "fail");
    }
  }
});

test("tolerance is unified and non-temperature failures never report temperature pinch message", () => {
  const nearFail = {key: "cool-hx", name: "CDU 열교환", need: 100 + 5e-9, limit: 100, unit: "kWth", state: "fail"};
  assert.doesNotMatch(difference(nearFail), /온도차/);
  const tempPinch = {key: "cool-direction", name: "냉수측 온도 접근", need: 28, limit: 28, unit: "°C", state: "fail"};
  assert.equal(difference(tempPinch), "양의 온도차 필요");
  const s = {...make("nvl"), primaryFlow: 900, coolMargin: 0};
  const q = scenario(s);
  const withinEps = PACool.evaluate({...s, airBudget: q.c.qAirRack - 5e-9}, q.r);
  assert.equal(withinEps.checks.find(c => c.key === "cool-airrack").state, "pass");
  const overEps = PACool.evaluate({...s, airBudget: q.c.qAirRack - 5e-8}, q.r);
  assert.equal(overEps.checks.find(c => c.key === "cool-airrack").state, "fail");
});

test("meter.js handles zero-Wh interval and unplaceable model status cleanly", () => {
  const listeners = new Map();
  const makeEl = (val = "") => ({
    value: val, checked: false, textContent: "",
    get valueAsNumber() { return this.value === "" ? NaN : Number(this.value); },
    addEventListener(type, fn) { this["on" + type] = fn; }
  });
  const els = {
    start: makeEl("1000"), end: makeEl("1000"), seconds: makeEl("60"), tokens: makeEl("500"),
    match: makeEl(), mean: makeEl(), error: makeEl(), eff: makeEl(), status: makeEl()
  };
  const meterCtx = vm.createContext({
    Intl,
    document: {getElementById: () => ({querySelector: sel => els[sel.replace("#ppcal-", "")]})},
    window: {
      addEventListener(type, fn) { listeners.set(type, fn); }
    }
  });
  vm.runInContext(readFileSync(dist("meter.js"), "utf8"), meterCtx);
  listeners.get("powerplan:result")({detail: {rackOp: null, phase: "prefill", s: {profile: "eight"}}});
  assert.equal(els.mean.textContent, "0 kW");
  assert.equal(els.eff.textContent, "—");
  assert.match(els.status.textContent, /ΔWh.*0/);
  assert.match(els.status.textContent, /배치 불가/);
  els.end.value = "2000";
  els.match.checked = true;
  listeners.get("powerplan:result")({detail: {rackOp: 62.33, phase: "prefill", s: {profile: "nvl"}}});
  assert.equal(els.match.checked, false);
  els.match.checked = true;
  els.match.onchange();
  assert.equal(els.mean.textContent, "60 kW");
  assert.equal(els.eff.textContent, "7,200 J/tok");
  assert.match(els.error.textContent, /\+3\.88%/);
});

test("In-rack CDU dimensions are configurable and included in the rack BOM", () => {
  const s = {...make("liquid"), model: "llama", nodes: 8, cduPlace: "rack", coolUnits: 2, cduRackOU: 4, cduRackKg: 93};
  const q = scenario(s);
  assert.equal(q.c.occOU, 8);
  assert.equal(q.c.occKg, 186);
  assert.equal(q.space, q.r.space + 8);
  assert.equal(q.mass, q.r.mass + 186);
  const html = PARack.renderResult(s, q.r, q.c);
  assert.match(html, /In-rack CDU/);
  assert.match(html, /4 OU/);
  assert.match(html, /93 kg/);
});

test("zero branch flow marks pump head unknown instead of pass and avoids orphan units in cooling output", () => {
  const s = {...make("nvl"), branchFlow: 0};
  const q = scenario(s);
  assert.equal(q.c.checks.find(c => c.key === "cool-dp").state, "unknown");
  const html = PACool.renderResult(s, q.r, q.c);
  assert.doesNotMatch(html, /→ — °C/);
  const outOfCurve = scenario({...make("nvl"), primaryIn: 19});
  const oocHtml = PACool.renderResult({...make("nvl"), primaryIn: 19}, outOfCurve.r, outOfCurve.c);
  assert.doesNotMatch(oocHtml, /— kWth/);
  assert.match(oocHtml, /곡선 범위 밖/);
});

test("custom shelf fault mode switches between N-1 and normal N capacity without affecting OEM racks", () => {
  const base = {...make("liquid"), model: "llama", nodes: 9, rkShelves: 3, rkShelfKW: 33};
  const n1 = scenario(base);
  const normal = scenario({...base, rkShelfFault: "normal"});
  assert.equal(n1.equipment.find(c => c.key === "customShelf").limit, 66);
  assert.equal(n1.equipment.find(c => c.key === "customShelf").state, "fail");
  assert.equal(normal.equipment.find(c => c.key === "customShelf").limit, 99);
  assert.equal(normal.equipment.find(c => c.key === "customShelf").state, "pass");
});

test("capacity() stops cleanly at the 40-node form ceiling and rackElevation reflects overflow", () => {
  const maxNodes = {...make("liquid"), model: "llama", nodes: 40, spaceLimit: 150};
  const q = scenario(maxNodes);
  const capHtml = capacity(maxNodes, q);
  assert.doesNotMatch(capHtml, /40 → 41대/);
  assert.match(capHtml, /40대\/랙/);
  const overRack = scenario({...make("liquid"), model: "llama", nodes: 9, rkShelves: 4, cduPlace: "rack", coolUnits: 2});
  const elevHtml = rackElevation(overRack.s, overRack.r, overRack.c);
  assert.match(elevHtml, /<svg[^>]+class="re-svg"/);
  assert.match(elevHtml, /초과/);
  const shelfOutage = {...make("liquid"), model: "llama", nodes: 9, rkShelves: 3, rkShelfKW: 33, cduPlace: "row"};
  const outageCap = capacity(shelfOutage, scenario(shelfOutage));
  assert.match(outageCap, /조건부 최대 8대\/랙 \(전체 정상 시 10대\/랙\)/);
});

test("OEM cabinet diagram labels equipment counts without inventing mountable capacity", () => {
  const s = make("nvl"), q = scenario(s);
  const figure = rackElevation(s, q.r, q.c);
  assert.match(figure, /수량/);
  assert.doesNotMatch(figure, /[0-9] RU|RU 높이에 비례/);
});

test("phase-model supports X-window panning, per-cell peak utilization, and summary stats", () => {
  const s = {...make("liquid"), model: "llama", nodes: 8, rkShelves: 3};
  const q = scenario(s);
  const panned = PAPhaseModel.build(s, q, "rkShelves", scenario, {xStart: 15});
  assert.equal(panned.x.values[0], 15);
  assert.equal(panned.x.values.length, 13);
  assert.equal(panned.x.values.at(-1), 27);
  const clamped = PAPhaseModel.xAxis(s, 999);
  assert.equal(clamped.values.at(-1), 40);
  assert.equal(clamped.values[0], 28);
  const baseMap = PAPhaseModel.build(s, q, "rkShelves", scenario);
  const stats = PAPhaseModel.summaryStats(baseMap);
  assert.equal(stats.total, baseMap.x.values.length * baseMap.y.values.length);
  assert.equal(stats.pass + stats.watch + stats.unknown + stats.fail, stats.total);
  const curCell = baseMap.cells[baseMap.y.values.indexOf(3)][baseMap.x.values.indexOf(8)];
  assert.ok(Number.isFinite(curCell.maxRatio) && curCell.maxRatio > 0 && curCell.maxRatio <= 1);
  assert.ok(typeof curCell.maxRatioCheck === "string" && curCell.maxRatioCheck.length > 0);
  const overCell = baseMap.cells[baseMap.y.values.indexOf(3)][baseMap.x.values.indexOf(9)];
  assert.ok(overCell.maxRatio > 1);
  assert.match(overCell.maxRatioCheck, /셸프/);
});

test("phase-model rounds injected thresholds cleanly while retaining exact user inputs", () => {
  const s = {...make("nvl"), rkEta: 93};
  const q = scenario(s);
  const map = PAPhaseModel.build(s, q, "acLimit", scenario);
  assert.ok(map.y.values.every(v => Number(v.toFixed(2)) === v));
  assert.ok(map.y.values.some(v => v === 125.13));
});

test("latest 2026 open-weight models evaluate accurately across distinct attention architectures", () => {
  const keys = Object.keys(PAWork.models);
  for (const k of ["deepseek_v41_flash", "deepseek_v4_pro", "qwen35", "glm5", "kimi_k25", "gpt_oss_120b", "deepseek", "qwen", "llama"]) {
    assert.ok(keys.includes(k), "missing model " + k);
    const s = {...PAWork.defaults, profile: "nvl", model: k, sparseTopK: PAWork.models[k].indexTopK || 2048};
    const w = PAWork.analyze(s);
    assert.ok(Number.isFinite(w.boardOp) && w.boardOp >= w.hw.idle && w.boardOp <= w.hw.cap + 1e-6);
    assert.ok(w.pre.watts > w.hw.idle && w.decode.watts > w.hw.idle);
    const html = PAWork.renderResult(s, w);
    assert.match(html, new RegExp(PAWork.models[k].name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  // DeepSeek-V4.1-Flash supports 1M context, FP4 KV (~890 B/tok), and CED prefill/decode asymmetry
  const v41 = PAWork.analyze({profile: "nvl", model: "deepseek_v41_flash", contextTokens: 1048576, batch: 1, shards: 8, kvBits: 4, sparseTopK: 512});
  assert.ok(v41.fitsContext && v41.ok);
  assert.ok(v41.mem.perTok < 1500, "expected compressed CSA2 FP4 KV footprint");
  const v41Short = PAWork.analyze({profile: "nvl", model: "deepseek_v41_flash", contextTokens: 8192, batch: 8, shards: 8, kvBits: 4, sparseTopK: 512});
  assert.ok(v41Short.pre.flopsPerToken < v41Short.decode.flopsPerToken, "CED 8B prefill should use fewer FLOPs/token than 16B decode at 8K");
  // DeepSeek-V4-Pro 1.6T fits at 4-bit across 12 NVL72 GPUs and compresses KV vs full MLA
  const v4p = PAWork.analyze({profile: "nvl", model: "deepseek_v4_pro", contextTokens: 65536, batch: 4, shards: 12, weightBits: 4, kvBits: 8, sparseTopK: 1024});
  const kimi = PAWork.analyze({profile: "nvl", model: "kimi_k25", contextTokens: 65536, batch: 4, shards: 12, weightBits: 4, kvBits: 8});
  assert.ok(v4p.ok && kimi.ok);
  assert.ok(v4p.mem.perTok < kimi.mem.perTok * 0.25);
  // Qwen3.5 3:1 hybrid has fixed linear state + much smaller per-token KV than Qwen3-235B
  const q35 = PAWork.analyze({profile: "nvl", model: "qwen35", contextTokens: 65536, batch: 4, shards: 8});
  const q3 = PAWork.analyze({profile: "nvl", model: "qwen", contextTokens: 32768, batch: 4, shards: 8});
  assert.ok(q35.fitsContext && q35.mem.fixedState > 0);
  assert.ok(q35.mem.perTok < q3.mem.perTok * 0.25);
  // gpt-oss-120b fits on a single 80GB H100 at 4-bit
  const oss = PAWork.analyze({profile: "eight", model: "gpt_oss_120b", shards: 1, weightBits: 4, kvBits: 8, contextTokens: 8192, batch: 4});
  assert.ok(oss.ok && oss.mem.used < 80);
  // GLM-5 uses DSA indexer while Kimi-K2.5 uses full MLA without indexer
  const glm = PAWork.analyze({profile: "nvl", model: "glm5", shards: 8});
  assert.ok(glm.pre.rows[3].watts > 0);
  assert.equal(kimi.pre.rows[3].watts, 0);
});

test("GPU Roofline formats extreme log ticks cleanly without rounding to zero", () => {
  assert.equal(PAGpuRoofline.tickLabel(1e-5), "1e-5");
  assert.equal(PAGpuRoofline.tickLabel(1e-4), "1e-4");
  assert.equal(PAGpuRoofline.tickLabel(0.001), "0.001");
  assert.equal(PAGpuRoofline.tickLabel(1000), "1,000");
  assert.equal(PAGpuRoofline.tickLabel(1e6), "1e6");
});

test("scenarios encode/decode URLs, distinguish descriptions across platforms, and build safe BOM CSV", () => {
  const s1 = {...make("eight"), model: "llama", nodes: 2, contextTokens: 16384, batch: 16};
  const s2 = {...make("eight"), model: "llama", nodes: 4, contextTokens: 16384, batch: 16};
  assert.notEqual(PowerAtlasScenarios.describe(s1), PowerAtlasScenarios.describe(s2));
  const nvlNormal = {...make("nvl"), coolFault: "normal"};
  const nvlFault = {...make("nvl"), coolFault: "unit"};
  assert.notEqual(PowerAtlasScenarios.describe(nvlNormal), PowerAtlasScenarios.describe(nvlFault));

  const custom = {...make("liquid"), model: "llama", nodes: 9, rkShelves: 4, rkShelfFault: "normal", cduPlace: "rack", cduRackOU: 4, dewPoint: -5};
  const token = PowerAtlasScenarios.encodeInputs(custom, make);
  const decoded = PowerAtlasScenarios.decodeInputs(token);
  assert.equal(decoded.profile, "liquid");
  assert.equal(decoded.nodes, 9);
  assert.equal(decoded.rkShelfFault, "normal");
  assert.equal(decoded.cduRackOU, 4);
  assert.equal(PowerAtlasScenarios.readUrl("?s=" + token).nodes, 9);
  assert.equal(PowerAtlasScenarios.decodeInputs("not-valid-base64!!!"), null);

  const q = scenario(custom);
  const csv = PowerAtlasScenarios.buildCsv({
    inputs: custom,
    summary: {
      ok: q.w.ok, gpuBoardOp: q.w.boardOp, gpuBoardDesign: q.w.boardDesign,
      rackOp: q.rackOp, rackDesign: q.rackDesign, sysOp: q.sysOp, sysDesign: q.sysDesign,
      mass: q.mass, space: q.space, spaceUnit: q.r.spaceUnit,
      liquidRowDesign: q.c.qRow, airRowDesign: q.c.qAirRow,
      bom: [...q.r.bom, ["In-rack CDU", q.c.count, "각 4 OU · 120 kg"]],
      checks: q.checks
    }
  });
  assert.ok(csv.startsWith("\uFEFF"));
  assert.ok(csv.includes("입력,dewPoint,-5,,"));
  assert.match(csv, /요약,GPU 보드 1개 · 운전 추정,/);
  assert.match(csv, /랙 BOM,In-rack CDU/);
  assert.match(csv, /제약 판정/);
});

test("design docs, shared terminology, timestamps and static links stay in sync", () => {
  assert.equal(PACool.statusNames, PATerms.states);
  const indexDist = readFileSync(dist("index.html"), "utf8");
  const designDist = readFileSync(dist("design.html"), "utf8");
  const designRootPath = path.join(__dirname, "../../power-atlas-design.html");
  assert.doesNotMatch(designDist, /다섯 탭/);
  assert.match(designDist, /여섯 탭/);
  assert.match(designDist, /<td>설계 한계<\/td>/);
  assert.match(designDist, /href="index\.html"/);
  assert.match(designDist, /href="index\.html#limits"/);
  assert.match(indexDist, /href="design\.html"/);
  const indexTime = indexDist.match(/<time datetime="([^"]+)">/)?.[1];
  const designTime = designDist.match(/<time datetime="([^"]+)">/)?.[1];
  assert.ok(indexTime && indexTime === designTime, "index.html and design.html timestamps differ");
  if (existsSync(designRootPath)) {
    const rootHtml = readFileSync(designRootPath, "utf8");
    assert.match(rootHtml, /href="power-atlas\/dist\/index\.html"/);
    assert.equal(rootHtml.match(/<time datetime="([^"]+)">/)?.[1], indexTime);
  }
  assert.ok(!readFileSync(dist("models.js"), "utf8").includes("hostFactor"));
  assert.ok(!readFileSync(dist("models.js"), "utf8").includes("<style>"));
  assert.ok(!readFileSync(dist("base.css"), "utf8").includes(".rack-icon"));
});

test("2D rack legend matches the 3D stack from the top down and avoids colliding ticks", () => {
  for(const [profile, order] of [
    ["liquid",["프레임·배관","전원 셸프","Scale-out leaf","Scale-up 스위치","컴퓨트 트레이"]],
    ["eight",["서비스 공간","DGX H100 서버"]],
    ["mi355x",["관리 ToR","전원 셸프","MI355X DLC 노드"]],
    ["gb300",["관리 ToR","상부 전원 셸프","상부 B300 컴퓨트 트레이","NVLink 5","하부 B300 컴퓨트 트레이","하부 전원 셸프","프레임·배관"]]
  ]) {
    const s={...make(profile),model:"llama",spaceLimit:40.5};
    const q=scenario(s);
    const svg=rackElevation(s,q.r,q.c);
    const legend=svg.split('class="re-legend"')[1];
    let idx=-1;
    for(const name of order) {
      const next=legend.indexOf(name);
      assert.ok(next>idx, profile+" "+name);
      idx=next;
    }
    const ticks = [...svg.matchAll(/<text [^>]*?y="([0-9.]+)"/g)].map(m=>Number(m[1])).sort((a,b)=>a-b);
    assert.ok(ticks.every((tick,i)=>i===0 || tick - ticks[i-1]>=12));
  }
});
