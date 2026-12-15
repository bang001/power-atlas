(() => {
  "use strict";

  // These are the input bounds and display intervals for the scenario form.
  // All engineering limits and verdicts come from the injected scenario evaluator.
  const range = (label, unit, min, max, interval, checkKey) =>
    ({label, unit, min, max, interval, checkKey});
  const controls = {
    acLimit: range("랙 가용 AC", "kW", 0.01, 5000, 10, "feed"),
    gpuPowerCapW: range("GPU 전력 상한", "W", 50, 3000, 100),
    massLimit: range("랙 운전 중량 한도", "kg", 1, 100000, 200, "mass"),
    spaceLimit: range("랙 장착 공간", "OU", 1, 150, 4, "space"),
    rkShelves: range("전원 셸프 수", "대/랙", 1, 12, 1),
    rkShelfKW: {label:"셸프 1대 정격 DC 출력", unit:"kW", choices:PARack.shelfRatings},
    rkOversub: {label: "외부망 다운링크/업링크", unit: ":1", choices: [1, 2, 4]},
    airBudget: range("랙 공랭 예산", "kWth/랙", 0, 1000, 5, "cool-airrack"),
    plantAir: range("행 공랭 예산", "kWth/행", 0, 50000, 30, "cool-airrow"),
    branchFlow: range("랙 2차 분기 유량", "L/min", 0, 5000, 25),
    primaryFlow: range("행 1차 유량", "L/min", 0, 500000, 100),
    secondarySupply: range("2차 공급 온도", "°C", 1, 65, 1),
    coolUnits: range("CDU 설치 대수", "대/급수 구역", 1, 128, 1),
    cduRackKW: range("CDU 1대 기준 열용량", "kWth/대", 0, 2000, 20),
    cduRowKW: range("CDU 1대 기준 열용량", "kWth/대", 0, 10000, 100)
  };

  function modes(s) {
    const cabinet = s.profile === "nvl" || s.profile === "gb300";
    const openRack = s.profile === "liquid" || s.profile === "mi355x";
    const keys = ["acLimit", "gpuPowerCapW"];
    if (s.profile !== "eight") {
      keys.push("branchFlow", "primaryFlow", "secondarySupply", "coolUnits",
        s.cduPlace === "rack" ? "cduRackKW" : "cduRowKW");
    }
    keys.push("airBudget", "plantAir", "massLimit");
    if (!cabinet) keys.push("spaceLimit");
    if (openRack) keys.push("rkShelves","rkShelfKW");
    keys.push("rkOversub");
    return keys.map(key => ({
      key, label: controls[key].label,
      unit: key === "spaceLimit" && s.profile === "eight" ? "U" : controls[key].unit
    }));
  }

  function integers(start, length) {
    return Array.from({length}, (_, i) => start + i);
  }

  function xAxis(s, xStart = null) {
    const cabinet = s.profile === "nvl" || s.profile === "gb300";
    const key = cabinet ? "racks" : "nodes";
    const current = s[key];
    const max = cabinet ? 128 : 40;
    const defaultFirst = Math.max(1, Math.min(current - 6, max - 12));
    const first = Number.isInteger(xStart) ? Math.max(1, Math.min(xStart, max - 12)) : defaultFirst;
    return {
      key, current, min: 1, max, values: integers(first, 13),
      label: cabinet ? "시스템 랙 수" : s.profile === "eight" ? "랙당 DGX 서버 수" : s.profile === "mi355x" ? "랙당 MI355X 노드 수" : "랙당 컴퓨트 트레이 수",
      unit: cabinet ? "랙" : s.profile === "eight" ? "대/랙" : s.profile === "mi355x" ? "노드/랙" : "개/랙"
    };
  }

  function yValues(key, current, q) {
    const {choices, min, max, interval, checkKey} = controls[key];
    if (choices) return [...choices];
    if (key === "rkShelves") return integers(min, max - min + 1);
    if (key === "gpuPowerCapW") {
      const rated = q.w.hw.ratedCap || 700;
      const idleFloor = Math.max(min, Math.ceil((q.w.hw.idle + 50) / 50) * 50);
      // Each sampled cap must be selectable by the form's 10 W step.
      const step = rated <= 450 ? 20 : rated <= 850 ? 50 : 100;
      const low = Math.max(idleFloor, Math.ceil((rated * 0.42) / step) * step);
      const values = new Set([Math.max(min, Math.min(max, current))]);
      for (let v = low; v <= rated + 1e-6; v += step) values.add(Math.max(min, Math.min(max, v)));
      values.add(Math.max(min, Math.min(max, rated)));
      const sorted = [...values].sort((a, b) => a - b);
      if (sorted.length <= 10) return sorted;
      const stride = Math.ceil(sorted.length / 9);
      return sorted.filter((v, i) => v === current || v === rated || i % stride === 0);
    }
    // Counts and temperatures need neighboring settings even at the top of the form.
    let stride = interval;
    if (key !== "coolUnits" && key !== "secondarySupply") {
      while (current / stride > 12) stride *= 2;
    }
    const start = Math.max(Math.floor(min / stride),
      Math.min(Math.round(current / stride) - 3, Math.ceil(max / stride) - 6));
    const values = new Set([current]);
    for (let i = 0; i < 7; i++) values.add(Math.max(min, Math.min(max, (start + i) * stride)));
    // Show a clean upper-bound equality case for a budget the user can enter directly.
    const threshold = checkKey && q.equipment.find(check => check.key === checkKey)?.need;
    if (Number.isFinite(threshold) && threshold >= min && threshold <= max) {
      const snapped = key === "spaceLimit"
        ? Math.ceil(threshold * 2 - 1e-12) / 2
        : Math.ceil(threshold * 100 - 1e-12) / 100;
      values.add(Math.max(min, Math.min(max, snapped)));
    }
    return [...values].sort((a, b) => a - b);
  }

  const severity = {pass: 0, watch: 1, unknown: 2, fail: 3};
  const baseGroups = window.PATerms?.groups || {
    power: "전원", cooling: "냉각", mechanical: "기구", network: "네트워크", workload: "워크로드"
  };
  const groups = {
    power: baseGroups.power, cooling: baseGroups.cooling, mechanical: baseGroups.mechanical,
    network: baseGroups.network, workload: baseGroups.workload
  };
  const checkGroups = {
    feed: "power", dgxNode: "power", nvlDc: "power", gb300Dc: "power", customShelf: "power",
    feed1: "power", feedShared: "power",
    space: "mechanical", mass: "mechanical", dgxDensity: "mechanical",
    foot: "mechanical", clearHt: "mechanical",
    leafPorts: "network", fabricWidth: "network", net: "network",
    hbm: "workload", ctx: "workload", domain: "workload"
  };
  function groupFor(check) {
    if (check.key?.startsWith("cool-")) return "cooling";
    // The OEM cabinet has a separate slot check for an in-rack CDU without a numeric key.
    if (!check.key || check.key === "oem-cdu") return "mechanical";
    return checkGroups[check.key] || "site";
  }

  const supplyLimits = new Set(["feed", "customShelf", "nvlDc", "gb300Dc", "feed1", "feedShared"]);
  function supplyReserve(q) {
    let reserve = null, name = null;
    for (const check of q.checks) {
      if (!supplyLimits.has(check.key) || check.state === "unknown" || !Number.isFinite(check.limit)) continue;
      if (check.limit === 0) {
        if (check.need > 0) return {powerReserve: null, powerReserveCheck: check.name};
        continue; // An unused path has no meaningful utilization percentage.
      }
      const remaining = 100 * (1 - check.need / check.limit);
      if (reserve === null || remaining < reserve) {
        reserve = remaining;
        name = check.name;
      }
    }
    return {powerReserve: reserve, powerReserveCheck: name};
  }

  function peakUtilization(q) {
    let maxRatio = null, maxRatioCheck = null, maxRatioGroup = null;
    for (const check of q.checks) {
      const ratio = utilizationRatio(check);
      if (ratio === null) continue;
      if (maxRatio === null || ratio > maxRatio) {
        maxRatio = ratio;
        maxRatioCheck = check.name;
        maxRatioGroup = groupFor(check);
      }
    }
    return {maxRatio, maxRatioCheck, maxRatioGroup};
  }

  function summarize(q, x, y) {
    const issues = [];
    let state = "pass", group = null, siteUnknown = 0;
    for (const source of ["workload", "equipment", "site"]) {
      for (const check of q[source]) {
        if (check.state === "pass") continue;
        if (source === "site" && check.state === "unknown") {
          siteUnknown++;
          continue;
        }
        const category = source === "site" ? "site" : groupFor(check);
        issues.push({...check, key: check.key || "oem-cdu", need: check.need ?? null,
          limit: check.limit ?? null, source, group: category});
        if (severity[check.state] > severity[state]) {
          state = check.state;
          group = category;
        }
      }
    }
    const wkOk = q.workloadOk ?? q.w.ok;
    return {x, y, state, group, issues, siteUnknown, sysOp: wkOk ? q.sysOp : null, capRatio: q.w.capRatio ?? 1, ...supplyReserve(q), ...peakUtilization(q)};
  }

  // Search exactly the displayed combinations. Cooling admissibility can have holes.
  function bestSpot(map, {objective = "capacity", reservePct = 0} = {}) {
    if (!["capacity","power"].includes(objective) || !Number.isFinite(reservePct) || reservePct < 0 || reservePct > 100) {
      return {cell:null, eligible:0};
    }
    const candidates = map.cells.flat().filter(cell =>
      (cell.state === "pass" || cell.state === "watch") && Number.isFinite(cell.sysOp) &&
      Number.isFinite(cell.powerReserve) && cell.powerReserve + 1e-8 >= reservePct &&
      (objective !== "power" || cell.x === map.x.current) &&
      !cell.issues.some(issue => issue.key === "dgxDensity" && issue.state === "watch")
    );
    candidates.sort((a,b) => {
      if (objective === "capacity" && a.x !== b.x) return b.x - a.x;
      if (Math.abs(a.sysOp - b.sysOp) > 1e-8) return a.sysOp - b.sysOp;
      return Math.abs(a.y - map.y.current) - Math.abs(b.y - map.y.current) || a.y - b.y;
    });
    return {cell:candidates[0] ?? null, eligible:candidates.length};
  }

  function build(s, q, modeKey, evaluate, options = {}) {
    const x = xAxis(s, options.xStart);
    const available = modes(s);
    const mode = available.find(item => item.key === modeKey) || available[0];
    const current = s[mode.key];
    const y = {...mode, current, values: yValues(mode.key, current, q)};
    const needsWork = y.key === "gpuPowerCapW";
    const cells = y.values.map(yValue => {
      let rowWork = needsWork ? undefined : q.w;
      return x.values.map(xValue => {
        if (xValue === x.current && yValue === current) return summarize(q, xValue, yValue);
        const candidate = evaluate({...s, [x.key]: xValue, [y.key]: yValue}, rowWork);
        if (needsWork && !rowWork) rowWork = candidate.w;
        return summarize(candidate, xValue, yValue);
      });
    });
    return {x, y, cells, profile: s.profile};
  }

  function summaryStats(map) {
    const counts = {total: 0, pass: 0, watch: 0, unknown: 0, fail: 0, byGroup: {}};
    for (const row of map.cells) {
      for (const cell of row) {
        counts.total++;
        counts[cell.state]++;
        if (cell.state === "fail" && cell.group) {
          counts.byGroup[cell.group] = (counts.byGroup[cell.group] || 0) + 1;
        }
      }
    }
    return counts;
  }

  function utilizationRatio(check) {
    // Absolute Celsius readings and domain divisibility aren't capacity fractions.
    if (check.state === "unknown" || check.key === "domain" || check.unit === "°C" ||
        (check.key === "space" && check.unit === "캐비닛")) return null;
    if (!Number.isFinite(check.need) || !Number.isFinite(check.limit) ||
        check.need < 0 || check.limit <= 0) return null;
    const ratio = check.need / check.limit;
    return Number.isFinite(ratio) ? ratio : null;
  }

  function usage(q) {
    const factors = Object.fromEntries(Object.entries(groups).map(([key, name]) =>
      [key, {key, name, ratio: null, check: null}]));
    for (const check of q.checks) {
      const factor = factors[groupFor(check)];
      const ratio = utilizationRatio(check);
      if (!factor || ratio === null) continue;
      if (factor.ratio === null || ratio > factor.ratio ||
          (ratio === factor.ratio && severity[check.state] > severity[factor.check.state])) {
        factor.check = check;
        factor.ratio = ratio;
      }
    }
    return Object.values(factors);
  }

  window.PAPhaseModel = {modes, xAxis, build, bestSpot, usage, groupFor, utilizationRatio, summaryStats};
})();
