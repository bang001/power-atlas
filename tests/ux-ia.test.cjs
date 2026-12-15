const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const dist = file => path.join(__dirname, "../dist", file);

function bootDomHarness() {
  const html = readFileSync(dist("index.html"), "utf8");
  const elements = new Map();
  const profileButtons = [];
  const tabButtons = [];
  const tabBadges = [];
  const fitDots = [];
  const filterBtns = [];
  const rackViewBtns = [];
  const docListeners = {};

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
    return {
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
    for (const m of markup.matchAll(/<(div|span|small|p|section|article|aside|details|button|nav|label|em|i)\b([^>]*)>/g)) {
      const attrs = parseAttrs(m[2]);
      const el = {
        tagName: m[1].toUpperCase(), id: attrs.id || "", hidden: "hidden" in attrs, open: "open" in attrs,
        textContent: "", innerHTML: "", title: "", dataset: {}, listeners: {}, childElementCount: 0,
        classList: {add() {}, remove() {}},
        setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k]; },
        addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
        querySelector() { return {textContent: ""}; },
        closest(sel) {
          if (sel === "[data-check-filter]" && this.dataset.checkFilter) return this;
          if (sel === "[data-rack-view]" && this.dataset.rackView) return this;
          return null;
        },
        replaceChildren() {}, append() {}
      };
      for (const [k, v] of Object.entries(attrs)) {
        if (k.startsWith("data-")) {
          const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
          el.dataset[camel] = v;
        }
      }
      if (attrs.id && !elements.has(attrs.id)) elements.set(attrs.id, el);
      if (attrs["data-profile"]) profileButtons.push(el);
      if (attrs["data-tab"]) tabButtons.push(el);
      if (attrs["data-tab-badge"]) tabBadges.push(el);
      if (attrs["data-fit"]) fitDots.push(el);
      if (attrs["data-check-filter"]) filterBtns.push(el);
      if (attrs["data-rack-view"]) rackViewBtns.push(el);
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
          elements.set(id, {id, hidden: false, open: false, textContent: "", _html: "", dataset: {}, listeners: {},
            classList: {add() {}, remove() {}},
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
        if (sel === "[data-tab-badge]") return tabBadges;
        if (sel === "[data-fit]") return fitDots;
        if (sel === "[data-check-filter]") return filterBtns;
        if (sel === "[data-rack-view]") return rackViewBtns;
        return [];
      },
      addEventListener(ev, fn) { (docListeners[ev] ||= []).push(fn); }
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
  return {html, elements, profileButtons, tabButtons, tabBadges, fitDots, filterBtns, rackViewBtns, docListeners, api: capturedApi};
}

test("HTML follows the 5-step physics sidebar order and pipeline tab order (1-A) with unified 3D/2D rack view (2-A)", () => {
  const html = readFileSync(dist("index.html"), "utf8");
  // Sidebar 5-step order: Work -> Platform(+PowerCap) -> Rack -> Cool -> Site
  const sidebarIds = ["cfgWork", "cfgPlatform", "cfgRack", "cfgCool", "cfgSite"];
  const sidebarPositions = sidebarIds.map(id => html.indexOf('id="' + id + '"'));
  assert.ok(sidebarPositions.every(pos => pos > 0));
  for (let i = 1; i < sidebarPositions.length; i++) {
    assert.ok(sidebarPositions[i] > sidebarPositions[i - 1], sidebarIds[i] + " must follow " + sidebarIds[i - 1]);
  }
  // Power Cap lives inside Step 2 (cfgPlatform), between cfgPlatform and cfgRack
  const capPos = html.indexOf('id="gpuPowerCapW"');
  assert.ok(capPos > sidebarPositions[1] && capPos < sidebarPositions[2], "gpuPowerCapW should be inside Step 2 (cfgPlatform)");

  // Tab bar pipeline order: overview -> work -> rack -> cool -> limits -> verify
  const tabs = [...html.matchAll(/data-tab="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(tabs, ["overview", "work", "rack", "cool", "limits", "verify"]);

  // Overview verdict status precedes 3D isometric view and power composition
  assert.ok(html.indexOf('id="status"') < html.indexOf('id="isoView"'));
  assert.ok(html.indexOf('id="isoView"') < html.indexOf('id="powerComposition"'));

  // Unified 3D/2D rack viewer toggle exists on #rack
  assert.ok(html.includes('id="rackVisualCard"'));
  assert.ok(html.includes('data-rack-view="iso"') && html.includes('data-rack-view="elev"'));
});

test("conditional field hiding, site progress, live tab badges, fit dots, constraint filter, and 3D/2D toggle work cleanly", () => {
  const {elements, profileButtons, tabBadges, fitDots, filterBtns, rackViewBtns, docListeners, api} = bootDomHarness();

  // Default gb300 (OEM liquid, DeepSeek-V4.1-Flash prefill):
  // - sparseTopK & expertSkew visible, mixPrefill hidden
  // - rkShelfGroup hidden, rkOemNotice visible
  // - coolLiquidGroup visible, coolAirNotice hidden, cduRowKW visible, cduRackKW hidden
  assert.equal(elements.get("lbl-sparseTopK").hidden, false);
  assert.equal(elements.get("lbl-expertSkew").hidden, false);
  assert.equal(elements.get("lbl-mixPrefill").hidden, true);
  assert.equal(elements.get("rkShelfGroup").hidden, true);
  assert.equal(elements.get("rkOemNotice").hidden, false);
  assert.equal(elements.get("coolLiquidGroup").hidden, false);
  assert.equal(elements.get("coolAirNotice").hidden, true);
  assert.equal(elements.get("lbl-cduRowKW").hidden, false);
  assert.equal(elements.get("lbl-cduRackKW").hidden, true);
  assert.equal(elements.get("siteProgress").textContent, "0/5");

  // Fit dots show ok on gb300/nvl/mi355x and fail on 80GB eight/liquid for DeepSeek-V4.1-Flash
  const fitMap = Object.fromEntries(fitDots.map(d => [d.dataset.fit, d.dataset.fitState]));
  assert.equal(fitMap.gb300, "ok");
  assert.equal(fitMap.eight, "fail");

  // Switch to air-cooled DGX H100 + dense Llama 3.1 70B + mix phase + 2 site inputs
  assert.equal(api.apply({profile: "eight", model: "llama", phase: "mix", singleFeed: 60, sharedFeed: 40}), true);
  assert.equal(elements.get("lbl-sparseTopK").hidden, true);
  assert.equal(elements.get("lbl-expertSkew").hidden, true);
  assert.equal(elements.get("lbl-mixPrefill").hidden, false);
  assert.equal(elements.get("coolLiquidGroup").hidden, true);
  assert.equal(elements.get("coolAirNotice").hidden, false);
  assert.equal(elements.get("siteProgress").textContent, "2/5");

  // Switch to liquid via profile button -> cfgCustomHw automatically opens and rkShelfGroup becomes visible
  const liquidBtn = profileButtons.find(b => b.dataset.profile === "liquid");
  liquidBtn.listeners.click[0]();
  assert.equal(elements.get("cfgCustomHw").hidden, false);
  assert.equal(elements.get("cfgCustomHw").open, true);
  assert.equal(elements.get("rkShelfGroup").hidden, false);
  assert.equal(elements.get("rkOemNotice").hidden, true);

  // Trigger a rack shelf failure and confirm tab badge lights up on rack & overview
  assert.equal(api.apply({profile: "liquid", model: "llama", nodes: 9, rkShelves: 3, rkShelfKW: 33}), true);
  const rackBadge = tabBadges.find(b => b.dataset.tabBadge === "rack");
  assert.equal(rackBadge.hidden, false);
  assert.equal(rackBadge.dataset.level, "fail");

  // Constraint filter toggles to "issues" and renders only failing/watch rows
  const issuesBtn = filterBtns.find(b => b.dataset.checkFilter === "issues");
  for (const fn of docListeners.click) fn({target: issuesBtn});
  assert.equal(issuesBtn.getAttribute("aria-pressed"), "true");
  assert.match(elements.get("constraint").innerHTML, /셸프/);
  assert.doesNotMatch(elements.get("constraint").innerHTML, /기본 문맥 한도/);

  // 3D/2D rack view toggle swaps rackIsoWrap and rackElevWrap visibility
  assert.equal(elements.get("rackIsoWrap").hidden, false);
  assert.equal(elements.get("rackElevWrap").hidden, true);
  const elevBtn = rackViewBtns.find(b => b.dataset.rackView === "elev");
  for (const fn of docListeners.click) fn({target: elevBtn});
  assert.equal(elements.get("rackIsoWrap").hidden, true);
  assert.equal(elements.get("rackElevWrap").hidden, false);
  assert.match(elements.get("rackElevWrap").innerHTML, /re-svg/);
});

test("a known site overload appears on overview and rack badges and in the issue filter", () => {
  const {elements, tabBadges, filterBtns, docListeners, api} = bootDomHarness();
  assert.ok(api.apply({profile: "gb300", singleFeed: 1}));
  for (const tab of ["overview", "rack"]) {
    const badge = tabBadges.find(b => b.dataset.tabBadge === tab);
    assert.equal(badge.hidden, false, tab);
    assert.equal(badge.dataset.level, "fail");
    assert.equal(badge.textContent, "1");
  }
  const issues = filterBtns.find(b => b.dataset.checkFilter === "issues");
  for (const fn of docListeners.click) fn({target: issues});
  assert.match(elements.get("constraint").innerHTML, /단일 피드 장애 후 공급/);
  assert.doesNotMatch(elements.get("constraint").innerHTML, /반입 경로 유효 높이/);
  assert.ok(api.apply({profile: "gb300"}));
  assert.equal(tabBadges.find(b=>b.dataset.tabBadge==="overview").hidden,true);
});
