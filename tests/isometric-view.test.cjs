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
  for (const file of ["models.js", "scenarios.js", "phase-model.js", "isometric-view.js"]) {
    vm.runInContext(readFileSync(dist(file), "utf8"), browser);
  }
  const appSrc = readFileSync(dist("app.js"), "utf8");
  const initIdx = appSrc.indexOf('put("workControls"');
  const renderIdx = appSrc.indexOf("function ensureGraphViews");
  const pureApp = appSrc.slice(0, initIdx) + "\n" +
    appSrc.slice(appSrc.indexOf("function numericCheck"), renderIdx) +
    "\nwindow.appFixture = {labels, make, scenario};})();";
  vm.runInContext(pureApp, browser);
  return browser;
}

const ctx = loadContext();
const {PAIsometric} = ctx;
const {labels, make, scenario} = ctx.appFixture;

function assertValidSvg(svg, label) {
  assert.ok(svg.startsWith("<svg ") && svg.endsWith("</svg>"), label + " must be an SVG element");
  assert.ok(!svg.includes("NaN"), label + " contains NaN coordinate");
  assert.ok(!svg.includes("undefined"), label + " contains undefined");
  assert.ok(svg.includes("<polygon "), label + " must draw isometric polygons");
}

test("all 5 platforms render valid 3D single-rack and cluster-row isometric SVGs in both color modes", () => {
  for (const profile of Object.keys(labels)) {
    const s = make(profile);
    const q = scenario(s);
    const scene = PAIsometric.buildScene(s, q);
    assert.equal(scene.profile, profile);
    assert.equal(scene.racks, s.racks);
    assert.equal(scene.totalGpus, q.r.gpus * s.racks);
    for (const colorMode of ["parts", "health"]) {
      const rackSvg = PAIsometric.renderSingleRackSvg(scene, {colorMode});
      const rowSvg = PAIsometric.renderClusterRowSvg(scene, {colorMode});
      assertValidSvg(rackSvg, profile + " single rack (" + colorMode + ")");
      assertValidSvg(rowSvg, profile + " cluster row (" + colorMode + ")");
    }
  }
});

test("changing nodes dynamically updates stacked servers, space overflow, and DGX density warnings", () => {
  // Varying MI355X nodes from 1 to 12 changes 3D chassis count and triggers overflow past 52 OU
  const n2 = PAIsometric.buildScene({...make("mi355x"), nodes: 2}, scenario({...make("mi355x"), nodes: 2}));
  const n12 = PAIsometric.buildScene({...make("mi355x"), nodes: 12, rkShelves: 4}, scenario({...make("mi355x"), nodes: 12, rkShelves: 4}));
  assert.equal(n2.nodes, 2);
  assert.equal(n2.spaceFail, false);
  assert.equal(n12.nodes, 12);
  assert.equal(n12.spaceFail, true);
  assert.ok(n12.overflowU > 0);
  const svg2 = PAIsometric.renderSingleRackSvg(n2);
  const svg12 = PAIsometric.renderSingleRackSvg(n12);
  assert.ok(svg12.includes("공간 한도 초과"));
  assert.ok(!svg2.includes("공간 한도 초과"));
  assert.ok(svg12.includes('class="iso-scene-caption over"'));

  // DGX H100 air-cooled rack renders intake airflow, no water pipes, and warns on 5th server
  const dgx5 = PAIsometric.buildScene({...make("eight"), nodes: 5, spaceLimit: 48}, scenario({...make("eight"), nodes: 5, spaceLimit: 48}));
  const dgxSvg = PAIsometric.renderSingleRackSvg(dgx5);
  assert.ok(dgxSvg.includes("iso-air-in"));
  assert.ok(!dgxSvg.includes("iso-pipe-supply"));
  assert.ok(dgxSvg.includes("NVIDIA 권장 밀도 초과"));

  // Extreme 40-node scale still renders valid SVG with bay dividers and no NaN
  const n40 = PAIsometric.buildScene({...make("liquid"), nodes: 40, spaceLimit: 150}, scenario({...make("liquid"), nodes: 40, spaceLimit: 150}));
  assertValidSvg(PAIsometric.renderSingleRackSvg(n40), "liquid 40 nodes");
});

