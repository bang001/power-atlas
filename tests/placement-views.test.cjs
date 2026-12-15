const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const read = name => readFileSync(path.join(__dirname, "../dist", name), "utf8");
const browser = vm.createContext({});
browser.window = browser;
for (const file of ["models.js", "gpu-roofline.js"]) vm.runInContext(read(file), browser);
const app = read("app.js");
vm.runInContext(app.slice(0, app.indexOf('put("workControls"')) +
  app.slice(app.indexOf("function numericCheck"), app.indexOf("const amount=")) +
  "window.fixture = {make, scenario};})();", browser);

test("a 16-GPU replica needs two installed MI355X nodes before its operating points appear", () => {
  const {make, scenario} = browser.fixture;
  for (const nodes of [1, 2]) {
    const s = {...make("mi355x"), nodes, racks: 1, model: "qwen35", shards: 16};
    const q = scenario(s);
    assert.equal(q.w.ok, true);
    assert.equal(q.workloadOk, nodes === 2);
    const graph = browser.PAGpuRoofline.calculate(s, q.w, q.inventoryIssue);
    const details = browser.PAWork.renderResult(s, q.w, q.inventoryIssue);
    if (nodes === 1) {
      assert.equal(graph.points.length, 0);
      assert.match(graph.notice, /설치.*8/);
      assert.match(details, /설치.*8[^<]*가상 요구량/);
    } else {
      assert.equal(graph.points.length, 2);
      assert.equal(graph.notice, "");
      assert.doesNotMatch(details, /가상 요구량/);
    }
  }
});
