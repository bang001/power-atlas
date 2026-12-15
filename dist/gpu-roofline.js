(() => {
  "use strict";
  const phaseNames = {prefill: "프리필", decode: "디코드"};
  const format = (n, digits = 1) => n.toLocaleString("ko-KR", {maximumFractionDigits: digits});
  function tickLabel(n) {
    if (!Number.isFinite(n) || n === 0) return "0";
    const abs = Math.abs(n);
    if (abs < 1e-3 || abs >= 1e6) return n.toExponential(0).replace("e+", "e");
    return n.toLocaleString("ko-KR", {maximumFractionDigits: 3});
  }

  function calculate(s, w, inventoryIssue = "") {
    const compute = w.hw.compute / 1e12;       // TFLOP/s
    const bandwidth = w.hw.bandwidth / 1e12;   // TB/s
    const knee = compute / bandwidth;
    const reasons = [];
    if (!w.mem.ok) reasons.push("HBM 용량 초과 (" + format(w.mem.used) + " / " + format(w.mem.cap) + " GB)");
    if (!w.fitsDomain) reasons.push("GPU 도메인 분할 불가");
    if (!w.fitsContext) reasons.push("모델의 기본 문맥 범위 초과");
    if (inventoryIssue) reasons.push(inventoryIssue);
    let notice = "";
    if (reasons.length) {
      notice = reasons.join(" · ") + ". 배치 조건을 충족하면 단계별 운전점이 표시됩니다.";
    } else if (s.phase === "idle") {
      notice = "유휴 상태에서는 모델만 상주하며, 실행 연산과 HBM 트래픽이 없어 운전점이 정의되지 않습니다.";
    }
    const points = [];
    if (!notice) {
      for (const [key, phase] of [["prefill", w.pre], ["decode", w.decode]]) {
        const flops = phase.rows.reduce((total, row) => total + row.flop, 0);
        const bytes = phase.rows.reduce((total, row) => total + row.hbm, 0);
        const intensity = flops / bytes;
        const rate = flops / phase.elapsed / 1e12;
        const roof = Math.min(compute, bandwidth * intensity);
        const prefillShare = 100 * w.mix;
        const share = key === "prefill" ? prefillShare : 100 - prefillShare;
        points.push({key, flops, bytes, elapsed: phase.elapsed, intensity, rate, roof, share,
          bound: intensity < knee ? "hbm" : "compute"});
      }
    }
    return {compute, bandwidth, knee, points, notice};
  }

  function chart(svg, data, width) {
    const {compute, bandwidth, knee, points} = data;
    const height = width < 450 ? 290 : 350;
    const right = width - 28, top = 19, bottom = height - 28;
    const minX = Math.floor(Math.log10(Math.min(1, knee / 5, ...points.map(p => p.intensity / 1.25))));
    const maxX = Math.ceil(Math.log10(Math.max(knee * 5, ...points.map(p => p.intensity * 1.25))));
    const minY = Math.floor(Math.log10(Math.min(bandwidth * 10 ** minX, ...points.map(p => p.rate)) / 1.1));
    const maxY = Math.ceil(Math.log10(compute * 1.35) * 2) / 2;
    const yTicks = [];
    for (let exp = minY; exp <= maxY; exp++) yTicks.push([10 ** exp, tickLabel(10 ** exp)]);
    const left = Math.max(width < 450 ? 44 : 52, ...yTicks.map(([, txt]) => txt.length * 7 + 14));
    const x = n => left + (Math.log10(n) - minX) / (maxX - minX) * (right - left);
    const y = n => bottom - (Math.log10(n) - minY) / (maxY - minY) * (bottom - top);
    const ticks = [];
    for (let exp = minX; exp <= maxX; exp++) {
      const n = 10 ** exp, px = x(n);
      ticks.push('<path class="gr-grid" d="M' + px + ' ' + top + 'V' + bottom + '"/>',
        '<text x="' + px + '" y="' + (bottom + 18) + '" text-anchor="middle">' + tickLabel(n) + '</text>');
    }
    for (const [n, label] of yTicks) {
      const py = y(n);
      ticks.push('<path class="gr-grid" d="M' + left + ' ' + py + 'H' + right + '"/>',
        '<text x="' + (left - 7) + '" y="' + (py + 3.5) + '" text-anchor="end">' + label + '</text>');
    }

    const kneeX = x(knee), topY = y(compute), startY = y(bandwidth * 10 ** minX);
    const slopeX = left + (kneeX - left) * 0.52, slopeY = startY + (topY - startY) * 0.52;
    const angle = Math.atan2(topY - startY, kneeX - left) * 180 / Math.PI;
    svg.setAttribute("viewBox", "0 0 " + width + " " + height);
    svg.innerHTML = ticks.join("") +
      '<path class="gr-axes" d="M' + left + ' ' + top + 'V' + bottom + 'H' + right + '"/>' +
      '<path class="gr-knee-guide" d="M' + kneeX + ' ' + topY + 'V' + bottom + '"/>' +
      '<path class="gr-roof" d="M' + left + ' ' + startY + 'L' + kneeX + ' ' + topY + 'H' + right + '"/>' +
      '<text class="gr-curve-name" text-anchor="middle" transform="translate(' + slopeX + ' ' + slopeY + ') rotate(' + angle + ')" y="-15">HBM 상한</text>' +
      '<text class="gr-curve-name" x="' + right + '" y="' + (topY - 15) + '" text-anchor="end">연산 상한</text>' +
      '<path class="gr-knee" d="M' + kneeX + ' ' + (topY - 4) + 'l4 4 -4 4 -4 -4z"><title>전환점 ' + format(knee) + ' FLOP/byte</title></path>' +
      points.map(p => {
        const px = x(p.intensity), py = y(p.rate), roofY = y(p.roof);
        const label = phaseNames[p.key] + " 모델 연산률 " + format(p.rate) + " TFLOP/s, 연산 강도 " + format(p.intensity) + " FLOP/byte";
        const mark = p.key === "prefill" ? '<circle r="5.5"/>' : '<rect x="-4.6" y="-4.6" width="9.2" height="9.2"/>';
        return '<g class="gr-point" data-gr-phase="' + p.key + '" tabindex="0" role="button" aria-label="' + label + '" transform="translate(' + px + ' ' + py + ')">' +
          '<title>' + label + '</title><path class="gr-gap" d="M0 0V' + (roofY - py) + 'm-4 0h8"/>' +
          '<circle class="gr-hit" r="15"/><circle class="gr-ring" r="9.5"/><g class="gr-mark">' + mark + '</g></g>';
      }).join("");
  }

  function mount(root) {
    root.classList.add("card", "gpu-roofline");
    root.innerHTML = `
      <div class="mhead"><h2>GPU 연산·HBM Roofline</h2>
        <p>선은 GPU 한 개의 연산률·HBM 대역폭 가정에서 구한 이론 상한입니다. 점은 단계별 모델 경과 시간으로 계산한 추정치입니다.</p></div>
      <div class="gr-body">
        <dl class="gr-specs">
          <div><dt>HBM 대역폭</dt><dd data-gr-spec="bandwidth"></dd></div>
          <div><dt>연산 상한</dt><dd data-gr-spec="compute"></dd></div>
          <div><dt>전환점</dt><dd data-gr-spec="knee"></dd></div>
        </dl>
        <div class="gr-chart">
          <div class="gr-y-title">GPU 연산률 (TFLOP/s)</div>
          <svg role="group" aria-label="연산 강도별 이론 상한과 단계별 모델 연산률. 두 축 모두 로그 눈금."></svg>
          <div class="gr-x-title">연산 강도 (FLOP/byte) · 로그 눈금</div>
        </div>
        <p class="gr-notice" hidden></p>
        <div class="gr-choices" role="group" aria-label="운전점 상세 보기">
          <button type="button" data-gr-phase="prefill"><i aria-hidden="true"></i>프리필 <span></span></button>
          <button type="button" data-gr-phase="decode"><i aria-hidden="true"></i>디코드 <span></span></button>
        </div>
        <div class="gr-detail" aria-live="polite"></div>
        <details class="gr-method"><summary>계산식과 가정</summary>
          <p>연산 강도는 GPU당 단계 전체 FLOP을 HBM 읽기·쓰기 바이트 합으로 나눈 값입니다. 이론 상한은 연산 상한과 (HBM 대역폭 × 연산 강도) 중 작은 값이며, 두 상한이 만나는 연산 강도가 전환점입니다.</p>
          <p>모델 연산률은 같은 FLOP을 단계 경과 시간으로 나눕니다. 이 시간에는 연산별 처리 시간, GPU 간(도메인 내·노드 간) 통신, expert 부하 편차와 GPU 전력 상한(Power Cap)이 반영됩니다. 연산 상한은 선택한 연산 정밀도(BF16·FP8·FP4)에 따라 전환되며, 가중치 저장 정밀도는 HBM 전송량(가로축 연산 강도)에 반영됩니다. 실제 성능은 커널·하드웨어 계측으로 확인할 수 있습니다.</p>
          <p class="gr-raw"></p>
        </details>
      </div>`;
    const find = selector => root.querySelector(selector);
    const svg = find("svg"), choices = find(".gr-choices"), detail = find(".gr-detail");
    let data, phase, selected, plottedWidth;

    function inspect() {
      const p = data.points.find(p => p.key === selected);
      for (const el of root.querySelectorAll("[data-gr-phase]")) {
        el.setAttribute("aria-pressed", String(el.dataset.grPhase === selected));
      }
      detail.hidden = !p;
      const raw = find(".gr-raw");
      raw.hidden = !p;
      if (!p) {
        detail.textContent = raw.textContent = "";
        return;
      }
      const name = phaseNames[p.key];
      const boundName = p.bound === "hbm" ? "HBM 대역폭" : "연산";
      detail.innerHTML = '<div class="gr-detail-title"><strong>' + name + '</strong><span>' + boundName + ' 상한의 ' + format(p.rate / p.roof * 100) + '%</span></div>' +
        '<dl class="gr-values"><div><dt>연산 강도</dt><dd>' + format(p.intensity) + ' <small>FLOP/byte</small></dd></div>' +
        '<div><dt>모델 연산률</dt><dd>' + format(p.rate) + ' <small>TFLOP/s</small></dd></div>' +
        '<div><dt>이 강도의 이론 상한</dt><dd>' + format(p.roof) + ' <small>TFLOP/s</small></dd></div></dl>';
      raw.textContent = name + " 1회 · GPU당 연산량 " + format(p.flops / 1e12, 3) + " TFLOP, HBM 트래픽 " +
        format(p.bytes / 1e9, 3) + " GB, 모델 경과 시간 " + format(p.elapsed * 1e3, 3) + " ms.";
    }

    function draw(width) {
      plottedWidth = width;
      chart(svg, data, width);
      inspect();
    }
    function activate(el) {
      if (!el || !data.points.some(p => p.key === el.dataset.grPhase)) return;
      selected = el.dataset.grPhase;
      inspect();
    }
    root.addEventListener("click", e => activate(e.target.closest("[data-gr-phase]")));
    svg.addEventListener("keydown", e => {
      if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-gr-phase]")) {
        e.preventDefault();
        activate(e.target);
      }
    });
    if (typeof ResizeObserver !== "undefined") {
      new ResizeObserver(() => {
        const width = svg.clientWidth;
        if (data && width > 0 && width !== plottedWidth) draw(width);
      }).observe(svg);
    }

    function update(s, q) {
      data = calculate(s, q.w, q.inventoryIssue);
      if (phase !== s.phase || !selected) {
        selected = s.phase === "decode" || (s.phase === "mix" && q.w.mix === 0) ? "decode" : "prefill";
      }
      phase = s.phase;
      const precNames = {bf16: "BF16", fp8: "FP8", fp4: "FP4"};
      const precTag = precNames[q.w.hw.effectivePrecision] || "FP8";
      const capTag = q.w.hw.isCapped ? " · Cap " + format(q.w.hw.opCap, 0) + " W" : "";
      find('[data-gr-spec="bandwidth"]').textContent = format(data.bandwidth, 2) + " TB/s";
      find('[data-gr-spec="compute"]').textContent = format(data.compute) + " TFLOP/s (" + precTag + capTag + ")";
      find('[data-gr-spec="knee"]').textContent = format(data.knee) + " FLOP/byte";
      const notice = find(".gr-notice");
      notice.hidden = !data.notice;
      notice.textContent = data.notice;
      choices.hidden = !data.points.length;
      for (const p of data.points) {
        const tag = phase === "mix" ? "시간 " + format(p.share) + "%" : p.key === phase ? "선택 단계" : "비교 단계";
        choices.querySelector('[data-gr-phase="' + p.key + '"] span').textContent = tag;
      }
      draw(svg.clientWidth || 640);
    }
    return {update};
  }

  window.PAGpuRoofline = {mount, calculate, tickLabel};
})();