test("changing system racks transitions smoothly across 1-row, 2-row cold-aisle pod, and condensed 128-rack view", () => {
  // 1-rack and 4-rack single row
  const r1 = PAIsometric.buildScene({...make("gb300"), racks: 1}, scenario({...make("gb300"), racks: 1}));
  assert.equal(r1.condensed, false);
  assert.equal(r1.shownRacks, 1);
  const svg1 = PAIsometric.renderClusterRowSvg(r1);
  assertValidSvg(svg1, "gb300 1 rack");
  assert.ok(!svg1.includes("iso-cold-aisle"));
  assert.ok(!svg1.includes("iso-ellipsis"));

  // 12 racks -> 2-row pod with cold aisle
  const r12 = PAIsometric.buildScene({...make("gb300"), racks: 12}, scenario({...make("gb300"), racks: 12}));
  assert.equal(r12.condensed, false);
  assert.equal(r12.shownRacks, 12);
  const svg12 = PAIsometric.renderClusterRowSvg(r12);
  assertValidSvg(svg12, "gb300 12 racks");
  assert.ok(svg12.includes("iso-cold-aisle"));
  assert.ok(!svg12.includes("iso-ellipsis"));

  // 128 racks -> condensed pod showing +116랙 ellipsis
  const r128 = PAIsometric.buildScene({...make("gb300"), racks: 128}, scenario({...make("gb300"), racks: 128}));
  assert.equal(r128.condensed, true);
  assert.equal(r128.omittedRacks, 116);
  const svg128 = PAIsometric.renderClusterRowSvg(r128);
  assertValidSvg(svg128, "gb300 128 racks");
  assert.ok(svg128.includes("iso-ellipsis"));
  assert.ok(svg128.includes("+116랙"));
  assert.ok(svg128.includes("12랙 표시"));
});

test("CDU placement, fault states, and custom tray geometry reflect immediately in 3D geometry", () => {
  // In-row vs In-rack CDU on liquid rack
  const rowS = {...make("liquid"), nodes: 8, cduPlace: "row", coolUnits: 2, coolFault: "unit"};
  const rowScene = PAIsometric.buildScene(rowS, scenario(rowS));
  assert.equal(rowScene.inRowCdus, 2);
  assert.equal(rowScene.inRackCdu, false);
  const rowSvg = PAIsometric.renderClusterRowSvg(rowScene);
  assert.ok(rowSvg.includes("CDU!"));
  assert.ok(rowSvg.includes("iso-pipe-supply"));

  const rackS = {...make("liquid"), nodes: 8, cduPlace: "rack", coolUnits: 2, cduRackOU: 5, coolFault: "normal"};
  const rackScene = PAIsometric.buildScene(rackS, scenario(rackS));
  assert.equal(rackScene.inRowCdus, 0);
  assert.equal(rackScene.inRackCdu, true);
  assert.ok(rackScene.modules.some(m => m.kind === "cdu"));
  const singleRackSvg = PAIsometric.renderSingleRackSvg(rackScene);
  assert.ok(singleRackSvg.includes("In-rack CDU"));

  // Custom 16-chip 3-OU NPU tray reflects in 3D stack
  const npuS = {...make("liquid"), custGpusPerTray: 16, custTrayOU: 3, custGpuTdp: 500, gpuPowerCapW: 500, nodes: 6};
  const npuScene = PAIsometric.buildScene(npuS, scenario(npuS));
  assert.equal(npuScene.gpusPerRack, 96);
  assert.match(PAIsometric.renderSingleRackSvg(npuScene), /16-GPU 커스텀 수랭 트레이/);

  // index.html mounts both overview and rack isometric containers and includes assets
  const indexHtml = readFileSync(dist("index.html"), "utf8");
  assert.ok(indexHtml.includes('href="isometric-view.css"'));
  assert.ok(indexHtml.includes('src="isometric-view.js"'));
  assert.ok(indexHtml.includes('id="isoView"'));
  assert.ok(indexHtml.includes('id="rackIsoView"'));
});

test("external switch readouts count only the leaf and spine switches outside compute racks", () => {
  for (const [profile, expected] of [
    ["liquid", "외부 스위치 2대 (Leaf 0 / Spine 2)"],
    ["gb300", "외부 스위치 20대 (Leaf 12 / Spine 8)"]
  ]) {
    const s = make(profile);
    const svg = PAIsometric.renderClusterRowSvg(PAIsometric.buildScene(s, scenario(s)));
    const readout = svg.match(/data-iso-info="공유 네트워크 랙 [^"]+"/)?.[0];
    assert.ok(readout?.includes(expected), readout);
  }
});

test("row CDU readouts use the cooling model's design load including pump heat", () => {
  for (const overrides of [{}, {coolFault: "unit", coolUnits: 3, pathDrop: 1.5}]) {
    const s = {...make("gb300"), ...overrides};
    const q = scenario(s);
    const svg = PAIsometric.renderClusterRowSvg(PAIsometric.buildScene(s, q));
    const load = q.c.qRow.toLocaleString("ko-KR", {maximumFractionDigits: 1});
    const readouts = Array.from(svg.matchAll(/data-iso-info="(In-row CDU[^"]+)"/g), m => m[1]);
    assert.equal(readouts.length, s.coolUnits);
    for (const text of readouts) assert.ok(text.includes(load + " kWth"), text);
  }
});

test("changing the AC feed limit does not change shelf health based on available DC output", () => {
  for (const [profile, expected] of [["gb300", "#d19c48"], ["liquid", "#d19c48"], ["mi355x", "#5ba474"]]) {
    for (const acLimit of [300, 50]) {
      const s = {...make(profile), acLimit};
      const q = scenario(s);
      const svg = PAIsometric.renderSingleRackSvg(PAIsometric.buildScene(s, q), {colorMode: "health"});
      const shelf = svg.match(/<g class="iso-item"[^>]+data-iso-info="[^"]*전원 셸프[^"]*"[^>]*>[\s\S]*?<\/g>/)?.[0];
      assert.ok(shelf?.includes('fill="' + expected + '"'), profile + " AC limit " + acLimit);
    }
  }
});

