(() => {
  "use strict";
  const groupNames = window.PATerms?.groups || {};
  const groups = {
    power: [groupNames.power || "전원", "#b24a2a"],
    cooling: [groupNames.cooling || "냉각", "#007378"],
    mechanical: [groupNames.mechanical || "기구", "#815b07"],
    network: [groupNames.network || "네트워크", "#096aa5"],
    workload: [groupNames.workload || "워크로드", "#7853a0"]
  };
  const detailColors = ["#096aa5", "#aa4b22", "#7051a1", "#287350", "#815b07", "#354e98", "#a33a71", "#4d6070", "#853e36", "#007378"];
  const format = new Intl.NumberFormat("ko-KR", {maximumFractionDigits: 2});
  const compact = new Intl.NumberFormat("ko-KR", {maximumFractionDigits: 1});
  const signedPct = new Intl.NumberFormat("ko-KR", {maximumFractionDigits: 1, signDisplay: "exceptZero"});
  const percent = new Intl.NumberFormat("ko-KR", {style: "percent", maximumFractionDigits: 1});
  const percentPrecise = new Intl.NumberFormat("ko-KR", {style: "percent", maximumFractionDigits: 2});
  const scientificPercent = new Intl.NumberFormat("ko-KR", {style: "percent", notation: "scientific", maximumFractionDigits: 2});
  const pct = (ratio, precise = false) => (ratio >= 1e5 ? scientificPercent : precise ? percentPrecise : percent).format(ratio);
  const scales = {
    boundary: {min: .8, max: 1.2, step: .05, label: "80–120%"},
    low: {min: 0, max: 1.5, step: .25, label: "0–150%"},
    focus: {min: 0, max: 2, step: .25, label: "0–200%"},
    high: {min: 0, max: 3, step: .5, label: "0–300%"},
    full: {label: "전체 범위"}
  };
  const esc = text => String(text ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  const level = window.PATerms?.states || {pass: "조건 충족", watch: "검토 필요", unknown: "확인 대기", fail: "초과"};
  const raw = (v, unit) => Number.isFinite(v) ? format.format(v) + " " + esc(unit) : "—";

  function seriesAt(points, group) {
    if (group === "all") {
      const byPoint = points.map(p => PAPhaseModel.usage(p));
      return Object.entries(groups).map(([key, [label, color]]) => ({
        key, label, color, samples: byPoint.map(list => list.find(item => item.key === key))
      }));
    }
    const byPoint = points.map(q => q.checks.filter(check => PAPhaseModel.groupFor(check) === group));
    const labels = new Map();
    for (const checks of byPoint) for (const check of checks) labels.set(check.key, check.name);
    return Array.from(labels, ([key, label], i) => ({
      key, label, color: detailColors[i % detailColors.length],
      samples: byPoint.map(checks => {
        const check = checks.find(item => item.key === key);
        return {check, ratio: check ? PAPhaseModel.utilizationRatio(check) : null};
      })
    }));
  }

  function fullScale(highest) {
    const target = Math.max(1.25, highest);
    const magnitude = 10 ** Math.floor(Math.log10(target / 5));
    const interval = [1, 2, 2.5, 5, 10].find(n => n * magnitude >= target / 5) || 10;
    const step = interval * magnitude;
    const rounded = Math.ceil(target / step) * step;
    return {min: 0, max: Number.isFinite(rounded) ? rounded : target, step};
  }

  function layoutEndLabels(entries, minY, maxY, minGap = 14) {
    if (!entries.length) return [];
    const sorted = entries.map(e => ({...e, ly: Math.max(minY, Math.min(maxY, e.y))}))
      .sort((a, b) => a.ly - b.ly);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].ly - sorted[i - 1].ly < minGap) {
        sorted[i].ly = sorted[i - 1].ly + minGap;
      }
    }
    const overflow = sorted.at(-1).ly - maxY;
    if (overflow > 0) {
      for (const item of sorted) item.ly -= overflow;
      for (let i = sorted.length - 2; i >= 0; i--) {
        if (sorted[i + 1].ly - sorted[i].ly < minGap) {
          sorted[i].ly = sorted[i + 1].ly - minGap;
        }
      }
      if (sorted[0].ly < minY) {
        const shift = minY - sorted[0].ly;
        for (const item of sorted) item.ly += shift;
      }
    }
    return sorted;
  }

  function mount(root, {onInspectScale} = {}) {
    root.classList.add("factor-curves");
    root.innerHTML =
      '<div class="mhead"><h2>제약별 한도 사용률</h2><p>지도에서 선택한 설비 조건을 고정하고 규모별 사용률 추이를 봅니다. 100% 초과 음영 구간은 한도 초과를 뜻합니다.</p></div>' +
      '<div class="fc-body">' +
        '<div class="fc-tools">' +
          '<label class="fc-select-wrap">표시 인자 <select data-group><option value="all">주요 인자 전체</option>' +
            Object.entries(groups).map(([key, [name]]) => '<option value="' + key + '">' + name + '</option>').join("") +
          '</select></label>' +
          '<div class="fc-scale-wrap"><span class="fc-tool-label">세로축 범위</span>' +
            '<div class="fc-scale-pills" role="group" aria-label="세로축 범위 선택">' +
              Object.entries(scales).map(([key, range]) =>
                '<button type="button" data-fc-scale="' + key + '" aria-pressed="' + String(key === "focus") + '">' + range.label + '</button>'
              ).join("") +
            '</div>' +
          '</div>' +
          '<label class="fc-ghost-toggle" hidden><input type="checkbox" data-ghost checked><span>기준안 점선 비교</span></label>' +
        '</div>' +
        '<p class="fc-preview" hidden></p>' +
        '<div class="fc-legend-bar"><div class="fc-legend" role="group" aria-label="그래프 인자 표시 전환"></div>' +
          '<button type="button" class="fc-reset-series" hidden>모두 표시</button></div>' +
        '<div class="fc-stage"><div class="fc-plot"></div><div class="fc-tooltip" hidden></div></div>' +
        '<p class="fc-range-note"></p>' +
        '<label class="fc-explore"><span>조회할 규모</span><input type="range" data-index min="0" step="1"><output></output></label>' +
        '<div class="fc-table"></div><p class="fc-note"></p>' +
      '</div>';

    const find = selector => root.querySelector(selector);
    const plot = find(".fc-plot"), tooltip = find(".fc-tooltip"), filter = find("[data-group]");
    const slider = find("[data-index]"), ghostWrap = find(".fc-ghost-toggle"), ghostCheck = find("[data-ghost]");
    const resetSeriesBtn = find(".fc-reset-series");
    let scaleKey = "focus";
    let axis, points = [], appliedPoints = [], lines = [], appliedLines = [];
    let index = 0, hoverIndex = null, chartWidth = 0, chartLeft = 48, chartRight = 0, lastInput = "";
    let state, currentPoint, evaluator, previewKey = null, previewValue = null;
    const hiddenSeries = new Set();

    function activeSeries() {
      return lines.filter(line => !hiddenSeries.has(line.key) && line.samples.some(s => Number.isFinite(s?.ratio)));
    }

    function renderLegend() {
      const plottable = lines.filter(line => line.samples.some(s => Number.isFinite(s?.ratio)));
      find(".fc-legend").innerHTML = plottable.map(line => {
        const on = !hiddenSeries.has(line.key);
        return '<button type="button" class="fc-chip" data-fc-series="' + esc(line.key) + '" aria-pressed="' + String(on) + '">' +
          '<i aria-hidden="true" style="background:' + line.color + '"></i>' + esc(line.label) + '</button>';
      }).join("");
      resetSeriesBtn.hidden = hiddenSeries.size === 0;
    }

    function buildSegmentPath(samples, values, px, py, floor, ceiling) {
      let path = "";
      samples.forEach((sample, i) => {
        const value = sample?.ratio;
        const prior = samples[i - 1]?.ratio;
        if (!Number.isFinite(value) || !Number.isFinite(prior)) return;
        if (Math.min(prior, value) > ceiling || Math.max(prior, value) < floor) return;
        const x0 = px(values[i - 1]), x1 = px(values[i]);
        const clamp = y => Math.min(ceiling, Math.max(floor, y));
        const at = y => x0 + (value === prior ? 0 : (y - prior) / (value - prior)) * (x1 - x0);
        const start = clamp(prior), end = clamp(value);
        path += "M" + (start === prior ? x0 : at(start)).toFixed(1) + " " + py(start).toFixed(1) +
          " L" + (end === value ? x1 : at(end)).toFixed(1) + " " + py(end).toFixed(1);
      });
      return path;
    }

    function paintPlot() {
      if (!axis || plot.clientWidth === 0) return;
      const width = plot.clientWidth, height = width < 460 ? 330 : 410;
      const top = 22, bottom = height - 42;
      const showEndLabels = width >= 520;
      const rightPad = showEndLabels ? 104 : 18;
      chartWidth = width;
      const values = axis.values, min = values[0], max = values.at(-1);
      const visibleLines = activeSeries();
      const ghostOn = Boolean(previewKey && ghostCheck.checked);
      const allRatios = [
        ...visibleLines.flatMap(line => line.samples.map(v => v?.ratio)),
        ...(ghostOn ? appliedLines.filter(l => !hiddenSeries.has(l.key)).flatMap(l => l.samples.map(v => v?.ratio)) : [])
      ].filter(Number.isFinite);
      const highest = Math.max(0, ...allRatios), lowest = Math.min(...allRatios);
      const range = scaleKey === "full" ? fullScale(highest) : scales[scaleKey];
      const floor = range.min, ceiling = range.max;
      const ticks = [floor];
      for (let i = 1; i < (ceiling - floor) / range.step - 1e-8; i++) ticks.push(floor + i * range.step);
      ticks.push(ceiling);
      const left = Math.max(48, ...ticks.map(value => pct(value).length * 7.5 + 10));
      const right = Math.max(left + 80, width - rightPad);
      chartLeft = left;
      chartRight = right;
      const px = v => left + (right - left) * (v - min) / (max - min || 1);
      const py = v => bottom - (v - floor) / (ceiling - floor) * (bottom - top);
      const clampY = y => Math.max(top, Math.min(bottom, y));
      const nearZero = py(floor) - py(1) < 19;
      const focusIdx = hoverIndex !== null ? hoverIndex : index;

      const svg = [];
      // Pattern for danger zone hatching
      svg.push('<defs><pattern id="fc-danger-hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
        '<line x1="0" y1="0" x2="0" y2="8" stroke="var(--pa-fail)" stroke-width="1" stroke-opacity="0.16"/></pattern></defs>');

      // Danger zone (>100%) and watch band (90-100%)
      if (ceiling > 1) {
        const y100 = clampY(py(1));
        if (y100 > top) {
          svg.push('<rect class="fc-danger-zone" x="' + left + '" y="' + top + '" width="' + (right - left) + '" height="' + (y100 - top).toFixed(1) + '"/>');
          svg.push('<rect x="' + left + '" y="' + top + '" width="' + (right - left) + '" height="' + (y100 - top).toFixed(1) + '" fill="url(#fc-danger-hatch)"/>');
          if (y100 - top >= 20) {
            svg.push('<text class="fc-zone-label" x="' + (right - 6) + '" y="' + (top + 13) + '" text-anchor="end">한도 초과 (&gt;100%)</text>');
          }
        }
      }
      const watchLow = Math.max(floor, 0.9), watchHigh = Math.min(ceiling, 1.0);
      if (watchHigh > watchLow + 1e-6) {
        const yTop = clampY(py(watchHigh)), yBot = clampY(py(watchLow));
        svg.push('<rect class="fc-watch-zone" x="' + left + '" y="' + yTop.toFixed(1) + '" width="' + (right - left) + '" height="' + (yBot - yTop).toFixed(1) + '"/>');
      }

      // Grid lines and Y ticks
      for (const tick of ticks) {
        if (Math.abs(py(tick) - py(1)) < 13 && !(tick === floor && nearZero)) continue;
        svg.push('<path class="fc-grid" d="M' + left + ' ' + py(tick).toFixed(1) + ' H' + right + '"/>' +
          '<text x="' + (left - 6) + '" y="' + (py(tick) + 4).toFixed(1) + '" text-anchor="end">' + pct(tick) + '</text>');
      }

      // Current input X vertical reference line
      if (axis.values.includes(axis.current)) {
        const curX = px(axis.current);
        svg.push('<path class="fc-current-line" d="M' + curX.toFixed(1) + ' ' + top + ' V' + bottom + '"/>');
        svg.push('<text class="fc-current-badge" x="' + curX.toFixed(1) + '" y="' + (top - 6) + '" text-anchor="middle">현재</text>');
      }

      // Selected cursor & hover guide line
      const selX = px(values[index]);
      svg.push('<path class="fc-marker" d="M' + selX.toFixed(1) + ' ' + top + ' V' + bottom + '"/>');
      if (hoverIndex !== null && hoverIndex !== index) {
        const hovX = px(values[hoverIndex]);
        svg.push('<path class="fc-hover-line" d="M' + hovX.toFixed(1) + ' ' + top + ' V' + bottom + '"/>');
      }

      // Determine governing (highest ratio) visible curve at active focusIdx
      let dominantKey = null, dominantVal = -Infinity;
      for (const line of visibleLines) {
        const r = line.samples[focusIdx]?.ratio;
        if (Number.isFinite(r) && r > dominantVal) { dominantVal = r; dominantKey = line.key; }
      }

      // Ghost baseline curves when previewing a different Y value from the map
      if (ghostOn) {
        for (const baseLine of appliedLines) {
          if (hiddenSeries.has(baseLine.key)) continue;
          const ghostPath = buildSegmentPath(baseLine.samples, values, px, py, floor, ceiling);
          if (ghostPath) {
            svg.push('<path class="fc-ghost-line" d="' + ghostPath + '" stroke="' + baseLine.color + '"/>');
          }
        }
      }

      // Main curves, dominant area tint, 100% crossings, and end-label anchors
      const endAnchors = [];
      const crossings = [];
      visibleLines.forEach(line => {
        const isDom = line.key === dominantKey;
        const path = buildSegmentPath(line.samples, values, px, py, floor, ceiling);

        // Soft area fill under dominant curve
        if (isDom) {
          let areaPts = [];
          line.samples.forEach((s, i) => {
            if (!Number.isFinite(s?.ratio)) return;
            const cy = clampY(py(s.ratio));
            areaPts.push([px(values[i]), cy]);
          });
          if (areaPts.length >= 2) {
            const d = "M" + areaPts[0][0].toFixed(1) + " " + bottom +
              areaPts.map(([ax, ay]) => " L" + ax.toFixed(1) + " " + ay.toFixed(1)).join("") +
              " L" + areaPts.at(-1)[0].toFixed(1) + " " + bottom + " Z";
            svg.push('<path d="' + d + '" fill="' + line.color + '" fill-opacity="0.08" stroke="none"/>');
          }
        }

        const dots = [];
        line.samples.forEach((sample, i) => {
          const value = sample?.ratio;
          if (!Number.isFinite(value)) return;
          const x = px(values[i]);
          if (value >= floor && value <= ceiling) {
            const isFocus = i === focusIdx;
            const r = isFocus ? (isDom ? 4.8 : 4.2) : (i === index ? 3.5 : 2.1);
            dots.push('<circle cx="' + x.toFixed(1) + '" cy="' + py(value).toFixed(1) + '" r="' + r + '" fill="' + line.color + '"' +
              (isFocus ? ' stroke="#fff" stroke-width="1.6"' : '') + '/>');
          }
          // Detect 100% threshold crossing
          const prior = line.samples[i - 1]?.ratio;
          if (Number.isFinite(prior) && floor <= 1 && ceiling >= 1) {
            if ((prior <= 1 && value > 1) || (prior > 1 && value <= 1)) {
              const frac = (1 - prior) / (value - prior);
              const cx = px(values[i - 1]) + frac * (x - px(values[i - 1]));
              crossings.push({cx, color: line.color, label: line.label});
            }
          }
        });
        if (path) {
          svg.push('<path d="' + path + '" fill="none" stroke="' + line.color + '" stroke-width="' + (isDom ? "2.7" : "1.9") +
            '" stroke-linecap="round" stroke-linejoin="round"/>');
        }
        svg.push(dots.join(""));

        const endRatio = line.samples.at(-1)?.ratio;
        if (Number.isFinite(endRatio) && endRatio >= floor && endRatio <= ceiling) {
          endAnchors.push({key: line.key, label: line.label, color: line.color, y: py(endRatio), ratio: endRatio, isDom});
        }
      });

      // 100% Reference Line & Crossing Diamonds
      if (floor <= 1 && ceiling >= 1) {
        const y100 = py(1);
        svg.push('<path class="fc-limit" d="M' + left + ' ' + y100.toFixed(1) + ' H' + right + '"/>' +
          '<text class="fc-limit-label" x="' + (nearZero ? left + 5 : left - 6) + '" y="' + (y100 + (nearZero ? -6 : 4)).toFixed(1) +
          '" text-anchor="' + (nearZero ? "start" : "end") + '">100%</text>');
        for (const c of crossings) {
          svg.push('<path class="fc-cross" d="M' + c.cx.toFixed(1) + ' ' + (y100 - 4.2).toFixed(1) +
            ' l4.2 4.2 -4.2 4.2 -4.2 -4.2 z" fill="#fff" stroke="' + c.color + '" stroke-width="1.8">' +
            '<title>' + esc(c.label) + ' 100% 한도 교차 지점</title></path>');
        }
      }

      // Direct right-edge series labels (collision-free)
      if (showEndLabels && endAnchors.length) {
        const placed = layoutEndLabels(endAnchors, top + 8, bottom - 6, 14);
        for (const item of placed) {
          const shortLbl = item.label.length > 7 ? item.label.slice(0, 7) + "…" : item.label;
          svg.push('<text class="fc-end-label' + (item.isDom ? ' dom' : '') + '" x="' + (right + 7) + '" y="' + (item.ly + 3.5).toFixed(1) +
            '" fill="' + item.color + '">' + esc(shortLbl) + ' ' + compact.format(item.ratio * 100) + '%</text>');
        }
      }

      // X-axis ticks & title
      const tickSpacing = width < 450 ? 40 : 46;
      let before = -Infinity;
      for (const [i, v] of values.entries()) {
        const x = px(v);
        if (i !== 0 && i !== values.length - 1 && (x - before < tickSpacing || right - x < tickSpacing)) continue;
        const isSel = i === index;
        svg.push('<text text-anchor="middle" class="' + (isSel ? 'fc-xtick-active' : '') + '" x="' + x.toFixed(1) +
          '" y="' + (bottom + 18) + '">' + v + '</text>');
        before = x;
      }
      svg.push('<text text-anchor="middle" class="fc-xtitle" x="' + ((left + right) / 2).toFixed(1) + '" y="' + (height - 5) + '">' +
        esc(axis.label) + ' (' + esc(axis.unit) + ')</text>');

      plot.innerHTML = '<svg viewBox="0 0 ' + width + ' ' + height +
        '" role="img" aria-label="규모에 따른 설계 한도 사용률. 세로축 ' + pct(floor) + '부터 ' + pct(ceiling) +
        '까지. 상세값은 아래 표에서 확인할 수 있습니다.">' + svg.join("") + '</svg>';

      const clipped = [];
      if (lowest < floor) clipped.push(pct(floor) + " 미만 (최저 " + pct(lowest) + ")");
      if (highest > ceiling) clipped.push(pct(ceiling) + " 초과 (최고 " + pct(highest) + ")");
      find(".fc-range-note").textContent = clipped.length
        ? "표시 범위 밖에 " + clipped.join(", ") + " 구간이 있습니다. ‘전체 범위’ 버튼을 눌러 확인하세요." : "";
    }

    function updateTooltip(clientX) {
      if (hoverIndex === null || !axis) { tooltip.hidden = true; return; }
      const val = axis.values[hoverIndex];
      const visibleLines = activeSeries();
      const items = visibleLines
        .map(line => {
          const r = line.samples[hoverIndex]?.ratio;
          const baseLine = previewKey ? appliedLines.find(l => l.key === line.key) : null;
          const baseR = baseLine?.samples[hoverIndex]?.ratio;
          return {label: line.label, color: line.color, ratio: r, baseRatio: baseR};
        })
        .filter(item => Number.isFinite(item.ratio))
        .sort((a, b) => b.ratio - a.ratio);
      if (!items.length) { tooltip.hidden = true; return; }
      const listHtml = items.slice(0, 6).map(item => {
        const delta = Number.isFinite(item.baseRatio) && Math.abs(item.ratio - item.baseRatio) >= 0.0005
          ? ' <em class="' + (item.ratio < item.baseRatio ? 'good' : 'bad') + '">(' + signedPct.format((item.ratio - item.baseRatio) * 100) + '%p)</em>'
          : "";
        return '<li><i style="background:' + item.color + '"></i><span>' + esc(item.label) + '</span><b>' +
          pct(item.ratio) + delta + '</b></li>';
      }).join("");
      tooltip.innerHTML = '<div class="fc-tt-head">' + esc(axis.label) + ' <strong>' + format.format(val) + ' ' + esc(axis.unit) +
        '</strong>' + (val === axis.current && !previewKey ? ' <small>현재</small>' : '') + '</div><ul>' + listHtml + '</ul>';
      tooltip.hidden = false;
      const stageRect = plot.parentElement.getBoundingClientRect();
      const relX = clientX - stageRect.left;
      const ttW = tooltip.offsetWidth || 190;
      const leftPos = relX + ttW + 18 > stageRect.width ? Math.max(6, relX - ttW - 14) : Math.min(stageRect.width - ttW - 6, relX + 14);
      tooltip.style.left = leftPos + "px";
    }

    function inspect() {
      const value = axis.values[index], current = value === axis.current;
      const overall = filter.value === "all", point = points[index];
      const checks = [...point.workload, ...point.equipment, ...point.site.filter(check => check.state !== "unknown")];
      find("output").textContent = format.format(value) + " " + axis.unit + (current && !previewKey ? " · 현재 입력" : "");
      slider.setAttribute("aria-valuetext", axis.label + " " + value + " " + axis.unit);
      const rows = lines.map(line => {
        const sample = line.samples[index], check = sample?.check, ratio = sample?.ratio;
        const name = overall && check ? '<small>' + esc(check.name) + '</small>' : "";
        let state = check?.state, reason = "";
        if (overall) {
          const related = checks.filter(c => PAPhaseModel.groupFor(c) === line.key);
          state = ["fail", "unknown", "watch"].find(st => related.some(c => c.state === st)) || (related.length ? "pass" : null);
          const otherIssues = related.filter(c => c.state === state && state !== "pass" && c !== check);
          if (otherIssues.length) reason = '<small class="fc-issue">' + otherIssues.map(c => esc(c.name)).join(" · ") + '</small>';
        }
        const plotted = line.samples.some(s => Number.isFinite(s?.ratio));
        const dimmed = hiddenSeries.has(line.key);
        const swatch = plotted
          ? '<i aria-hidden="true" style="background:' + line.color + (dimmed ? ';opacity:.3' : '') + '"></i>'
          : '<i class="fc-unplotted" aria-hidden="true" title="비율 그래프 미표시"></i>';

        let utilCell = "—";
        if (Number.isFinite(ratio)) {
          const barW = Math.min(100, ratio / 1.5 * 100);
          const barCls = ratio > 1 + 1e-8 ? "over" : ratio >= 0.9 ? "warn" : "ok";
          const headroom = (1 - ratio) * 100;
          const headText = headroom >= -1e-6
            ? "+" + compact.format(Math.max(0, headroom)) + "%p 여유"
            : compact.format(-headroom) + "%p 초과";
          let baseDelta = "";
          if (previewKey) {
            const baseRatio = appliedLines.find(l => l.key === line.key)?.samples[index]?.ratio;
            if (Number.isFinite(baseRatio) && Math.abs(ratio - baseRatio) >= 0.0005) {
              const d = (ratio - baseRatio) * 100;
              baseDelta = ' · <em class="fc-delta ' + (d < 0 ? 'good' : 'bad') + '">기준 대비 ' + signedPct.format(d) + '%p</em>';
            }
          }
          utilCell = '<div class="fc-util-cell"><b>' + pct(ratio, true) + '</b>' +
            '<span class="fc-bar" aria-hidden="true"><i class="' + barCls + '" style="width:' + barW.toFixed(1) + '%"></i><b style="left:' + (100 / 1.5).toFixed(1) + '%"></b></span>' +
            '<small class="fc-headroom">' + headText + baseDelta + '</small></div>';
        }
        return '<tr' + (dimmed ? ' class="fc-row-dim"' : '') + '><th scope="row">' + swatch + esc(line.label) + name + '</th><td>' +
          raw(check?.need, check?.unit) + '</td><td>' + raw(check?.limit, check?.unit) + '</td>' +
          '<td>' + utilCell + '</td><td>' + (state ? '<b class="tag ' + state + '">' + level[state] + '</b>' + reason : '—') + '</td></tr>';
      });
      find(".fc-table").innerHTML = '<div class="tablebox"><table><caption>' + esc(axis.label) + ' ' + value + ' ' + esc(axis.unit) +
        '에서의 설계값</caption><thead><tr><th scope="col">인자</th><th scope="col">수요</th><th scope="col">가용 한도</th><th scope="col">사용률 · 100% 기준 여유</th><th scope="col">' +
        (overall ? '인자 판정' : '항목 판정') + '</th></tr></thead><tbody>' + rows.join("") + '</tbody></table></div>';
      find(".fc-note").textContent = filter.value === "all"
        ? "각 선과 수치는 인자별로 비율을 구할 수 있는 항목 중 가장 높은 사용률입니다. 범례 칩을 클릭해 개별 곡선을 숨기거나 표시할 수 있습니다. 현장값 미입력 " + point.site.filter(c => c.state === "unknown").length + "건은 별도 확인 대상입니다."
        : "가용량이 0이거나 미확인인 항목, 온도·장착 방식 등 비율 비교가 부적절한 항목은 점선 표시와 함께 원래 단위 값으로 확인하세요.";
    }

    function draw() {
      renderLegend();
      inspect();
      paintPlot();
    }

    function indexFromClientX(clientX) {
      if (!axis || !chartWidth || chartRight <= chartLeft) return index;
      const offset = clientX - plot.getBoundingClientRect().left;
      const v = axis.values[0] + (offset - chartLeft) / (chartRight - chartLeft) * (axis.values.at(-1) - axis.values[0]);
      return axis.values.reduce((best, n, i) => Math.abs(n - v) < Math.abs(axis.values[best] - v) ? i : best, 0);
    }

    filter.addEventListener("change", () => {
      hiddenSeries.clear();
      lines = seriesAt(points, filter.value);
      appliedLines = seriesAt(appliedPoints, filter.value);
      draw();
    });
    root.querySelectorAll("[data-fc-scale]").forEach(btn => {
      btn.addEventListener("click", () => {
        scaleKey = btn.dataset.fcScale;
        root.querySelectorAll("[data-fc-scale]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.fcScale === scaleKey)));
        paintPlot();
      });
    });
    ghostCheck.addEventListener("change", paintPlot);
    find(".fc-legend").addEventListener("click", e => {
      const chip = e.target.closest("[data-fc-series]");
      if (!chip) return;
      const key = chip.dataset.fcSeries;
      if (hiddenSeries.has(key)) hiddenSeries.delete(key);
      else hiddenSeries.add(key);
      draw();
    });
    resetSeriesBtn.addEventListener("click", () => {
      hiddenSeries.clear();
      draw();
    });
    function selectIndex(next) {
      index = next;
      slider.value = String(index);
      draw();
      onInspectScale?.(axis.values[index]);
    }
    slider.addEventListener("input", () => selectIndex(Number(slider.value)));
    plot.addEventListener("pointermove", e => {
      if (!axis || !chartWidth) return;
      const nextHover = indexFromClientX(e.clientX);
      if (nextHover !== hoverIndex) {
        hoverIndex = nextHover;
        paintPlot();
      }
      updateTooltip(e.clientX);
    });
    plot.addEventListener("pointerleave", () => {
      if (hoverIndex !== null) {
        hoverIndex = null;
        tooltip.hidden = true;
        paintPlot();
      }
    });
    plot.addEventListener("click", e => {
      if (!axis || !chartWidth) return;
      selectIndex(indexFromClientX(e.clientX));
    });
    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(() => { if (plot.clientWidth !== chartWidth) paintPlot(); }).observe(plot);
    }

    function rebuildPoints(customXValues = null) {
      const xStart = customXValues ? customXValues[0] : null;
      axis = PAPhaseModel.xAxis(state, xStart);
      appliedPoints = axis.values.map(value => value === axis.current ? currentPoint : evaluator({...state, [axis.key]: value}, currentPoint.w));
      if (previewKey) {
        let previewW = previewKey === "gpuPowerCapW" ? undefined : currentPoint.w;
        points = axis.values.map(n => {
          const pt = evaluator({...state, [axis.key]: n, [previewKey]: previewValue}, previewW);
          if (!previewW) previewW = pt.w;
          return pt;
        });
      } else {
        points = appliedPoints;
      }
      lines = seriesAt(points, filter.value);
      appliedLines = seriesAt(appliedPoints, filter.value);
      slider.max = String(axis.values.length - 1);
    }

    function update(s, q, evaluate) {
      state = s; currentPoint = q; evaluator = evaluate;
      const key = JSON.stringify(s);
      if (key === lastInput) { paintPlot(); return; }
      lastInput = key;
      previewKey = previewValue = null;
      hoverIndex = null;
      tooltip.hidden = true;
      find(".fc-preview").hidden = true;
      ghostWrap.hidden = true;
      rebuildPoints();
      index = Math.max(0, axis.values.indexOf(axis.current));
      slider.value = String(index);
      draw();
    }

    function preview({x, y, yKey, yLabel, yUnit, xValues}) {
      if (!axis || !state) return;
      const xChanged = Array.isArray(xValues) && xValues.length && xValues[0] !== axis.values[0];
      const key = Number.isFinite(y) && y !== state[yKey] ? yKey : null;
      const value = key ? y : null;
      const yChanged = key !== previewKey || value !== previewValue;
      if (xChanged || yChanged) {
        previewKey = key;
        previewValue = value;
        rebuildPoints(xValues);
        const note = find(".fc-preview");
        note.hidden = !key;
        ghostWrap.hidden = !key;
        const unit = yUnit === ":1" ? yUnit : " " + yUnit;
        note.textContent = key ? "지도 미리보기 · " + yLabel + " " + format.format(y) + unit + " (점선: 현재 설정 기준)" : "";
      }
      const next = axis.values.indexOf(x);
      if (next < 0) return;
      if (!xChanged && !yChanged && next === index) return;
      index = next;
      slider.value = String(index);
      draw();
    }

    return {update, preview};
  }
  window.PAFactorCurves = {mount};
})();
