const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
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
    "\nwindow.appFixture = {labels, formIds, sharedWorkKeys, custKeys, make, scenario, platformCompare, coolingCompare, capacity, rackElevation, rackDiagram, verdict};})();";
  vm.runInContext(pureApp, browser);
  return browser;
}

const ctx = loadContext();
const {PAWork, PARack, PACool, PAPhaseModel, PAGpuRoofline, PowerAtlasScenarios} = ctx;
const {labels, formIds, make, scenario, platformCompare, coolingCompare, capacity, rackElevation, rackDiagram} = ctx.appFixture;

test("GB300 NVL72 and AMD MI355X default configurations satisfy all base constraints with datasheet budgets", () => {
  const gb = scenario(make("gb300"));
  assert.equal(gb.fail.length, 0);
  assert.equal(gb.watch.length, 0);
  assert.equal(gb.r.gpus, 72);
  assert.equal(gb.w.hw.mem, 288);
  assert.equal(gb.r.rackDesign, 135);
  assert.equal(gb.r.mass, 1580);
  assert.ok(Math.abs(gb.r.liquidDesign / gb.r.rackDesign - 0.90) < 1e-8);
  assert.equal(gb.r.net.rails, 4);
  assert.equal(gb.r.net.opticScale, 2);
  assert.equal(gb.equipment.find(c => c.key === "gb300Dc").state, "pass");
  // OEM GB300 ignores custom shelf overrides and rejects in-rack CDU
  const gbCustomShelf = PARack.evaluate({...make("gb300"), rkShelves: 1, rkShelfKW: 70}, gb.w);
  assert.deepEqual(gbCustomShelf, gb.r);
  const gbInRack = scenario({...make("gb300"), cduPlace: "rack"});
  assert.ok(gbInRack.equipment.some(c => c.state === "fail" && c.detail === "OEM 지정 슬롯 없음"));

  const mi = scenario(make("mi355x"));
  assert.equal(mi.fail.length, 0);
  assert.equal(mi.watch.length, 0);
  assert.equal(mi.r.gpus, 48);
  assert.equal(mi.r.nodes, 6);
  assert.equal(mi.w.hw.mem, 288);
  assert.equal(mi.r.space, 30);
  assert.equal(mi.r.net.rails, 8);
  assert.equal(mi.equipment.find(c => c.key === "customShelf").limit, 99);
  assert.equal(mi.equipment.find(c => c.key === "customShelf").state, "pass");
  // MI355X supports in-rack CDU OU/kg accounting and shelf fault toggling
  const miInRack = scenario({...make("mi355x"), cduPlace: "rack", coolUnits: 2});
  assert.equal(miInRack.space, mi.r.space + 10);
  assert.equal(miInRack.mass, mi.r.mass + 240);
  const miNormal = scenario({...make("mi355x"), rkShelfFault: "normal"});
  assert.equal(miNormal.equipment.find(c => c.key === "customShelf").limit, 132);
  assert.match(capacity(mi.s, mi), /조건부 최대/);
  assert.match(rackElevation(gb.s, gb.r, gb.c), /B300 컴퓨트 트레이/);
  assert.match(rackDiagram(mi.s, mi.r, mi.c), /MI355X DLC 노드/);

  // 1.6T DeepSeek-V4-Pro at 8-bit fits on 8 GB300/MI355X GPUs (288 GB HBM3e) whereas 186 GB GB200 OOMs
  const v4proGb = PAWork.analyze({profile: "gb300", model: "deepseek_v4_pro", shards: 8, weightBits: 8, kvBits: 8, contextTokens: 32768, batch: 8});
  const v4proMi = PAWork.analyze({profile: "mi355x", model: "deepseek_v4_pro", shards: 8, weightBits: 8, kvBits: 8, contextTokens: 32768, batch: 8});
  const v4proNvl = PAWork.analyze({profile: "nvl", model: "deepseek_v4_pro", shards: 8, weightBits: 8, kvBits: 8, contextTokens: 32768, batch: 8});
  assert.equal(v4proGb.ok, true);
  assert.equal(v4proMi.ok, true);
  assert.equal(v4proNvl.ok, false);
});

