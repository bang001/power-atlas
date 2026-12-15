const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const browser = vm.createContext({TextEncoder, TextDecoder, URLSearchParams, btoa, atob});
browser.window = browser;
for (const file of ["models.js", "scenarios.js"]) {
  vm.runInContext(readFileSync(path.join(__dirname, "../dist", file), "utf8"), browser);
}
const {encodeInputs, readUrl} = browser.PowerAtlasScenarios;
const defaults = {profile: "liquid", model: "llama", sparseTopK: 2048, gpuPowerCapW: 700};
const custom = {...defaults, custGpuTdp: 1400, capInDesign: true};

test("shared custom hardware restores the selected power cap and design budget", () => {
  for (const cap of [700, 900, 1400]) {
    const token = encodeInputs({...custom, gpuPowerCapW: cap}, () => defaults);
    const restored = readUrl("?s=" + token);
    assert.equal(restored.gpuPowerCapW, cap);
    assert.equal(browser.PAWork.analyze(restored).boardDesign, cap);
  }
});

test("older compressed v2 links restore the 700 W custom-tray cap omitted by the encoder", () => {
  const payload = {v: 2, profile: "liquid", model: "llama", sparseTopK: 2048, custGpuTdp: 1400, capInDesign: true};
  const token = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const restored = readUrl("?s=" + token);
  assert.equal(browser.PAWork.analyze(restored).boardDesign, 700);
});

test("sharing a custom TDP with no cap selected uses the custom rating", () => {
  const token = encodeInputs({profile: "liquid", custGpuTdp: 1400, capInDesign: true}, () => defaults);
  const restored = readUrl("?s=" + token);
  assert.equal(browser.PAWork.analyze(restored).boardDesign, 1400);
});