test("CDU color reflects heat exchanger utilization in both placements", () => {
  for (const s of [
    {...make("gb300"), cduRowKW: 260},
    {...make("mi355x"), cduPlace: "rack", cduRackKW: 36}
  ]) {
    const scene = PAIsometric.buildScene(s, scenario(s));
    assert.ok(scene.coolRatio < 0.9 && scene.cduRatio >= 0.9 && scene.cduRatio < 1);
    const render = scene.inRackCdu ? PAIsometric.renderSingleRackSvg : PAIsometric.renderClusterRowSvg;
    const svg = render(scene, {colorMode: "health"});
    const cdu = svg.match(/<g class="iso-item"[^>]+data-iso-info="In-(?:row|rack) CDU[^"]*"[^>]*>[\s\S]*?<\/g>/)?.[0];
    assert.ok(cdu?.includes('fill="#d19c48"'), s.profile);
  }
});

test("in-rack CDU band follows the same installed height as the single rack", () => {
  function bandHeight(cduRackOU) {
    const s = {...make("liquid"), nodes: 1, cduPlace: "rack", coolUnits: 2, cduRackOU};
    const svg = PAIsometric.renderClusterRowSvg(PAIsometric.buildScene(s, scenario(s)));
    const coords = svg.match(/<polygon points="([^"]+)" fill="#3596a3"\/>/)[1];
    const y = coords.split(" ").map(point => Number(point.split(",")[1]));
    return y[0] - y[3];
  }
  assert.ok(Math.abs(bandHeight(10) - 2 * bandHeight(5)) < 0.3);
});

test("extreme space limits keep rack scale ticks distinct", () => {
  for (const spaceLimit of [1, 1.5, 52]) {
    const s = {...make("liquid"), spaceLimit, cduPlace: "rack", coolUnits: 128, cduRackOU: 52};
    const svg = PAIsometric.renderSingleRackSvg(PAIsometric.buildScene(s, scenario(s)), {compact: true});
    const ticks = Array.from(svg.matchAll(/<text class="iso-tick"[^>]* y="([\d.]+)"/g), m => Number(m[1]));
    assert.ok(ticks.length > 0);
    for (let i = 1; i < ticks.length; i++) assert.ok(ticks[i - 1] - ticks[i] >= 12, String(ticks));
  }
});

test("compute readouts qualify operating estimates when workload placement fails", () => {
  for (const profile of Object.keys(labels)) {
    const s = {...make(profile), shards: 1};
    const q = scenario(s);
    assert.equal(q.workloadOk, false, profile);
    const svg = PAIsometric.renderSingleRackSvg(PAIsometric.buildScene(s, q));
    const readouts = Array.from(svg.matchAll(/data-iso-info="([^"]+당 운전[^"]+)"/g), match => match[1]);
    assert.ok(readouts.length > 0, profile);
    for (const readout of readouts) assert.match(readout.split(" / 설계 ")[0], /가상/);
  }
  const s = make("gb300");
  const q = scenario(s);
  assert.equal(q.workloadOk, true);
  const svg = PAIsometric.renderSingleRackSvg(PAIsometric.buildScene(s, q));
  assert.ok(!svg.includes("가상"));
});

test("rack health reports cooling and shelf failures while the AC badge tracks its feed", () => {
  const elements = new Map();
  const root = {
    classList: {add() {}}, querySelectorAll: () => [], addEventListener() {},
    querySelector(selector) {
      if (!elements.has(selector)) elements.set(selector, {dataset: {}});
      return elements.get(selector);
    }
  };
  const view = PAIsometric.mount(root);
  for (const [profile, overrides, failedKey] of [
    ["gb300", {acLimit: 300, branchFlow: 0}, "cool-branch"],
    ["mi355x", {acLimit: 200, rkShelves: 1, rkShelfFault: "n1"}, "customShelf"],
    ["gb300", {acLimit: 75}, "feed"]
  ]) {
    const s = {...make(profile), ...overrides};
    const q = scenario(s);
    assert.deepEqual(Array.from(q.equipment.filter(ch => ch.state === "fail"), ch => ch.key), [failedKey]);
    view.update(s, q);
    const stats = elements.get(".iso-stats").innerHTML;
    assert.equal(stats.includes('class="iso-stat fail"><span>랙 설계 AC'), failedKey === "feed", failedKey);
    const svg = PAIsometric.renderClusterRowSvg(view.getScene(), {colorMode: "health"});
    const firstRack = svg.match(/<g class="iso-item"[^>]*aria-label="컴퓨트 랙 1"[^>]*>[\s\S]*?<\/g>/)?.[0];
    assert.ok(firstRack?.includes('fill="#d1414c"'), failedKey + " must mark compute rack 1 as over limit");
  }
});