test("computePrecision scales Tensor Core throughput and pJ/FLOP independently of weightBits, with H100 FP4 fallback", () => {
  for (const profile of ["gb300", "nvl", "mi355x", "liquid"]) {
    const bf16 = PAWork.analyze({profile, model: "llama", weightBits: 4, computePrecision: "bf16", shards: 8});
    const fp8 = PAWork.analyze({profile, model: "llama", weightBits: 4, computePrecision: "fp8", shards: 8});
    const fp4 = PAWork.analyze({profile, model: "llama", weightBits: 4, computePrecision: "fp4", shards: 8});
    // Weight memory footprint depends only on weightBits (W4A16 / W4A8 / W4A4 share identical weight GB)
    assert.equal(bf16.mem.weight, fp8.mem.weight);
    assert.equal(fp8.mem.weight, fp4.mem.weight);
    assert.ok(bf16.hw.compute < fp8.hw.compute && fp8.hw.compute < fp4.hw.compute);
    assert.ok(bf16.hw.flopPJ > fp8.hw.flopPJ && fp8.hw.flopPJ > fp4.hw.flopPJ);
    assert.equal(fp4.hw.effectivePrecision, "fp4");
    assert.equal(fp4.hw.precisionNote, "");
    // Prefill energy per token drops strictly as compute precision gets narrower
    const jTok = w => w.pre.watts * w.pre.elapsed * 8 / (8 * 8192);
    assert.ok(jTok(fp4) < jTok(fp8) && jTok(fp8) < jTok(bf16));
  }

  // DGX H100 (Hopper) lacks native FP4 Tensor Cores and falls back to FP8 with explicit note
  const hFp8 = PAWork.analyze({profile: "eight", model: "llama", computePrecision: "fp8", shards: 8});
  const hFp4 = PAWork.analyze({profile: "eight", model: "llama", computePrecision: "fp4", shards: 8});
  assert.equal(hFp4.hw.effectivePrecision, "fp8");
  assert.equal(hFp4.hw.compute, hFp8.hw.compute);
  assert.equal(hFp4.hw.flopPJ, hFp8.hw.flopPJ);
  assert.equal(hFp4.boardOp, hFp8.boardOp);
  assert.match(hFp4.hw.precisionNote, /FP4.*FP8/);
});

test("GPU Power Cap limits operating power and Roofline rate, optionally reduces design budgets, and sweeps on Feasibility Map", () => {
  const base = {...make("gb300"), model: "llama", phase: "prefill", contextTokens: 16384, batch: 16, shards: 8};
  const uncapped = scenario(base);
  assert.ok(uncapped.w.boardOp > 550);
  assert.equal(uncapped.w.hw.isCapped, false);
  assert.equal(uncapped.r.rackDesign, 135);

  // Cap operating power to 450 W without altering conservative design budget
  const capOp = scenario({...base, gpuPowerCapW: 450, capInDesign: false});
  assert.equal(capOp.w.hw.isCapped, true);
  assert.ok(capOp.w.boardOp <= 450 + 1e-6);
  assert.ok(capOp.w.pre.elapsed > uncapped.w.pre.elapsed);
  assert.equal(capOp.r.rackDesign, uncapped.r.rackDesign);
  const roofBase = PAGpuRoofline.calculate(base, uncapped.w);
  const roofCap = PAGpuRoofline.calculate({...base, gpuPowerCapW: 450}, capOp.w);
  assert.ok(roofCap.points[0].rate < roofBase.points[0].rate);

  // Applying hardware Power Cap to design budget lowers boardDesign, rackDesign, liquidDesign, and shelf DC
  const capDesign = scenario({...base, gpuPowerCapW: 1000, capInDesign: true, acLimit: 115});
  const noCapDesign = scenario({...base, gpuPowerCapW: 1000, capInDesign: false, acLimit: 115});
  assert.equal(capDesign.w.boardDesign, 1000);
  assert.ok(capDesign.r.rackDesign < 115);
  assert.equal(capDesign.equipment.find(c => c.key === "feed").state, "pass");
  assert.equal(noCapDesign.equipment.find(c => c.key === "feed").state, "fail");
  assert.ok(capDesign.r.liquidDesign < noCapDesign.r.liquidDesign);

  // Feasibility Map includes gpuPowerCapW for all 5 platforms and recomputes workload across Y rows
  for (const profile of Object.keys(labels)) {
    const s = make(profile);
    const modeKeys = PAPhaseModel.modes(s).map(m => m.key);
    assert.ok(modeKeys.includes("gpuPowerCapW"), profile + " missing gpuPowerCapW mode");
  }
  const tight = {...make("gb300"), gpuPowerCapW: 1400, capInDesign: true, acLimit: 115, racks: 4};
  const map = PAPhaseModel.build(tight, scenario(tight), "gpuPowerCapW", scenario);
  const col = map.x.values.indexOf(4);
  const rowLow = map.y.values.indexOf(1000);
  const rowHigh = map.y.values.indexOf(1400);
  assert.ok(rowLow >= 0 && rowHigh >= 0);
  assert.equal(map.cells[rowLow][col].state, "pass");
  assert.equal(map.cells[rowHigh][col].state, "fail");
});

