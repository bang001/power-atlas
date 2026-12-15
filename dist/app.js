(() => {
"use strict";
const byId=id=>document.getElementById(id);
const labels={gb300:"GB300 NVL72",nvl:"GB200 NVL72",mi355x:"AMD MI355X",eight:"DGX H100",liquid:"사용자 정의 트레이"};
const isCabinet=p=>p==="nvl"||p==="gb300";
const isOpenRack=p=>p==="liquid"||p==="mi355x";
const phaseLabel={prefill:"프리필",decode:"디코드",mix:"시간 가중 혼합",idle:"유휴"};
const color=["#899BAD","var(--pa-accent-strong)","var(--pa-accent)","#F7B041","#BC7441","#AD88C4","#735AA4","#64B7CF","#287685"];
const statLabels=window.PATerms.states;
const EPS=window.PATerms.eps;
const siteKeys=["singleFeed","sharedFeed","footShare","footLimit","netDemand","netAvail","transportHt","clearHt","calFlop","calHBM","calLink"];
const custKeys=["custGpuTdp","custGpuIdle","custGpuMem","custGpuBw","custGpuTflops","custGpuLinkBw","custGpusPerTray","custTrayOU","custTrayKg","custCapturePct"];
const nullableKeys=[...siteKeys,...custKeys];
const siteDefaults=Object.fromEntries(siteKeys.map(key=>[key,null]));
const sharedWorkKeys=["model","phase","mixPrefill","contextTokens","batch","weightBits","kvBits","computePrecision","sparseTopK","shards","expertSkew"];
const perPlatformWorkKeys=["gpuPowerCapW","capInDesign"];
const formIds=[...new Set([...sharedWorkKeys,...perPlatformWorkKeys,...custKeys,...Object.keys(PARack.defaults),...Object.keys(PACool.defaults),...siteKeys,
  "nodes","racks","acLimit","spaceLimit","massLimit"])];
const format=(v,d=2)=>Number.isFinite(v)?v.toLocaleString("ko-KR",{maximumFractionDigits:d}):"—";
const esc=x=>String(x).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
const put=(id,value)=>{byId(id).innerHTML=value;};
const tabular=(heads,rows)=>'<table><thead><tr>'+heads.map(c=>'<th>'+c+'</th>').join("")+'</tr></thead><tbody>'+rows.map(cells=>'<tr>'+cells.map(c=>'<td>'+c+'</td>').join("")+'</tr>').join("")+'</tbody></table>';
const statusChip=st=>'<b class="tag '+st+'">'+statLabels[st]+'</b>';
function make(profile) {
  const extra=profile==="gb300"
    ?{gpuPowerCapW:1400,cduRowKW:600,branchFlow:200,primaryFlow:1000,airBudget:35}
    :profile==="nvl"
      ?{gpuPowerCapW:1400}
      :profile==="mi355x"
        ?{gpuPowerCapW:1400,rkShelves:4,rkShelfKW:33,branchFlow:150,primaryFlow:700,airBudget:30}
        :profile==="liquid"
          ?{gpuPowerCapW:700,branchFlow:100,primaryFlow:450,airBudget:25}
          :{gpuPowerCapW:700,airBudget:50,plantAir:220};
  return {...PAWork.defaults,...PACool.defaults,...PARack.defaults,...PARack.presets[profile],...siteDefaults,...extra,
    profile,racks:4,phase:"prefill",model:"deepseek_v41_flash",sparseTopK:512};
}
const scenarios=Object.fromEntries(Object.keys(labels).map(p=>[p,make(p)]));
const lastValid=Object.fromEntries(Object.keys(labels).map(p=>[p,make(p)]));
let current="gb300",tab="overview";
let currentSnapshot=null,lastRenderState=null,lastRenderResult=null;
let graphViews,lastGraphSignature="";
let isoOverview=null,isoRack=null;
let checkFilter="all",rackView="iso";
put("workControls",PAWork.renderControls());
put("coolControls",PACool.renderControls());put("rackControls",PARack.renderControls());
function setControls(s) {
  for(const id of formIds){
    const el=byId(id);
    if(el.type==="checkbox") el.checked=Boolean(s[id]);
    else el.value=s[id]??"";
  }
}
function getValue(id) {
  const el=byId(id);
  if(el.type==="checkbox") return Boolean(el.checked);
  if(el.type==="number") return el.value===""?null:el.valueAsNumber;
  if(["shards","weightBits","kvBits","sparseTopK","expertSkew","rkOversub","rkShelfKW"].includes(id))return Number(el.value);
  return el.value;
}
function fieldDisabled(id,s) {
  if(id==="nodes" || id==="spaceLimit")return isCabinet(s.profile);
  if(["rkShelves","rkShelfFault","rkShelfKW","rkShelfOU","rkShelfKg"].includes(id))return !isOpenRack(s.profile);
  if(custKeys.includes(id))return s.profile!=="liquid";
  if(id==="sparseTopK")return !PAWork.models[s.model]?.hasIndexer;
  if(id==="expertSkew")return !(PAWork.models[s.model]?.experts>0);
  if(id==="mixPrefill")return s.phase!=="mix";
  if(Object.hasOwn(PACool.defaults,id)){
    if(s.profile==="eight")return !["airBudget","plantAir","coolMargin"].includes(id);
    if(id==="cduRowKW")return s.cduPlace!=="row";
    if(["cduRackKW","cduRackOU","cduRackKg"].includes(id))return s.cduPlace!=="rack";
  }
  return false;
}
function adapt(s) {
  byId("modelSizeMeta").textContent=byId("model").selectedOptions[0]?.dataset.size||"";
  const precMeta=byId("precisionMeta");
  if(precMeta) precMeta.textContent=(s.profile==="eight" && s.computePrecision==="fp4")?"H100은 네이티브 FP4 미지원 · FP8 계수 적용":"";
  const capMeta=byId("capMeta");
  if(capMeta){
    const rated=s.profile==="liquid"?(Number(s.custGpuTdp)>0?Number(s.custGpuTdp):700):(PAWork.hwProfiles?.[s.profile]?.cap||700);
    const idle=s.profile==="liquid"?Math.min(Number(s.custGpuIdle)>0?Number(s.custGpuIdle):90,Math.max(10,rated-10)):(PAWork.hwProfiles?.[s.profile]?.idle||90);
    if(Number.isFinite(s.gpuPowerCapW) && s.gpuPowerCapW>rated+1e-6){
      capMeta.textContent="정격 "+format(rated,0)+" W 초과 · 계산 시 "+format(rated,0)+" W로 클램프";
    } else if(Number.isFinite(s.gpuPowerCapW) && s.gpuPowerCapW<idle+10){
      capMeta.textContent="유휴("+format(idle,0)+" W) 근접 · 최소 "+format(idle+10,0)+" W로 클램프";
    } else if(Number.isFinite(s.gpuPowerCapW) && s.gpuPowerCapW<rated-1e-6){
      capMeta.textContent="정격 "+format(rated,0)+" W 대비 "+format(100*s.gpuPowerCapW/rated,0)+"% 제한";
    } else {
      capMeta.textContent="";
    }
  }
  const cab=isCabinet(s.profile),air=s.profile==="eight",mi=s.profile==="mi355x",openRk=isOpenRack(s.profile);
  byId("cfgCustomHw").hidden=s.profile!=="liquid";
  const setHidden=(id,hide)=>{const el=byId(id);if(el)el.hidden=Boolean(hide);};
  setHidden("lbl-sparseTopK",!PAWork.models[s.model]?.hasIndexer);
  setHidden("lbl-expertSkew",!(PAWork.models[s.model]?.experts>0));
  setHidden("lbl-mixPrefill",s.phase!=="mix");
  setHidden("rkShelfGroup",!openRk);
  setHidden("rkOemNotice",openRk);
  setHidden("coolLiquidGroup",air);
  setHidden("coolAirNotice",!air);
  setHidden("lbl-cduRowKW",air || s.cduPlace!=="row");
  for(const cid of ["lbl-cduRackKW","lbl-cduRackOU","lbl-cduRackKg"])setHidden(cid,air || s.cduPlace!=="rack");
  const siteDone=[
    s.singleFeed!==null,
    s.sharedFeed!==null,
    s.transportHt!==null && s.clearHt!==null,
    s.footShare!==null && s.footLimit!==null,
    s.netDemand!==null && s.netAvail!==null
  ].filter(Boolean).length;
  const siteProg=byId("siteProgress");
  if(siteProg){siteProg.textContent=siteDone+"/5";siteProg.dataset.done=String(siteDone===5);}
  byId("nodeLabel").querySelector("span").textContent=cab?"랙당 컴퓨트 트레이 (고정)":"랙당 "+(air?"DGX 서버 수":mi?"MI355X 노드 수":"트레이 수");
  byId("spaceLabel").querySelector("span").textContent=cab?"전용 캐비닛 (고정)":air?"19인치 랙 가용 높이 (U)":"Open Rack 가용 높이 (OU)";
  for(const opt of byId("cduPlace").options) opt.disabled=opt.value==="rack" && cab;
  for(const id of formIds)byId(id).disabled=fieldDisabled(id,s);
  for(const b of document.querySelectorAll("[data-profile]"))b.setAttribute("aria-pressed",String(b.dataset.profile===s.profile));
}
function numericCheck(key,name,need,limit,unit,scope,detail,advisory=false) {
  let state="unknown";
  if(Number.isFinite(need)&&Number.isFinite(limit))state=need<=limit+EPS?"pass":advisory?"watch":"fail";
  return {key,name,need,limit,unit,scope,detail,state};
}
function scenario(s,w=PAWork.analyze(s)) {
  const r=PARack.evaluate(s,w),c=PACool.evaluate(s,r);
  const rackOp=r.rackOp+c.rackAux,rackDesign=r.rackDesign+c.rackAuxDesign;
  const shared=r.sharedOp+c.rowAux,sharedDesign=r.sharedDesign+c.rowAuxDesign;
  const sysOp=rackOp*s.racks+shared,sysDesign=rackDesign*s.racks+sharedDesign;
  const mass=r.mass+c.occKg,space=r.space+(isOpenRack(s.profile)?c.occOU:0);
  const equipment=[
    numericCheck("feed","랙 AC 피드",rackDesign,s.acLimit,"kW","랙","컴퓨트 랙·동일 PDU에 연결된 CDU"),
    numericCheck("space","장착 공간",space,r.spaceLimit,r.spaceUnit,"랙","장비·서비스 공간·랙 내부 CDU"),
    numericCheck("mass","운전 총중량",mass,s.massLimit,"kg","랙",isCabinet(s.profile)?"OEM 중량의 dry/wet 확인 필요":"프레임·설치 장비·랙 내부 CDU")];
  const workload=[
    numericCheck("hbm","상주 HBM 추정",w.mem.used,w.mem.cap,"GB","GPU","가중치 + KV·인덱스 + 런타임 예약"),
    numericCheck("ctx","기본 문맥 한도",s.contextTokens,w.model.context,"토큰","요청","공개 기본 설정")];
  // Every GPU runs the workload. A multi-node replica can span the installation,
  // so recalculate this boundary for each map point even when w is reused.
  const availableGpus=w.multiNode?r.gpus*s.racks:w.hw.domain;
  const replicas=Math.floor(availableGpus/s.shards), spare=availableGpus%s.shards;
  const domainScope=w.multiNode?"다중 노드 ("+w.replicaNodes+"노드)":s.profile==="mi355x"?"Infinity Fabric 도메인":"NVLink·scale-up 도메인";
  const domain=numericCheck("domain","Replica GPU 수",s.shards,availableGpus,"GPU",domainScope,
    w.multiNode?"다중 노드 분산 ("+w.replicaNodes+"노드 × "+w.hw.domain+" GPU · scale-out 통신 반영)"
      :"한 도메인을 균등 분할하거나 도메인 배수로 다중 노드 확장해야 함");
  domain.multiNode=w.multiNode;
  if(!w.fitsDomain || spare)domain.state="fail";
  if(!replicas && w.multiNode){
    domain.detail="설치된 전체 GPU 수("+availableGpus+"개)보다 replica GPU 수가 큼";
  } else if(replicas && spare){
    const inventory=w.multiNode?"설치된 "+availableGpus+" GPU":availableGpus+" GPU 도메인";
    domain.detail=inventory+"에 "+s.shards+" GPU replica "+replicas+"개 배치 시 "+spare+" GPU 유휴 발생 (무유휴 균등 분할 기준)";
  }
  workload.push(domain);
  if(isCabinet(s.profile) && c.inRack)equipment.push({name:"전용 랙 내부 추가 CDU",scope:"랙",unit:"",state:"fail",detail:"OEM 지정 슬롯 없음"});
  const rackScopes={dgxNode:"서버",dgxDensity:"랙",nvlDc:"랙",gb300Dc:"랙",customShelf:"랙",leafPorts:"leaf 스위치",fabricWidth:"레일"};
  for(const x of r.checks)equipment.push(numericCheck(x.key,x.label,x.need,x.cap,x.unit,rackScopes[x.key]||x.group,"",x.key==="dgxDensity"));
  equipment.push(...c.checks);
  const site=[
    numericCheck("feed1","단일 피드 장애 후 공급",rackDesign,s.singleFeed,"kW","랙","생존 피드의 실제 가용량과 부하 경로 확인"),
    numericCheck("feedShared","공유 네트워크·CDU 급전",sharedDesign,s.sharedFeed,"kW","행","공유 장비 입력의 합 · 개별 회로는 별도 검증"),
    numericCheck("clearHt","반입 경로 유효 높이",s.transportHt,s.clearHt,"mm","반입 경로","포장과 운반구 포함 높이, 동선 중 가장 낮은 개구부"),
    numericCheck("foot","최대 지점 반력",s.footShare==null?null:mass*9.80665/1000*s.footShare/100,s.footLimit,"kN","지지점","운전 총중량 × 최대 지점 분담률 × g"),
    numericCheck("net","혼잡 링크의 단방향 대역폭",s.netDemand,s.netAvail,"Gb/s","링크","같은 방향·시간창·고장 조건의 요구량과 실효량")];
  const base=[...workload,...equipment];
  const checks=[...base,...site], fail=checks.filter(x=>x.state==="fail"),watch=checks.filter(x=>x.state==="watch"),unknown=checks.filter(x=>x.state==="unknown");
  const workloadOk=w.ok && domain.state!=="fail";
  const inventoryIssue=w.multiNode && domain.state==="fail" ? domain.detail : "";
  return {s,w,r,c,rackOp,rackDesign,sysOp,sysDesign,mass,space,workload,equipment,base,site,checks,fail,watch,unknown,workloadOk,inventoryIssue};
}
const amount=(value,unit)=>Number.isFinite(value)?format(value)+" "+unit:"—";
function difference(x) {
  if(x.state==="unknown")return "—";
  if(!Number.isFinite(x.need)||!Number.isFinite(x.limit))return esc(x.detail||"—");
  if(x.key==="domain"){
    if(x.state==="pass")return "Replica "+(x.limit/x.need)+"개";
    if(x.need<=x.limit)return (x.limit%x.need)+" GPU 유휴 · 균등 분할 불가";
    if(!x.multiNode)return "도메인 배수 불일치";
  }
  const gap=x.limit-x.need;
  if(x.state==="fail" && x.unit==="°C" && Math.abs(gap)<EPS)return "양의 온도차 필요";
  const value=Math.abs(gap);
  const delta=(value>0 && value<0.005?"&lt;0.01":format(value))+" "+(x.unit==="°C"?"K":esc(x.unit));
  return delta+(gap<0?(x.key==="dgxDensity"?" 권장 초과":" 부족"):" 여유");
}
function displayChecks(checks) {
 return tabular(["항목","적용 범위","필요량","한도·가용량","차이","판정"],checks.map(x=>[
   '<span title="'+esc(x.detail||"")+'">'+esc(x.name)+'</span>',esc(x.scope),
   amount(x.need,x.unit),amount(x.limit,x.unit),difference(x),statusChip(x.state)]));
}
const verdictNames={workload:"워크로드 배치",equipment:"설비 예산",site:"현장 확인"};
function verdict(q,group) {
  const checks=q[group];
  const state=["fail","unknown","watch"].find(level=>checks.some(x=>x.state===level))||"pass";
  const concerns=checks.filter(x=>x.state===state);
  const unknown=checks.filter(x=>x.state==="unknown").length;
  const label=group==="workload"?(q.workloadOk?"배치 가능":"배치 불가"):statLabels[state];
  let detail=concerns.map(x=>x.name).join(" · ");
  if(state==="pass")detail=group==="workload"?"HBM · 도메인 · 문맥":group==="equipment"?"입력한 설계 한도 충족":"입력한 5개 현장 조건 충족";
  if(group==="site" && state==="unknown")detail="현장값 미확인 "+unknown+"건 / "+checks.length+"건";
  if(unknown && state!=="unknown")detail+=" · 확인 대기 "+unknown+"건";
  return {state,label,detail};
}
function overviewVerdicts(q) {
  return '<div class="verdict-grid">'+Object.entries(verdictNames).map(([group,name])=>{
    const v=verdict(q,group);
    return '<div class="state '+v.state+'"><span>'+name+'</span><strong>'+v.label+'</strong><small>'+esc(v.detail)+'</small></div>';
  }).join("")+'</div>';
}
function platformCompare(s) {
  const rows=[];
  const sharedWork=Object.fromEntries(sharedWorkKeys.map(k=>[k,s[k]]));
  for(const p of Object.keys(labels)) {
    const other=p===s.profile?{...s}:{...scenarios[p],...sharedWork,profile:p,racks:s.racks};
    const o=scenario(other);
    const states=Object.entries(verdictNames).map(([group,name])=>{
      const v=verdict(o,group);
      const context=v.state==="pass"?"":" · "+esc(v.detail);
      return '<div>'+name+' <b class="tag '+v.state+'">'+v.label+'</b>'+context+'</div>';
    }).join("");
    let energyText="— · 배치 불가";
    if(o.workloadOk){
      if(s.phase==="idle"){
        energyText="— · 유휴";
      } else {
        const ePre=o.w.pre.watts*o.w.pre.elapsed*s.shards/(s.batch*s.contextTokens);
        const eDec=o.w.decode.watts*o.w.decode.elapsed*s.shards/s.batch;
        energyText=s.phase==="prefill"
          ?format(ePre,3)+" J/입력"
          :s.phase==="decode"
            ?format(eDec,2)+" J/출력"
            :format(ePre,3)+" / "+format(eDec,2)+" J";
      }
    }
    const unitName=p==="eight"?"서버":p==="mi355x"?"노드":"트레이";
    const nameCell=p===s.profile?labels[p]+' <b class="tag">현재</b>':labels[p];
    rows.push([nameCell,o.r.gpus+" GPU / "+o.r.nodes+unitName,
      o.workloadOk?format(o.rackOp,1)+" kW":"— · 배치 불가",
      format(o.rackDesign,1)+" kW",format(o.r.liquidDesign,1)+" / "+format(o.r.airDesign,1),energyText,states]);
  }
  return tabular(["플랫폼","랙 구성","랙 운전 AC","랙 설계 AC","액체 / 공기 (kWth)¹","토큰당 GPU 에너지²","계산 판정"],rows)+
    '<p class="table-note">¹ 컴퓨트 랙 IT 열부하입니다. CDU 보조전력과 공유망 열은 냉각 화면의 행 전체 값에 포함됩니다. ² Replica GPU 보드 에너지 기준(혼합 단계는 입력/출력 토큰당 J)입니다. 각 행은 해당 플랫폼의 설비 예산과 전력캡을 사용합니다. 16·32·64 GPU 분산은 8-GPU 서버의 다중 노드 배수이며, 72-GPU NVL72는 유휴 없는 균등 분할 약수(1·2·4·8·12·18·24·36·72)를 기준으로 판정합니다.</p>';
}
function capacity(s,q) {
  const start='<article class="card capacity-panel"><div class="mhead">';
  if(isCabinet(s.profile)){
    const desc=s.profile==="gb300"
      ?"랙당 컴퓨트 트레이 18개 고정 · 72 GPU (B300 288GB HBM3e) · NVLink 5 도메인 1개"
      :"랙당 컴퓨트 트레이 18개 고정 · 72 GPU · NVLink 도메인 1개";
    return start+'<h2>고정 캐비닛 구성</h2><p>'+desc+'</p></div></article>';
  }
  const unit=s.profile==="eight"?"서버":s.profile==="mi355x"?"노드":"트레이";
  // Each candidate changes the installation in every compute rack, keeping the selected CDU and shelf counts.
  const evaluate=nodes=>scenario({...s,nodes},q.w);
  const blockers=candidate=>[...candidate.equipment,...candidate.site].filter(x=>x.state==="fail" || (x.key==="dgxDensity" && x.state==="watch"));
  const stepH=s.profile==="eight"?8:s.profile==="mi355x"?4:(q.r.trayOU||4);
  const upper=Math.min(40,Math.max(1,Math.floor(s.spaceLimit/stepH)));
  const maxFor=base=>{
    for(let n=upper;n>=1;n--){
      if(!blockers(scenario({...base,nodes:n},q.w)).length)return n;
    }
    return 0;
  };
  const best=maxFor(s);
  const hasFault=(isOpenRack(s.profile) && s.rkShelfFault!=="normal") || (s.profile!=="eight" && s.coolFault==="unit");
  const normalBest=hasFault?maxFor({...s,rkShelfFault:"normal",coolFault:"normal"}):best;
  const normalNote=hasFault && normalBest!==best?' (전체 정상 시 '+normalBest+'대/랙)':'';
  const limit='<p><strong>조건부 최대 '+best+'대/랙'+normalNote+'</strong> · 설비 예산과 입력한 현장 한도'+(s.profile==="eight"?' · NVIDIA 권장 밀도 포함':'')+'</p>';
  if(q.r.nodes>=40) {
    const pendingEquipment=q.equipment.filter(x=>x.state==="unknown").length;
    const pendingSite=q.site.filter(x=>x.state==="unknown").length;
    const header='<h2>다음 '+unit+'를 추가하면</h2><p>랙당 최대 입력(40대/랙)에 도달했습니다 · 셸프·CDU와 장애 조건 유지</p></div>';
    return start+header+'<div class="pad">'+limit+'<p>입력 가능한 최대 수량(40대/랙)입니다 · 확인 대기 · 장비 '+pendingEquipment+'건 / 현장 '+pendingSite+'건</p></div></article>';
  }
  const next=evaluate(q.r.nodes+1),bad=blockers(next);
  const pendingEquipment=next.equipment.filter(x=>x.state==="unknown").length;
  const pendingSite=next.site.filter(x=>x.state==="unknown").length;
  const header='<h2>다음 '+unit+'를 추가하면</h2><p>랙당 '+q.r.nodes+' → '+next.r.nodes+'대 · '+s.racks+'개 랙에 1대씩 추가 · 셸프·CDU와 장애 조건 유지</p></div>';
  const pending='확인 대기 · 장비 '+pendingEquipment+'건 / 현장 '+pendingSite+'건';
  const reason=bad.length?'<div class="tablebox">'+displayChecks(bad)+'</div>':'';
  const nextVerdict=bad.length?'다음 구성의 제한 항목 '+bad.length+'건':'다음 구성은 입력한 한도 이내';
  return start+header+'<div class="pad">'+limit+'<p>'+nextVerdict+' · '+pending+'</p></div>'+reason+'</article>';
}
function shortName(i){return ["기본 보드","선형 투영 등","Attention","DSA/CSA 인덱서","Dense·shared FFN","MoE 라우터","선택 expert","집합 통신","Expert dispatch/combine"][i]}
function coolingCompare(s,r,c,w,workloadOk=w.ok) {
  const op=PACool.evaluate(s,{...r,liquidDesign:r.liquidOp,airDesign:r.airOp,sharedDesign:r.sharedOp});
  const selected=c.checks.filter(x=>["cool-airrack","cool-airrow","cool-branch","cool-primary","cool-hx"].includes(x.key));
  const rows=selected.map(row=>{
    const a=op.checks.find(x=>x.key===row.key);
    return [row.name,Number.isFinite(row.limit)?format(row.limit,1)+" kWth":"확인 대기 · "+esc(row.detail),
      workloadOk?format(a.need,1)+" kWth · "+statLabels[a.state]:"배치 불가",format(row.need,1)+" kWth · "+statLabels[row.state]];
  });
  return '<h2>운전 부하와 설계 부하에서의 냉각 여유</h2><p>같은 유량과 CDU 구성에서 선택한 단계의 운전 부하와 동시 설계 부하를 대조합니다. 냉각 온도는 지정한 분기와 열교환기 경계의 값입니다.</p>'+
    '<div class="tablebox">'+tabular(["제약","가용량","현재 운전 부하","설계 부하"],rows)+'</div>';
}
function rackElevation(s,r,c) {
  const oem=isCabinet(s.profile), unit=r.spaceUnit;
  const trayH=r.trayOU||4;
  const computeTray=s.profile==="gb300"?"B300 컴퓨트 트레이":"컴퓨트 트레이";
  // Same bottom-to-top order as the interactive drawing. OEM heights show counts.
  const segments=oem?[
    {name:s.profile==="gb300"?"통합 MGX 프레임·배관":"통합 프레임·배관",h:1,count:1,color:"#A7B5C3"},
    {name:"하부 전원 셸프",h:4,count:4,color:"#F7B041"},
    {name:"하부 "+computeTray,h:8,count:8,color:"var(--pa-accent)"},
    {name:s.profile==="gb300"?"NVLink 5 스위치":"NVLink 스위치",h:9,count:9,color:"#735AA4"},
    {name:"상부 "+computeTray,h:10,count:10,color:"var(--pa-accent)"},
    {name:"상부 전원 셸프",h:4,count:4,color:"#F7B041"},
    {name:"관리 ToR",h:2,count:2,color:"#334D6D"}
  ]:s.profile==="eight"?[
    {name:"DGX H100 서버 × "+r.nodes,h:r.nodes*8,count:r.nodes,color:"var(--pa-accent)"},
    {name:"서비스 공간",h:2,count:1,color:"#A7B5C3"}
  ]:s.profile==="mi355x"?[
    {name:"MI355X DLC 노드 × "+r.nodes,h:r.nodes*4,count:r.nodes,color:"var(--pa-accent)"},
    {name:"전원 셸프 × "+s.rkShelves,h:r.shelfOu,count:s.rkShelves,color:"#F7B041"},
    ...(c.inRack&&c.count>0?[{name:"In-rack CDU × "+c.count,h:c.occOU,count:c.count,color:"#429AA6"}]:[]),
    {name:"관리 ToR·매니폴드 예비",h:2,count:1,color:"#A7B5C3"}
  ]:[
    {name:"컴퓨트 트레이 × "+r.nodes,h:r.nodes*trayH,count:r.nodes,color:"var(--pa-accent)"},
    {name:"Scale-up 스위치 × 2",h:2,count:2,color:"#735AA4"},
    {name:"Scale-out leaf × 2",h:2,count:2,color:"#334D6D"},
    {name:"전원 셸프 × "+s.rkShelves,h:r.shelfOu,count:s.rkShelves,color:"#F7B041"},
    ...(c.inRack&&c.count>0?[{name:"In-rack CDU × "+c.count,h:c.occOU,count:c.count,color:"#429AA6"}]:[]),
    {name:"프레임·배관·예비",h:2,count:1,color:"#A7B5C3"}
  ];
  const used=segments.reduce((t,seg)=>t+seg.h,0);
  const limit=oem?used:r.spaceLimit;
  const quantity=seg=>oem?seg.count+"개":format(seg.h,1)+" "+unit;
  const scaleMax=Math.max(limit,used,1);
  const over=!oem && used>limit+EPS;
  const W=176,H=240,left=40,right=162,top=14,bottom=226,bodyW=right-left,bodyH=bottom-top;
  const yAt=u=>bottom-(u/scaleMax)*bodyH;
  const parts=[];
  parts.push('<rect x="'+left+'" y="'+yAt(limit)+'" width="'+bodyW+'" height="'+(bottom-yAt(limit))+'" fill="#EEF0F2" stroke="var(--pa-line)" stroke-width="1.5" rx="3"/>');
  if(over){
    parts.push('<rect x="'+left+'" y="'+yAt(used)+'" width="'+bodyW+'" height="'+(yAt(limit)-yAt(used))+'" fill="#FCECE9" stroke="var(--pa-fail)" stroke-dasharray="3 2" stroke-width="1.2"/>');
  }
  let cursor=0;
  for(const seg of segments){
    if(seg.h<=0)continue;
    const y1=yAt(cursor+seg.h),y0=yAt(cursor),pxH=Math.max(1.5,y0-y1);
    parts.push('<rect x="'+(left+3)+'" y="'+(y1+0.5)+'" width="'+(bodyW-6)+'" height="'+Math.max(1,pxH-1)+'" fill="'+seg.color+'" rx="1.5"><title>'+esc(seg.name)+' ('+quantity(seg)+')</title></rect>');
    if(seg.count>1 && pxH/seg.count>=4.5){
      const step=pxH/seg.count;
      for(let i=1;i<seg.count;i++){
        const dy=(y1+i*step).toFixed(1);
        parts.push('<line x1="'+(left+4)+'" y1="'+dy+'" x2="'+(right-4)+'" y2="'+dy+'" stroke="#ffffff80" stroke-width="0.9"/>');
      }
    }
    cursor+=seg.h;
  }
  if(over){
    const limY=yAt(limit).toFixed(1);
    parts.push('<line x1="'+(left-5)+'" y1="'+limY+'" x2="'+(right+5)+'" y2="'+limY+'" stroke="var(--pa-fail)" stroke-width="1.8" stroke-dasharray="4 2"/>');
  }
  const tickSet=new Set(oem?[]:[limit]);
  if(!oem && bottom-yAt(limit)>=14)tickSet.add(0);
  if(over && yAt(limit)-yAt(used)>=14)tickSet.add(used);
  if(!oem && !over && limit>=10)tickSet.add(Math.round(limit/2));
  for(const t of tickSet){
    const ty=yAt(t).toFixed(1);
    const isOverTick=over && t===used;
    parts.push('<line x1="'+(left-4)+'" y1="'+ty+'" x2="'+left+'" y2="'+ty+'" stroke="'+(isOverTick?'var(--pa-fail)':'var(--pa-line)')+'" stroke-width="1"/>');
    parts.push('<text x="'+(left-7)+'" y="'+(Number(ty)+3.5).toFixed(1)+'" text-anchor="end" fill="'+(isOverTick?'var(--pa-fail)':'var(--pa-muted)')+'" font-size="10">'+(format(t,1))+'</text>');
  }
  const massTotal=r.mass+c.occKg;
  const summary=oem
    ?'OEM 전용 캐비닛 1대 · 운전 중량 '+format(massTotal,0)+' kg (참조)'
    :'점유 '+format(used,1)+' / '+format(limit,1)+' '+unit+(over?' ('+format(used-limit,1)+' '+unit+' 초과)':' (잔여 '+format(Math.max(0,limit-used),1)+' '+unit+')')+' · '+format(massTotal,0)+' kg';
  const legend=segments.slice().reverse().map(seg=>'<li><i aria-hidden="true" style="background:'+seg.color+'"></i><span>'+esc(seg.name)+'</span><b>'+quantity(seg)+'</b></li>').join("");
  const caption=oem?"구획 크기는 장비 수량에 비례합니다. OEM 장착 위치와 치수는 발주 구성의 제조사 도면에서 확인합니다.":"수직 길이는 "+unit+" 높이에 비례합니다. 실제 레일·슬롯 좌표와 연속 공간은 제조사 도면에서 확인합니다.";
  return '<div class="rack-elevation"><div class="re-visual"><svg class="re-svg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="랙 입면도 · '+esc(summary)+'">'+parts.join("")+'</svg></div>'+
    '<div class="re-meta"><p class="re-summary'+(over?' over':'')+'">'+esc(summary)+'</p><ul class="re-legend">'+legend+'</ul><p class="re-caption">'+caption+'</p></div></div>';
}
function rackDiagram(s,r,c) {
  const shelfMode=s.rkShelfFault==="normal"?"정상 N대":"N−1 검토";
  const oem=isCabinet(s.profile);
  const groups=oem
    ?[[s.profile==="gb300"?"B300 컴퓨트 트레이":"컴퓨트 트레이",18,"4 GPU/트레이","var(--pa-accent)"],[s.profile==="gb300"?"NVLink 5 스위치 트레이":"NVLink 스위치 트레이",9,"랙 scale-up","#735AA4"],["관리 ToR",2,"OOB 네트워크","#334D6D"],["전원 셸프",8,"N+N","#F7B041"]]
    :s.profile==="eight"
      ?[["DGX H100 서버",r.nodes,"8 GPU · 8U/서버","var(--pa-accent)"]]
      :s.profile==="mi355x"
        ?[["MI355X DLC 노드",r.nodes,"8 GPU · 4 OU/노드","var(--pa-accent)"],["전원 셸프",s.rkShelves,s.rkShelfKW+" kW DC/대 · "+shelfMode,"#F7B041"],...(c.inRack?[["In-rack CDU",c.count,format(s.cduRackOU,1)+" OU · "+format(s.cduRackKg,0)+" kg/대","#429AA6"]]:[])]
        :[["컴퓨트 트레이",r.nodes,r.gpusPerNode+" GPU · "+format(r.trayOU||4,1)+" OU/트레이","var(--pa-accent)"],["Scale-up 스위치",2,"랙 내부","#735AA4"],["Scale-out leaf",2,"랙 내부","#334D6D"],["전원 셸프",s.rkShelves,s.rkShelfKW+" kW DC/대 · "+shelfMode,"#F7B041"],...(c.inRack?[["In-rack CDU",c.count,format(s.cduRackOU,1)+" OU · "+format(s.cduRackKg,0)+" kg/대","#429AA6"]]:[])];
  const small=groups.map(([name,count,note,col])=>{
    let marks="";
    for(let i=0;i<count;i++)marks+='<i aria-hidden="true" style="background:'+col+'"></i>';
    return '<div class="bomgroup"><b>'+name+' <em>× '+count+'</em></b><div class="marks">'+marks+'</div><small>'+note+'</small></div>';
  }).join("");
  const diagramNote=oem?"OEM 전용 캐비닛의 장비별 수량 개념도입니다.":"왼쪽은 높이 비례 입면도, 오른쪽은 장비군별 수량입니다.";
  return '<div class="rackviz"><h2>랙 입면도와 장비 구성</h2><p>'+diagramNote+'</p>'+rackElevation(s,r,c)+'<div class="bomgrid">'+small+'</div><p class="hint">랙 외부에는 '+r.net.remoteSwitches+'대의 공유 패브릭 스위치'+(c.useLiquid&&!c.inRack?'와 행 단위 CDU '+c.count+'대':'')+'가 있습니다. 수량은 전체 '+s.racks+'개 컴퓨트 랙 기준입니다.</p></div>';
}

function renderPowerComposition(q) {
  const {r,c,s}=q;
  const axis=Math.max(q.sysDesign,q.workloadOk?q.sysOp:0);
  function bar(label,total,parts,available) {
    const totalLabel=available?format(total)+' <small>kW</small>':'배치 불가';
    const breakdown=available?parts.map(([name,value,style])=>{
      const caption=name+' '+format(value)+' kW';
      return '<i class="flow-'+style+'" style="width:'+(axis>0?100*value/axis:0)+'%" title="'+caption+'"></i>';
    }).join(''):'';
    const description=available?parts.map(([name,value])=>name+' '+format(value)+' kW').join(', '):'워크로드 배치 불가';
    return '<div class="flow-row"><div class="flow-label"><span>'+label+'</span><b>'+totalLabel+'</b></div>'+
      '<div class="flow-track" role="img" aria-label="'+description+'">'+breakdown+'</div></div>';
  }
  return bar('운전 추정',q.sysOp,[
    ['컴퓨트 랙 IT',r.rackOp*s.racks,'compute'],['공유 네트워크',r.sharedOp,'fabric'],['CDU 보조전력',c.rackAux*s.racks+c.rowAux,'cdu']
  ],q.workloadOk)+bar('설계 예산',q.sysDesign,[
    ['컴퓨트 랙 IT',r.rackDesign*s.racks,'compute'],['공유 네트워크',r.sharedDesign,'fabric'],['CDU 보조전력',c.rackAuxDesign*s.racks+c.rowAuxDesign,'cdu']
  ],true);
}

function ensureGraphViews(s,q) {
  if(!s || !q)return;
  if(!graphViews){
    const map=PAPhaseMap.mount(byId("phaseMap"),{
      onApply:applyGraphPoint,
      onPreview:point=>curves.preview(point)
    });
    const curves=PAFactorCurves.mount(byId("factorCurves"),{onInspectScale:x=>map.selectScale(x)});
    // Curves must receive the new base scenario before the map sends its selected point.
    graphViews=[curves,map,PAGpuRoofline.mount(byId("gpuRoofline"))];
  }
  const sig=JSON.stringify(s);
  if(sig!==lastGraphSignature || tab==="limits"){
    lastGraphSignature=sig;
    for(const view of graphViews)view.update(s,q,scenario);
  }
}
function applyIsoScale(overrides) {
  const s=scenarios[current];
  const allowed=isCabinet(s.profile)?["racks"]:["nodes","racks"];
  const entries=Object.entries(overrides);
  if(!entries.length || entries.some(([key,value])=>!allowed.includes(key)||!Number.isInteger(value)))return false;
  clearSharedQuery();
  for(const [key,value] of entries){
    s[key]=key==="racks"?Math.max(1,Math.min(128,value)):Math.max(1,Math.min(40,value));
  }
  setControls(s);
  render();
  return currentSnapshot!==null;
}
function ensureIsoViews(s,q,forceAll=false) {
  if(!s || !q || !window.PAIsometric)return;
  if(forceAll || tab==="overview"){
    const el=byId("isoView");
    if(el){
      if(!isoOverview)isoOverview=PAIsometric.mount(el,{onScaleChange:applyIsoScale});
      isoOverview.update(s,q);
    }
  }
  if(forceAll || (tab==="rack" && rackView==="iso")){
    const el=byId("rackIsoView");
    if(el){
      if(!isoRack)isoRack=PAIsometric.mount(el,{onScaleChange:applyIsoScale,embedded:true});
      isoRack.update(s,q);
    }
  }
}
function updateTabBadges(q) {
  const coolKeys=new Set(q.c.checks.map(c=>c.key));
  const rackChecks=[...q.equipment.filter(c=>!coolKeys.has(c.key)),...q.site];
  const tally=list=>{
    const fail=list.filter(c=>c.state==="fail").length;
    const watch=list.filter(c=>c.state==="watch").length;
    return fail?{count:fail,level:"fail"}:watch?{count:watch,level:"watch"}:null;
  };
  const map={
    overview:tally(q.checks),
    work:tally(q.workload),
    rack:tally(rackChecks),
    cool:tally(q.c.checks),
    limits:tally(q.checks)
  };
  for(const badge of document.querySelectorAll("[data-tab-badge]")){
    const info=map[badge.dataset.tabBadge];
    badge.hidden=!info;
    if(info){
      badge.textContent=String(info.count);
      badge.dataset.level=info.level;
      const description=(info.level==="fail"?"한도 초과 ":"검토 필요 ")+info.count+"건";
      badge.setAttribute("aria-label",description);
      badge.title=description;
    } else {
      badge.textContent="";
    }
  }
}
function updateProfileFits(s) {
  const sharedWork=Object.fromEntries(sharedWorkKeys.map(k=>[k,s[k]]));
  for(const dot of document.querySelectorAll("[data-fit]")){
    const p=dot.dataset.fit;
    if(!Object.hasOwn(labels,p))continue;
    const other=p===s.profile?s:{...scenarios[p],...sharedWork,profile:p,racks:s.racks};
    const o=scenario(other);
    const issues=[];
    for(const [group,name] of Object.entries(verdictNames)){
      const v=verdict(o,group);
      if(v.state==="pass" || (group==="site" && v.state==="unknown"))continue;
      issues.push((group==="workload"?"워크로드":name)+" "+v.label+" · "+v.detail);
    }
    dot.dataset.fitState=!o.workloadOk?"fail":issues.length?"warn":"ok";
    const button=dot.closest("[data-profile]")||dot;
    button.title=issues.length?issues.join(" / "):"현재 워크로드·설비 예산 충족";
    button.setAttribute("aria-description",button.title);
  }
}
function renderConstraints(q) {
  const checks=[...q.base,...q.site.filter(c=>c.state!=="unknown")];
  const issues=checks.filter(c=>c.state!=="pass");
  const list=checkFilter==="issues"?issues:checks;
  if(!list.length){
    put("constraint",'<p class="pad fine">입력된 조건 '+checks.length+'건을 모두 충족합니다.</p>');
  } else {
    put("constraint",displayChecks(list));
  }
  const issueCount=issues.length;
  for(const btn of document.querySelectorAll("[data-check-filter]")){
    btn.setAttribute("aria-pressed",String(btn.dataset.checkFilter===checkFilter));
    if(btn.dataset.checkFilter==="issues")btn.textContent="초과·검토만 ("+issueCount+")";
  }
}
function syncRackViewToggle() {
  const isoW=byId("rackIsoWrap"), elevW=byId("rackElevWrap");
  if(isoW)isoW.hidden=rackView!=="iso";
  if(elevW)elevW.hidden=rackView!=="elev";
  for(const btn of document.querySelectorAll("[data-rack-view]")){
    btn.setAttribute("aria-pressed",String(btn.dataset.rackView===rackView));
  }
}
function focusInvalidField(id) {
  const el=byId(id);
  if(!el)return;
  for(let node=el.parentElement;node;node=node.parentElement){
    if(node.tagName==="DETAILS")node.open=true;
  }
  el.scrollIntoView({block:"center",behavior:"smooth"});
  el.focus();
}
function render() {
  const s=scenarios[current]; adapt(s);
  let invalid="";
  for(const key of formIds){
    const el=byId(key);
    if(el.disabled) continue;
    if(el.type==="checkbox") continue;
    if(!el.validity.valid || (el.type==="number"&&!nullableKeys.includes(key)&&el.value==="")){invalid=key;break;}
  }
  const panelIds=["overview","limits","work","cool","rack","verify"];
  byId("invalid").hidden=!invalid;byId("kpis").hidden=!!invalid;
  for(const id of panelIds)byId(id).hidden=!!invalid || tab!==id;
  if(invalid){
    currentSnapshot=null;lastRenderState=null;lastRenderResult=null;
    for(const badge of document.querySelectorAll("[data-tab-badge]"))badge.hidden=true;
    for(const dot of document.querySelectorAll("[data-fit]")){
      dot.dataset.fitState="pending";
      const button=dot.closest("[data-profile]")||dot;
      button.title="입력값 수정 후 다시 계산합니다.";
      button.setAttribute("aria-description",button.title);
    }
    const fieldName=byId(invalid).closest("label").textContent.trim();
    put("invalid",'<span>다시 계산하려면 <strong>'+esc(fieldName)+'</strong> 입력 범위를 확인하세요.</span> <button type="button" class="inline-fix" data-focus-id="'+esc(invalid)+'">입력 항목으로 이동</button>');
    window.dispatchEvent(new CustomEvent("powerplan:invalid"));
    return;
  }
  lastValid[current]={...s};
  const q=scenario(s),{w,r,c}=q;
  lastRenderState=s;lastRenderResult=q;
  if(tab==="limits")ensureGraphViews(s,q);
  ensureIsoViews(s,q);
  const fullBom=[...r.bom,...(c.inRack&&c.count>0?[["In-rack CDU",c.count,"각 "+format(c.occOU/c.count,1)+" OU · "+format(c.occKg/c.count,1)+" kg"]]:[])];
  currentSnapshot={inputs:{...s},summary:{
    ok:q.workloadOk,gpuBoardOp:w.boardOp,gpuBoardDesign:w.boardDesign,
    rackOp:q.workloadOk?q.rackOp:null,rackDesign:q.rackDesign,sysOp:q.workloadOk?q.sysOp:null,sysDesign:q.sysDesign,
    mass:q.mass,space:q.space,spaceUnit:r.spaceUnit,
    liquidRowDesign:c.qRow,airRowDesign:c.qAirRow,bom:fullBom,
    checks:q.checks.map(check=>({...check}))
  }};
  put("powerComposition",renderPowerComposition(q));
  const kpi=(title,value,unit,hint,cls="")=>'<div class="kpi '+cls+'"><span>'+title+'</span><div class="kpi-reading"><b>'+value+'</b><em>'+unit+'</em></div><small>'+hint+'</small></div>';
  const precMetaTag=(PAWork.precisionLabels?.[w.hw.effectivePrecision]||"FP8")+(w.hw.isCapped?" · Cap "+format(w.hw.opCap,0)+"W":"");
  put("caseMeta",esc(w.model.name)+" · "+precMetaTag+" · "+phaseLabel[s.phase]+" · "+r.gpus*s.racks+" GPU");
  put("kpis",kpi("GPU 보드 · 운전 추정",format(w.boardOp,0),"W",q.workloadOk?"GPU 1개 · HBM 포함":"배치 조건 미충족 · 가상값")+
    kpi("컴퓨트 랙 · 운전",q.workloadOk?format(q.rackOp,1):"—","kW","랙 1대 · AC 입력")+
    kpi("시스템 · 운전",q.workloadOk?format(q.sysOp,1):"—","kW",s.racks+"랙 + 공유 장비 · AC","highlight")+
    kpi("컴퓨트 랙 · 설계",format(q.rackDesign,1),"kW","가용 AC "+format(s.acLimit,1)+" kW/랙"));
  put("status",overviewVerdicts(q)+capacity(s,q));
  const activeRows=w.rows.map((x,i)=>({...x,i})).filter(x=>x.watts>0);
  put("quickWork",'<div class="strip" role="img" aria-label="보드 전력 분해">'+activeRows.map(x=>'<i style="width:'+(100*x.watts/w.boardOp)+'%;background:'+color[x.i]+'"></i>').join("")+'</div><div class="keys">'+activeRows.map(x=>'<div class="key"><i style="background:'+color[x.i]+'"></i><span>'+shortName(x.i)+'</span><b>'+format(x.watts,1)+' W</b></div>').join("")+'</div>');
  const therm=(name,value,cls)=>'<div class="thermLine '+cls+'"><span>'+name+'</span><b>'+format(value,1)+' kWth</b><i><b style="width:'+(100*value/r.rackDesign)+'%"></b></i></div>';
  put("quickTherm",therm("액체 포집열",r.liquidDesign,"")+therm("공기 방출열",r.airDesign,"air")+
    '<p class="fine">'+esc(c.summary)+' · '+(c.useLiquid?"2차 공급 "+format(s.secondarySupply)+" °C, 분기 "+format(s.branchFlow)+" L/min · 열수지상 최소 "+format(s.secondaryRise>0?r.liquidDesign*60/(4.18*s.secondaryRise):null,1)+" L/min":"공랭 예산 "+format(s.airBudget)+" kWth/랙")+'</p>');
  put("compare",platformCompare(s));
  renderConstraints(q);
  updateTabBadges(q);
  updateProfileFits(s);
  syncRackViewToggle();
  const limSum=byId("limitsSummary");
  if(limSum && window.PAPhaseModel){
    const u=PAPhaseModel.usage(q).filter(x=>Number.isFinite(x.ratio)).sort((a,b)=>b.ratio-a.ratio)[0];
    const peakTxt=u?"최대 사용률 "+format(u.ratio*100,1)+"% ("+u.check.name+")":"사용률 산정 대기";
    limSum.textContent=peakTxt+" · 연산 상한 "+format(w.hw.compute/1e12,0)+" TFLOP/s";
  }
  const phaseRows=["prefill","decode"].map(p=>{
    const part=p==="prefill"?w.pre:w.decode;
    const z=scenario({...s,phase:p},{...w,boardOp:part.watts});
    const nt=s.batch*(p==="prefill"?s.contextTokens:1);
    const energy=part.watts*part.elapsed*s.shards/nt;
    const hyp=q.workloadOk?"":" (가상)";
    return [phaseLabel[p],format(part.watts,1)+" W"+hyp,format(z.r.nodeOp,2)+" kW "+z.r.nodeBoundary+hyp,
      q.workloadOk?format(z.rackOp,1)+" kW":"배치 불가",format(energy,3)+" J/"+(p==="prefill"?"입력":"출력")+" 토큰"+hyp];
  });
  const phaseMetrics=["GPU 1개","서버·트레이 1개","랙 운전 AC","Replica GPU 에너지"];
  const comparison=phaseMetrics.map((label,i)=>[label,phaseRows[0][i+1],phaseRows[1][i+1]]);
  put("phaseCompare",tabular(["측정 경계",phaseRows[0][0],phaseRows[1][0]],comparison)+'<p class="table-note">프리필은 입력 토큰당, 디코드는 출력 토큰당 에너지입니다. 단계별 모델 시간과 replica의 GPU 보드 전력으로 계산하며, 노드·시설 보조전력과 서비스 대기시간은 별도입니다.</p>');
  put("workResults",PAWork.renderResult(s,w,q.inventoryIssue));put("coolResults",coolingCompare(s,r,c,w,q.workloadOk)+PACool.renderResult(s,r,c,q.workloadOk));
  const elevWrap=byId("rackElevWrap");
  if(elevWrap)elevWrap.innerHTML=rackDiagram(s,r,c);
  put("rackResults",PARack.renderResult(s,r,c,q.workloadOk));
  put("sysRows",tabular(["경계","수량·범위","운전 추정","설계 예산"],[
    ["컴퓨트 랙 IT AC",s.racks+"대",format(r.rackOp*s.racks)+" kW"+(q.workloadOk?"":" (가상)"),format(r.rackDesign*s.racks)+" kW"],
    ["랙 CDU 보조전력",c.inRack?c.count*s.racks+"대":"0대",format(c.rackAux*s.racks)+" kW",format(c.rackAuxDesign*s.racks)+" kW"],
    ["공유 scale-out 네트워크",r.net.remoteSwitches+"개 스위치 및 원격 단자",format(r.sharedOp)+" kW",format(r.sharedDesign)+" kW"],
    ["In-row CDU 보조전력",c.useLiquid&&!c.inRack?c.count+"대":"0대",format(c.rowAux)+" kW",format(c.rowAuxDesign)+" kW"],
    ["시스템 입력 합계","상위 전력·냉동 설비 제외",q.workloadOk?format(q.sysOp)+" kW":"배치 불가 · 가상 "+format(q.sysOp)+" kW",format(q.sysDesign)+" kW"]]));
  put("siteChecks",displayChecks(q.site));
  put("commission",'<dl class="sitegrid"><dt>전원 경로와 정비</dt><dd>부품별 PDU·피드 연결, 상별 전류, 셸프·피드 고장 후 부하, 버스바 허용전류·전압강하, BBU 재충전과 순간 피크를 현장 단선도에 대조합니다.</dd><dt>기구·반입</dt><dd>현재 장착 '+format(q.space)+' '+r.spaceUnit+', 중량 '+format(q.mass,0)+' kg입니다. 정지·이동 하중, 무게중심, 엘리베이터, 도어·통로, 후면 호스와 케이블을 연결한 상태의 서비스 깊이를 확인합니다.</dd><dt>냉각 계통</dt><dd>공랭은 흡입 온도·재순환·팬 여유, 수랭은 1차 공급·필터 오염·분기 압력손실·누수 감지·차단 시 영향 범위를 현장 운전점에서 확인합니다.</dd><dt>인터커넥트</dt><dd>관리망·스토리지망의 별도 BOM, 케이블 길이·굽힘·광모듈과 양단 소모전력, 단일 레일 상실 후 혼잡을 검사합니다. 실제 MoE all-to-all과 KV 전송의 혼잡 링크는 fabric 카운터로 확인합니다.</dd></dl>');
  window.dispatchEvent(new CustomEvent("powerplan:result",{detail:{rackOp:q.workloadOk?q.rackOp:null,phase:s.phase,s}}));
}
function applyGraphPoint(overrides) {
  const s=scenarios[current];
  const allowed=[PAPhaseModel.xAxis(s).key,...PAPhaseModel.modes(s).map(mode=>mode.key)];
  const entries=Object.entries(overrides);
  if(!entries.length || entries.some(([key,value])=>!allowed.includes(key)||!Number.isFinite(value)))return false;
  return applyScenario({...s,...overrides});
}
function changeTab(key,focus=false,anchor=null) {
  tab=key;
  for(const b of document.querySelectorAll("[data-tab]")) {
    const on=b.dataset.tab===key;b.setAttribute("aria-selected",String(on));b.tabIndex=on?0:-1;if(focus&&on)b.focus();
  }
  if(["work","cool","rack"].includes(key)) {
    for(const pair of [["work","cfgWork"],["cool","cfgCool"],["rack","cfgRack"]])byId(pair[1]).open=key===pair[0];
  }
  render();
  if(anchor){
    const target=byId(anchor);
    if(target)requestAnimationFrame(()=>target.scrollIntoView({block:"start"}));
  }
}
const tabs=Array.from(document.querySelectorAll("[data-tab]"));
function navigateTab(key,focus=false) {
  history.replaceState(null,"",location.pathname+location.search+"#"+key);
  changeTab(key,focus);
}
function routeFromUrl() {
  const key=location.hash.slice(1);
  if(["phaseMap","factorCurves","gpuRoofline"].includes(key))return {tab:"limits",anchor:key};
  if(tabs.some(b=>b.dataset.tab===key))return {tab:key,anchor:key};
  return null;
}
tabs.forEach((b,i)=>{b.setAttribute("role","tab");b.setAttribute("aria-controls",b.dataset.tab);b.addEventListener("click",()=>navigateTab(b.dataset.tab));
  b.addEventListener("keydown",e=>{const d=e.key==="ArrowLeft"?-1:e.key==="ArrowRight"?1:0;if(d){e.preventDefault();navigateTab(tabs[(i+d+tabs.length)%tabs.length].dataset.tab,true);}});});
window.addEventListener("hashchange",()=>{
  const route=routeFromUrl();
  // Native navigation can scroll within the visible panel without resetting its preview.
  if(route && route.tab!==tab)changeTab(route.tab,false,route.anchor);
});
window.addEventListener("beforeprint",()=>{
  if(lastRenderState && lastRenderResult){
    ensureGraphViews(lastRenderState,lastRenderResult);
    ensureIsoViews(lastRenderState,lastRenderResult,true);
  }
});
document.addEventListener("click",event=>{
  const fix=event.target.closest("[data-focus-id]");
  if(fix){focusInvalidField(fix.dataset.focusId);return;}
  const cf=event.target.closest("[data-check-filter]");
  if(cf && lastRenderResult){
    checkFilter=cf.dataset.checkFilter;
    renderConstraints(lastRenderResult);
    return;
  }
  const rv=event.target.closest("[data-rack-view]");
  if(rv && lastRenderState && lastRenderResult){
    rackView=rv.dataset.rackView;
    syncRackViewToggle();
    if(rackView==="iso")ensureIsoViews(lastRenderState,lastRenderResult);
    return;
  }
  const analysisLink=event.target.closest('a[href="#analysis"]');
  if(analysisLink){
    event.preventDefault();
    const el=byId("analysis");
    el.focus({preventScroll:true});
    el.scrollIntoView({block:"start",behavior:"smooth"});
  }
});
function clearSharedQuery() {
  if(!location.search)return;
  try {
    const params=new URLSearchParams(location.search);
    if(!params.has("s"))return;
    params.delete("s");
    const qs=params.toString();
    history.replaceState(null,"",location.pathname+(qs?"?"+qs:"")+location.hash);
  } catch {}
}
document.querySelectorAll("[data-profile]").forEach(b=>b.addEventListener("click",()=>{
  const next=b.dataset.profile;if(next===current)return;
  clearSharedQuery();
  if(!byId("invalid").hidden)scenarios[current]={...lastValid[current]};
  const keep=Object.fromEntries(sharedWorkKeys.map(k=>[k,scenarios[current][k]]));
  const count=scenarios[current].racks;Object.assign(scenarios[next],keep,{racks:count});current=next;
  if(next==="liquid"){
    byId("cfgPlatform").open=true;
    byId("cfgCustomHw").open=true;
  }
  setControls(scenarios[current]);render();
}));
const modeNumberFields=["mixPrefill","cduRowKW","cduRackKW","cduRackOU","cduRackKg"];
function restoreInactiveEdits(s) {
  // Native validity is only available before adapt() disables the old controls.
  for(const key of modeNumberFields){
    const el=byId(key);
    if(el.disabled || !fieldDisabled(key,s) || (el.validity.valid && el.value!==""))continue;
    s[key]=lastValid[current][key];
    el.value=s[key]??"";
  }
}
function handleFieldUpdate(event) {
  const id=event.target.id;if(!formIds.includes(id))return;
  clearSharedQuery();
  const s=scenarios[current];
  const prevTdp=current==="liquid"?(s.custGpuTdp||700):null;
  s[id]=getValue(id);
  if(id==="phase" || id==="cduPlace")restoreInactiveEdits(s);
  if(id==="model"){
    const topK=PAWork.models[s.model]?.indexTopK;
    if(topK){s.sparseTopK=topK;byId("sparseTopK").value=topK;}
  }
  if(id==="custGpuTdp" && current==="liquid"){
    const nextTdp=s.custGpuTdp||700;
    if(Number.isFinite(nextTdp) && nextTdp>=50 && (s.gpuPowerCapW===prevTdp || s.gpuPowerCapW>nextTdp)){
      s.gpuPowerCapW=nextTdp;
      byId("gpuPowerCapW").value=nextTdp;
    }
  }
  render();
}
byId("inputs").addEventListener("input",handleFieldUpdate);
byId("inputs").addEventListener("change",event=>{if(event.target.type==="checkbox")handleFieldUpdate(event);});
byId("reset").addEventListener("click",()=>{clearSharedQuery();scenarios[current]=make(current);setControls(scenarios[current]);render();});
byId("legacyBtn").addEventListener("click",()=>{
  const slot=byId("legacySlot"),open=slot.childElementCount>0;
  if(open)slot.replaceChildren();
  else {const frame=document.createElement("iframe");frame.title="기존 8-GPU 트레이 계산기";frame.style="width:100%;height:850px;border:1px solid var(--pa-line);margin-top:15px";
    frame.src="legacy.html";slot.append(frame);}
  byId("legacyBtn").textContent=open?"기존 트레이 계산기 열기":"기존 트레이 계산기 닫기";
});
function applyScenario(inputs,{keepTab=true,preserveUrl=false}={}) {
  if(typeof inputs?.profile!=="string" || !Object.hasOwn(labels,inputs.profile))return false;
  const defaults=make(inputs.profile),next={...defaults};
  for(const key of formIds)if(Object.hasOwn(inputs,key))next[key]=inputs[key];
  if(next.profile==="liquid" && Object.hasOwn(inputs,"custGpuTdp") && Number.isFinite(next.custGpuTdp) && next.custGpuTdp>0 && !Object.hasOwn(inputs,"gpuPowerCapW")){
    next.gpuPowerCapW=next.custGpuTdp;
  }
  if(isCabinet(next.profile) && (next.nodes!==defaults.nodes || next.spaceLimit!==defaults.spaceLimit || next.cduPlace!=="row"))return false;
  for(const key of formIds){
    if(!Object.hasOwn(inputs,key))continue;
    const field=byId(key),value=next[key];
    if(value===null && fieldDisabled(key,next) && !nullableKeys.includes(key)){
      // Restore default for inactive blank fields so enabling them later stays valid.
      next[key]=defaults[key];
      continue;
    }
    if(field.type==="checkbox"){
      if(typeof value!=="boolean")return false;
    } else if(field.type==="number"){
      if(value===null && nullableKeys.includes(key))continue;
      if(!Number.isFinite(value))return false;
      // Use the same native min/max/step rules without touching the user's live input.
      const probe=field.cloneNode(false);
      probe.disabled=false;
      probe.valueAsNumber=value;
      if(!probe.validity.valid){
        // Older links could contain an out-of-range edit hidden by a mode switch.
        if(!modeNumberFields.includes(key) || !fieldDisabled(key,next))return false;
        next[key]=defaults[key];
      }
    } else if(typeof value!==typeof defaults[key] || !Array.from(field.options).some(option=>option.value===String(value)))return false;
  }
  if(!preserveUrl)clearSharedQuery();
  current=inputs.profile;
  scenarios[current]=next;
  setControls(next);
  render();
  if(!keepTab)navigateTab(tab==="limits"?"limits":"overview");
  return true;
}
const scenarioTool=window.PowerAtlasScenarios.mount({
  root:byId("scenarioTools"),read:()=>currentSnapshot,apply:applyScenario,defaultsFor:make
});
if(window.innerWidth<760){byId("cfgWork").open=false;byId("cfgPlatform").open=false;}
const initialRoute=routeFromUrl();
const hasSharedParam=new URLSearchParams(location.search).has("s");
const sharedInputs=hasSharedParam?window.PowerAtlasScenarios.readUrl?.(location.search):null;
if(sharedInputs && applyScenario(sharedInputs,{preserveUrl:true})){
  changeTab(initialRoute?initialRoute.tab:"overview",false,initialRoute?.anchor||null);
  scenarioTool?.notify?.("공유 링크의 시나리오 입력을 불러왔습니다.");
} else {
  setControls(scenarios[current]);
  changeTab(initialRoute?initialRoute.tab:"overview",false,initialRoute?.anchor||null);
  if(hasSharedParam){
    clearSharedQuery();
    scenarioTool?.notify?.("공유 링크의 시나리오가 올바르지 않아 기본 구성을 열었습니다.");
  }
}
})();
