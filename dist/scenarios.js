(() => {
  "use strict";

  const version = 1;
  const shareVersion = 2;
  const storageKey = "power-atlas.baseline.v1";
  const presets = {
    gb300_v41: {
      label: "GB300 NVL72 · DeepSeek-V4.1-Flash (128K · FP4 연산/KV)",
      inputs: {profile: "gb300", model: "deepseek_v41_flash", phase: "prefill", contextTokens: 131072, batch: 8, shards: 8, weightBits: 4, computePrecision: "fp4", kvBits: 4, sparseTopK: 512, racks: 4}
    },
    gb300_v4pro: {
      label: "GB300 NVL72 · DeepSeek-V4-Pro 1.6T (FP4 · 8 GPU)",
      inputs: {profile: "gb300", model: "deepseek_v4_pro", phase: "decode", contextTokens: 32768, batch: 16, shards: 8, weightBits: 4, computePrecision: "fp4", kvBits: 8, sparseTopK: 1024, racks: 4}
    },
    mi355x_qwen35: {
      label: "AMD MI355X · Qwen3.5-397B (6노드 DLC · FP8)",
      inputs: {profile: "mi355x", model: "qwen35", phase: "decode", contextTokens: 65536, batch: 16, shards: 8, weightBits: 8, computePrecision: "fp8", kvBits: 8, nodes: 6, rkShelves: 4, racks: 4}
    },
    mi355x_v4pro_mn: {
      label: "AMD MI355X · DeepSeek-V4-Pro 1.6T (다중 노드 16 GPU)",
      inputs: {profile: "mi355x", model: "deepseek_v4_pro", phase: "decode", contextTokens: 32768, batch: 16, shards: 16, weightBits: 4, computePrecision: "fp4", kvBits: 8, sparseTopK: 1024, nodes: 6, rkShelves: 4, racks: 4}
    },
    gb300_capped: {
      label: "GB300 NVL72 · Power Cap 1,000W 설계 예산 반영",
      inputs: {profile: "gb300", model: "deepseek_v41_flash", phase: "prefill", contextTokens: 131072, batch: 8, shards: 8, computePrecision: "fp8", kvBits: 4, sparseTopK: 512, gpuPowerCapW: 1000, capInDesign: true, acLimit: 115, racks: 4}
    },
    custom_npu: {
      label: "사용자 정의 · 500W FP4 추론 NPU (16칩/트레이)",
      inputs: {profile: "liquid", model: "qwen35", phase: "decode", contextTokens: 65536, batch: 16, shards: 16, weightBits: 4, computePrecision: "fp4", kvBits: 8,
        custGpuTdp: 500, custGpuIdle: 60, custGpuMem: 128, custGpuBw: 3.2, custGpuTflops: 900, custGpuLinkBw: 300, custGpusPerTray: 16, custTrayOU: 4, custTrayKg: 145, custCapturePct: 95,
        gpuPowerCapW: 500, nodes: 6, rkShelves: 3, racks: 4}
    },
    v41flash: {
      label: "GB200 NVL72 · DeepSeek-V4.1-Flash (128K · FP4 KV)",
      inputs: {profile: "nvl", model: "deepseek_v41_flash", phase: "prefill", contextTokens: 131072, batch: 8, shards: 8, kvBits: 4, sparseTopK: 512, racks: 4}
    },
    v4pro: {
      label: "GB200 NVL72 · DeepSeek-V4-Pro 1.6T (4-bit · 12 GPU)",
      inputs: {profile: "nvl", model: "deepseek_v4_pro", phase: "decode", contextTokens: 32768, batch: 16, shards: 12, weightBits: 4, kvBits: 8, sparseTopK: 1024, racks: 4}
    },
    qwen35: {
      label: "DGX H100 · Qwen3.5-397B-A17B (4-bit · 64K)",
      inputs: {profile: "eight", model: "qwen35", phase: "decode", contextTokens: 65536, batch: 8, shards: 8, weightBits: 4, kvBits: 8, racks: 4}
    },
    gptoss: {
      label: "DGX H100 · gpt-oss-120b (4-bit · 2 GPU)",
      inputs: {profile: "eight", model: "gpt_oss_120b", phase: "decode", contextTokens: 32768, batch: 16, shards: 2, weightBits: 4, kvBits: 8, racks: 4}
    },
    nvl72: {
      label: "GB200 NVL72 · DeepSeek-V3.2 프리필 (기준선)",
      inputs: {profile: "nvl", model: "deepseek", phase: "prefill", sparseTopK: 2048, racks: 4}
    },
    shelf: {
      label: "9트레이 · 셸프 1대 정지 후 DC 부족",
      inputs: {profile: "liquid", model: "llama", nodes: 9, rkShelves: 3, rkShelfKW: 33, cduPlace: "row"}
    },
    rack: {
      label: "9트레이 · 랙 내부 CDU의 공간·중량",
      inputs: {profile: "liquid", model: "llama", nodes: 9, rkShelves: 4, cduPlace: "rack", coolUnits: 2}
    },
    outage: {
      label: "8트레이 · 랙 내부 CDU 1대 정지 후 차압",
      inputs: {profile: "liquid", model: "llama", nodes: 8, cduPlace: "rack", coolUnits: 2,
        coolFault: "unit", branchFlow: 140, pathDrop: 1.1}
    }
  };
  const profiles = {gb300: "GB300 NVL72", nvl: "GB200 NVL72", mi355x: "AMD MI355X", eight: "DGX H100", liquid: "사용자 정의 트레이"};
  const phases = {prefill: "프리필", decode: "디코드", mix: "혼합 운전", idle: "유휴"};
  const metrics = [
    {key: "rackOp", label: "컴퓨트 랙 1대 · 운전 AC", unit: "kW", operating: true},
    {key: "rackDesign", label: "컴퓨트 랙 1대 · 설계 AC", unit: "kW"},
    {key: "sysOp", label: "전체 랙 + 공유 장비 · 운전 AC", unit: "kW", operating: true},
    {key: "sysDesign", label: "전체 랙 + 공유 장비 · 설계 AC", unit: "kW"},
    {key: "mass", label: "컴퓨트 랙 1대 · 운전 총중량", unit: "kg"},
    {key: "space", label: "컴퓨트 랙 1대 · 장착 공간"}
  ];
  const comparisonMetrics = [...metrics,
    {checkKey: "customShelf", label: "셸프 잔존/가용 DC · Open Rack 1대", unit: "kW"}
  ];
  const number = new Intl.NumberFormat("ko-KR", {maximumFractionDigits: 2});

  function isValidSnapshot(snapshot) {
    return Boolean(
      snapshot && Object.hasOwn(profiles, snapshot?.inputs?.profile) &&
      typeof snapshot.summary?.ok === "boolean" && typeof snapshot.summary.spaceUnit === "string" &&
      metrics.every(metric => Number.isFinite(snapshot.summary[metric.key]) ||
        (metric.operating && !snapshot.summary.ok && snapshot.summary[metric.key] === null))
    );
  }

  function loadBaseline() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved?.version === version && isValidSnapshot(saved?.baseline)) return saved.baseline;
    } catch {}
    return null;
  }

  function toBase64Url(text) {
    const bytes = new TextEncoder().encode(text);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  }

  function fromBase64Url(token) {
    const padded = token.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - token.length % 4) % 4);
    const bin = atob(padded);
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  function encodeInputs(inputs, defaultsFor) {
    if (!inputs || !Object.hasOwn(profiles, inputs.profile)) return "";
    const base = typeof defaultsFor === "function" ? defaultsFor(inputs.profile) : null;
    const {model, sparseTopK} = {model: "deepseek_v41_flash", sparseTopK: 512, ...base, ...inputs};
    const payload = {v: shareVersion, profile: inputs.profile, model, sparseTopK};
    if (inputs.profile === "liquid" && Number.isFinite(inputs.custGpuTdp)) {
      payload.gpuPowerCapW = inputs.gpuPowerCapW ?? inputs.custGpuTdp;
    }
    for (const [key, val] of Object.entries(inputs)) {
      if (Object.hasOwn(payload, key)) continue;
      if (!base || base[key] !== val) payload[key] = val;
    }
    return toBase64Url(JSON.stringify(payload));
  }

  function decodeInputs(token) {
    if (!token || typeof token !== "string") return null;
    try {
      const data = JSON.parse(fromBase64Url(token));
      if (!data || !Object.hasOwn(profiles, data.profile)) return null;
      const {v, ...inputs} = data;
      // v1 links omitted fields equal to the defaults when the link was created.
      if (v === 1) return {model: "deepseek", sparseTopK: 2048, ...inputs};
      if (v === shareVersion && Object.hasOwn(inputs, "model") && Object.hasOwn(inputs, "sparseTopK")) {
        // Earlier v2 links omitted a selected 700 W cap even when the custom chip rating differed.
        if (inputs.profile === "liquid" && Number.isFinite(inputs.custGpuTdp) && !Object.hasOwn(inputs, "gpuPowerCapW")) {
          inputs.gpuPowerCapW = 700;
        }
        return inputs;
      }
      return null;
    } catch {
      return null;
    }
  }

  function readUrl(search = location.search) {
    try {
      const params = new URLSearchParams(search);
      return decodeInputs(params.get("s"));
    } catch {
      return null;
    }
  }

  function describe(inputs) {
    const work = {...(window.PAWork?.defaults || {}), ...inputs};
    const model = window.PAWork?.models?.[inputs.model]?.name || inputs.model;
    const prec = (window.PAWork?.precisionLabels?.[work.computePrecision] || "FP8");
    const rated = inputs.profile === "liquid"
      ? (Number(work.custGpuTdp) > 0 ? Number(work.custGpuTdp) : 700)
      : (window.PAWork?.hwProfiles?.[inputs.profile]?.cap || 700);
    const parts = [
      profiles[inputs.profile],
      model,
      phases[inputs.phase] || inputs.phase,
      "문맥 " + number.format(work.contextTokens) + " · 배치 " + work.batch + " · " + work.shards + "GPU · W" + work.weightBits + "/" + prec + "/KV" + work.kvBits,
      inputs.racks + "랙"
    ];
    if (Number.isFinite(work.gpuPowerCapW) && work.gpuPowerCapW > 0 && work.gpuPowerCapW < rated - 1e-6) {
      parts.push("Cap " + number.format(work.gpuPowerCapW) + "W" + (work.capInDesign ? "(설계반영)" : ""));
    }
    if (inputs.profile === "eight") {
      parts.push(inputs.nodes + "서버/랙");
    } else if (inputs.profile === "liquid" || inputs.profile === "mi355x") {
      const rack = {...(window.PARack?.defaults || {}), ...inputs};
      const cool = {...(window.PACool?.defaults || {}), ...inputs};
      const faultTag = rack.rkShelfFault === "normal" ? "정상 N대" : "N−1";
      parts.push(inputs.nodes + (inputs.profile === "mi355x" ? "노드/랙" : "트레이/랙"),
        "셸프 " + rack.rkShelves + "대 × " + rack.rkShelfKW + " kW DC (" + faultTag + ")",
        "셸프당 " + rack.rkShelfOU + " OU, " + rack.rkShelfKg + " kg",
        cool.cduPlace === "rack" ? "랙 내부 CDU (" + cool.cduRackOU + " OU, " + cool.cduRackKg + " kg)" : "행 공유 CDU");
      if (cool.coolFault === "unit") parts.push("CDU 1대 정지");
      if (inputs.profile === "liquid" && (work.custGpuTdp || work.custGpuMem || work.custGpusPerTray || rack.custTrayOU)) {
        parts.push("커스텀 " + (work.custGpusPerTray || 8) + "칩 · " + (work.custGpuTdp || 700) + "W · " + (work.custGpuMem || 80) + "GB");
      }
    } else if (inputs.profile === "nvl" || inputs.profile === "gb300") {
      if (inputs.coolFault === "unit") parts.push("CDU 1대 정지");
    }
    return parts.join(" · ");
  }

  function csvCell(value) {
    if (Number.isFinite(value)) return String(value);
    let text = value === null || value === undefined ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
    if (/[",\r\n]/.test(text)) return '"' + text.replaceAll('"', '""') + '"';
    return text;
  }

  function buildCsv(snapshot) {
    const rows = [];
    const push = (...cols) => rows.push(cols.map(csvCell).join(","));
    const states = window.PATerms?.states || {pass: "조건 충족", watch: "검토 필요", unknown: "확인 대기", fail: "초과"};
    push("구분", "항목", "값", "단위", "비고");
    push("메타", "스키마 버전", "power-atlas.scenario v" + version, "", describe(snapshot.inputs));
    if (Number.isFinite(snapshot.summary.gpuBoardOp)) {
      push("요약", "GPU 보드 1개 · 운전 추정", snapshot.summary.gpuBoardOp, "W", snapshot.summary.ok ? "" : "배치 불가 · 가상값");
    }
    if (Number.isFinite(snapshot.summary.gpuBoardDesign)) {
      push("요약", "GPU 보드 1개 · 설계 상한", snapshot.summary.gpuBoardDesign, "W", "");
    }
    for (const metric of metrics) {
      const m = measurement(metric, snapshot);
      push("요약", metric.label, m.value ?? m.text, m.unit || "", "");
    }
    if (Number.isFinite(snapshot.summary.liquidRowDesign)) {
      push("요약", "행 전체 설계 액체 열부하", snapshot.summary.liquidRowDesign, "kWth", "");
    }
    if (Number.isFinite(snapshot.summary.airRowDesign)) {
      push("요약", "행 전체 설계 공기 열부하", snapshot.summary.airRowDesign, "kWth", "");
    }
    if (Array.isArray(snapshot.summary.bom)) {
      for (const [name, qty, note] of snapshot.summary.bom) {
        push("랙 BOM", name, qty, "대", note);
      }
    }
    if (Array.isArray(snapshot.summary.checks)) {
      for (const check of snapshot.summary.checks) {
        const need = Number.isFinite(check.need) ? check.need : "";
        const lim = Number.isFinite(check.limit) ? check.limit : "";
        push("제약 판정", check.name + " (" + (check.scope || "") + ")", need + " / " + lim,
          check.unit || "", (states[check.state] || check.state) + (check.detail ? " · " + check.detail : ""));
      }
    }
    for (const [key, val] of Object.entries(snapshot.inputs)) {
      push("입력", key, val === null ? "" : val, "", "");
    }
    return "\uFEFF" + rows.join("\r\n") + "\r\n";
  }

  function measurement(metric, snapshot) {
    const {summary} = snapshot;
    const unit = metric.unit || summary.spaceUnit;
    if (metric.operating && !summary.ok) return {text: "배치 불가"};
    let value = summary[metric.key];
    if (metric.checkKey) {
      const checks = Array.isArray(summary.checks) ? summary.checks : [];
      value = checks.find(check => check?.key === metric.checkKey)?.limit;
    }
    return Number.isFinite(value) ? {value, unit, text: number.format(value) + " " + unit} : {text: "—"};
  }

  function difference(before, after) {
    if (before.value === undefined || after.value === undefined) return "—";
    if (before.unit !== after.unit) return "단위 다름";
    const delta = after.value - before.value;
    const sign = Math.abs(delta) < 0.005 ? "" : delta > 0 ? "+" : "−";
    return sign + number.format(Math.abs(delta)) + " " + after.unit;
  }

  function mount({root, read, apply, defaultsFor}) {
    root.innerHTML = `
      <div class="scenario-toolbar">
        <div class="scenario-picker">
          <label for="sc-preset">설계 예제</label>
          <div class="scenario-field">
            <select id="sc-preset"></select>
            <span class="scenario-value" aria-hidden="true"></span>
          </div>
          <button type="button" class="action" id="sc-apply">예제 적용</button>
        </div>
        <div class="scenario-actions">
          <button type="button" class="action" id="sc-save">기준 저장</button>
          <button type="button" class="action" id="sc-share">공유 링크</button>
          <details class="sc-io-menu">
            <summary class="action">파일 입출력 ▾</summary>
            <div class="sc-io-panel">
              <button type="button" class="action" id="sc-export">JSON 내보내기</button>
              <button type="button" class="action" id="sc-import">JSON 가져오기</button>
              <button type="button" class="action" id="sc-csv">CSV 내보내기</button>
            </div>
          </details>
          <input type="file" id="sc-file" accept=".json,application/json" hidden>
        </div>
      </div>
      <p class="scenario-message" role="status"></p>
      <details class="scenario-comparison" hidden>
        <summary>저장한 기준안과 비교</summary>
        <dl class="scenario-context">
          <dt>기준안</dt><dd data-baseline></dd>
          <dt>현재안</dt><dd data-current></dd>
        </dl>
        <div class="tablebox"><table aria-label="기준안과 현재안의 계산 결과">
          <thead><tr><th scope="col">계산 경계</th><th scope="col">기준안</th><th scope="col">현재안</th><th scope="col">차이 (현재 − 기준)</th></tr></thead>
          <tbody></tbody>
        </table></div>
        <div class="scenario-baseline-actions">
          <button type="button" class="action" id="sc-restore">기준안 입력 불러오기</button>
          <button type="button" class="action" id="sc-clear">기준안 삭제</button>
        </div>
      </details>`;
    const find = selector => root.querySelector(selector);
    const select = find("#sc-preset"), details = find(".scenario-comparison");
    const save = find("#sc-save"), share = find("#sc-share"), download = find("#sc-export");
    const importBtn = find("#sc-import"), fileInput = find("#sc-file"), csvBtn = find("#sc-csv");
    const ioMenu = find(".sc-io-menu");
    const closeIo = () => {
      ioMenu.open = false;
      ioMenu.querySelector("summary").focus({preventScroll: true});
    };
    const dismissOutside = event => {
      if (ioMenu.open && !ioMenu.contains(event.target)) ioMenu.open = false;
    };
    document.addEventListener("click", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    document.addEventListener("keydown", event => {
      if (ioMenu.open && event.key === "Escape") closeIo();
    });
    const message = find("[role=status]");
    const tbody = find("tbody");
    for (const [key, preset] of Object.entries(presets)) select.add(new Option(preset.label, key));
    const showSelection = () => {
      find(".scenario-value").textContent = select.selectedOptions[0].textContent;
    };
    select.addEventListener("change", showSelection);
    showSelection();
    const rows = comparisonMetrics.map(metric => {
      const row = tbody.insertRow();
      const heading = document.createElement("th");
      heading.scope = "row";
      heading.textContent = metric.label;
      row.appendChild(heading);
      return [row.insertCell(), row.insertCell(), row.insertCell()];
    });
    let baseline = loadBaseline();

    function refresh(current = read()) {
      save.disabled = share.disabled = download.disabled = csvBtn.disabled = !current;
      save.textContent = baseline ? "기준 교체" : "기준 저장";
      details.hidden = !baseline;
      if (!baseline) return;
      find("[data-baseline]").textContent = describe(baseline.inputs);
      find("[data-current]").textContent = current ? describe(current.inputs) : "입력 범위를 확인하세요.";
      comparisonMetrics.forEach((metric, index) => {
        const before = measurement(metric, baseline);
        const after = current ? measurement(metric, current) : {text: "—"};
        const [baseCell, currentCell, deltaCell] = rows[index];
        const isShelfProfile = p => p === "liquid" || p === "mi355x";
        if (metric.checkKey) baseCell.parentElement.hidden =
          !isShelfProfile(baseline.inputs.profile) && !isShelfProfile(current?.inputs.profile);
        baseCell.textContent = before.text;
        currentCell.textContent = after.text;
        deltaCell.textContent = difference(before, after);
      });
    }

    function triggerDownload(blob, filename) {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      root.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    find("#sc-apply").addEventListener("click", () => {
      const preset = presets[select.value];
      if (apply({...preset.inputs}) === false) {
        message.textContent = "예제의 입력 범위를 확인하세요.";
        return;
      }
      message.textContent = preset.label + " 예제를 적용했습니다.";
    });
    save.addEventListener("click", () => {
      const current = read();
      if (!current) return;
      baseline = JSON.parse(JSON.stringify(current));
      try {
        localStorage.setItem(storageKey, JSON.stringify({version, baseline}));
        message.textContent = "이 브라우저에 기준안을 저장했습니다.";
      } catch {
        message.textContent = "현재 탭에 기준안을 저장했습니다. 브라우저의 로컬 저장소를 사용할 수 없습니다.";
      }
      details.open = true;
      refresh(current);
    });
    find("#sc-restore").addEventListener("click", () => {
      if (!baseline) return;
      message.textContent = apply({...baseline.inputs}) === false
        ? "기준안의 입력 범위를 확인하세요." : "기준안의 입력을 불러왔습니다.";
    });
    find("#sc-clear").addEventListener("click", () => {
      try {
        localStorage.removeItem(storageKey);
      } catch {}
      baseline = null;
      details.open = false;
      refresh();
      save.focus();
      message.textContent = "기준안을 삭제했습니다.";
    });
    share.addEventListener("click", async () => {
      const current = read();
      if (!current) return;
      const token = encodeInputs(current.inputs, defaultsFor);
      const shareUrl = new URL(location.href);
      shareUrl.searchParams.set("s", token);
      try {
        history.replaceState(null, "", shareUrl.pathname + shareUrl.search + shareUrl.hash);
      } catch {}
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(shareUrl.toString());
          message.textContent = "입력과 버전을 포함한 공유 링크를 클립보드에 복사했습니다.";
          return;
        }
      } catch {}
      message.textContent = "주소창에 공유 링크를 반영했습니다. 주소창의 URL을 복사해 공유하세요.";
    });
    download.addEventListener("click", () => {
      closeIo();
      const current = read();
      if (!current) return;
      const exportedAt = new Date().toISOString();
      const boundaries = Object.fromEntries(metrics.map(m =>
        [m.key, {label: m.label, unit: m.unit || "summary.spaceUnit"}]));
      const payload = {schema: "power-atlas.scenario", version, exportedAt, boundaries, current, baseline};
      triggerDownload(
        new Blob([JSON.stringify(payload, null, 2)], {type: "application/json"}),
        "power-atlas-" + current.inputs.profile + "-" + exportedAt.slice(0, 10) + ".json"
      );
      message.textContent = "현재 입력과 계산 결과의 JSON 파일을 내보냈습니다.";
    });
    importBtn.addEventListener("click", () => {
      closeIo();
      fileInput.value = "";
      fileInput.click();
    });
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const targetInputs = parsed?.current?.inputs || parsed?.inputs;
        if (!targetInputs || !Object.hasOwn(profiles, targetInputs.profile)) {
          message.textContent = "올바른 Power Atlas 시나리오 JSON 형식이 아닙니다.";
          return;
        }
        if (apply({...targetInputs}) === false) {
          message.textContent = "가져온 JSON의 입력값이 허용 범위를 벗어나 적용하지 못했습니다.";
          return;
        }
        let restoredBaseline = false;
        if (isValidSnapshot(parsed?.baseline)) {
          baseline = parsed.baseline;
          try { localStorage.setItem(storageKey, JSON.stringify({version, baseline})); } catch {}
          details.open = true;
          restoredBaseline = true;
          refresh();
        }
        message.textContent = restoredBaseline
          ? "JSON 파일에서 현재안과 기준안을 함께 불러왔습니다."
          : "JSON 파일에서 시나리오 입력을 불러왔습니다.";
      } catch {
        message.textContent = "JSON 파일을 읽지 못했습니다. 파일 형식을 확인해 주세요.";
      }
    });
    csvBtn.addEventListener("click", () => {
      closeIo();
      const current = read();
      if (!current) return;
      const exportedAt = new Date().toISOString();
      triggerDownload(
        new Blob([buildCsv(current)], {type: "text/csv;charset=utf-8"}),
        "power-atlas-" + current.inputs.profile + "-" + exportedAt.slice(0, 10) + ".csv"
      );
      message.textContent = "요약·BOM·제약 판정을 CSV 파일로 내보냈습니다.";
    });
    window.addEventListener("powerplan:result", () => refresh());
    window.addEventListener("powerplan:invalid", () => refresh(null));
    refresh();
    return {refresh, notify: text => { message.textContent = text; }};
  }

  window.PowerAtlasScenarios = {mount, describe, encodeInputs, decodeInputs, readUrl, buildCsv};
})();