test("multi-node replica distribution splits intra-domain and inter-node scale-out communication cleanly", () => {
  // 1.6T DeepSeek-V4-Pro at 4-bit distributed across 2 MI355X nodes (16 GPUs)
  const s16 = {...make("mi355x"), model: "deepseek_v4_pro", phase: "decode", contextTokens: 32768, batch: 16, shards: 16, weightBits: 4, kvBits: 8};
  const q16 = scenario(s16);
  assert.equal(q16.w.multiNode, true);
  assert.equal(q16.w.fitsDomain, true);
  assert.equal(q16.w.replicaNodes, 2);
  assert.equal(q16.workloadOk, true);
  assert.ok(q16.w.decode.netPerToken > 0);
  // Intra + inter traffic equals total logical traffic (1 - 1/16) -> half is inter-node (1 - 8/16 = 0.5, intra = 7/16)
  const ratio = q16.w.decode.netPerToken / q16.w.decode.linkPerToken;
  assert.ok(Math.abs(ratio - (8 / 15)) < 1e-8, "expected 8/15 inter-node fraction, got " + ratio);

  // Single-node shards (8 GPUs) have zero inter-node traffic
  const w8 = PAWork.analyze({profile: "mi355x", model: "qwen35", shards: 8});
  assert.equal(w8.multiNode, false);
  assert.equal(w8.decode.netPerToken, 0);

  // Non-multiple of domain fails domain check
  const w12 = PAWork.analyze({profile: "mi355x", model: "qwen35", shards: 12});
  assert.equal(w12.fitsDomain, false);

  // Multi-node replica exceeding total installed cluster GPUs fails workload placement
  const tooSmall = scenario({...s16, nodes: 1, racks: 1}); // only 8 GPUs installed, needs 16
  assert.equal(tooSmall.workload.find(c => c.key === "domain").state, "fail");
  assert.equal(tooSmall.workloadOk, false);
});

