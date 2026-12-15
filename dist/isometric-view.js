(() => {
  "use strict";

  const COS = 0.8660254;
  const SIN = 0.5;
  const fmt = (v, d = 1) => Number.isFinite(v)
    ? v.toLocaleString("ko-KR", {maximumFractionDigits: d}) : "—";
  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);

  const PALETTE = {
    compute_gb300: {top: "#5cb3e8", front: "#0b86d1", side: "#096299", stroke: "#06446b"},
    compute_nvl:   {top: "#6cb8df", front: "#2484b8", side: "#196188", stroke: "#10425e"},
    compute_mi355x:{top: "#6ec0c9", front: "#278899", side: "#1c6572", stroke: "#12444d"},
    compute_eight: {top: "#7da8c9", front: "#46769c", side: "#325673", stroke: "#213a4f"},
    compute_liquid:{top: "#67be94", front: "#308a60", side: "#226546", stroke: "#174630"},
    nvlink:        {top: "#a792cc", front: "#735aa4", side: "#54407a", stroke: "#3a2b57"},
    leaf:          {top: "#7c9ab8", front: "#486b8f", side: "#334d6d", stroke: "#22354c"},
    tor:           {top: "#8ba6be", front: "#567491", side: "#3d556b", stroke: "#293a4a"},
    shelf:         {top: "#fad086", front: "#e5a035", side: "#b3791e", stroke: "#7a5110"},
    shelf_fault:   {top: "#ef9ea5", front: "#c94650", side: "#992f37", stroke: "#6c1d23"},
    cdu:           {top: "#7bc7d1", front: "#3596a3", side: "#246e78", stroke: "#184b52"},
    cdu_fault:     {top: "#ef9ea5", front: "#c94650", side: "#992f37", stroke: "#6c1d23"},
    service:       {top: "#cfd7df", front: "#a5b1bd", side: "#7e8b99", stroke: "#596470"},
    frame:         {top: "#f5f7f9", front: "#e6ebf0", side: "#ccd4de", stroke: "#7a8899"},
    overflow:      {top: "#f4aeb3", front: "#d1414c", side: "#a32a33", stroke: "#781921"},
    unplaceable:   {top: "#cfd4d9", front: "#9ea6af", side: "#79828c", stroke: "#565e66"},
    netRack:       {top: "#7d99b8", front: "#44658a", side: "#304a68", stroke: "#1f3247"},
    netRack_fail:  {top: "#f0a6ac", front: "#c94650", side: "#982d35", stroke: "#6e1d23"}
  };

  function isoPt(x, y, z, ox, oy, sc) {
    return [
      ox + (x + y) * COS * sc,
      oy + (x - y) * SIN * sc - z * sc
    ];
  }
  function ptsStr(pts) {
    return pts.map(([x, y]) => x.toFixed(1) + "," + y.toFixed(1)).join(" ");
  }

  function isoBox(x, y, z, w, d, h, ox, oy, sc, colors, opts = {}) {
    const p = (ix, iy, iz) => isoPt(ix, iy, iz, ox, oy, sc);
    const p000 = p(x, y, z), p100 = p(x + w, y, z), p110 = p(x + w, y + d, z);
    const p001 = p(x, y, z + h), p101 = p(x + w, y, z + h), p111 = p(x + w, y + d, z + h), p011 = p(x, y + d, z + h);
    const sw = opts.strokeWidth ?? 0.85;
    const dash = opts.dashed ? ' stroke-dasharray="3 2"' : "";
    const op = opts.opacity !== undefined ? ' fill-opacity="' + opts.opacity + '"' : "";
    const parts = [
      '<polygon points="' + ptsStr([p001, p101, p111, p011]) + '" fill="' + colors.top + '" stroke="' + colors.stroke + '" stroke-width="' + sw + '"' + dash + op + '/>',
      '<polygon points="' + ptsStr([p000, p100, p101, p001]) + '" fill="' + colors.front + '" stroke="' + colors.stroke + '" stroke-width="' + sw + '"' + dash + op + '/>',
      '<polygon points="' + ptsStr([p100, p110, p111, p101]) + '" fill="' + colors.side + '" stroke="' + colors.stroke + '" stroke-width="' + sw + '"' + dash + op + '/>'
    ];
    if (opts.frontDetails) parts.push(opts.frontDetails({p, x, y, z, w, d, h}));
    return parts.join("");
  }

  function heatColor(ratio, ok = true) {
    if (!ok) return PALETTE.unplaceable;
    if (!Number.isFinite(ratio)) return PALETTE.service;
    if (ratio > 1 + 1e-8) return PALETTE.overflow;
    if (ratio >= 0.9) return {top: "#efd093", front: "#d19c48", side: "#9e712c", stroke: "#6c4b1b"};
    if (ratio >= 0.7) return {top: "#9bd0a7", front: "#5ba474", side: "#3e7852", stroke: "#285237"};
    return {top: "#86cbb6", front: "#3e9a83", side: "#2a6e5d", stroke: "#1b4d41"};
  }

  function buildScene(s, q) {
    const {w, r, c} = q;
    const profile = s.profile;
    const oem = profile === "gb300" || profile === "nvl";
    const air = profile === "eight";
    const nodePower = "운전 " + fmt(r.nodeOp, 2) + " kW " + r.nodeBoundary + (q.workloadOk ? "" : " (가상)") +
      " / 설계 " + fmt(r.nodeDesign, 2) + " kW " + r.nodeBoundary;
    const loadFrac = Math.max(0, Math.min(1, w.boardOp / Math.max(w.hw.ratedCap || 700, 1)));
    const feedFail = q.equipment.some(ch => ch.key === "feed" && ch.state === "fail");
    const powerFail = q.equipment.some(ch => ["feed", "nvlDc", "gb300Dc", "customShelf", "dgxNode"].includes(ch.key) && ch.state === "fail");
    const coolFail = c.checks.some(ch => ch.state === "fail");
    const netFail = q.equipment.some(ch => ["leafPorts", "fabricWidth"].includes(ch.key) && ch.state === "fail");
    const spaceFail = q.equipment.some(ch => ch.key === "space" && ch.state === "fail");
    const massFail = q.equipment.some(ch => ch.key === "mass" && ch.state === "fail");
    const dgxWatch = q.equipment.some(ch => ch.key === "dgxDensity" && ch.state === "watch");
    const shelfCheck = q.equipment.find(ch => ["customShelf", "nvlDc", "gb300Dc"].includes(ch.key));
    const shelfFail = shelfCheck?.state === "fail";
    const utilization = check => check?.limit > 0 ? check.need / check.limit : null;
    const powerRatio = utilization(q.equipment.find(ch => ch.key === "feed"));
    const shelfRatio = utilization(shelfCheck);
    const coolRatio = utilization(c.checks.find(ch => ch.key === (c.useLiquid ? "cool-branch" : "cool-airrack")));
    const cduRatio = utilization(c.checks.find(ch => ch.key === "cool-hx"));

    // Build vertical stack of 3D modules inside 1 compute rack (bottom -> top).
    const modules = [];
    let totalU = 0;
    const addMod = (id, kind, name, count, heightU, spec, detail, extras = {}) => {
      if (heightU <= 0 || count <= 0) return;
      if (kind === "shelf" && shelfCheck) {
        detail += " · 랙 설계 " + fmt(shelfCheck.need) + " kW DC" +
          (shelfRatio === null ? " · 가용 출력 없음" : " · 셸프 부하율 " + fmt(100 * shelfRatio) + "%");
      }
      modules.push({id, kind, name, count, bottomU: totalU, heightU, spec, detail, ...extras});
      totalU += heightU;
    };

    if (oem) {
      // Illustrative NVL72 placement of the fixed cabinet inventory.
      const is300 = profile === "gb300";
      const cKind = is300 ? "compute_gb300" : "compute_nvl";
      const gpuLabel = is300 ? "B300 · 288GB HBM3e" : "B200 · 186GB HBM3e";
      addMod("frame-base", "service", is300 ? "하부 MGX 매니폴드·버스바" : "하부 매니폴드·버스바", 1, 1, "고정 프레임",
        "통합 구리 백플레인 및 냉각 매니폴드");
      addMod("shelf-bot", "shelf", "전원 셸프 (하부 4대)", 4, 4, "33 kW ORv3 × 4 (N+N)",
        "8×33 kW N+N 구성 중 하부 4대 · 랙 설계 AC " + fmt(q.rackDesign) + " kW", {slots: 4, faultable: shelfFail});
      addMod("comp-bot", cKind, (is300 ? "B300" : "B200") + " 컴퓨트 트레이 (하부 8대)", 8, 8, "1 RU × 8 · 32 GPU (" + gpuLabel + ")",
        "트레이당 " + nodePower, {isCompute: true, slots: 8, chipsPerSlot: 4});
      addMod("nvlink", "nvlink", is300 ? "NVLink 5 스위치 트레이" : "NVLink 스위치 트레이", 9, 9, "1 RU × 9 · 중앙 백플레인",
        "72 GPU 단일 scale-up 도메인 구리 백플레인 연결", {slots: 9});
      addMod("comp-top", cKind, (is300 ? "B300" : "B200") + " 컴퓨트 트레이 (상부 10대)", 10, 10, "1 RU × 10 · 40 GPU (" + gpuLabel + ")",
        "트레이당 " + nodePower, {isCompute: true, slots: 10, chipsPerSlot: 4});
      addMod("shelf-top", "shelf", "전원 셸프 (상부 4대)", 4, 4, "33 kW ORv3 × 4 (N+N)",
        "잔존 4대 = 132 kW DC 가용", {slots: 4, faultable: shelfFail});
      addMod("tor", "tor", "관리 ToR 스위치", 2, 2, "1 RU × 2 · OOB/BMC",
        "랙 관리 및 텔레메트리 스위치", {slots: 2});
      if (c.inRack) {
        addMod("oem-cdu-err", "overflow", "In-rack CDU (장착 불가)", c.count, Math.max(4, c.occOU),
          "OEM 전용 캐비닛 슬롯 없음", "GB200/GB300 NVL72는 행 공유 In-row CDU를 사용해야 합니다.", {isOverflow: true});
      }
    } else if (air) {
      addMod("dgx-servers", "compute_eight", "DGX H100 서버", r.nodes, r.nodes * 8,
        "8 U × " + r.nodes + "대 · " + r.gpus + " GPU (공랭)",
        "서버당 " + nodePower + " · 130.45 kg",
        {isCompute: true, slots: r.nodes, chipsPerSlot: 8, warnFromSlot: 4});
      addMod("dgx-svc", "service", "서비스·케이블 여유 공간", 1, 2, "2 U 가정",
        "공랭 통풍·rPDU 및 후면 배선 여유");
    } else if (profile === "mi355x") {
      const shelfFault = s.rkShelfFault !== "normal";
      addMod("mi-nodes", "compute_mi355x", "AMD MI355X DLC 노드", r.nodes, r.nodes * 4,
        "4 OU × " + r.nodes + "노드 · " + r.gpus + " GPU (288GB HBM3e)",
        "노드당 " + nodePower + " · 145 kg",
        {isCompute: true, slots: r.nodes, chipsPerSlot: 8});
      addMod("mi-shelves", "shelf", "Open Rack 전원 셸프", s.rkShelves, r.shelfOu,
        fmt(s.rkShelfOU, 1) + " OU × " + s.rkShelves + "대 · " + s.rkShelfKW + " kW DC",
        (shelfFault ? "N−1 검토 · 잔존 " + Math.max(0, s.rkShelves - 1) + "대 = " : "정상 N대 = ") + fmt(r.shelfCap, 1) + " kW DC",
        {slots: s.rkShelves, faultSlot: shelfFault ? s.rkShelves - 1 : -1, faultable: shelfFail});
      if (c.inRack && c.count > 0) {
        addMod("mi-cdu", "cdu", "In-rack CDU", c.count, c.occOU,
          fmt(s.cduRackOU, 1) + " OU × " + c.count + "대 · " + fmt(s.cduRackKg, 0) + " kg/대",
          "기준 " + fmt(s.cduRackKW, 0) + " kWth/대" + (s.coolFault === "unit" ? " · 1대 정지 조건" : ""),
          {slots: c.count, faultSlot: s.coolFault === "unit" ? c.count - 1 : -1, faultable: coolFail});
      }
      addMod("mi-tor", "tor", "관리 ToR · 매니폴드 예비", 1, 2, "2 OU · 16 kg",
        "Open Rack 상단 관리 스위치 및 분기 매니폴드 여유");
    } else {
      const trayH = r.trayOU || 4;
      const shelfFault = s.rkShelfFault !== "normal";
      addMod("liq-trays", "compute_liquid", r.gpusPerNode + "-GPU 커스텀 수랭 트레이", r.nodes, r.nodes * trayH,
        fmt(trayH, 1) + " OU × " + r.nodes + "트레이 · " + r.gpus + " GPU",
        "트레이당 " + nodePower,
        {isCompute: true, slots: r.nodes, chipsPerSlot: r.gpusPerNode});
      addMod("liq-su", "nvlink", "랙 Scale-up 스위치 트레이", 2, 2, "1 OU × 2대",
        "랙 내부 고속 scale-up 스위칭", {slots: 2});
      addMod("liq-leaf", "leaf", "로컬 Scale-out Leaf 스위치", 2, 2, "1 OU × 2대 · 32포트",
        "외부 spine 연결용 로컬 2-레일 leaf", {slots: 2});
      addMod("liq-shelves", "shelf", "Open Rack 전원 셸프", s.rkShelves, r.shelfOu,
        fmt(s.rkShelfOU, 1) + " OU × " + s.rkShelves + "대 · " + s.rkShelfKW + " kW DC",
        (shelfFault ? "N−1 검토 · 잔존 " + Math.max(0, s.rkShelves - 1) + "대 = " : "정상 N대 = ") + fmt(r.shelfCap, 1) + " kW DC",
        {slots: s.rkShelves, faultSlot: shelfFault ? s.rkShelves - 1 : -1, faultable: shelfFail});
      if (c.inRack && c.count > 0) {
        addMod("liq-cdu", "cdu", "In-rack CDU", c.count, c.occOU,
          fmt(s.cduRackOU, 1) + " OU × " + c.count + "대 · " + fmt(s.cduRackKg, 0) + " kg/대",
          "기준 " + fmt(s.cduRackKW, 0) + " kWth/대" + (s.coolFault === "unit" ? " · 1대 정지 조건" : ""),
          {slots: c.count, faultSlot: s.coolFault === "unit" ? c.count - 1 : -1, faultable: coolFail});
      }
      addMod("liq-frame", "service", "프레임·배관·예비 공간", 1, 2, "2 OU · 320 kg 프레임",
        "버스바·매니폴드 및 정비 여유");
    }

    const limitU = oem ? 38 : Math.max(1, r.spaceLimit);

    // System Row / Cluster layout metadata
    const totalRacks = s.racks;
    const maxVisibleRacks = 16;
    const condensed = totalRacks > maxVisibleRacks;
    const shownFront = condensed ? 12 : totalRacks;
    const omittedRacks = condensed ? totalRacks - shownFront : 0;
    const inRowCdus = c.useLiquid && !c.inRack ? Math.max(0, c.count) : 0;
    const shownCdus = Math.min(inRowCdus, 4);
    const netRacks = r.net.remoteSwitches > 0 ? Math.min(4, Math.max(1, Math.ceil(r.net.remoteSwitches / 16))) : 0;

    return {
      profile, oem, air, useLiquid: c.useLiquid, inRackCdu: c.inRack,
      nodes: r.nodes, racks: totalRacks, gpusPerRack: r.gpus, totalGpus: r.gpus * totalRacks,
      gpusPerNode: r.gpusPerNode, unitName: air ? "서버" : profile === "mi355x" ? "노드" : "트레이",
      spaceUnit: oem ? "RU" : r.spaceUnit,
      totalU, limitU, overflowU: oem ? (c.inRack ? c.occOU : 0) : Math.max(0, totalU - limitU),
      modules, loadFrac, workloadOk: q.workloadOk,
      feedFail, powerFail, coolFail, netFail, spaceFail, massFail, dgxWatch, shelfFail,
      powerRatio, shelfRatio, coolRatio, cduRatio, rowLiquidDesign: c.qRow,
      rackOp: q.rackOp, rackDesign: q.rackDesign, sysOp: q.sysOp, sysDesign: q.sysDesign,
      liquidDesign: r.liquidDesign, airDesign: r.airDesign, mass: q.mass,
      acLimit: s.acLimit, massLimit: s.massLimit,
      condensed, shownRacks: shownFront, omittedRacks,
      inRowCdus, shownCdus, cduFault: c.useLiquid && s.coolFault === "unit",
      netRacks, remoteSwitches: r.net.remoteSwitches, leafCount: r.net.leafCount, spineCount: r.net.spineCount,
      capRatio: w.capRatio ?? 1, isCapped: w.hw.isCapped, opCap: w.hw.opCap
    };
  }

  function rackCaption(scene) {
    return scene.oem
      ? (scene.profile === "gb300" ? "GB300 NVL72" : "GB200 NVL72") + " · 72 GPU 고정 캐비닛 · 배치 예시"
      : scene.nodes + " " + scene.unitName + " · " + scene.gpusPerRack + " GPU · " + fmt(scene.totalU, 1) + " / " + fmt(scene.limitU, 1) + " " + scene.spaceUnit;
  }

  function rowCaption(scene) {
    const cooling = scene.inRowCdus ? "In-row CDU " + scene.inRowCdus + "대" : scene.inRackCdu ? "랙별 In-rack CDU" : "공랭";
    return "컴퓨트 " + scene.racks + "랙 (" + fmt(scene.totalGpus, 0) + " GPU)" +
      (scene.condensed ? " 중 " + scene.shownRacks + "랙 표시" : "") + " · " + cooling +
      (scene.inRowCdus > scene.shownCdus ? " 중 " + scene.shownCdus + "대 표시" : "") +
      (scene.remoteSwitches ? " · 외부 스위치 " + scene.remoteSwitches + "대" : "");
  }

  function captionHtml(text) {
    return text.split(" · ").map(part => "<span>" + esc(part) + "</span>").join(" · ");
  }

  function renderSingleRackSvg(scene, {colorMode = "parts", compact = false, showCaption = true} = {}) {
    const W = compact ? 340 : 440;
    const H = compact ? 370 : 410;
    const rackW = 92;
    const rackD = 76;
    const displayMaxU = Math.max(scene.limitU, scene.totalU, 10);
    const maxPxH = H - 122;
    const uPx = Math.min(9.5, maxPxH / displayMaxU);
    const frameH = scene.limitU * uPx;
    const ox = (W - (rackW + rackD) * COS) / 2 + 10;
    const oy = H - 72;

    const svg = [];
    // Soft floor shadow polygon
    const f0 = isoPt(-10, -8, 0, ox, oy, 1);
    const f1 = isoPt(rackW + 14, -8, 0, ox, oy, 1);
    const f2 = isoPt(rackW + 14, rackD + 12, 0, ox, oy, 1);
    const f3 = isoPt(-10, rackD + 12, 0, ox, oy, 1);
    svg.push('<polygon class="iso-floor" points="' + ptsStr([f0, f1, f2, f3]) + '"/>');

    // Back cabinet enclosure planes (interior floor, back wall, left wall)
    const bp = (x, y, z) => isoPt(x, y, z, ox, oy, 1);
    svg.push('<polygon points="' + ptsStr([bp(0, 0, 0), bp(rackW, 0, 0), bp(rackW, rackD, 0), bp(0, rackD, 0)]) + '" fill="#dce3eb" stroke="#8995a2" stroke-width="1"/>');
    svg.push('<polygon points="' + ptsStr([bp(0, rackD, 0), bp(rackW, rackD, 0), bp(rackW, rackD, frameH), bp(0, rackD, frameH)]) + '" fill="#eef2f6" stroke="#a6b2bf" stroke-width="0.9"/>');
    svg.push('<polygon points="' + ptsStr([bp(0, 0, 0), bp(0, rackD, 0), bp(0, rackD, frameH), bp(0, 0, frameH)]) + '" fill="#e5ebf1" stroke="#a6b2bf" stroke-width="0.9"/>');

    // Scale height ticks on back-left edge (0, mid, limit)
    if (!scene.oem) {
      const mid = Math.round(scene.limitU / 2);
      const ticks = [];
      if (frameH >= 15) ticks.push(0);
      if (Math.min(mid, scene.limitU - mid) * uPx >= 15) ticks.push(mid);
      ticks.push(scene.limitU);
      for (const u of ticks) {
        const t1 = bp(0, 0, u * uPx), t0 = [t1[0] - 8, t1[1]];
        svg.push('<line x1="' + t0[0].toFixed(1) + '" y1="' + t0[1].toFixed(1) + '" x2="' + t1[0].toFixed(1) + '" y2="' + t1[1].toFixed(1) + '" stroke="#73808e" stroke-width="1"/>');
        svg.push('<text class="iso-tick" x="' + (t0[0] - 4).toFixed(1) + '" y="' + (t0[1] + 3).toFixed(1) + '" text-anchor="end">' + u + " " + scene.spaceUnit + '</text>');
      }
    }

    // Rear vertical liquid cooling manifolds inside liquid-cooled racks
    if (scene.useLiquid) {
      const mTop = Math.min(frameH, scene.totalU * uPx);
      const s0 = bp(rackW - 3, rackD - 6, 4), s1 = bp(rackW - 3, rackD - 6, mTop);
      const r0 = bp(rackW - 3, rackD - 14, 4), r1 = bp(rackW - 3, rackD - 14, mTop);
      const pipeCls = scene.coolFail ? "iso-pipe-alert" : "";
      svg.push('<line class="iso-pipe-supply ' + pipeCls + '" x1="' + s0[0].toFixed(1) + '" y1="' + s0[1].toFixed(1) + '" x2="' + s1[0].toFixed(1) + '" y2="' + s1[1].toFixed(1) + '"/>');
      svg.push('<line class="iso-pipe-return ' + pipeCls + '" x1="' + r0[0].toFixed(1) + '" y1="' + r0[1].toFixed(1) + '" x2="' + r1[0].toFixed(1) + '" y2="' + r1[1].toFixed(1) + '"/>');
    }

    // Stack every module from bottom to top, splitting multi-slot chassis cleanly
    const inset = 4;
    const innerW = rackW - inset * 2;
    const innerD = rackD - inset * 2;
    for (const mod of scene.modules) {
      const slots = mod.slots || 1;
      const slotU = mod.heightU / slots;
      const drawIndividually = slots <= 18 && slotU * uPx >= 3.2;
      const renderCount = drawIndividually ? slots : 1;
      const stepU = mod.heightU / renderCount;

      for (let i = 0; i < renderCount; i++) {
        const z0U = mod.bottomU + i * stepU;
        const z1U = z0U + stepU;
        const isOver = mod.isOverflow || (!scene.oem && z1U > scene.limitU + 1e-6);
        const isFaultSlot = mod.faultSlot === i;
        const isWarnSlot = mod.warnFromSlot !== undefined && i >= mod.warnFromSlot;

        let pal = PALETTE[mod.kind] || PALETTE.service;
        if (isOver) pal = PALETTE.overflow;
        else if (isFaultSlot || (mod.faultable && colorMode === "health")) pal = PALETTE.shelf_fault;
        else if (colorMode === "health") {
          if (mod.isCompute) pal = heatColor(scene.powerRatio, scene.workloadOk);
          else if (mod.kind === "cdu") pal = heatColor(scene.cduRatio);
          else if (mod.kind === "shelf") pal = heatColor(scene.shelfRatio);
          else if (mod.kind === "leaf" || mod.kind === "nvlink") pal = scene.netFail ? PALETTE.overflow : PALETTE.leaf;
        } else if (mod.isCompute && !scene.workloadOk) {
          pal = PALETTE.unplaceable;
        } else if (isWarnSlot && colorMode === "parts") {
          pal = {top: "#e8c88d", front: "#c49446", side: "#8f692b", stroke: "#634619"};
        }

        const zPx = z0U * uPx;
        const hPx = Math.max(2.2, stepU * uPx - (renderCount > 1 ? 0.9 : 0.4));
        const slotIdxLabel = renderCount > 1 ? " #" + (i + 1) : "";
        const itemTitle = mod.name + slotIdxLabel + " · " + mod.spec;
        const infoPayload = esc(mod.name + slotIdxLabel + " | " + mod.spec + " | " + mod.detail + (isOver ? " · 공간 한도 초과!" : isFaultSlot ? " · 장애(정지) 가정" : isWarnSlot ? " · NVIDIA 권장 밀도 초과" : ""));

        const frontDetails = ({p, x, y, z, w: bw, h: bh}) => {
          const out = [];
          // Front status LED & GPU/grille markings when tall enough
          if (bh >= 4.2) {
            const ledColor = isOver || isFaultSlot ? "#ff4d3a"
              : !scene.workloadOk && mod.isCompute ? "#9aa3a0"
              : isWarnSlot ? "#f5b841"
              : mod.isCompute ? (scene.loadFrac > 0.65 ? "#7cf5b2" : "#a8e8c6")
              : "#d6f2e2";
            const lp = p(x + bw - 6, y, z + bh * 0.52);
            out.push('<circle cx="' + lp[0].toFixed(1) + '" cy="' + lp[1].toFixed(1) + '" r="' + Math.min(2.1, bh * 0.22).toFixed(1) + '" fill="' + ledColor + '"/>');
          }
          if (renderCount === 1 && slots > 1 && bh >= 8) {
            // Draw individual horizontal bay dividers when many servers/trays are stacked densely
            const steps = Math.min(slots, 40);
            for (let k = 1; k < steps; k++) {
              const dz = z + (bh * k) / steps;
              const d0 = p(x + 1, y, dz), d1 = p(x + bw - 1, y, dz);
              out.push('<line x1="' + d0[0].toFixed(1) + '" y1="' + d0[1].toFixed(1) + '" x2="' + d1[0].toFixed(1) + '" y2="' + d1[1].toFixed(1) + '" stroke="#ffffff" stroke-opacity="0.38" stroke-width="0.65"/>');
            }
          }
          if (mod.isCompute && bh >= 6.5) {
            // Subtle front vent / GPU bay ticks
            const bars = Math.min(mod.chipsPerSlot || 4, 8);
            const margin = 7;
            const span = (bw - margin * 2 - 8) / bars;
            for (let b = 0; b < bars; b++) {
              const bx = x + margin + b * span;
              const q0 = p(bx, y, z + bh * 0.28), q1 = p(bx + span * 0.62, y, z + bh * 0.28);
              const q2 = p(bx + span * 0.62, y, z + bh * 0.72), q3 = p(bx, y, z + bh * 0.72);
              out.push('<polygon points="' + ptsStr([q0, q1, q2, q3]) + '" fill="#0d2920" fill-opacity="0.22"/>');
            }
          }
          if (mod.kind === "shelf" && bh >= 4.5) {
            // 6 PSU module bays along shelf front
            for (let b = 1; b < 6; b++) {
              const bx = x + (bw * b) / 6;
              const l0 = p(bx, y, z + 0.8), l1 = p(bx, y, z + bh - 0.8);
              out.push('<line x1="' + l0[0].toFixed(1) + '" y1="' + l0[1].toFixed(1) + '" x2="' + l1[0].toFixed(1) + '" y2="' + l1[1].toFixed(1) + '" stroke="#4a3316" stroke-opacity="0.45" stroke-width="0.7"/>');
            }
          }
          return out.join("");
        };

        svg.push('<g class="iso-item" tabindex="0" role="button" data-iso-info="' + infoPayload + '" aria-label="' + esc(itemTitle) + '"><title>' + esc(itemTitle) + '</title>' +
          isoBox(inset, inset, zPx, innerW, innerD, hPx, ox, oy, 1, pal, {
            dashed: isOver || isFaultSlot,
            opacity: isOver ? 0.86 : 1,
            strokeWidth: isOver ? 1.1 : 0.75,
            frontDetails
          }) + '</g>');
      }
    }

    // Front cabinet wireframe pillars + top ceiling boundary
    const frStroke = scene.spaceFail ? "#bc2631" : "#5a6877";
    const c00 = bp(0, 0, 0), c01 = bp(0, 0, frameH);
    const c10 = bp(rackW, 0, 0), c11 = bp(rackW, 0, frameH);
    const c20 = bp(rackW, rackD, 0), c21 = bp(rackW, rackD, frameH);
    const c31 = bp(0, rackD, frameH);
    svg.push('<g class="iso-frame" stroke="' + frStroke + '" fill="none" pointer-events="none">' +
      '<line x1="' + c00[0].toFixed(1) + '" y1="' + c00[1].toFixed(1) + '" x2="' + c01[0].toFixed(1) + '" y2="' + c01[1].toFixed(1) + '" stroke-width="1.4"/>' +
      '<line x1="' + c10[0].toFixed(1) + '" y1="' + c10[1].toFixed(1) + '" x2="' + c11[0].toFixed(1) + '" y2="' + c11[1].toFixed(1) + '" stroke-width="1.6"/>' +
      '<line x1="' + c20[0].toFixed(1) + '" y1="' + c20[1].toFixed(1) + '" x2="' + c21[0].toFixed(1) + '" y2="' + c21[1].toFixed(1) + '" stroke-width="1.2"/>' +
      '<polygon points="' + ptsStr([c01, c11, c21, c31]) + '" stroke-width="' + (scene.spaceFail ? "1.9" : "1.3") + '"' + (scene.spaceFail ? ' stroke-dasharray="4 2"' : "") + '/>' +
      '</g>');

    // Air-cooled intake arrows on DGX H100
    if (scene.air) {
      for (const frac of [0.25, 0.55, 0.8]) {
        const z = Math.min(frameH, scene.totalU * uPx) * frac;
        const a0 = bp(-20, 12, z), a1 = bp(-4, 12, z);
        svg.push('<line class="iso-air-in" x1="' + a0[0].toFixed(1) + '" y1="' + a0[1].toFixed(1) + '" x2="' + a1[0].toFixed(1) + '" y2="' + a1[1].toFixed(1) + '"/>');
      }
    }

    const capText = rackCaption(scene);
    if (showCaption) svg.push('<text class="iso-scene-caption' + (scene.spaceFail ? " over" : "") + '" x="' + (W / 2) + '" y="' + (H - 12) + '" text-anchor="middle">' + esc(capText) + '</text>');

    return '<svg class="iso-svg" viewBox="0 0 ' + W + ' ' + (showCaption ? H : H - 12) + '" role="group" aria-label="단일 컴퓨트 랙 3D 아이소메트릭 내부 구성: ' + esc(capText) + '">' + svg.join("") + '</svg>';
  }

  function renderClusterRowSvg(scene, {colorMode = "parts", compact = false, showCaption = true} = {}) {
    const W = compact ? 440 : 620;
    const H = compact ? 340 : 410;
    const nShown = scene.shownRacks;
    const twoRow = nShown >= 9;
    const backCount = twoRow ? Math.ceil(nShown / 2) : 0;
    const frontCount = twoRow ? nShown - backCount : nShown;

    // Build ordered list of cabinets for a row: [left CDUs, compute racks, (ellipsis), right CDUs, network racks]
    const rackW = 24, rackD = 26, rackH = 66, gap = 4.5;
    const cduW = 18, netW = 22;
    const leftCdus = scene.shownCdus > 0 ? Math.ceil(scene.shownCdus / 2) : 0;
    const rightCdus = scene.shownCdus - leftCdus;

    // Assemble slots for back row and front row
    const backItems = [];
    const frontItems = [];
    if (twoRow) {
      for (let i = 0; i < backCount; i++) backItems.push({type: "compute", index: i + 1});
      for (let i = 0; i < leftCdus; i++) frontItems.push({type: "cdu", index: i + 1, fault: scene.cduFault && i === 0});
      for (let i = 0; i < frontCount; i++) frontItems.push({type: "compute", index: backCount + i + 1});
      if (scene.condensed) frontItems.push({type: "ellipsis", omitted: scene.omittedRacks});
      for (let i = 0; i < rightCdus; i++) frontItems.push({type: "cdu", index: leftCdus + i + 1, fault: false});
      for (let i = 0; i < scene.netRacks; i++) frontItems.push({type: "net", index: i + 1});
    } else {
      for (let i = 0; i < leftCdus; i++) frontItems.push({type: "cdu", index: i + 1, fault: scene.cduFault && i === 0});
      for (let i = 0; i < frontCount; i++) frontItems.push({type: "compute", index: i + 1});
      for (let i = 0; i < rightCdus; i++) frontItems.push({type: "cdu", index: leftCdus + i + 1, fault: false});
      for (let i = 0; i < scene.netRacks; i++) frontItems.push({type: "net", index: i + 1});
    }

    const itemWidth = it => it.type === "cdu" ? cduW : it.type === "net" ? netW : it.type === "ellipsis" ? 68 : rackW;
    const rowSpan = items => items.reduce((t, it) => t + itemWidth(it) + gap, 0);
    const maxSpan = Math.max(rowSpan(frontItems), rowSpan(backItems), rackW * 3);
    const aisleDepth = twoRow ? 74 : 0;

    // Fit the entire floor and leave the cabinet roofs clear for labels.
    const pad = 16;
    const overhead = rackH + (scene.spaceFail ? 8 : 0);
    const busHeight = overhead + 22, pipeHeight = overhead + 18;
    const span = maxSpan + rackD + aisleDepth;
    const worldW = (span + 4 * pad) * COS;
    const worldH = span * SIN + pad + busHeight;
    const sc = Math.min(2, (W - 8) / worldW, (H - 32) / worldH);
    const corners = [
      isoPt(-pad, -pad, 0, 0, 0, sc),
      isoPt(maxSpan + pad, -pad, 0, 0, 0, sc),
      isoPt(-pad, rackD + aisleDepth + pad, 0, 0, 0, sc),
      isoPt(maxSpan + pad, rackD + aisleDepth + pad, 0, 0, 0, sc),
      isoPt(0, rackD + aisleDepth, busHeight, 0, 0, sc),
      isoPt(maxSpan, 0, busHeight, 0, 0, sc)
    ];
    const minX = Math.min(...corners.map(c => c[0])), maxX = Math.max(...corners.map(c => c[0]));
    const minY = Math.min(...corners.map(c => c[1])), maxY = Math.max(...corners.map(c => c[1]));
    const ox = (W - (maxX - minX)) / 2 - minX;
    const oy = (H - 20 - (maxY - minY)) / 2 - minY;
    const p = (x, y, z) => isoPt(x, y, z, ox, oy, sc);

    const svg = [];

    // Datacenter raised floor grid
    const fl = [p(-pad, -pad, 0), p(maxSpan + pad, -pad, 0), p(maxSpan + pad, rackD + aisleDepth + pad, 0), p(-pad, rackD + aisleDepth + pad, 0)];
    svg.push('<polygon class="iso-hall-floor" points="' + ptsStr(fl) + '"/>');
    // Subtle raised-floor tile lines
    const tileStep = 28;
    for (let gx = 0; gx <= maxSpan + pad; gx += tileStep) {
      const a = p(gx, -pad, 0), b = p(gx, rackD + aisleDepth + pad, 0);
      svg.push('<line class="iso-hall-grid" x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '"/>');
    }
    for (let gy = 0; gy <= rackD + aisleDepth + pad; gy += tileStep) {
      const a = p(-pad, gy, 0), b = p(maxSpan + pad, gy, 0);
      svg.push('<line class="iso-hall-grid" x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '"/>');
    }

    // Cold aisle strip when 2 rows exist
    if (twoRow) {
      const ca = [p(0, rackD + 6, 0.2), p(maxSpan, rackD + 6, 0.2), p(maxSpan, aisleDepth - 6, 0.2), p(0, aisleDepth - 6, 0.2)];
      svg.push('<polygon class="iso-cold-aisle" points="' + ptsStr(ca) + '"/>');
    }

    const rackFailed = scene.powerFail || scene.coolFail || scene.spaceFail || scene.massFail;
    const band = scene.modules.find(mod => mod.kind === (scene.oem ? "nvlink" : "cdu"));
    let computePal = PALETTE["compute_" + scene.profile] || PALETTE.compute_liquid;
    if (!scene.workloadOk) computePal = PALETTE.unplaceable;
    else if (colorMode === "health") {
      computePal = rackFailed ? PALETTE.overflow : heatColor(Math.max(scene.powerRatio, scene.shelfRatio, scene.coolRatio, scene.cduRatio));
    }

    function drawRow(items, yOffset) {
      let cx = 0;
      let busStartX = null, busEndX = null, cduEndX = 0;

      for (let idx = 0; idx < items.length; idx++) {
        const it = items[idx];
        const iw = itemWidth(it);
        if (it.type === "compute") {
          if (busStartX === null) busStartX = cx + iw / 2;
          busEndX = cx + iw / 2;
        }
        if (it.type === "cdu") cduEndX = cx + iw;
        if (it.type === "ellipsis") {
          const ep = p(cx + iw * 0.5, yOffset + rackD * 0.5, rackH * 0.45);
          svg.push('<g class="iso-ellipsis"><circle cx="' + (ep[0] - 9).toFixed(1) + '" cy="' + (ep[1] - 4).toFixed(1) + '" r="2.2"/>' +
            '<circle cx="' + ep[0].toFixed(1) + '" cy="' + ep[1].toFixed(1) + '" r="2.2"/>' +
            '<circle cx="' + (ep[0] + 9).toFixed(1) + '" cy="' + (ep[1] + 4).toFixed(1) + '" r="2.2"/>' +
            '<text x="' + ep[0].toFixed(1) + '" y="' + (ep[1] - 12).toFixed(1) + '" text-anchor="middle">+' + it.omitted + '랙</text></g>');
        } else if (it.type === "compute") {
          const fillFrac = Math.min(1, scene.totalU / Math.max(scene.limitU, 1));
          const label = "컴퓨트 랙 #" + it.index + " | " + scene.gpusPerRack + " GPU (" + scene.nodes + " " + scene.unitName + ") | 운전 " +
            (scene.workloadOk ? fmt(scene.rackOp, 1) + " kW" : "배치 불가") + " / 설계 " + fmt(scene.rackDesign, 1) + " kW AC";
          // Cabinet shell + miniature server bays on front face
          const box = isoBox(cx, yOffset, 0, iw, rackD, rackH, ox, oy, sc, PALETTE.frame, {
            strokeWidth: scene.powerFail || scene.spaceFail ? 1.25 : 0.85,
            frontDetails: ({p: fp, x, y, z, w: bw, h: bh}) => {
              const inner = [];
              const activeH = Math.max(8, bh * fillFrac);
              // Miniature stacked server block fill on front
              const b0 = fp(x + 2, y, z + 2), b1 = fp(x + bw - 2, y, z + 2);
              const b2 = fp(x + bw - 2, y, z + activeH - 1), b3 = fp(x + 2, y, z + activeH - 1);
              inner.push('<polygon points="' + ptsStr([b0, b1, b2, b3]) + '" fill="' + computePal.front + '"/>');
              // Horizontal bay dividers representing actual node count (capped visually at 12 lines)
              const lines = Math.min(scene.nodes, 12);
              for (let k = 1; k < lines; k++) {
                const lz = z + 2 + ((activeH - 3) * k) / lines;
                const l0 = fp(x + 2.5, y, lz), l1 = fp(x + bw - 2.5, y, lz);
                inner.push('<line x1="' + l0[0].toFixed(1) + '" y1="' + l0[1].toFixed(1) + '" x2="' + l1[0].toFixed(1) + '" y2="' + l1[1].toFixed(1) + '" stroke="#ffffff" stroke-opacity="0.45" stroke-width="0.7"/>');
              }
              // Project the actual switch or CDU interval, clipped at the cabinet ceiling.
              if (band && band.bottomU < scene.limitU) {
                const bottom = z + bh * band.bottomU / scene.limitU;
                const top = z + bh * Math.min(1, (band.bottomU + band.heightU) / scene.limitU);
                const c0 = fp(x + 2, y, bottom), c1 = fp(x + bw - 2, y, bottom);
                const c2 = fp(x + bw - 2, y, top), c3 = fp(x + 2, y, top);
                const pal = colorMode === "health" && band.kind === "cdu"
                  ? (scene.coolFail ? PALETTE.overflow : heatColor(scene.cduRatio)) : PALETTE[band.kind];
                inner.push('<polygon points="' + ptsStr([c0, c1, c2, c3]) + '" fill="' + pal.front + '"/>');
              }
              // Status LED on top-right corner
              const led = fp(x + bw - 4, y, z + bh - 4);
              const ledCol = scene.powerFail || scene.spaceFail || scene.massFail ? "#e84430"
                : !scene.workloadOk ? "#8e9694"
                : scene.coolFail ? "#f0a030" : "#5be39d";
              inner.push('<circle cx="' + led[0].toFixed(1) + '" cy="' + led[1].toFixed(1) + '" r="1.9" fill="' + ledCol + '"/>');
              return inner.join("");
            }
          });
          // Overflow cap protruding above cabinet if space fails
          const overCap = scene.spaceFail
            ? isoBox(cx + 2, yOffset + 2, rackH, iw - 4, rackD - 4, 8, ox, oy, sc, PALETTE.overflow, {dashed: true, opacity: 0.85})
            : "";
          const topLbl = sc >= 0.72
            ? (() => {
                const tp = p(cx + iw * 0.5, yOffset + rackD * 0.5, rackH + (scene.spaceFail ? 10 : 1.5));
                return '<text class="iso-rack-tag" x="' + tp[0].toFixed(1) + '" y="' + tp[1].toFixed(1) + '" text-anchor="middle">R' + it.index + '</text>';
              })()
            : "";
          svg.push('<g class="iso-item" tabindex="0" role="button" data-iso-info="' + esc(label) + '" aria-label="컴퓨트 랙 ' + it.index + '"><title>컴퓨트 랙 #' + it.index + '</title>' + box + overCap + topLbl + '</g>');
        } else if (it.type === "cdu") {
          const pal = it.fault ? PALETTE.cdu_fault : colorMode === "parts" ? PALETTE.cdu
            : scene.coolFail ? PALETTE.overflow : heatColor(scene.cduRatio);
          const extra = scene.inRowCdus > scene.shownCdus && it.index === scene.shownCdus ? " (전체 " + scene.inRowCdus + "대)" : "";
          const label = "In-row CDU #" + it.index + extra + " | 행 공유 수랭 열교환기 | " +
            (it.fault ? "섀시 정지 (N−1 장애 검토)" : "운전") + " · 행 설계 액체 부하 " + fmt(scene.rowLiquidDesign) + " kWth (펌프열 포함)";
          const cduTop = p(cx + iw * 0.5, yOffset + rackD * 0.5, rackH * 0.96 + 1.5);
          svg.push('<g class="iso-item" tabindex="0" role="button" data-iso-info="' + esc(label) + '" aria-label="In-row CDU ' + it.index + '"><title>In-row CDU #' + it.index + '</title>' +
            isoBox(cx, yOffset, 0, iw, rackD, rackH * 0.96, ox, oy, sc, pal, {
              dashed: it.fault,
              frontDetails: ({p: fp, x, y, z, w: bw, h: bh}) => {
                const c0 = fp(x + bw * 0.5, y, z + bh * 0.55);
                return '<circle cx="' + c0[0].toFixed(1) + '" cy="' + c0[1].toFixed(1) + '" r="' + (4.2 * sc).toFixed(1) + '" fill="none" stroke="#e6f8fc" stroke-width="1.2"/>' +
                  '<circle cx="' + c0[0].toFixed(1) + '" cy="' + c0[1].toFixed(1) + '" r="' + (1.6 * sc).toFixed(1) + '" fill="#e6f8fc"/>';
              }
            }) + (sc >= 0.65 ? '<text class="iso-rack-tag" x="' + cduTop[0].toFixed(1) + '" y="' + cduTop[1].toFixed(1) + '" text-anchor="middle">' + (it.fault ? 'CDU!' : 'CDU') + '</text>' : '') + '</g>');
        } else if (it.type === "net") {
          const pal = scene.netFail ? PALETTE.netRack_fail : PALETTE.netRack;
          const remoteLeaves = scene.remoteSwitches - scene.spineCount;
          const label = "공유 네트워크 랙 #" + it.index + " (배치 예시) | 시스템 전체 외부 스위치 " + scene.remoteSwitches + "대 (Leaf " + remoteLeaves + " / Spine " + scene.spineCount + ") | " +
            (scene.netFail ? "포트·패브릭 한도 초과" : scene.spineCount ? "2단 scale-out 패브릭" : "단일 계층 Leaf");
          const netTop = p(cx + iw * 0.5, yOffset + rackD * 0.5, rackH * 0.92 + 1.5);
          svg.push('<g class="iso-item" tabindex="0" role="button" data-iso-info="' + esc(label) + '" aria-label="공유 네트워크 랙 ' + it.index + '"><title>공유 네트워크 랙 #' + it.index + '</title>' +
            isoBox(cx, yOffset, 0, iw, rackD, rackH * 0.92, ox, oy, sc, pal, {
              frontDetails: ({p: fp, x, y, z, w: bw, h: bh}) => {
                const rows = [];
                for (let s = 1; s <= 5; s++) {
                  const sz = z + bh * (0.14 * s + 0.1);
                  const a = fp(x + 3, y, sz), b = fp(x + bw - 3, y, sz);
                  rows.push('<line x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '" stroke="#dcebf7" stroke-width="1.2" stroke-dasharray="2 1.5"/>');
                }
                return rows.join("");
              }
            }) + (sc >= 0.65 ? '<text class="iso-rack-tag" x="' + netTop[0].toFixed(1) + '" y="' + netTop[1].toFixed(1) + '" text-anchor="middle">NET</text>' : '') + '</g>');
        }
        cx += iw + gap;
      }

      // Overhead power busway + liquid header pipes spanning the row
      if (busStartX !== null && busEndX !== null) {
        const b0 = p(Math.max(0, busStartX - 10), yOffset + rackD * 0.35, busHeight);
        const b1 = p(busEndX + 10, yOffset + rackD * 0.35, busHeight);
        svg.push('<line class="iso-busway' + (scene.powerFail ? " alert" : "") + '" x1="' + b0[0].toFixed(1) + '" y1="' + b0[1].toFixed(1) + '" x2="' + b1[0].toFixed(1) + '" y2="' + b1[1].toFixed(1) + '"/>');
        if (scene.useLiquid) {
          const pipeEnd = Math.max(cduEndX, busEndX + 8);
          const p0 = p(0, yOffset + rackD * 0.72, pipeHeight);
          const p1 = p(pipeEnd, yOffset + rackD * 0.72, pipeHeight);
          const r0 = p(0, yOffset + rackD * 0.85, pipeHeight);
          const r1 = p(pipeEnd, yOffset + rackD * 0.85, pipeHeight);
          const cls = scene.coolFail ? " iso-pipe-alert" : "";
          svg.push('<line class="iso-pipe-supply' + cls + '" x1="' + p0[0].toFixed(1) + '" y1="' + p0[1].toFixed(1) + '" x2="' + p1[0].toFixed(1) + '" y2="' + p1[1].toFixed(1) + '"/>');
          svg.push('<line class="iso-pipe-return' + cls + '" x1="' + r0[0].toFixed(1) + '" y1="' + r0[1].toFixed(1) + '" x2="' + r1[0].toFixed(1) + '" y2="' + r1[1].toFixed(1) + '"/>');
        }
      }
    }

    if (twoRow) {
      drawRow(backItems, aisleDepth);
      if (scene.useLiquid) {
        const bS0 = p(0, rackD * 0.72, pipeHeight), bS1 = p(0, aisleDepth + rackD * 0.72, pipeHeight);
        const bR0 = p(0, rackD * 0.85, pipeHeight), bR1 = p(0, aisleDepth + rackD * 0.85, pipeHeight);
        const cls = scene.coolFail ? " iso-pipe-alert" : "";
        svg.push('<line class="iso-pipe-supply' + cls + '" x1="' + bS0[0].toFixed(1) + '" y1="' + bS0[1].toFixed(1) + '" x2="' + bS1[0].toFixed(1) + '" y2="' + bS1[1].toFixed(1) + '"/>');
        svg.push('<line class="iso-pipe-return' + cls + '" x1="' + bR0[0].toFixed(1) + '" y1="' + bR0[1].toFixed(1) + '" x2="' + bR1[0].toFixed(1) + '" y2="' + bR1[1].toFixed(1) + '"/>');
      }
    }
    drawRow(frontItems, 0);

    const capText = rowCaption(scene);
    if (showCaption) svg.push('<text class="iso-scene-caption" x="' + (W / 2) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(capText) + '</text>');

    return '<svg class="iso-svg' + (sc < 1.15 ? ' iso-dense' : '') + '" viewBox="0 0 ' + W + ' ' + (showCaption ? H : H - 20) + '" role="group" aria-label="시스템 전체 3D 아이소메트릭 배치: ' + esc(capText) + '">' + svg.join("") + '</svg>';
  }

  function mount(root, {onScaleChange, embedded = false} = {}) {
    root.classList.add("iso-root");
    if (!embedded) root.classList.add("card");
    else root.classList.add("iso-embedded");
    root.innerHTML = `
      <div class="mhead iso-head">
        ${embedded ? "" : "<div><h2>실시간 아이소메트릭 서버·랙 구성</h2><p>플랫폼 규모(랙당 장비 수·시스템 랙 수), 셸프, CDU 설정이 바뀔 때마다 3D 랙 내부와 행 전체 배치가 즉시 갱신됩니다.</p></div>"}
        <div class="iso-toolbar">
          <div class="iso-steppers" role="group" aria-label="규모 빠른 조정">
            <div class="iso-step" data-step-wrap="nodes">
              <span>랙당 장비</span>
              <button type="button" data-iso-step="nodes" data-delta="-1" aria-label="랙당 장비 1 감소">−</button>
              <b data-iso-val="nodes"></b>
              <button type="button" data-iso-step="nodes" data-delta="1" aria-label="랙당 장비 1 증가">+</button>
            </div>
            <div class="iso-step" data-step-wrap="racks">
              <span>시스템 랙</span>
              <button type="button" data-iso-step="racks" data-delta="-1" aria-label="시스템 랙 1 감소">−</button>
              <b data-iso-val="racks"></b>
              <button type="button" data-iso-step="racks" data-delta="1" aria-label="시스템 랙 1 증가">+</button>
            </div>
          </div>
          <div class="iso-modes" role="group" aria-label="아이소메트릭 보기 모드">
            <button type="button" data-iso-view="split" aria-pressed="true">통합 (랙+행)</button>
            <button type="button" data-iso-view="rack" aria-pressed="false">단일 랙</button>
            <button type="button" data-iso-view="row" aria-pressed="false">행 전체</button>
          </div>
          <div class="iso-modes" role="group" aria-label="색상 표시 기준">
            <button type="button" data-iso-color="parts" aria-pressed="true">장비 구성</button>
            <button type="button" data-iso-color="health" aria-pressed="false">부하·제약</button>
          </div>
        </div>
      </div>
      <div class="iso-body">
        <div class="iso-stats"></div>
        <div class="iso-stage" data-view="split">
          <figure class="iso-pane" data-pane="rack">
            <figcaption>단일 컴퓨트 랙 3D 내부 적층</figcaption>
            <div class="iso-canvas" data-canvas="rack"></div>
            <div class="iso-caption" data-caption="rack" aria-hidden="true"></div>
          </figure>
          <figure class="iso-pane" data-pane="row">
            <figcaption>시스템 행 전체 · 공유 설비 3D 배치</figcaption>
            <div class="iso-canvas" data-canvas="row"></div>
            <div class="iso-caption" data-caption="row" aria-hidden="true"></div>
          </figure>
        </div>
        <div class="iso-readout" aria-live="polite">장비나 랙을 선택하면 구성과 전력·냉각 수치를 확인할 수 있습니다.</div>
        <div class="iso-legend"></div>
      </div>`;

    const find = sel => root.querySelector(sel);
    const stage = find(".iso-stage");
    const rackCanvas = find('[data-canvas="rack"]');
    const rowCanvas = find('[data-canvas="row"]');
    const readout = find(".iso-readout");
    const readoutPrompt = readout.textContent;
    const statsBar = find(".iso-stats");
    const legendBar = find(".iso-legend");
    let viewMode = "split";
    let colorMode = "parts";
    let lastState = null;
    let lastResult = null;
    let lastScene = null;

    function paint() {
      if (!lastState || !lastResult) return;
      const scene = buildScene(lastState, lastResult);
      lastScene = scene;
      if (readout.textContent !== readoutPrompt) readout.textContent = readoutPrompt;
      stage.dataset.view = viewMode;
      // Use HTML captions so long summaries wrap instead of shrinking with the SVG.
      const options = {colorMode, compact: viewMode === "split", showCaption: false};
      if (viewMode !== "row") {
        rackCanvas.innerHTML = renderSingleRackSvg(scene, options);
        const caption = find('[data-caption="rack"]');
        caption.innerHTML = captionHtml(rackCaption(scene));
        caption.className = "iso-caption" + (scene.spaceFail ? " over" : "");
      }
      if (viewMode !== "rack") {
        rowCanvas.innerHTML = renderClusterRowSvg(scene, options);
        find('[data-caption="row"]').innerHTML = captionHtml(rowCaption(scene));
      }

      // Update live steppers
      const nodeVal = find('[data-iso-val="nodes"]');
      const rackVal = find('[data-iso-val="racks"]');
      nodeVal.textContent = scene.oem ? "18 고정" : scene.nodes + " " + scene.unitName;
      rackVal.textContent = scene.racks + " 랙";
      root.querySelectorAll('[data-iso-step="nodes"]').forEach(btn => {
        const d = Number(btn.dataset.delta);
        btn.disabled = scene.oem || (d < 0 && scene.nodes <= 1) || (d > 0 && scene.nodes >= 40);
      });
      root.querySelectorAll('[data-iso-step="racks"]').forEach(btn => {
        const d = Number(btn.dataset.delta);
        btn.disabled = (d < 0 && scene.racks <= 1) || (d > 0 && scene.racks >= 128);
      });

      // Summary chips
      const chips = [
        ["총 가속기", fmt(scene.totalGpus, 0) + " GPU", ""],
        ["랙당 장착", scene.oem ? "18 트레이 · 고정" : fmt(scene.totalU, 1) + " / " + fmt(scene.limitU, 1) + " " + scene.spaceUnit, scene.spaceFail ? "fail" : ""],
        ["랙 설계 AC", fmt(scene.rackDesign, 1) + " / " + fmt(scene.acLimit, 2) + " kW", scene.feedFail ? "fail" : ""],
        ["시스템 설계", fmt(scene.sysDesign, 1) + " kW AC", ""],
        ["냉각 방식", scene.useLiquid ? (scene.inRackCdu ? "In-rack CDU" : "In-row CDU × " + scene.inRowCdus) : "공랭 (Air)", scene.coolFail ? "fail" : ""]
      ];
      statsBar.innerHTML = chips.map(([k, v, cls]) =>
        '<div class="iso-stat ' + cls + '"><span>' + k + '</span><b>' + esc(v) + '</b></div>'
      ).join("");

      // Context-sensitive legend
      const keys = colorMode === "health"
        ? [
            ["#3e9a83", "여유 (<70%)"],
            ["#5ba474", "적정 (70–90%)"],
            ["#d19c48", "주의 (90–100%)"],
            [PALETTE.overflow.front, "한도 초과·제약 미충족"],
            [PALETTE.unplaceable.front, "워크로드 배치 불가"]
          ]
        : [
            scene.workloadOk
              ? [PALETTE["compute_" + scene.profile]?.front || "#488b6b", scene.oem ? "컴퓨트 트레이" : scene.air ? "DGX 서버" : "컴퓨트 노드·트레이"]
              : [PALETTE.unplaceable.front, "워크로드 배치 불가"],
            ...(scene.oem || scene.profile === "liquid" ? [[PALETTE.nvlink.front, "Scale-up 스위치"]] : []),
            ...(scene.useLiquid ? [[PALETTE.shelf.front, "전원 셸프"], [PALETTE.cdu.front, "CDU · 냉각수"]] : []),
            [PALETTE.netRack.front, "네트워크·스위치"],
            ...(scene.spaceFail || scene.shelfFail || scene.cduFault || scene.netFail || scene.powerFail || scene.coolFail ||
              scene.modules.some(m => m.faultSlot >= 0) ? [[PALETTE.overflow.front, "초과 / 장애(정지)"]] : [])
          ];
      legendBar.innerHTML = keys.map(([col, txt]) =>
        '<span><i style="background:' + col + '"></i>' + esc(txt) + '</span>'
      ).join("");
    }

    root.addEventListener("click", event => {
      const viewBtn = event.target.closest("[data-iso-view]");
      if (viewBtn) {
        viewMode = viewBtn.dataset.isoView;
        root.querySelectorAll("[data-iso-view]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.isoView === viewMode)));
        paint();
        return;
      }
      const colorBtn = event.target.closest("[data-iso-color]");
      if (colorBtn) {
        colorMode = colorBtn.dataset.isoColor;
        root.querySelectorAll("[data-iso-color]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.isoColor === colorMode)));
        paint();
        return;
      }
      const stepBtn = event.target.closest("[data-iso-step]");
      if (stepBtn && !stepBtn.disabled && typeof onScaleChange === "function" && lastState) {
        const key = stepBtn.dataset.isoStep;
        const delta = Number(stepBtn.dataset.delta);
        const max = key === "racks" ? 128 : 40;
        const next = Math.max(1, Math.min(max, Number(lastState[key]) + delta));
        if (next !== lastState[key]) onScaleChange({[key]: next});
        return;
      }
      const item = event.target.closest("[data-iso-info]");
      if (item) readout.textContent = item.dataset.isoInfo;
    });

    root.addEventListener("pointerover", event => {
      const item = event.target.closest("[data-iso-info]");
      if (item) readout.textContent = item.dataset.isoInfo;
    });

    root.addEventListener("focusin", event => {
      const item = event.target.closest("[data-iso-info]");
      if (item) readout.textContent = item.dataset.isoInfo;
    });

    root.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const item = event.target.closest("[data-iso-info]");
      if (item) {
        event.preventDefault();
        readout.textContent = item.dataset.isoInfo;
      }
    });

    function update(s, q) {
      lastState = s;
      lastResult = q;
      paint();
    }

    return {update, getScene: () => lastScene};
  }

  window.PAIsometric = {mount, buildScene, renderSingleRackSvg, renderClusterRowSvg};
})();
