(() => {
  "use strict";

  const groupNames = window.PATerms?.groups || {
    power: "전원", cooling: "냉각", mechanical: "기구", network: "네트워크", workload: "워크로드", site: "현장"
  };
  const groupShort = {power: "전", cooling: "냉", mechanical: "기", network: "망", workload: "워", site: "현"};
  const stateNames = window.PATerms?.states || {pass: "조건 충족", watch: "검토 필요", unknown: "확인 대기", fail: "초과"};
  const exact = new Intl.NumberFormat("ko-KR", {maximumSignificantDigits: 18});
  const tickNumber = new Intl.NumberFormat("ko-KR", {maximumSignificantDigits: 5, useGrouping: false});
  const rounded = new Intl.NumberFormat("ko-KR", {maximumFractionDigits: 2});
  const compact = new Intl.NumberFormat("ko-KR", {maximumFractionDigits: 0});
  const signed = new Intl.NumberFormat("ko-KR", {maximumFractionDigits: 1, signDisplay: "exceptZero"});
  const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
  const withUnit = (text, unit) => text + (unit ? (unit === ":1" ? "" : " ") + unit : "");
  const amount = (n, unit, format) => Number.isFinite(n) ? withUnit(format.format(n), unit) : "확인 대기";
  const coordinate = (axis, n) => withUnit(exact.format(n), axis.unit);
  const axisTitle = axis => axis.label + (axis.unit ? " (" + axis.unit + ")" : "");
  const reserveValue = n => Number.isFinite(n) ? rounded.format(n) + "%" : "산정 불가";
  const isFeasible = cell => cell && (cell.state === "pass" || cell.state === "watch");

  function colorKey(cell) {
    return cell.state === "fail" && Object.hasOwn(groupNames, cell.group) ? cell.group : cell.state;
  }
  function counts(cell) {
    return cell.issues.reduce((n, issue) => {
      if (issue.state === "fail") n.fail++;
      if (issue.state === "unknown") n.unknown++;
      if (issue.state === "watch") n.watch++;
      return n;
    }, {fail: 0, unknown: 0, watch: 0});
  }
  function pointLabel(cell, model, n) {
    const label = [
      model.x.label + " " + coordinate(model.x, cell.x),
      model.y.label + " " + coordinate(model.y, cell.y),
      cell.state === "fail" ? (groupNames[cell.group] || "설계") + " 제약 초과" : stateNames[cell.state]
    ];
    if (Number.isFinite(cell.maxRatio)) label.push("최대 사용률 " + rounded.format(cell.maxRatio * 100) + "%");
    if (n.fail > 1) label.push("동시 초과 " + n.fail + "건");
    if (n.unknown) label.push("모델 확인 대기 " + n.unknown + "건");
    if (cell.siteUnknown) label.push("현장 확인 대기 " + cell.siteUnknown + "건");
    if (cell.x === model.x.current && cell.y === model.y.current) label.push("현재 입력");
    return label.join(" · ");
  }
  function issueMarkup(issue) {
    let values = "";
    if (Number.isFinite(issue.need) || Number.isFinite(issue.limit)) {
      const nearBoundary = Number.isFinite(issue.need) && Number.isFinite(issue.limit) &&
        issue.need !== issue.limit && rounded.format(issue.need) === rounded.format(issue.limit);
      const format = nearBoundary ? exact : rounded;
      values = '<span class="pm-values">필요 ' + escape(amount(issue.need, issue.unit, format)) +
        ' <span aria-hidden="true">/</span> 한도 ' + escape(amount(issue.limit, issue.unit, format)) + '</span>';
    }
    const detail = issue.detail ? '<span class="pm-issue-note">' + escape(issue.detail) + '</span>' : "";
    return '<li><div><b>' + escape(issue.name) + '</b><span class="pm-issue-state" data-state="' +
      escape(issue.state) + '">' + escape(stateNames[issue.state]) + '</span></div><small>' +
      escape(issue.scope || "") + '</small>' + values + detail + '</li>';
  }
  function renderIssues(cell) {
    const issues = cell.issues;
    if (!issues.length) return '<p class="pm-clear">입력값으로 계산한 제약을 모두 충족합니다.</p>';
    const list = entries => '<ul class="pm-issues">' + entries.map(issueMarkup).join("") + '</ul>';
    const order = {fail: 0, unknown: 1, watch: 2};
    const sorted = [...issues].sort((a, b) => order[a.state] - order[b.state]);
    return list(sorted.slice(0, 2)) + (sorted.length > 2 ?
      '<details class="pm-extra"><summary>다른 제약 ' + (sorted.length - 2) + '건 보기</summary>' +
      list(sorted.slice(2)) + '</details>' : "");
  }

  // Each stop is in the displayed metric's units. Cells and gradient keys share these stops.
  const colorScales = {
    util: [
      [0, [237, 246, 253]], [0.7, [156, 208, 239]], [0.9, [255, 224, 161]],
      [1, [247, 176, 65]], [1.1, [238, 150, 137]], [1.35, [191, 69, 65]], [1.5, [140, 42, 48]]
    ],
    reserve: [
      [-40, [140, 42, 48]], [-12, [229, 118, 108]], [0, [247, 176, 65]],
      [10, [190, 225, 245]], [30, [9, 106, 165]]
    ],
    power: [[0, [229, 243, 252]], [0.55, [117, 190, 233]], [1, [6, 84, 138]]],
    infeasible: [[0, [236, 239, 242]], [1, [191, 201, 210]]]
  };

  function cellColor(stops, value) {
    if (!Number.isFinite(value)) return {bg: "#c9d2dc", dark: false};
    const clamped = Math.max(stops[0][0], Math.min(value, stops.at(-1)[0]));
    const end = Math.max(1, stops.findIndex(([limit]) => limit >= clamped));
    const [lo, from] = stops[end - 1], [hi, to] = stops[end];
    const t = (clamped - lo) / (hi - lo);
    const rgb = from.map((channel, i) => Math.round(channel + (to[i] - channel) * t));
    const [r, g, b] = rgb.map(channel => {
      const s = channel / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return {bg: "rgb(" + rgb.join(",") + ")", dark: 1.05 / (luminance + 0.05) > (luminance + 0.05) / 0.05};
  }

  function scalePercent(value, stops) {
    const min = stops[0][0], max = stops.at(-1)[0];
    return 100 * (value - min) / (max - min) + "%";
  }

  function scaleGradient(stops) {
    const colors = stops.map(([value, rgb]) => "rgb(" + rgb.join(",") + ") " + scalePercent(value, stops));
    return "linear-gradient(90deg, " + colors.join(", ") + ")";
  }

  function compactCellText(cell, viewMode) {
    if (viewMode === "util") {
      if (!Number.isFinite(cell.maxRatio)) return "—";
      const pct = cell.maxRatio * 100;
      return pct >= 999 ? "≥999%" : compact.format(pct) + "%";
    }
    if (viewMode === "reserve") {
      if (!Number.isFinite(cell.powerReserve)) return "—";
      const v = Math.round(cell.powerReserve);
      return cell.powerReserve <= -99 ? "≤−99%" : (v < 0 ? "−" + Math.abs(v) : v) + "%";
    }
    if (viewMode === "power") {
      if (!Number.isFinite(cell.sysOp)) return "—";
      return cell.sysOp >= 1000 ? (cell.sysOp / 1000).toFixed(1) + "M" : compact.format(cell.sysOp);
    }
    if (cell.state === "fail") return groupShort[cell.group] || "!";
    if (cell.state === "unknown") return "?";
    if (Number.isFinite(cell.maxRatio)) return compact.format(cell.maxRatio * 100);
    return "";
  }

  function mount(root, {onApply, onPreview} = {}) {
    root.classList.add("pm-root");
    root.innerHTML = `
      <div class="pm-head">
        <div><h2>설계 가능 영역 지도</h2>
          <p>나머지 입력을 고정하고 규모와 설비 조건을 바꿔, 모델이 계산한 제약과 여유 분포를 비교합니다.</p></div>
        <div class="pm-head-controls">
          <label class="pm-choose">세로축 설계 변수<select></select></label>
          <div class="pm-view-wrap">
            <span class="pm-control-label">표시 모드</span>
            <div class="pm-view-modes" role="group" aria-label="지도 시각화 모드">
              <button type="button" data-pm-view="status" aria-pressed="true">제약 판정</button>
              <button type="button" data-pm-view="util" aria-pressed="false">최대 사용률</button>
              <button type="button" data-pm-view="reserve" aria-pressed="false">전원 여유율</button>
              <button type="button" data-pm-view="power" aria-pressed="false">운전 전력</button>
            </div>
          </div>
          <label class="pm-toggle"><input type="checkbox" class="pm-show-values" checked><span>셀 수치</span></label>
        </div>
      </div>
      <div class="pm-body">
        <div class="pm-plot">
          <div class="pm-summary-bar" aria-label="지도 조합 분포 요약"></div>
          <div class="pm-plot-head"><strong class="pm-y"></strong><div class="pm-marker-key">
            <span><i class="pm-key-current"></i>현재 입력</span><span><i class="pm-key-selected"></i>선택</span>
            <span><i class="pm-key-frontier"></i>가능 경계</span>
            <span><i class="pm-key-best" aria-hidden="true">★</i>추천</span></div></div>
          <div class="pm-scroll"><div class="pm-matrix" role="grid"></div></div>
          <div class="pm-hover-readout" aria-live="off"></div>
          <div class="pm-x-bar">
            <div class="pm-x-nav" role="group" aria-label="가로축 규모 범위 이동">
              <button type="button" class="pm-pan-btn" data-pm-shift="-6" title="더 작은 규모 보기">← 이전</button>
              <button type="button" class="pm-pan-btn" data-pm-shift="0" title="현재 입력 중심으로 복귀">현재 중심</button>
              <button type="button" class="pm-pan-btn" data-pm-shift="6" title="더 큰 규모 보기">다음 →</button>
            </div>
            <div class="pm-x-line"><strong class="pm-x"></strong><span class="pm-pan" hidden></span></div>
          </div>
          <div class="pm-axes">
            <label class="pm-axis-control"><span class="pm-field-line"><span class="pm-x-name"></span><b aria-hidden="true"></b></span>
              <input type="range" class="pm-x-slider" min="0" step="1"></label>
            <label class="pm-axis-control"><span class="pm-field-line"><span class="pm-y-name"></span><b aria-hidden="true"></b></span>
              <input type="range" class="pm-y-slider" min="0" step="1"></label>
          </div>
          <p class="pm-guide">셀에 마우스를 올리면 상세 미리보기가 뜨고, 클릭하거나 슬라이더·방향키로 조합을 선택합니다. 진한 테두리는 가능·초과 경계선입니다.</p>
          <div class="pm-legend" aria-label="셀 색과 기호 범례"></div>
        </div>
        <section class="pm-inspector" aria-label="선택한 조합">
          <div class="pm-inspector-head">
            <h3>선택한 조합</h3>
            <button type="button" class="pm-jump-current" hidden>현재로 복귀</button>
          </div>
          <div class="pm-detail"></div>
          <button class="pm-apply" type="button" disabled>선택값 적용</button>
        </section>
        <section class="pm-recommend" aria-label="추천 조합 찾기">
          <div class="pm-policy">
            <h3>추천 조합 찾기</h3>
            <div class="pm-policy-controls">
              <label class="pm-choose">탐색 목표<select class="pm-objective">
                <option value="capacity">최대 설치 규모</option>
                <option value="power">현재 규모 · 최소 시스템 운전 전력</option>
              </select></label>
              <label class="pm-axis-control"><span class="pm-field-line"><span>최소 전원 여유율</span><b class="pm-reserve-value" aria-hidden="true">0%</b></span>
                <input type="range" class="pm-reserve" min="0" max="30" step="1" value="0" aria-valuetext="0%"></label>
            </div>
            <details class="pm-method"><summary>추천 기준과 전력 경계</summary>
              <p>지도에 표시된 조합 중 제약을 초과하거나 모델 검사가 미확인인 조합, DGX 권장 밀도를 초과한 조합은 제외합니다. 냉각 검토 항목과 미입력 현장 조건은 추천 지점에서도 확인해야 합니다.</p>
              <p>여유율은 각 전원 경로에서 설계 부하를 공급 한도로 나눈 뒤 1에서 뺀 비율입니다. 랙 AC, 해당하는 잔존 셸프 DC, 입력한 단일 장애 피드와 공유 피드 중 가장 작은 여유율을 사용합니다.</p>
              <p>시스템 운전 전력은 모든 컴퓨트 랙과 공유 네트워크·CDU의 추정 AC 입력 합계이며 상위 냉동 설비는 제외합니다. 같은 규모에서는 운전 전력이 가장 낮은 조합을 고르고, 동률이면 현재 세로축 값에 가까운 조합을 고릅니다.</p>
            </details>
          </div>
          <div class="pm-match">
            <div class="pm-match-info" role="status" aria-atomic="true"></div>
            <div class="pm-match-actions">
              <button class="pm-preview" type="button">추천 지점 선택</button>
              <button class="pm-apply-best" type="button" hidden>추천 바로 적용</button>
            </div>
          </div>
        </section>
      </div>
      <p class="pm-empty" hidden>입력 범위를 확인하면 설계 가능 영역이 표시됩니다.</p>
      <span class="pm-sr pm-live" role="status"></span>`;
    const find = selector => root.querySelector(selector);
    const select = find(".pm-choose select");
    const grid = find(".pm-matrix");
    const apply = find(".pm-apply");
    const jumpCurrent = find(".pm-jump-current");
    const body = find(".pm-body");
    const empty = find(".pm-empty");
    const live = find(".pm-live");
    const hoverBar = find(".pm-hover-readout");
    const xSlider = find(".pm-x-slider"), ySlider = find(".pm-y-slider");
    const objective = find(".pm-objective"), reserve = find(".pm-reserve");
    const preview = find(".pm-preview"), applyBest = find(".pm-apply-best");
    const showValues = find(".pm-show-values");
    let scenario, result, evaluate, model, selected, modesSignature, scenarioSig = "";
    let bestButton = null, bestCell = null, appliedNotice = "";
    let viewMode = "status", xStart = null;
    let currentCellMetrics = null;
    let hoverRowEl = null, hoverColEl = null;

    function updatePanHint() {
      const scroller = grid.parentElement;
      const hint = find(".pm-pan");
      hint.hidden = !model || !scroller.clientWidth || scroller.scrollWidth <= scroller.clientWidth + 1;
      if (!hint.hidden) {
        const values = model.x.values;
        hint.textContent = "표시 구간 " + exact.format(values[0]) + "–" + exact.format(values[values.length - 1]) + " · 좌우 스크롤";
      }
    }
    if (window.ResizeObserver) new ResizeObserver(updatePanHint).observe(grid.parentElement);

    function clearHoverHighlight() {
      if (hoverRowEl) { hoverRowEl.classList.remove("pm-hover-tick"); hoverRowEl = null; }
      if (hoverColEl) { hoverColEl.classList.remove("pm-hover-tick"); hoverColEl = null; }
      hoverBar.textContent = "";
    }

    function showHover(button) {
      if (!button || !model) { clearHoverHighlight(); return; }
      const row = Number(button.dataset.row), col = Number(button.dataset.col);
      const cell = model.cells[row]?.[col];
      if (!cell) return;
      const yTick = button.parentElement?.firstElementChild;
      const xTick = grid.querySelector('.pm-xticks [data-col-tick="' + col + '"]');
      if (hoverRowEl && hoverRowEl !== yTick) hoverRowEl.classList.remove("pm-hover-tick");
      if (hoverColEl && hoverColEl !== xTick) hoverColEl.classList.remove("pm-hover-tick");
      if (yTick) { yTick.classList.add("pm-hover-tick"); hoverRowEl = yTick; }
      if (xTick) { xTick.classList.add("pm-hover-tick"); hoverColEl = xTick; }
      const status = cell.state === "fail" && groupNames[cell.group]
        ? groupNames[cell.group] + " 초과" : stateNames[cell.state];
      const pieces = [
        coordinate(model.x, cell.x) + " × " + coordinate(model.y, cell.y),
        status
      ];
      if (Number.isFinite(cell.maxRatio)) {
        pieces.push("최대 " + rounded.format(cell.maxRatio * 100) + "%" +
          (cell.maxRatioCheck ? " (" + cell.maxRatioCheck + ")" : ""));
      }
      if (Number.isFinite(cell.sysOp)) pieces.push("운전 " + rounded.format(cell.sysOp) + " kW");
      if (model.y.key === "gpuPowerCapW" && Number.isFinite(cell.capRatio) && cell.capRatio < 0.999) {
        pieces.push("속도 " + rounded.format(cell.capRatio * 100) + "%");
      }
      hoverBar.textContent = pieces.join(" · ");
    }

    function deltaBadge(delta, unit, invertGood = false) {
      if (!Number.isFinite(delta) || Math.abs(delta) < 0.05) return "";
      const cls = (invertGood ? delta < 0 : delta > 0) ? "pos" : "neg";
      return ' <em class="pm-delta ' + cls + '">(' + signed.format(delta) + unit + ')</em>';
    }

    function inspect(button, {focus = false, announce = false} = {}) {
      if (!button || !model) return;
      if (selected) {
        selected.setAttribute("aria-selected", "false");
        selected.tabIndex = -1;
      }
      selected = button;
      selected.setAttribute("aria-selected", "true");
      selected.tabIndex = 0;
      const row = Number(button.dataset.row), col = Number(button.dataset.col);
      const cell = model.cells[row][col];
      const active = cell.x === model.x.current && cell.y === model.y.current;
      const n = counts(cell);
      const status = cell.state === "fail" && groupNames[cell.group] ?
        groupNames[cell.group] + " 제약 초과" : stateNames[cell.state];
      const metric = (label, valueHtml) => '<div><dt>' + escape(label) + '</dt><dd>' + valueHtml + '</dd></div>';
      for (const [slider, index, axis] of [[xSlider, col, model.x], [ySlider, row, model.y]]) {
        const value = coordinate(axis, axis.values[index]);
        slider.value = index;
        slider.setAttribute("aria-valuetext", value);
        slider.parentElement.querySelector("b").textContent = value;
      }
      const base = currentCellMetrics;
      const opDelta = !active && base && Number.isFinite(cell.sysOp) && Number.isFinite(base.sysOp)
        ? deltaBadge(cell.sysOp - base.sysOp, " kW", true) : "";
      const resDelta = !active && base && Number.isFinite(cell.powerReserve) && Number.isFinite(base.powerReserve)
        ? deltaBadge(cell.powerReserve - base.powerReserve, "%p", false) : "";
      const reserveText = escape(reserveValue(cell.powerReserve)) + resDelta +
        (cell.powerReserveCheck ? ' <span class="pm-metric-sub">' + escape(cell.powerReserveCheck) + '</span>' : "");
      let utilHtml = "—";
      if (Number.isFinite(cell.maxRatio)) {
        const pct = cell.maxRatio * 100;
        const barPct = Math.min(100, pct / 1.5);
        const barCls = pct > 100 + 1e-6 ? "over" : pct >= 90 ? "warn" : "ok";
        utilHtml = escape(rounded.format(pct) + "%") +
          (cell.maxRatioCheck ? ' <span class="pm-metric-sub">' + escape(cell.maxRatioCheck) + '</span>' : "") +
          '<span class="pm-util-meter" aria-hidden="true"><i class="pm-util-fill ' + barCls + '" style="width:' + barPct.toFixed(1) + '%"></i><b style="left:' + (100 / 1.5).toFixed(1) + '%"></b></span>';
      }
      const showSpeed = model.y.key === "gpuPowerCapW" || (Number.isFinite(cell.capRatio) && cell.capRatio < 0.999);
      const speedRow = showSpeed && Number.isFinite(cell.capRatio)
        ? metric("전력캡 상대 속도", cell.capRatio < 0.999
          ? escape(rounded.format(cell.capRatio * 100) + "%") + ' <em class="pm-delta neg">(−' + escape(rounded.format((1 - cell.capRatio) * 100)) + '% 저하)</em>'
          : '100% <span class="pm-metric-sub">전력캡 감속 없음</span>')
        : "";
      const pending = cell.siteUnknown ? '<p class="pm-site-note">현장 확인 대기 <b>' + cell.siteUnknown +
        '건</b></p>' : '<p class="pm-site-note">현장 미확인 항목 0건</p>';
      find(".pm-detail").innerHTML = '<dl class="pm-coords">' +
        metric(model.x.label, escape(coordinate(model.x, cell.x))) +
        metric(model.y.label, escape(coordinate(model.y, cell.y))) +
        metric("시스템 운전 전력", escape(amount(cell.sysOp, "kW", rounded)) + opDelta) +
        speedRow +
        metric("전원 여유율", reserveText) +
        metric("최대 한도 사용률", utilHtml) +
        '</dl><p class="pm-verdict" data-state="' + escape(cell.state) + '"><i class="pm-swatch pm-' +
        escape(colorKey(cell)) + '"></i>' + escape(status) + (n.fail > 1 ? ' · ' + n.fail + '건' : "") +
        '</p>' + renderIssues(cell) + pending;
      apply.disabled = active || typeof onApply !== "function";
      apply.textContent = active ? "현재 입력과 동일" : "이 조합을 입력에 적용";
      jumpCurrent.hidden = active;
      if (announce) live.textContent = button.getAttribute("aria-label");
      if (focus) button.focus({preventScroll: true});
      const scroller = grid.parentElement;
      const tick = button.parentElement.firstElementChild;
      const rect = button.getBoundingClientRect(), frame = scroller.getBoundingClientRect();
      if (rect.right > frame.right) scroller.scrollLeft += rect.right - frame.right;
      else if (rect.left < frame.left + tick.offsetWidth) scroller.scrollLeft -= frame.left + tick.offsetWidth - rect.left;
      if (onPreview) {
        onPreview({
          x: cell.x, y: cell.y, yKey: model.y.key, yLabel: model.y.label, yUnit: model.y.unit,
          xValues: model.x.values
        });
      }
    }

    function at(row, col) {
      return grid.querySelector('[data-row="' + row + '"][data-col="' + col + '"]');
    }

    function selectScale(x) {
      if (!model || !selected) return;
      const col = model.x.values.indexOf(x);
      if (col !== -1 && col !== Number(selected.dataset.col)) inspect(at(selected.dataset.row, col));
    }

    function updateBest() {
      if (!model) return;
      if (bestButton) {
        bestButton.classList.remove("pm-best");
        bestButton.querySelector(".pm-star")?.remove();
        const old = model.cells[Number(bestButton.dataset.row)][Number(bestButton.dataset.col)];
        bestButton.title = pointLabel(old, model, counts(old));
        bestButton.setAttribute("aria-label", bestButton.title);
      }
      const reservePct = reserve.valueAsNumber;
      reserve.setAttribute("aria-valuetext", reservePct + "%");
      find(".pm-reserve-value").textContent = reservePct + "%";
      const {cell, eligible} = window.PAPhaseModel.bestSpot(model, {objective: objective.value, reservePct});
      const fixed = objective.value === "power";
      const hasCurrentX = model.x.values.includes(model.x.current);
      const scope = fixed
        ? "현재 " + model.x.label + " " + coordinate(model.x, model.x.current) + (hasCurrentX ? "" : " (표시 구간 밖)")
        : "표시 구간 (" + exact.format(model.x.values[0]) + "–" + exact.format(model.x.values.at(-1)) + " " + model.x.unit + ")";
      const total = model.y.values.length * (fixed ? (hasCurrentX ? 1 : 0) : model.x.values.length);
      const count = '<p class="pm-scope">' + escape(scope) + ' · ' + total + '개 중 후보 ' + eligible + '개</p>';
      preview.hidden = !cell;
      bestButton = null;
      bestCell = cell;
      const isAlreadyCurrent = cell && cell.x === model.x.current && cell.y === model.y.current;
      applyBest.hidden = !cell || isAlreadyCurrent || typeof onApply !== "function";
      const info = find(".pm-match-info");
      if (!cell) {
        info.innerHTML = count + '<strong>추천 조건을 충족하는 조합이 없습니다.</strong>' +
          '<p>전원 여유율과 지도에서 초과한 제약을 확인하세요.</p>';
        return;
      }
      bestButton = at(model.y.values.indexOf(cell.y), model.x.values.indexOf(cell.x));
      bestButton.classList.add("pm-best");
      bestButton.insertAdjacentHTML("beforeend", '<span class="pm-star" aria-hidden="true">★</span>');
      bestButton.title += " · 추천 지점";
      bestButton.setAttribute("aria-label", bestButton.title);
      const coords = coordinate(model.x, cell.x) + " · " + model.y.label + " " + coordinate(model.y, cell.y);
      const boundary = cell.powerReserveCheck ? ' (' + escape(cell.powerReserveCheck) + ')' : '';
      const notes = [];
      if (cell.siteUnknown) notes.push("현장 " + cell.siteUnknown + "건 확인 전 조건부 추천");
      if (cell.state === "watch") notes.push("검토 필요");
      if (model.y.key === "gpuPowerCapW" && Number.isFinite(cell.capRatio) && cell.capRatio < 0.999) {
        notes.push("전력캡 감속 · 정격 대비 속도 " + rounded.format(cell.capRatio * 100) + "% (−" + rounded.format((1 - cell.capRatio) * 100) + "%)");
      }
      info.innerHTML = count + '<strong>' + escape(coords) + '</strong>' +
        '<p>시스템 운전 ' + escape(amount(cell.sysOp, "kW", rounded)) +
        ' · 전원 여유 ' + escape(reserveValue(cell.powerReserve)) + boundary + '</p>' +
        (notes.length ? '<p class="pm-match-note">' + escape(notes.join(" · ")) + '</p>' : "");
    }

    function renderSummaryBar() {
      const stats = window.PAPhaseModel.summaryStats(model);
      const total = Math.max(1, stats.total);
      const seg = (n, cls, name) => n > 0
        ? '<i class="pm-sb-' + cls + '" style="width:' + (100 * n / total).toFixed(2) + '%" title="' + name + ' ' + n + '개"></i>'
        : "";
      const topBottlenecks = Object.entries(stats.byGroup)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([g, n]) => (groupNames[g] || g) + " " + n);
      const parts = [
        '<b>가능 ' + (stats.pass + stats.watch) + '</b>/' + stats.total + ' (' + Math.round(100 * (stats.pass + stats.watch) / total) + '%)'
      ];
      if (stats.watch) parts.push("검토 " + stats.watch);
      if (stats.unknown) parts.push("확인 대기 " + stats.unknown);
      if (stats.fail) parts.push("초과 " + stats.fail + (topBottlenecks.length ? " · " + topBottlenecks.join(", ") : ""));
      find(".pm-summary-bar").innerHTML =
        '<div class="pm-sb-track" aria-hidden="true">' +
        seg(stats.pass, "pass", stateNames.pass) +
        seg(stats.watch, "watch", stateNames.watch) +
        seg(stats.unknown, "unknown", stateNames.unknown) +
        seg(stats.fail, "fail", stateNames.fail) +
        '</div><div class="pm-sb-text">' + parts.join(" · ") + '</div>';
    }

    function renderLegend(keys, overlap, mixedUnknown, powerBounds) {
      const legend = [];
      const item = (key, title) => '<span><i class="pm-swatch pm-' + key + '"></i>' + title + '</span>';
      if (viewMode === "status") {
        for (const key of ["pass", "watch", "unknown", ...Object.keys(groupNames), "fail"]) {
          if (keys.has(key)) legend.push(item(key, groupNames[key] ? groupNames[key] + " 초과" : stateNames[key]));
        }
        if (overlap) legend.push(item("multi", "여러 제약 동시 초과"));
        if (mixedUnknown) legend.push(item("pending", "초과와 확인 대기 동시 발생"));
        find(".pm-legend").innerHTML = '<div class="pm-keys">' + legend.join("") +
          '</div><p>초과 색은 검사 순서상 첫 초과 분류입니다. 셀 수치는 가능 셀의 최대 사용률(%) 또는 초과 분류 이니셜(전·냉·기·망·워·현)입니다.</p>';
        return;
      }
      const scaleMeta = viewMode === "util"
        ? {cls: "pm-grad-util", low: "0%", mid: "100% 한도", limit: 1, high: "150%+", note: "셀마다 비율 산출 가능한 모든 물리 제약 중 가장 높은 사용률(%)을 색과 숫자로 표시합니다."}
        : viewMode === "reserve"
          ? {cls: "pm-grad-reserve", low: "−40% 이하", mid: "0% 한도", limit: 0, high: "+30%+", note: "랙 AC·셸프 DC·현장 피드 중 가장 여유가 작은 전원 경로의 설계 여유율(%)입니다."}
          : {cls: "pm-grad-power",
            low: Number.isFinite(powerBounds.min) ? rounded.format(powerBounds.min) + " kW" : "—",
            mid: "가능 영역 운전 AC",
            high: Number.isFinite(powerBounds.max) ? rounded.format(powerBounds.max) + " kW" : "—",
            note: "가능 조합의 시스템 운전 AC(kW) 분포입니다. 제약 초과 조합은 회색 빗금으로 구분합니다."};
      const scale = colorScales[viewMode];
      const limitPosition = Number.isFinite(scaleMeta.limit)
        ? ' class="pm-grad-limit" style="left:' + scalePercent(scaleMeta.limit, scale) + '"' : "";
      find(".pm-legend").innerHTML = '<div class="pm-grad-bar"><div class="pm-grad-strip ' + scaleMeta.cls +
        '" style="background:' + scaleGradient(scale) + '"></div>' +
        '<div class="pm-grad-labels"><span>' + escape(scaleMeta.low) + '</span><span' + limitPosition + '>' + escape(scaleMeta.mid) + '</span><span>' + escape(scaleMeta.high) + '</span></div></div>' +
        '<p>' + escape(scaleMeta.note) + '</p>';
    }

    function draw({preserveSelection = null} = {}) {
      model = window.PAPhaseModel.build(scenario, result, select.value, evaluate, {xStart});
      const available = Boolean(model && model.cells.length && model.x.values.length && model.y.values.length);
      body.hidden = !available;
      empty.hidden = available;
      selected = bestButton = bestCell = null;
      clearHoverHighlight();
      live.textContent = "";
      if (!available) return;
      const {x, y} = model;
      const curYIdx = y.values.indexOf(y.current);
      const curXIdx = x.values.indexOf(x.current);
      if (curYIdx >= 0 && curXIdx >= 0) currentCellMetrics = model.cells[curYIdx][curXIdx];

      xSlider.max = x.values.length - 1;
      ySlider.max = y.values.length - 1;
      find(".pm-x-name").textContent = "가로 · " + x.label;
      find(".pm-y-name").textContent = "세로 · " + y.label;
      find(".pm-y").textContent = "↑ " + axisTitle(y);
      find(".pm-x").textContent = axisTitle(x) + " →";
      const prevBtn = find('[data-pm-shift="-6"]'), centerBtn = find('[data-pm-shift="0"]'), nextBtn = find('[data-pm-shift="6"]');
      prevBtn.disabled = x.values[0] <= x.min;
      nextBtn.disabled = x.values.at(-1) >= x.max;
      centerBtn.disabled = xStart === null;

      grid.setAttribute("aria-label", "설계 조합 지도 · 가로축 " + axisTitle(x) + " · 세로축 " + axisTitle(y));
      grid.dataset.pmView = viewMode;
      grid.style.setProperty("--pm-columns", x.values.length);
      grid.style.setProperty("--pm-row-height", Math.min(40, Math.max(27, Math.round(270 / y.values.length))) + "px");

      const feasiblePowers = model.cells.flat().filter(c => isFeasible(c) && Number.isFinite(c.sysOp)).map(c => c.sysOp);
      const powerBounds = {
        min: feasiblePowers.length ? Math.min(...feasiblePowers) : NaN,
        max: feasiblePowers.length ? Math.max(...feasiblePowers) : NaN
      };
      const keys = new Set();
      let overlap = false, mixedUnknown = false;
      const showText = showValues.checked;
      const nRows = model.cells.length, nCols = x.values.length;

      const rows = model.cells.map((row, ri) => {
        const value = y.values[ri];
        const tick = tickNumber.format(value);
        const yTick = '<span role="rowheader" class="pm-ytick' + (value === y.current ? ' pm-tick-cur' : '') +
          '" title="' + escape(coordinate(y, value)) + '">' + escape(tick) + '</span>';
        const buttons = row.map((cell, ci) => {
          const n = counts(cell), key = colorKey(cell);
          const multiple = n.fail > 1, pending = cell.state === "fail" && n.unknown > 0;
          const current = cell.x === x.current && cell.y === y.current;
          keys.add(key);
          overlap ||= multiple;
          mixedUnknown ||= pending;
          // Frontier borders around feasible region (note: rows are reversed visually, so ri+1 is visually ABOVE).
          const feasible = isFeasible(cell);
          let frontierCls = "";
          if (feasible) {
            if (ci + 1 < nCols && !isFeasible(model.cells[ri][ci + 1])) frontierCls += " pm-fr-r";
            if (ci > 0 && !isFeasible(model.cells[ri][ci - 1])) frontierCls += " pm-fr-l";
            if (ri + 1 < nRows && !isFeasible(model.cells[ri + 1][ci])) frontierCls += " pm-fr-t";
            if (ri > 0 && !isFeasible(model.cells[ri - 1][ci])) frontierCls += " pm-fr-b";
          }
          let inlineStyle = "", toneCls = "";
          if (viewMode !== "status") {
            let metric = cell.maxRatio, scale = colorScales[viewMode];
            if (viewMode === "reserve") metric = cell.powerReserve;
            if (viewMode === "power") {
              if (!feasible) scale = colorScales.infeasible;
              metric = !Number.isFinite(cell.sysOp) ? NaN : powerBounds.max > powerBounds.min
                ? (cell.sysOp - powerBounds.min) / (powerBounds.max - powerBounds.min) : 0.4;
            }
            const swatch = cellColor(scale, metric);
            inlineStyle = ' style="--pm-fill:' + swatch.bg + '"';
            if (swatch.dark) toneCls = " pm-dark-cell";
            if (viewMode === "power" && !feasible) toneCls += " pm-infeasible-hatch";
          }
          const label = escape(pointLabel(cell, model, n));
          const valSpan = showText ? '<span class="pm-val" aria-hidden="true">' + escape(compactCellText(cell, viewMode)) + '</span>' : "";
          return '<button type="button" role="gridcell" tabindex="-1" aria-selected="false" data-row="' +
            ri + '" data-col="' + ci + '" class="pm-cell pm-' + escape(key) +
            (viewMode === "status" && multiple ? " pm-multi" : "") +
            (viewMode === "status" && pending ? " pm-pending" : "") +
            (current ? " pm-current" : "") + frontierCls + toneCls + '"' + inlineStyle +
            ' aria-label="' + label + '" title="' + label + '">' +
            (current ? '<i aria-hidden="true"></i>' : "") + valSpan + '</button>';
        });
        return '<div class="pm-row" role="row">' + yTick + buttons.join("") + '</div>';
      });
      const labels = x.values.map((value, ci) =>
        '<span role="columnheader" data-col-tick="' + ci + '"' +
        (value === x.current ? ' class="pm-tick-cur"' : '') + '>' + escape(exact.format(value)) + '</span>');
      grid.innerHTML = rows.reverse().join("") + '<div role="row" class="pm-row pm-xticks"><span aria-hidden="true"></span>' +
        labels.join("") + '</div>';

      renderSummaryBar();
      renderLegend(keys, overlap, mixedUnknown, powerBounds);
      updateBest();

      let targetCell = null;
      if (preserveSelection) {
        const ri = y.values.indexOf(preserveSelection.y);
        const ci = x.values.indexOf(preserveSelection.x);
        if (ri >= 0 && ci >= 0) targetCell = at(ri, ci);
        else if (ri >= 0) targetCell = at(ri, Math.min(nCols - 1, Math.max(0, preserveSelection.col || 0)));
      }
      if (!targetCell) {
        targetCell = grid.querySelector(".pm-current") || at(Math.max(0, y.values.indexOf(y.current)), Math.floor(nCols / 2)) || grid.querySelector(".pm-cell");
      }
      const notice = appliedNotice;
      appliedNotice = "";
      inspect(targetCell, {focus: Boolean(notice)});
      if (notice) live.textContent = notice;
      updatePanHint();
    }

    function currentSelectionCoords() {
      if (!model || !selected) return null;
      const ri = Number(selected.dataset.row), ci = Number(selected.dataset.col);
      return {x: model.cells[ri]?.[ci]?.x, y: model.cells[ri]?.[ci]?.y, col: ci};
    }

    select.addEventListener("change", () => draw());
    root.querySelectorAll("[data-pm-view]").forEach(btn => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.pmView;
        if (next === viewMode) return;
        viewMode = next;
        root.querySelectorAll("[data-pm-view]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.pmView === viewMode)));
        draw({preserveSelection: currentSelectionCoords()});
      });
    });
    showValues.addEventListener("change", () => draw({preserveSelection: currentSelectionCoords()}));
    root.querySelectorAll("[data-pm-shift]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (!model) return;
        const delta = Number(btn.dataset.pmShift);
        const prev = currentSelectionCoords();
        if (delta === 0) xStart = null;
        else xStart = Math.max(model.x.min, Math.min(model.x.values[0] + delta, model.x.max - 12));
        draw({preserveSelection: prev});
      });
    });
    for (const slider of [xSlider, ySlider]) {
      slider.addEventListener("input", () => inspect(at(ySlider.value, xSlider.value)));
    }
    objective.addEventListener("change", updateBest);
    reserve.addEventListener("input", updateBest);
    preview.addEventListener("click", () => {
      if (!bestButton) return;
      inspect(bestButton, {focus: true, announce: true});
      bestButton.scrollIntoView({block: "nearest", inline: "nearest"});
    });
    applyBest.addEventListener("click", () => {
      if (!bestCell || typeof onApply !== "function") return;
      const coords = model.x.label + " " + coordinate(model.x, bestCell.x) + " · " + model.y.label + " " + coordinate(model.y, bestCell.y);
      appliedNotice = "추천 조합을 입력에 적용했습니다: " + coords;
      if (onApply({[model.x.key]: bestCell.x, [model.y.key]: bestCell.y}) === false) appliedNotice = "";
    });
    jumpCurrent.addEventListener("click", () => {
      if (!model) return;
      if (xStart !== null && !model.x.values.includes(model.x.current)) {
        xStart = null;
        draw();
        return;
      }
      const cur = grid.querySelector(".pm-current");
      if (cur) inspect(cur, {focus: true, announce: true});
    });
    grid.addEventListener("click", event => inspect(event.target.closest(".pm-cell"), {announce: true}));
    grid.addEventListener("pointerover", event => {
      const cell = event.target.closest(".pm-cell");
      if (cell) showHover(cell);
    });
    grid.addEventListener("pointerleave", clearHoverHighlight);
    grid.addEventListener("keydown", event => {
      const cell = event.target.closest(".pm-cell");
      if (!cell) return;
      let row = Number(cell.dataset.row), col = Number(cell.dataset.col);
      switch (event.key) {
        case "ArrowUp": row++; break;
        case "ArrowDown": row--; break;
        case "ArrowRight": col++; break;
        case "ArrowLeft": col--; break;
        case "Home": col = 0; break;
        case "End": col = model.x.values.length - 1; break;
        default: return;
      }
      event.preventDefault();
      const next = at(row, col);
      if (next) inspect(next, {focus: true});
    });
    apply.addEventListener("click", () => {
      if (apply.disabled || !selected) return;
      const cell = model.cells[Number(selected.dataset.row)][Number(selected.dataset.col)];
      const coords = model.x.label + " " + coordinate(model.x, cell.x) + " · " + model.y.label + " " + coordinate(model.y, cell.y);
      appliedNotice = "선택한 조합을 입력에 적용했습니다: " + coords;
      if (onApply({[model.x.key]: cell.x, [model.y.key]: cell.y}) === false) {
        appliedNotice = "";
      }
    });

    function update(s, q, calculate) {
      scenario = s;
      result = q;
      evaluate = calculate;
      const nextSig = JSON.stringify(s);
      if (nextSig !== scenarioSig) {
        xStart = null;
        scenarioSig = nextSig;
      }
      const modes = s && q && window.PAPhaseModel ? window.PAPhaseModel.modes(s) : [];
      const signature = JSON.stringify(modes);
      if (signature !== modesSignature) {
        const previous = select.value;
        select.replaceChildren(...modes.map(m => new Option(axisTitle(m), m.key)));
        if (modes.some(m => m.key === previous)) select.value = previous;
        modesSignature = signature;
      }
      select.disabled = modes.length === 0;
      if (modes.length) draw();
      else {
        model = selected = bestButton = bestCell = null;
        body.hidden = true;
        empty.hidden = false;
        live.textContent = "";
      }
    }
    return {update, selectScale};
  }
  window.PAPhaseMap = {mount};
})();