test("custom accelerator and tray editor overrides silicon and BOM while preserving H100 defaults when blank", () => {
  const def = scenario(make("liquid"));
  assert.equal(def.w.hw.ratedCap, 700);
  assert.equal(def.w.hw.mem, 80);
  assert.equal(def.r.gpusPerNode, 8);
  assert.equal(def.r.trayOU, 4);

  const npu = scenario({
    ...make("liquid"), model: "qwen35", phase: "decode", shards: 16, weightBits: 4, computePrecision: "fp4",
    custGpuTdp: 500, custGpuIdle: 60, custGpuMem: 128, custGpuBw: 3.2, custGpuTflops: 900, custGpuLinkBw: 300,
    custGpusPerTray: 16, custTrayOU: 3, custTrayKg: 120, custCapturePct: 95, gpuPowerCapW: 500, nodes: 6, rkShelves: 3
  });
  assert.equal(npu.w.hw.ratedCap, 500);
  assert.equal(npu.w.hw.idle, 60);
  assert.equal(npu.w.hw.mem, 128);
  assert.equal(npu.w.hw.bandwidth, 3.2e12);
  assert.equal(npu.w.hw.compute, 1.8e15); // 900 TFLOP/s FP8 baseline × 2 at FP4
  assert.equal(npu.w.hw.domain, 16);
  assert.equal(npu.r.gpusPerNode, 16);
  assert.equal(npu.r.gpus, 96);
  assert.equal(npu.r.trayOU, 3);
  assert.equal(npu.r.space, 6 * 3 + 3 + 6);
  assert.equal(npu.r.mass, 320 + 6 * 120 + 3 * 28 + 60 + 32);
  assert.equal(npu.w.ok, true);
  assert.match(npu.r.bom[0][0], /16 GPU 트레이/);
  assert.match(npu.r.bom[0][2], /3 OU · 120 kg/);

  // Custom fields do not affect non-liquid platforms
  const gbIgnore = scenario({...make("gb300"), custGpuTdp: 300, custGpuMem: 16, custTrayOU: 2});
  assert.equal(gbIgnore.w.hw.ratedCap, 1400);
  assert.equal(gbIgnore.w.hw.mem, 288);
});

test("5-platform comparison renders J/token, HTML controls match app formIds, and share URLs round-trip v2 inputs", () => {
  const s = make("gb300");
  const html = platformCompare(s);
  for (const name of Object.values(labels)) {
    assert.ok(html.includes(name), "comparison table missing " + name);
  }
  assert.match(html, /토큰당 GPU 에너지/);
  assert.match(html, /J\/입력/);

  const decodeHtml = platformCompare({...s, phase: "decode"});
  assert.match(decodeHtml, /J\/출력/);

  // Every formId in app.js must exist in index.html + rendered module controls
  const allMarkup = readFileSync(dist("index.html"), "utf8") +
    PAWork.renderControls() + PARack.renderControls() + PACool.renderControls();
  for (const id of formIds) {
    assert.ok(allMarkup.includes('id="' + id + '"'), "Missing DOM control for formId: " + id);
  }
  for (const profile of Object.keys(labels)) {
    assert.ok(allMarkup.includes('data-profile="' + profile + '"'), "Missing profile button: " + profile);
  }

  // v2 share URLs round-trip new platforms and v2 parameters
  for (const sample of [
    {...make("gb300"), computePrecision: "fp4", gpuPowerCapW: 1000, capInDesign: true, acLimit: 115},
    {...make("mi355x"), model: "deepseek_v4_pro", shards: 16, weightBits: 4, nodes: 7},
    {...make("liquid"), custGpuTdp: 500, custGpuMem: 128, custGpusPerTray: 16, gpuPowerCapW: 500}
  ]) {
    const token = PowerAtlasScenarios.encodeInputs(sample, make);
    const decoded = PowerAtlasScenarios.decodeInputs(token);
    assert.equal(decoded.profile, sample.profile);
    if (sample.capInDesign) assert.equal(decoded.capInDesign, true);
    if (sample.custGpuTdp) assert.equal(decoded.custGpuTdp, 500);
    const desc = PowerAtlasScenarios.describe(sample);
    assert.ok(desc.includes(labels[sample.profile]));
  }
});

test("self-audit regressions: GB300 shelf DC vs rkEta, cross-tab multi-node parity, DVFS cap speed, and idle GPU domain detail", () => {
  // 1. Raising PSU efficiency on GB300 must never fail shelf DC check, and default has >= 5% power reserve
  const gb96 = scenario(make("gb300"));
  const gb98 = scenario({...make("gb300"), rkEta: 98});
  assert.equal(gb98.equipment.find(c => c.key === "gb300Dc").state, "pass");
  assert.equal(gb98.equipment.find(c => c.key === "gb300Dc").need, gb96.equipment.find(c => c.key === "gb300Dc").need);
  const gbMap = PAPhaseModel.build(gb96.s, gb96, "acLimit", scenario);
  assert.ok(PAPhaseModel.bestSpot(gbMap, {objective: "capacity", reservePct: 5}).eligible > 0);

  // 2. Multi-node exceeding cluster GPU count yields consistent null sysOp in phase-model and "배치 불가" in coolingCompare
  const smallMn = {...make("mi355x"), model: "deepseek_v4_pro", weightBits: 4, shards: 16, nodes: 1, racks: 1};
  const qSmall = scenario(smallMn);
  assert.equal(qSmall.workloadOk, false);
  const mapSmall = PAPhaseModel.build(smallMn, qSmall, "acLimit", scenario);
  const curCell = mapSmall.cells[mapSmall.y.values.indexOf(mapSmall.y.current)][mapSmall.x.values.indexOf(mapSmall.x.current)];
  assert.equal(curCell.state, "fail");
  assert.equal(curCell.sysOp, null);
  assert.match(coolingCompare(smallMn, qSmall.r, qSmall.c, qSmall.w, qSmall.workloadOk), /배치 불가/);

  // 3. DVFS Power Cap improves compute efficiency (dvfsFactor < 1) and exposes capRatio throttle on workload & phase-model
  const heavy = {...make("gb300"), model: "llama", phase: "prefill", contextTokens: 16384, batch: 16, shards: 8};
  const wFull = PAWork.analyze(heavy);
  const wMod = PAWork.analyze({...heavy, gpuPowerCapW: 1000});
  const wHard = PAWork.analyze({...heavy, gpuPowerCapW: 450});
  assert.equal(wFull.hw.dvfsFactor, 1);
  assert.ok(wMod.hw.dvfsFactor < 1 && wMod.hw.dvfsFactor > 0.75);
  assert.equal(wHard.hw.dvfsFactor, 0.75);
  assert.ok(wHard.capRatio < 0.8 && wHard.capRatio > 0);
  // Moderate cap (1000W) reduces J/token vs 1400W via DVFS voltage scaling on compute-heavy prefill
  const preJ = w => w.pre.watts * w.pre.elapsed * 8 / (16 * 16384);
  assert.ok(preJ(wMod) < preJ(wFull), "expected DVFS efficiency gain at moderate power cap");
  const capMap = PAPhaseModel.build(heavy, scenario(heavy), "gpuPowerCapW", scenario);
  const col8 = capMap.x.values.indexOf(4);
  const cellLow = capMap.cells[0][col8];
  const cellFull = capMap.cells[capMap.y.values.indexOf(1400)][col8];
  assert.ok(cellLow.capRatio < cellFull.capRatio);

  // 4. Non-divisor shards inside a 72-GPU domain report exact idle GPU count
  const qNonDiv = scenario({...make("gb300"), shards: 16});
  const dom = qNonDiv.workload.find(c => c.key === "domain");
  assert.equal(dom.state, "fail");
  assert.match(dom.detail, /8 GPU 유휴/);
  assert.match(PAWork.renderResult(qNonDiv.s, qNonDiv.w), /8 GPU 유휴/);
});

test("DOM-level app harness validates applyScenario, liquid custGpuTdp sync, #capMeta hints, and all 14 presets", () => {
  const html = readFileSync(dist("index.html"), "utf8");
  const elements = new Map();
  const profileButtons = [];
  const tabButtons = [];

  function parseAttrs(tag) {
    const attrs = {};
    for (const m of tag.matchAll(/([a-zA-Z0-9_-]+)(?:="([^"]*)")?/g)) {
      if (m[1]) attrs[m[1]] = m[2] ?? "";
    }
    return attrs;
  }
  function makeFieldEl(tagName, attrs) {
    const isSelect = tagName === "select";
    const type = isSelect ? "select-one" : (attrs.type || "text");
    const min = attrs.min !== undefined ? Number(attrs.min) : null;
    const max = attrs.max !== undefined ? Number(attrs.max) : null;
    const step = attrs.step && attrs.step !== "any" ? Number(attrs.step) : null;
    const el = {
      tagName: tagName.toUpperCase(), id: attrs.id || "", type, disabled: false, hidden: "hidden" in attrs,
      value: attrs.value ?? "", checked: false, options: [], dataset: {}, listeners: {},
      get selectedOptions() { return this.options.filter(o => o.value === String(this.value)); },
      get valueAsNumber() { return this.value === "" ? NaN : Number(this.value); },
      set valueAsNumber(v) { this.value = Number.isFinite(v) ? String(v) : ""; },
      get validity() {
        if (this.type !== "number") return {valid: true};
        if (this.value === "") return {valid: !("required" in attrs)};
        const n = Number(this.value);
        if (!Number.isFinite(n)) return {valid: false};
        if (min !== null && n < min - 1e-12) return {valid: false};
        if (max !== null && n > max + 1e-12) return {valid: false};
        if (step !== null) {
          const base = min ?? 0;
          const rem = Math.abs((n - base) / step - Math.round((n - base) / step));
          if (rem > 1e-6) return {valid: false};
        }
        return {valid: true};
      },
      cloneNode() { return makeFieldEl(tagName, attrs); },
      addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
      setAttribute(k, v) { this[k] = v; },
      getAttribute(k) { return this[k]; },
      closest() { return {textContent: this.id}; },
      querySelector() { return {textContent: ""}; }
    };
    return el;
  }
  function registerMarkup(markup) {
    for (const m of markup.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
      const attrs = parseAttrs(m[1]);
      if (!attrs.id) continue;
      const sel = makeFieldEl("select", attrs);
      for (const om of m[2].matchAll(/<option\b([^>]*)>/g)) {
        const oa = parseAttrs(om[1]);
        sel.options.push({value: oa.value ?? "", disabled: false, dataset: {size: oa["data-size"] || ""}});
      }
      elements.set(attrs.id, sel);
    }
    for (const m of markup.matchAll(/<input\b([^>]*)>/g)) {
      const attrs = parseAttrs(m[1]);
      if (attrs.id) elements.set(attrs.id, makeFieldEl("input", attrs));
    }
    for (const m of markup.matchAll(/<(div|span|small|p|section|article|aside|details|button|nav)\b([^>]*)>/g)) {
      const attrs = parseAttrs(m[2]);
      const el = {
        tagName: m[1].toUpperCase(), id: attrs.id || "", hidden: "hidden" in attrs, open: "open" in attrs,
        textContent: "", innerHTML: "", dataset: {}, listeners: {}, childElementCount: 0,
        setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k]; },
        addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
        querySelector() { return {textContent: ""}; },
        replaceChildren() {}, append() {}
      };
      for (const [k, v] of Object.entries(attrs)) if (k.startsWith("data-")) el.dataset[k.slice(5)] = v;
      if (attrs.id && !elements.has(attrs.id)) elements.set(attrs.id, el);
      if (attrs["data-profile"]) profileButtons.push(el);
      if (attrs["data-tab"]) tabButtons.push(el);
    }
  }
  registerMarkup(html);

  const domCtx = vm.createContext({
    TextEncoder, TextDecoder, URLSearchParams, btoa, atob, Intl,
    CustomEvent: class CustomEvent { constructor(t, o) { this.type = t; this.detail = o?.detail; } },
    location: {pathname: "/index.html", search: "", hash: ""},
    history: {replaceState() {}},
    requestAnimationFrame: fn => fn(),
    document: {
      getElementById(id) {
        if (!elements.has(id)) {
          elements.set(id, {id, hidden: false, open: false, textContent: "", _html: "", listeners: {},
            get innerHTML() { return this._html; },
            set innerHTML(v) { this._html = v; registerMarkup(v); },
            addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
            querySelector() { return {textContent: ""}; }
          });
        }
        const el = elements.get(id);
        if (!Object.getOwnPropertyDescriptor(el, "innerHTML")?.set) {
          let raw = el.innerHTML || "";
          Object.defineProperty(el, "innerHTML", {
            get() { return raw; },
            set(v) { raw = v; registerMarkup(v); }
          });
        }
        return el;
      },
      querySelectorAll(sel) {
        if (sel === "[data-profile]") return profileButtons;
        if (sel === "[data-tab]") return tabButtons;
        return [];
      },
      addEventListener() {}
    }
  });
  domCtx.window = domCtx;
  domCtx.window.innerWidth = 1440;
  domCtx.window.addEventListener = () => {};
  domCtx.window.dispatchEvent = () => {};
  let capturedApi = null;
  for (const file of ["models.js", "phase-model.js", "gpu-roofline.js"]) {
    vm.runInContext(readFileSync(dist(file), "utf8"), domCtx);
  }
  domCtx.window.PowerAtlasScenarios = {
    mount(api) { capturedApi = api; return {refresh() {}, notify() {}}; },
    readUrl() { return null; }
  };
  vm.runInContext(readFileSync(dist("app.js"), "utf8"), domCtx);

  // Initial load is gb300 with valid snapshot and no invalid banner
  assert.equal(capturedApi.read().inputs.profile, "gb300");
  assert.equal(elements.get("invalid").hidden, true);
  assert.equal(elements.get("cfgCustomHw").hidden, true);

  // Importing liquid with custGpuTdp=1400 and omitted gpuPowerCapW auto-syncs gpuPowerCapW to 1400
  assert.equal(capturedApi.apply({profile: "liquid", custGpuTdp: 1400}), true);
  assert.equal(capturedApi.read().inputs.gpuPowerCapW, 1400);
  assert.equal(elements.get("cfgCustomHw").hidden, false);

  // Over-rated Power Cap triggers #capMeta clamping warning
  assert.equal(capturedApi.apply({profile: "eight", gpuPowerCapW: 2500}), true);
  assert.match(elements.get("capMeta").textContent, /700 W 초과/);

  // DGX H100 + FP4 triggers #precisionMeta fallback warning
  assert.equal(capturedApi.apply({profile: "eight", computePrecision: "fp4"}), true);
  assert.match(elements.get("precisionMeta").textContent, /FP4 미지원/);

  // Invalid checkbox type or fixed GB300 overrides are rejected
  assert.equal(capturedApi.apply({profile: "gb300", capInDesign: "yes"}), false);
  assert.equal(capturedApi.apply({profile: "gb300", nodes: 4}), false);
  assert.equal(capturedApi.apply({profile: "gb300", cduPlace: "rack"}), false);

  // Every single preset in scenarios.js applies cleanly via real applyScenario() validation
  const scSrc = readFileSync(dist("scenarios.js"), "utf8");
  const presets = vm.runInNewContext("(" + scSrc.match(/const presets = (\{[\s\S]*?\n  \});/)[1] + ")");
  for (const [key, preset] of Object.entries(presets)) {
    assert.equal(capturedApi.apply({...preset.inputs}), true, "Preset rejected by applyScenario: " + key);
    assert.equal(elements.get("invalid").hidden, true, "Preset triggered invalid banner: " + key);
    assert.ok(capturedApi.read() !== null, "Preset produced null snapshot: " + key);
  }
});

test("every power-cap point is an admissible form value for small custom accelerators", () => {
  for (const rated of [100, 290, 400, 450, 460, 1410]) {
    const s = {...make("liquid"), model: "llama", custGpuTdp: rated, gpuPowerCapW: rated};
    const map = PAPhaseModel.build(s, scenario(s), "gpuPowerCapW", scenario);
    assert.ok(map.y.values.includes(rated));
    assert.ok(map.y.values.every(watts => watts >= 50 && watts <= rated && (watts - 50) % 10 === 0), String(rated));
  }
});
