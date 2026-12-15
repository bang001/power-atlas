(() => {
  "use strict";
  window.PATerms = {
    eps: 1e-8,
    states: {pass: "조건 충족", watch: "검토 필요", unknown: "확인 대기", fail: "초과"},
    groups: {power: "전원", cooling: "냉각", mechanical: "기구", network: "네트워크", workload: "워크로드", site: "현장"}
  };
  const defaults = {
    model:"llama",phase:"prefill",mixPrefill:50,contextTokens:8192,batch:8,
    weightBits:8,kvBits:16,computePrecision:"fp8",sparseTopK:2048,shards:8,expertSkew:1,
    gpuPowerCapW:null,capInDesign:false,
    custGpuTdp:null,custGpuIdle:null,custGpuMem:null,custGpuBw:null,custGpuTflops:null,custGpuLinkBw:null,custGpusPerTray:null
  };
  const precisionLabels = {bf16:"BF16",fp8:"FP8",fp4:"FP4"};
  const hwProfiles = {
    gb300:{
      idle:155,cap:1400,mem:288,domain:72,bandwidth:5.8e12,linkBW:5.5e11,netBW:1.0e11,
      hbmPJ:5.4,linkPJ:6.2,netPJ:11.0,
      precisions:{
        bf16:{compute:8.5e14,flopPJ:0.80},
        fp8:{compute:1.70e15,flopPJ:0.42},
        fp4:{compute:4.50e15,flopPJ:0.19}
      }
    },
    nvl:{
      idle:145,cap:1400,mem:186,domain:72,bandwidth:5.3e12,linkBW:5.5e11,netBW:5.0e10,
      hbmPJ:5.8,linkPJ:6.5,netPJ:12.0,
      precisions:{
        bf16:{compute:7.75e14,flopPJ:0.88},
        fp8:{compute:1.55e15,flopPJ:0.46},
        fp4:{compute:3.10e15,flopPJ:0.25}
      }
    },
    mi355x:{
      idle:150,cap:1400,mem:288,domain:8,bandwidth:5.8e12,linkBW:4.2e11,netBW:5.0e10,
      hbmPJ:5.5,linkPJ:7.0,netPJ:12.0,
      precisions:{
        bf16:{compute:8.0e14,flopPJ:0.84},
        fp8:{compute:1.60e15,flopPJ:0.44},
        fp4:{compute:3.20e15,flopPJ:0.24}
      }
    },
    eight:{
      idle:90,cap:700,mem:80,domain:8,bandwidth:2.25e12,linkBW:2.7e11,netBW:5.0e10,
      hbmPJ:7.2,linkPJ:8,netPJ:12.0,fp4Fallback:true,
      precisions:{
        bf16:{compute:2.65e14,flopPJ:1.48},
        fp8:{compute:5.3e14,flopPJ:0.78},
        fp4:{compute:5.3e14,flopPJ:0.78}
      }
    },
    liquid:{
      idle:90,cap:700,mem:80,domain:8,bandwidth:2.25e12,linkBW:2.7e11,netBW:1.25e10,
      hbmPJ:7.2,linkPJ:8,netPJ:12.0,
      precisions:{
        bf16:{compute:2.65e14,flopPJ:1.48},
        fp8:{compute:5.3e14,flopPJ:0.78},
        fp4:{compute:1.06e15,flopPJ:0.42}
      }
    }
  };
  const models = {
    deepseek_v41_flash:{
      name:"DeepSeek-V4.1-Flash",group:"2026 최신 오픈웨이트",
      kind:"CED · CSA2 희소 어텐션 · 384E MoE",attn:"csa2",hasIndexer:true,
      total:552,engram:196,active:16,activePre:8,blocks:40,preBlocks:20,h:5120,heads:64,kvHeads:1,head:512,
      indexHeads:32,indexDim:128,indexTopK:512,slidingWindow:128,
      encoderCsaLayers:18,encoderKvSources:3,decoderReindexLayers:4,candidateKeys:2048*8,
      ff:0,experts:384,moeBlocks:40,preMoeBlocks:20,top:6,shared:1,ef:2304,context:1048576,
      note:"552B 백본에는 선택한 가중치 정밀도를 적용하고, 별도 196B Engram 테이블은 공개 설정인 FP8로 GPU에 분산 상주시킵니다. 백본 활성량은 prefill 8B, decode 16B입니다. FP4 전역 캐시는 장문에서 토큰당 main KV 720 B와 인덱서 170 B이며, 각 층의 128토큰 FP8 윈도는 별도입니다. 인코더 인덱서 3개는 2:1 압축 문맥을, 디코더 첫 인덱서는 전체 문맥을 검사하고 후속 인덱서 4개는 최대 16,384개 후보를 검사합니다. Prefill은 인코더 주 경로 기준이며 마지막 윈도의 디코더 재실행, 후보 정렬, 호스트 오프로딩 및 비전·추측 디코딩 경로의 시간은 추정 범위 밖입니다.",
      src:"https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash/blob/main/config.json",
      architectureSource:"https://arxiv.org/html/2609.19969v1"
    },
    deepseek_v4_pro:{
      name:"DeepSeek-V4-Pro",group:"2026 최신 오픈웨이트",
      kind:"CSA + HCA · 384E MoE (1.6T)",attn:"csa",hasIndexer:true,
      total:1599,active:49,blocks:61,h:7168,heads:128,kvHeads:1,head:512,
      ropeDim:64,indexHeads:64,indexDim:128,indexTopK:1024,slidingWindow:128,csaLayers:30,hcaLayers:31,
      ff:0,experts:384,moeBlocks:61,top:6,shared:1,ef:3072,context:1048576,
      note:"배포 가중치 1,599B(~1.6T, 활성 49B) 기준입니다. 공식 체크포인트는 MoE expert FP4 + 기타 FP8 혼합 정밀도를 사용합니다. CSA 30층은 4:1 압축 키에서 Top-K를 선택하고, HCA 31층은 128:1 압축 키 전체를 사용합니다. 두 종류의 층 모두 128토큰 로컬 윈도를 함께 참조합니다. 선택한 KV 정밀도는 비회전 차원에 적용하고 RoPE는 BF16, 인덱서 키는 FP4로 계산합니다.",
      src:"https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro/blob/main/config.json",
      architectureSource:"https://huggingface.co/deepseek-ai/DeepSeek-V4-Pro/blob/main/inference/model.py"
    },
    qwen35:{
      name:"Qwen3.5-397B-A17B",group:"2026 최신 오픈웨이트",
      kind:"3:1 Gated DeltaNet + Full GQA · 512E MoE",attn:"hybrid_linear",hasIndexer:false,
      total:397,active:17,blocks:60,fullBlocks:15,linearBlocks:45,h:4096,heads:32,kvHeads:2,head:256,
      linearKeyHeads:16,linearValHeads:64,linearHeadDim:128,
      ff:0,experts:512,moeBlocks:60,top:10,shared:1,ef:1024,context:262144,
      note:"60층 중 45층은 Gated DeltaNet 선형 어텐션, 15층은 Full GQA(2 KV head, head_dim 256)인 3:1 하이브리드 구조입니다. 문맥에 비례하는 KV 캐시는 15개 Full 층에만 생기고, 45개 선형 층은 요청당 고정 크기 순환 상태(약 94.4 MB/시퀀스)를 유지합니다.",
      src:"https://huggingface.co/Qwen/Qwen3.5-397B-A17B/blob/main/config.json"
    },
    glm5:{
      name:"GLM-5",group:"2026 최신 오픈웨이트",
      kind:"MLA + DSA · 256E MoE (744B)",attn:"mla_dsa",hasIndexer:true,
      total:754,active:40,blocks:78,h:6144,heads:64,kvHeads:1,head:256,
      kvLora:512,ropeDim:64,preHeadPair:256+256,decHeadPair:576+512,
      indexHeads:32,indexDim:128,indexTopK:2048,
      ff:12288,experts:256,moeBlocks:75,top:8,shared:1,ef:2048,context:202752,
      note:"배포 가중치 집계 754B(헤드라인 744B, 활성 40B) 기준입니다. 78층(초기 3층 dense + 75층 MoE)에 MLA(kv_lora_rank 512)와 32-head DSA 인덱서(공개 Top-K 2,048)를 적용합니다.",
      src:"https://huggingface.co/zai-org/GLM-5/blob/main/config.json"
    },
    kimi_k25:{
      name:"Kimi-K2.5",group:"2026 최신 오픈웨이트",
      kind:"Full MLA · 384E MoE (1T)",attn:"mla",hasIndexer:false,
      total:1027,active:32,blocks:61,h:7168,heads:64,kvHeads:1,head:128,
      kvLora:512,ropeDim:64,preHeadPair:192+128,decHeadPair:576+512,
      ff:18432,experts:384,moeBlocks:60,top:8,shared:1,ef:2048,context:262144,
      note:"배포 가중치 1,027B(~1T, 활성 32B) 기준입니다. 61층(1층 dense + 60층 MoE, 384 expert 중 8개 + 공유 1개)에 인덱서 없는 Full MLA(kv_lora_rank 512)를 사용합니다.",
      src:"https://huggingface.co/moonshotai/Kimi-K2.5/blob/main/config.json"
    },
    gpt_oss_120b:{
      name:"gpt-oss-120b",group:"2026 최신 오픈웨이트",
      kind:"1:1 SWA(128) + Full GQA · 128E MoE",attn:"hybrid_swa",hasIndexer:false,
      total:117,active:5.1,blocks:36,fullBlocks:18,swaBlocks:18,slidingWindow:128,
      h:2880,heads:64,kvHeads:8,head:64,
      ff:0,experts:128,moeBlocks:36,top:4,shared:0,ef:2880,context:131072,
      note:"OpenAI 공개 117B MoE(활성 5.1B, 128 expert 중 4개) 모델입니다. 36층이 128-토큰 슬라이딩 윈도(18층)와 전체 GQA(18층)를 교차 배치해 장문 KV와 어텐션 부하를 줄입니다.",
      src:"https://huggingface.co/openai/gpt-oss-120b/blob/main/config.json"
    },
    deepseek:{
      name:"DeepSeek-V3.2",group:"기존 기준 모델",
      kind:"MLA + DSA · Routed + shared MoE",attn:"mla_dsa",hasIndexer:true,
      total:685,active:37,blocks:61,h:7168,heads:128,kvHeads:1,head:128,
      kvLora:512,ropeDim:64,preHeadPair:192+128,decHeadPair:576+512,
      indexHeads:64,indexDim:128,indexTopK:2048,
      ff:18432,experts:256,moeBlocks:58,top:8,shared:1,ef:2048,context:131072,
      src:"https://huggingface.co/deepseek-ai/DeepSeek-V3.2/blob/main/config.json"
    },
    qwen:{
      name:"Qwen3-235B-A22B",group:"기존 기준 모델",
      kind:"Dense GQA · Routed MoE",attn:"gqa",hasIndexer:false,
      total:235,active:22,blocks:94,h:4096,heads:64,kvHeads:4,head:128,
      ff:0,experts:128,moeBlocks:94,top:8,shared:0,ef:1536,context:32768,
      src:"https://huggingface.co/Qwen/Qwen3-235B-A22B"
    },
    llama:{
      name:"Llama 3.1 70B",group:"기존 기준 모델",
      kind:"Dense GQA · Dense FFN",attn:"gqa",hasIndexer:false,
      total:70,active:70,blocks:80,h:8192,heads:64,kvHeads:8,head:128,
      ff:28672,experts:0,moeBlocks:0,top:0,shared:0,ef:0,context:131072,
      src:"https://github.com/meta-llama/llama-models/blob/main/models/sku_list.py"
    }
  };
  const labels=["기본 보드 전력","선형 투영·기타 가중치 연산","Attention · QKᵀ·AV","DSA/CSA 인덱서·선택","Dense·공유 FFN","MoE 라우터","MoE 선택 expert FFN","GPU 링크 · 집합 통신","GPU 링크 · expert dispatch/combine"];
  const colors=["#899BAD","var(--pa-accent-strong)","var(--pa-accent)","#F7B041","#BC7441","#AD88C4","#735AA4","#64B7CF","#287685"];
  const number=(value,digits=1) => Number(value).toLocaleString("ko-KR",{minimumFractionDigits:digits,maximumFractionDigits:digits});
  const select=(id,title,options,selected=defaults[id]) => '<label for="'+id+'">'+title+'<select id="'+id+'" name="'+id+'">'+options.map(([value,name]) => '<option value="'+value+'"'+(String(value)===String(selected)?' selected':'')+'>'+name+'</option>').join("")+'</select></label>';
  const input=(id,title,min,max,step=1) => '<label for="'+id+'">'+title+'<input type="number" id="'+id+'" name="'+id+'" value="'+defaults[id]+'" min="'+min+'" max="'+max+'" step="'+step+'"></label>';
  function renderModelSelect(){
    const grouped=new Map();
    for(const [key,model] of Object.entries(models)){
      const g=model.group||"모델";
      if(!grouped.has(g))grouped.set(g,[]);
      const tag=model.total>=1000?(model.total/1000).toFixed(1)+"T":model.total+"B";
      const act=model.activePre?model.activePre+"/"+model.active+"B":model.active+"B";
      grouped.get(g).push('<option value="'+key+'" data-size="백본 '+tag+' · 활성 '+act+'"'+(key===defaults.model?' selected':'')+'>'+model.name+'</option>');
    }
    return '<label for="model">AI 모델<select id="model" name="model" aria-describedby="modelSizeMeta">'+
      Array.from(grouped,([g,opts])=>'<optgroup label="'+g+'">'+opts.join("")+'</optgroup>').join("")+'</select><small id="modelSizeMeta"></small></label>';
  }
  function renderControls(){
    return renderModelSelect()+
      select("phase","실행 단계",[["prefill","Prefill"],["decode","Decode"],["mix","Prefill + Decode · 시간 가중"],["idle","Idle · 모델 상주"]])+
      input("contextTokens","문맥 길이 (토큰/요청)",1,1048576)+input("batch","동시 시퀀스 / replica",1,4096)+
      select("shards","Replica당 분산 GPU 수",[1,2,4,8,12,16,18,24,32,36,64,72].map(n=>[n,n+" GPU"]))+
      select("weightBits","가중치 저장 정밀도",[[16,"16 bit"],[8,"8 bit"],[4,"4 bit"]])+
      '<label for="computePrecision">연산 정밀도 (Tensor Core)<select id="computePrecision" name="computePrecision" aria-describedby="precisionMeta">'+
      [["bf16","BF16"],["fp8","FP8 · 기본"],["fp4","FP4"]].map(([v,t])=>'<option value="'+v+'"'+(v===defaults.computePrecision?' selected':'')+'>'+t+'</option>').join("")+
      '</select><small id="precisionMeta"></small></label>'+
      select("kvBits","KV 저장 정밀도",[[16,"16 bit"],[8,"8 bit"],[4,"4 bit · FP4"]])+
      '<label id="lbl-sparseTopK" for="sparseTopK">희소 어텐션 Top-K · DSA/CSA 전용<select id="sparseTopK" name="sparseTopK">'+[[512,"512 · V4.1 기본"],[1024,"1,024 · V4 Pro 기본"],[2048,"2,048 · V3.2/GLM-5 기본"]].map(([value,name])=>'<option value="'+value+'"'+(String(value)===String(defaults.sparseTopK)?' selected':'')+'>'+name+'</option>').join("")+'</select></label>'+
      '<label id="lbl-expertSkew" for="expertSkew">Expert 부하 편차 · MoE 전용<select id="expertSkew" name="expertSkew">'+[[1,"1.00× · 균등"],[1.25,"1.25×"],[1.5,"1.50×"],[2,"2.00×"]].map(([value,name])=>'<option value="'+value+'"'+(String(value)===String(defaults.expertSkew)?' selected':'')+'>'+name+'</option>').join("")+'</select></label>'+
      '<label id="lbl-mixPrefill" for="mixPrefill">혼합 운전 중 prefill 시간 (%)<input type="number" id="mixPrefill" name="mixPrefill" value="'+defaults.mixPrefill+'" min="0" max="100" step="1"></label>';
  }
  function kvShape(m,kvBits,contextTokens=8192){
    const q=Math.max(1,contextTokens);
    const kvByte=kvBits/8;
    if(m.attn==="mla_dsa"){
      return {main:m.blocks*(m.kvLora*kvByte+m.ropeDim*2),index:m.blocks*(m.indexDim+4),fixedSeq:0};
    }
    if(m.attn==="mla"){
      return {main:m.blocks*(m.kvLora*kvByte+m.ropeDim*2),index:0,fixedSeq:0};
    }
    if(m.attn==="csa" || m.attn==="csa2"){
      // Sizes of individual KV entries, independent of how many layers read or own them.
      const flash=m.attn==="csa2";
      const idxEntry=m.indexDim/2+m.indexDim/32; // FP4 index keys, one byte of scale per 32 channels.
      let mainEntry,localEntry,mainEntries,indexEntries;
      if(flash){
        const scaleChannels=kvBits===4?16:32;
        mainEntry=m.head*kvByte+(kvBits<16?m.head/scaleChannels:0);
        localEntry=m.head+m.head/32; // FP8 local window for all global precision settings.
        mainEntries=m.encoderKvSources*Math.floor(q/2)+q;
        indexEntries=mainEntries;
      } else {
        const nonRope=m.head-m.ropeDim;
        mainEntry=nonRope*kvByte+m.ropeDim*2+(kvBits<16?nonRope/64:0);
        localEntry=mainEntry;
        indexEntries=m.csaLayers*Math.floor(q/4);
        mainEntries=indexEntries+m.hcaLayers*Math.floor(q/128);
      }
      return {main:mainEntries*mainEntry/q,index:indexEntries*idxEntry/q,fixedSeq:0,
        windowSeq:m.blocks*Math.min(q,m.slidingWindow)*localEntry,mainEntry,localEntry,idxEntry};
    }
    if(m.attn==="hybrid_linear"){
      const fullKv=m.fullBlocks*2*m.kvHeads*m.head*kvByte;
      const fixedSeq=m.linearBlocks*m.linearValHeads*m.linearHeadDim*m.linearHeadDim*2;
      return {main:fullKv,index:0,fixedSeq};
    }
    if(m.attn==="hybrid_swa"){
      const sw=m.slidingWindow||128;
      const effBlocks=m.fullBlocks+m.swaBlocks*Math.min(q,sw)/q;
      return {main:effBlocks*2*m.kvHeads*m.head*kvByte,index:0,fixedSeq:0};
    }
    return {main:m.blocks*2*m.kvHeads*m.head*kvByte,index:0,fixedSeq:0};
  }
  // At query t, floor(t / stride) completed entries are visible. Average min(entries, cap)
  // over t=1..q for prefill, including the ramp before the cap is reached.
  function visibleKeys(q,pre,stride=1,cap=Infinity){
    const n=Math.min(Math.floor(q/stride),cap);
    return pre?n*((q+1)-stride*(n+1)/2)/q:n;
  }
  function compressedAttention(s,m,pre,dims,activeBlocks,reuse){
    const q=s.contextTokens;
    const keys=(stride,cap)=>visibleKeys(q,pre,stride,cap);
    const localKeys=activeBlocks*keys(1,m.slidingWindow);
    let globalKeys,indexScans,indexPicks;
    if(m.attn==="csa"){
      const csaPicks=keys(4,s.sparseTopK);
      globalKeys=m.csaLayers*csaPicks+m.hcaLayers*keys(128);
      indexScans=m.csaLayers*keys(4);
      indexPicks=m.csaLayers*csaPicks;
    } else {
      const encoderPicks=keys(2,s.sparseTopK);
      globalKeys=m.encoderCsaLayers*encoderPicks;
      indexScans=m.encoderKvSources*keys(2);
      indexPicks=m.encoderKvSources*encoderPicks;
      if(!pre){
        const decoderPicks=keys(1,s.sparseTopK);
        globalKeys+=(m.blocks-m.preBlocks)*decoderPicks;
        indexScans+=keys(1)+m.decoderReindexLayers*keys(1,m.candidateKeys);
        indexPicks+=(1+m.decoderReindexLayers)*decoderPicks;
      }
    }
    // Shared global entries are written once, then read by each active attention layer.
    // Include decoder-source cache materialization from final encoder activations during prefill.
    const hbm=dims.main+activeBlocks*dims.localEntry+
      (globalKeys*dims.mainEntry+localKeys*dims.localEntry)/reuse;
    const indexHbm=dims.index+indexScans*dims.idxEntry/reuse+indexPicks*4;
    return {layerKeys:localKeys+globalKeys,hbm,indexScans,indexHbm};
  }
  function phaseEstimate(s,m,hw,pre){
    const q=s.contextTokens,B=s.batch,S=s.shards;
    const queryTokens=pre?B*q:B;
    const allKeys=pre?(q+1)/2:q;
    const activeBlocks=pre && m.preBlocks?m.preBlocks:m.blocks;
    const activeMoeBlocks=pre && m.preMoeBlocks?m.preMoeBlocks:m.moeBlocks;
    const activeParams=pre && m.activePre?m.activePre:m.active;
    let selected=m.attn==="mla_dsa"?visibleKeys(q,pre,1,s.sparseTopK):allKeys;
    const dims=kvShape(m,s.kvBits,q);
    const weightByte=s.weightBits/8;
    const hbmBitJ=hw.hbmPJ*1e-12, flopJ=hw.flopPJ*1e-12, linkBitJ=hw.linkPJ*1e-12, netBitJ=hw.netPJ*1e-12;
    const stages=labels.map(name=>({name,flop:0,hbm:0,link:0,net:0,energy:0,t:0}));
    function add(i,flops,bytes,linkBytes=0,slowdown=1,netBytes=0){
      const F=flops/S, D=bytes/S, X=linkBytes/S, N=netBytes/S;
      const peakTime=Math.max(F/hw.compute, D/hw.bandwidth, X/hw.linkBW, N/hw.netBW);
      stages[i]={name:labels[i],flop:F,hbm:D,link:X,net:N,energy:F*flopJ+D*8*hbmBitJ+X*8*linkBitJ+N*8*netBitJ,t:peakTime*slowdown};
    }
    // Uniform route probabilities: expected number of distinct routed experts touched per step.
    const routed=m.experts?3*m.h*m.ef*m.top*activeMoeBlocks:0;
    const distinct=m.experts?m.experts*(1-Math.pow(1-m.top/m.experts,queryTokens)):0;
    const touched=routed*(m.experts?distinct/m.top:0);
    const denseBlocks=Math.max(0,activeBlocks-activeMoeBlocks);
    const ordinary=3*m.h*(m.ff||0)*denseBlocks;
    const shared=m.shared?3*m.h*m.ef*m.shared*activeMoeBlocks:0;
    const gate=m.experts?m.h*m.experts*activeMoeBlocks:0;
    const projection=Math.max(0,activeParams*1e9-routed-ordinary-shared-gate);
    const activ=2*queryTokens*m.h*activeBlocks;
    // Two Engram modules look up 3 n-gram orders × 8 heads × 256 FP8 channels per token.
    const lookupBytes=m.engram?2*3*8*256:0;
    add(1,2*queryTokens*projection,projection*weightByte+3*activ+queryTokens*lookupBytes);
    // Causal context is averaged across prefill positions. Query-tile reuse is explicit.
    const reuse=pre?Math.min(q,32):1;
    if(m.attn==="hybrid_linear"){
      const fullFlop=2*queryTokens*m.fullBlocks*m.heads*(2*m.head)*allKeys;
      const fullHbm=queryTokens*dims.main*(1+allKeys/reuse);
      const linFlop=4*queryTokens*m.linearBlocks*m.linearValHeads*m.linearHeadDim*m.linearHeadDim;
      const linHbm=2*B*dims.fixedSeq;
      add(2,fullFlop+linFlop,fullHbm+linHbm+2*activ);
    } else if(m.attn==="hybrid_swa"){
      const windowKeys=visibleKeys(q,pre,1,m.slidingWindow);
      const layerKeys=m.fullBlocks*allKeys+m.swaBlocks*windowKeys;
      selected=layerKeys/m.blocks;
      const entryBytes=2*m.kvHeads*m.head*s.kvBits/8;
      add(2,2*queryTokens*m.heads*(2*m.head)*layerKeys,
        queryTokens*entryBytes*(m.blocks+layerKeys/reuse)+2*activ);
    } else if(m.attn==="csa" || m.attn==="csa2"){
      const traffic=compressedAttention(s,m,pre,dims,activeBlocks,reuse);
      selected=traffic.layerKeys/activeBlocks;
      add(2,2*queryTokens*m.heads*(2*m.head)*traffic.layerKeys,queryTokens*traffic.hbm+2*activ);
      add(3,2*queryTokens*m.indexHeads*m.indexDim*traffic.indexScans,queryTokens*traffic.indexHbm);
    } else {
      const headPair=m.preHeadPair?(pre?m.preHeadPair:m.decHeadPair):2*m.head;
      add(2,2*queryTokens*activeBlocks*m.heads*headPair*selected,
        queryTokens*dims.main*(1+selected/reuse)+2*activ);
    }
    if(m.attn==="mla_dsa"){
      add(3,2*queryTokens*activeBlocks*m.indexHeads*m.indexDim*allKeys,
        queryTokens*dims.index*(1+allKeys/reuse)+queryTokens*activeBlocks*selected*4);
    }
    if(ordinary+shared) add(4,2*queryTokens*(ordinary+shared),(ordinary+shared)*weightByte+2*activ);
    if(m.experts){
      add(5,2*queryTokens*gate,gate*weightByte+queryTokens*activeMoeBlocks*m.experts*4);
      add(6,2*queryTokens*routed,touched*weightByte+4*queryTokens*m.h*m.top*activeMoeBlocks,0,s.expertSkew);
    }
    // A logical aggregate payload. Two activation transfers/layer, and routed bytes out and back.
    // Split intra-domain scale-up traffic and inter-node scale-out traffic when S > hw.domain.
    const intraRemote=S<=hw.domain?(1-1/S):(hw.domain-1)/S;
    const interRemote=S<=hw.domain?0:(1-hw.domain/S);
    if(intraRemote || interRemote){
      add(7,0,0,2*activ*intraRemote,1,2*activ*interRemote);
      if(m.experts){
        const moePayload=2*queryTokens*m.h*2*m.top*activeMoeBlocks;
        add(8,0,0,moePayload*intraRemote,s.expertSkew,moePayload*interRemote);
      }
    }
    const dynEnergy=stages.reduce((t,v)=>t+v.energy,0);
    const stageTime=stages.reduce((t,v)=>t+v.t,0);
    const opCap=hw.opCap||hw.cap;
    const elapsed=Math.max(stageTime,dynEnergy/Math.max(opCap-hw.idle,1),1e-12);
    // A custom chip or energy calibration can saturate even the rated board.
    // Compare against the rated workload with its original compute energy.
    const totalFlops=stages.reduce((t,v)=>t+v.flop,0);
    const ratedEnergy=dynEnergy+totalFlops*(hw.baseFlopPJ-hw.flopPJ)*1e-12;
    const ratedElapsed=Math.max(stageTime,ratedEnergy/Math.max(hw.ratedCap-hw.idle,1),1e-12);
    const capRatio=Math.min(1,ratedElapsed/elapsed);
    const rows=stages.map((v,i)=>({...v,watts:i?v.energy/elapsed:hw.idle}));
    const resource={base:hw.idle,compute:0,hbm:0,link:0};
    for(const stage of stages){
      resource.compute+=stage.flop*flopJ/elapsed;
      resource.hbm+=stage.hbm*8*hbmBitJ/elapsed;
      resource.link+=(stage.link*8*linkBitJ+stage.net*8*netBitJ)/elapsed;
    }
    return {rows,resource,watts:rows.reduce((t,v)=>t+v.watts,0),elapsed,stageTime,capRatio,selected,allKeys,distinct,
      flopsPerToken:totalFlops*S/queryTokens,
      hbmPerToken:stages.reduce((t,v)=>t+v.hbm,0)*S/queryTokens,
      linkPerToken:stages.reduce((t,v)=>t+v.link+v.net,0)*S/queryTokens,
      netPerToken:stages.reduce((t,v)=>t+v.net,0)*S/queryTokens};
  }
  function posNum(v){
    return v!==null && v!==undefined && v!=="" && Number.isFinite(Number(v)) && Number(v)>0 ? Number(v) : null;
  }
  function analyze(raw={}){
    const s={...defaults,...raw};const m=models[s.model]||models.llama;
    s.sparseTopK=raw.sparseTopK??m.indexTopK??defaults.sparseTopK;
    for(const key of ["contextTokens","batch","weightBits","kvBits","sparseTopK","shards","expertSkew","mixPrefill"]) s[key]=Number(s[key]);
    const profKey=Object.hasOwn(hwProfiles,s.profile)?s.profile:"eight";
    const baseSpec=hwProfiles[profKey];
    const reqPrec=Object.hasOwn(precisionLabels,s.computePrecision)?s.computePrecision:"fp8";
    const effPrec=reqPrec==="fp4" && baseSpec.fp4Fallback?"fp8":reqPrec;
    const precSpec=baseSpec.precisions[effPrec];
    const hw={
      idle:baseSpec.idle,cap:baseSpec.cap,mem:baseSpec.mem,domain:baseSpec.domain,
      compute:precSpec.compute,bandwidth:baseSpec.bandwidth,linkBW:baseSpec.linkBW,
      netBW:baseSpec.netBW,hbmPJ:baseSpec.hbmPJ,flopPJ:precSpec.flopPJ,linkPJ:baseSpec.linkPJ,netPJ:baseSpec.netPJ,
      precision:reqPrec,effectivePrecision:effPrec,
      precisionNote:reqPrec==="fp4" && baseSpec.fp4Fallback?"H100(Hopper)은 네이티브 FP4 Tensor Core를 지원하지 않아 연산률·pJ/FLOP에 FP8 계수를 적용했습니다.":""
    };
    if(profKey==="liquid"){
      const cTdp=posNum(s.custGpuTdp), cIdle=posNum(s.custGpuIdle), cMem=posNum(s.custGpuMem);
      const cBw=posNum(s.custGpuBw), cTf=posNum(s.custGpuTflops), cLink=posNum(s.custGpuLinkBw), cPer=posNum(s.custGpusPerTray);
      if(cTdp) hw.cap=cTdp;
      if(cIdle) hw.idle=Math.min(cIdle,Math.max(10,hw.cap-10));
      if(cMem) hw.mem=cMem;
      if(cBw) hw.bandwidth=cBw*1e12;
      if(cTf){
        const pScale=effPrec==="bf16"?0.5:effPrec==="fp4"?2:1;
        hw.compute=cTf*1e12*pScale;
      }
      if(cLink) hw.linkBW=cLink*1e9;
      if(cPer){
        hw.domain=Math.max(1,Math.min(16,Math.round(cPer)));
        hw.netBW=2*5.0e10/hw.domain;
      }
    }
    for(const [key,property] of [["calFlop","flopPJ"],["calHBM","hbmPJ"],["calLink","linkPJ"]]){
      if(s[key]!==null && s[key]!==undefined && s[key]!=="" && Number.isFinite(Number(s[key])) && Number(s[key])>=0)hw[property]=Number(s[key]);
    }
    if(Number(s.gpuDesignW)>hw.idle) hw.cap=Number(s.gpuDesignW);
    if(Number(s.gpuMemoryGB)>0) hw.mem=Number(s.gpuMemoryGB);
    hw.ratedCap=hw.cap;
    const rawCap=posNum(s.gpuPowerCapW);
    hw.opCap=rawCap?Math.max(hw.idle+10,Math.min(hw.ratedCap,rawCap)):hw.ratedCap;
    hw.isCapped=hw.opCap<hw.ratedCap-1e-6;
    hw.capInDesign=Boolean(s.capInDesign);
    // Approximate core logic DVFS efficiency gain under Power Cap (V^2 scaling floored at V_min).
    hw.baseFlopPJ=hw.flopPJ;
    hw.dvfsFactor=hw.isCapped?Math.max(0.75,Math.pow(hw.opCap/hw.ratedCap,0.28)):1;
    hw.flopPJ=hw.baseFlopPJ*hw.dvfsFactor;
    const pre=phaseEstimate(s,m,hw,true), dec=phaseEstimate(s,m,hw,false);
    const mix=s.phase==="mix"?s.mixPrefill/100:s.phase==="prefill"?1:0;
    const idle=s.phase==="idle";
    const capRatio=idle?1:s.phase==="prefill"?pre.capRatio:s.phase==="decode"?dec.capRatio:mix*pre.capRatio+(1-mix)*dec.capRatio;
    const rows=pre.rows.map((v,i)=>({name:v.name,watts:idle?(i===0?hw.idle:0):mix*v.watts+(1-mix)*dec.rows[i].watts,pre:v.watts,decode:dec.rows[i].watts}));
    const cache=kvShape(m,s.kvBits,s.contextTokens);
    const weights=m.total*s.weightBits/8/s.shards;
    const params=weights*(s.weightBits<16?1.02:1);
    const engram=(m.engram||0)*1.02/s.shards; // Published FP8 tables, including the model's metadata allowance.
    const tokens=s.contextTokens*s.batch;
    const windowSeq=cache.windowSeq||0;
    const main=(tokens*cache.main+s.batch*(cache.fixedSeq+windowSeq))/1e9/s.shards;
    const index=tokens*cache.index/1e9/s.shards;
    const fixedState=s.batch*cache.fixedSeq/1e9/s.shards;
    const window=s.batch*windowSeq/1e9/s.shards;
    const reserve=hw.mem*.1, used=params+engram+main+index+reserve;
    const mem={used,cap:hw.mem,ok:used<=hw.mem,weight:params,engram,main,index,fixedState,window,reserve,perTok:cache.main+cache.index};
    const intraDomain=s.shards<=hw.domain && hw.domain%s.shards===0;
    const multiNode=s.shards>hw.domain && s.shards%hw.domain===0;
    const fitsDomain=intraDomain || multiNode;
    const replicaNodes=multiNode?s.shards/hw.domain:1;
    const fitsContext=s.contextTokens<=m.context;
    const resource={};
    for(const key of ["base","compute","hbm","link"]){
      resource[key]=idle?(key==="base"?hw.idle:0):mix*pre.resource[key]+(1-mix)*dec.resource[key];
    }
    const boardDesign=hw.capInDesign?hw.opCap:hw.ratedCap;
    return {resource,boardOp:rows.reduce((v,r)=>v+r.watts,0),boardDesign,capRatio,
      rows,mem,hw,pre,decode:dec,model:m,mix,fitsDomain,multiNode,replicaNodes,fitsContext,ok:mem.ok&&fitsDomain&&fitsContext};
  }
  function renderResult(raw,w=analyze(raw),inventoryIssue=""){
    const s={...defaults,...raw}, m=w.model, d=w.mem;
    const deep=s.model==="deepseek", idx=Boolean(m.hasIndexer), mo=m.experts>0;
    const denseCount=Math.max(0,m.blocks-m.moeBlocks);
    const status=[];
    if(!d.ok) status.push("모델 메모리 초과");
    if(!w.fitsDomain){
      if(s.shards<w.hw.domain){
        const reps=Math.floor(w.hw.domain/s.shards), idleGpus=w.hw.domain-reps*s.shards;
        status.push("고정 "+w.hw.domain+" GPU 도메인 균등 분할 불가 ("+reps+" replica 배치 시 "+idleGpus+" GPU 유휴)");
      } else {
        status.push("Replica GPU 수("+s.shards+")가 "+w.hw.domain+" GPU 도메인의 배수가 아님");
      }
    }
    if(!w.fitsContext) status.push("공개 기본 문맥 범위 초과 (기본 상한 "+number(m.context,0)+"토큰)");
    if(inventoryIssue) status.push(inventoryIssue);
    const record=w.rows.map((row,i)=>'<tr><td><span style="display:inline-block;width:9px;height:9px;margin-right:7px;border-radius:2px;background:'+colors[i]+'"></span>'+row.name+'</td><td>'+number(row.pre)+'</td><td>'+number(row.decode)+'</td><td><strong>'+number(row.watts)+'</strong></td></tr>').join("");
    const graph='<div role="img" aria-label="GPU 보드 전력 항목별 구성" style="display:flex;border-radius:5px;overflow:hidden;height:15px;margin:14px 0 10px">'+w.rows.filter(r=>r.watts>0).map(r=>'<span style="width:'+(100*r.watts/w.boardOp)+'%;background:'+colors[labels.indexOf(r.name)]+'" title="'+r.name+' '+number(r.watts)+' W"></span>').join("")+'</div>';
    const moeDesc=mo
      ?'라우터는 '+m.experts+'개 중 토큰당 '+m.top+'개 expert를 선택합니다. '+
        (denseCount?'초기 '+denseCount+'개 층은 dense FFN이며 이후 '+m.moeBlocks+'개 MoE 층':m.blocks+'개 MoE 층 전체')+(m.shared?'에 shared expert '+m.shared+'개가 추가됩니다. ':'으로 구성됩니다. ')
      :m.blocks+'개 층에서 모든 입력에 dense FFN을 적용합니다. ';
    const attnDesc=idx
      ?'활성 attention 층에서 query당 참조하는 평균 key 수는 prefill '+number(w.pre.selected,0)+'개, decode '+number(w.decode.selected,0)+'개입니다.'
      :m.attn==="hybrid_linear"
        ?'45개 Gated DeltaNet 선형 층은 O(1) 순환 상태를 갱신하고, 15개 Full GQA 층만 전체 causal 문맥을 참조합니다.'
        :m.attn==="hybrid_swa"
          ?'18개 슬라이딩 윈도(128토큰) 층과 18개 전체 causal GQA 층이 교차 실행됩니다.'
          :m.attn==="mla"
            ?'압축 MLA 잠재 캐시(512차원) 위에서 전체 causal 문맥을 참조합니다.'
            :'Attention은 각 query가 볼 수 있는 전체 causal 문맥을 사용합니다.';
    const extraMem=(d.fixedState>0?' (선형 상태 '+number(d.fixedState)+' GB 포함)':'')+
      (d.window>0?' (로컬 윈도 '+number(d.window*1000,2)+' MB 포함)':'')+
      (idx?' + 인덱서 캐시 '+number(d.index)+' GB':'');
    const modelNote=m.note||((deep?'원본 배포 저장소 집계 685B를 가중치 적재 기준으로, 모델 카드의 37B를 토큰별 활성 근사로 적용합니다. MLA 캐시는 층당 512개 latent와 BF16 RoPE 64개, 인덱서는 FP8 128개와 scale 4바이트를 가정합니다.':''));
    const architectureLink=m.architectureSource?' · <a target="_blank" rel="noopener" href="'+m.architectureSource+'">어텐션·캐시 설계 근거</a>':'';
    const precLabel=precisionLabels[w.hw.effectivePrecision]||"FP8";
    const speedNote=w.capRatio<0.999?' · 처리 속도 '+number(w.capRatio*100,1)+'% (전력캡 감속)':'';
    const capNote=w.hw.isCapped?' · Power Cap '+number(w.hw.opCap,0)+' W'+(w.hw.capInDesign?' (설계 예산 반영)':' (운전 제한 · 설계 '+number(w.hw.ratedCap,0)+' W 유지)')+speedNote:'';
    const mnNote=w.multiNode?' · 다중 노드 '+w.replicaNodes+'대 × '+w.hw.domain+' GPU (노드 간 scale-out '+number(w.hw.netBW/1e9,1)+' GB/s 적용)':'';
    const precWarn=w.hw.precisionNote?'<p class="hint">'+w.hw.precisionNote+'</p>':'';
    return '<section class="wk-result"><h3>'+m.name+' · '+m.kind+'</h3><p>Replica당 '+s.shards+' GPU'+mnNote+', 연산 '+precLabel+capNote+', 요청 '+s.batch+'개, 문맥 '+number(s.contextTokens,0)+'토큰 (기본 지원 최대 '+number(m.context,0)+'토큰). 전력은 GPU 한 개의 설계 추정값입니다.</p>'+precWarn+
      '<p><strong>'+ (status.length?status.join(" · ")+" — 아래 전력은 가상 요구량":"메모리·도메인·문맥의 단순 검사 통과 · TP/PP/EP 매핑과 head 분할은 추가 검증")+'</strong></p>'+graph+
      '<div style="overflow-x:auto"><table><thead><tr><th>GPU 전력 귀속</th><th>Prefill W</th><th>Decode W</th><th>선택 W</th></tr></thead><tbody>'+record+
      '<tr><th>보드 합계</th><th>'+number(w.pre.watts)+'</th><th>'+number(w.decode.watts)+'</th><th>'+number(w.boardOp)+'</th></tr></tbody></table></div>'+
      '<h4>같은 GPU 보드 전력의 물리 자원별 구성</h4><p>연산별 표의 전력을 이번에는 연산 회로, HBM, GPU측 링크와 기저 전력으로 펼쳤습니다. 두 표는 동일한 보드 입력을 합계로 갖습니다.</p><div style="overflow:auto"><table><thead><tr><th>자원</th><th>Prefill W</th><th>Decode W</th><th>선택 W</th></tr></thead><tbody>'+
      [["base","기저 보드"],["compute","연산 회로"],["hbm","HBM 읽기·쓰기"],["link","GPU측 링크"]].map(([key,name])=>'<tr><td>'+name+'</td><td>'+number(w.pre.resource[key])+'</td><td>'+number(w.decode.resource[key])+'</td><td>'+number(w.resource[key])+'</td></tr>').join("")+'</tbody></table></div>'+
      '<h4>모델 상주 메모리 · GPU 1개</h4><p>가중치 '+number(d.weight)+' GB'+(d.engram?' + FP8 Engram '+number(d.engram)+' GB':'')+' + KV '+number(d.main)+' GB'+extraMem+' + 런타임 예산 '+number(d.reserve)+' GB = <strong>'+number(d.used)+' / '+number(d.cap)+' GB</strong>. Replica 전체 토큰당 '+(d.window?'전역 ':'')+'KV·인덱서 저장량은 '+number(d.perTok/1000,2)+' kB입니다.'+(s.shards>m.kvHeads?' (현재 분산 GPU '+s.shards+'개 > KV head '+m.kvHeads+'개 · 균등 분할 하한 기준이며 순수 TP에서는 KV 복제 필요)':'')+'</p>'+
      '<p>'+moeDesc+attnDesc+'</p>'+
      '<details><summary>토큰당 연산량·HBM 트래픽·GPU 링크 부하</summary><div style="overflow-x:auto"><table><thead><tr><th>Replica 전체 추정</th><th>입력 토큰당 · Prefill</th><th>출력 토큰당 · Decode</th></tr></thead><tbody>'+
      '<tr><td>연산량 (GFLOP)</td><td>'+number(w.pre.flopsPerToken/1e9)+'</td><td>'+number(w.decode.flopsPerToken/1e9)+'</td></tr>'+
      '<tr><td>HBM 읽기·쓰기 합 (MB)</td><td>'+number(w.pre.hbmPerToken/1e6)+'</td><td>'+number(w.decode.hbmPerToken/1e6)+'</td></tr>'+
      '<tr><td>GPU 간 논리 전송량 (MB)</td><td>'+number(w.pre.linkPerToken/1e6)+'</td><td>'+number(w.decode.linkPerToken/1e6)+'</td></tr>'+
      (w.multiNode?'<tr><td>└ 이 중 노드 간 scale-out (MB)</td><td>'+number(w.pre.netPerToken/1e6)+'</td><td>'+number(w.decode.netPerToken/1e6)+'</td></tr>':'')+
      '</tbody></table></div><p>각 단계에서 처리한 토큰 수로 나눈 모델값입니다. 링크 수치는 라우팅·collective 가정상의 논리 바이트이며 hop별 물리 링크 트래픽과는 측정 경계가 다릅니다.</p></details>'+
      '<details><summary>부하 모델과 산정 가정</summary><p>Prefill은 prefix 재사용 없이 요청의 전체 문맥을 한 번에 채우는 경우이고, decode는 그 문맥에서 요청마다 다음 토큰 하나를 처리하는 경우입니다. 혼합 비율은 경과 시간 기준입니다. 각 행에는 해당 연산의 HBM 접근 에너지가 포함됩니다. 링크 행은 GPU측 송수신 회로에 귀속하고 랙의 스위치·광모듈은 별도 산정합니다.</p>'+
      '<p>선형 연산은 활성 가중치당 2 FLOP을 근사 적용합니다. MoE 가중치 재독출은 균등 라우팅 시 step당 서로 다른 expert 수의 기댓값을 사용합니다. Expert 편차는 해당 연산과 통신의 완료 시간을 늘립니다. Attention은 causal QKᵀ·AV 연산, prefill 32-query 타일 내 KV 재사용, '+(idx?'압축 MLA/CSA 차원과 희소 인덱서 스캔을 가정합니다.':m.attn==="mla"?'MLA prefill 확장 head·decode 흡수형 latent 차원을 가정합니다.':m.attn==="hybrid_linear"?'3:1 선형(Gated DeltaNet)·전체 GQA 하이브리드를 가정합니다.':m.attn==="hybrid_swa"?'1:1 슬라이딩 윈도·전체 GQA 교차 배치를 가정합니다.':'GQA의 KV head 공유를 가정합니다.')+' GPU당 유효 시간은 연산별 max(FLOP/연산률, HBM 바이트/HBM 대역폭, 도메인 내 링크 바이트/링크 대역폭, 노드 간 바이트/scale-out 대역폭)의 합과 운전 전력 상한(Power Cap)을 적용합니다. 커널 간 중첩·경로별 병목·드라이버 오버헤드에는 별도 계측이 필요합니다.</p>'+
      '<p>현재 적용 계수는 유휴 '+w.hw.idle+' W, 운전 전력 상한 '+number(w.hw.opCap,0)+' W(정격 '+number(w.hw.ratedCap,0)+' W'+(w.hw.isCapped?', DVFS 연산 효율 계수 '+number(w.hw.dvfsFactor,3)+'×':'')+'), 연산 정밀도 '+precLabel+' 유효 연산률 '+number(w.hw.compute/1e12,0)+' TFLOP/s, HBM '+number(w.hw.bandwidth/1e12,2)+' TB/s, 도메인 링크 '+number(w.hw.linkBW/1e9,0)+' GB/s, 노드 간 scale-out '+number(w.hw.netBW/1e9,1)+' GB/s, 연산 '+number(w.hw.flopPJ,3)+' pJ/FLOP, HBM '+w.hw.hbmPJ+' pJ/bit, 링크 '+w.hw.linkPJ+' pJ/bit(노드 간 '+w.hw.netPJ+' pJ/bit)입니다. W = 유휴 W + (FLOP × 연산 에너지 + HBM·링크 비트 × 각 에너지) / 시간. 전력캡 적용 시 코어 전압 하강에 따른 DVFS 효율 개선((cap/TDP)^0.28, 하한 0.75×)을 연산 pJ/FLOP에 근사 반영합니다. 실제 pJ·대역폭·NVML 측정으로 보정할 항목입니다.</p>'+
      '<p>분산된 가중치·KV가 균등한 이상적 shard를 가정합니다. GB는 10⁹바이트입니다. 저정밀 가중치 메타데이터 2%, 런타임용 GPU 용량 10%를 예약합니다. KV 복제·파편화·엔진별 임시 버퍼와 실제 정밀도 지원을 확인해야 합니다. 가중치 저장 정밀도는 HBM 용량·읽기량에, 연산 정밀도(BF16·FP8·FP4)는 Tensor Core 유효 연산률과 pJ/FLOP에 각각 반영되어 혼합 정밀도(예: W4A8·W4A4)를 표현할 수 있습니다. '+modelNote+'</p><p><a target="_blank" rel="noopener" href="'+m.src+'">제조사 모델 구성</a>'+architectureLink+(deep?' · <a target="_blank" rel="noopener" href="https://huggingface.co/deepseek-ai/DeepSeek-V3.2">배포 가중치</a> · <a target="_blank" rel="noopener" href="https://fe-static.deepseek.com/chat/transparency/deepseek-v3.2-model-card-0414-EN.pdf">모델 카드</a> · <a target="_blank" rel="noopener" href="https://github.com/deepseek-ai/DeepSeek-V3.2-Exp/blob/main/inference/model.py">인덱서 구현</a>':'')+'</p></details></section>';
  }
  window.PAWork={defaults,models,hwProfiles,precisionLabels,renderControls,analyze,renderResult};
})();

(() => {
  "use strict";
  const defaults = {rkEta:96,rkOpticW:15,rkShelves:3,rkShelfFault:"n1",rkShelfKW:33,rkShelfOU:1,rkShelfKg:28,rkOversub:1,rkFabricKW:0.75,custTrayOU:null,custTrayKg:null,custCapturePct:null};
  const shelfRatings = [18, 33, 70];
  const presets = {
    gb300:{nodes:18,spaceLimit:1,acLimit:150,massLimit:2000},
    nvl:{nodes:18,spaceLimit:1,acLimit:132,massLimit:2000},
    mi355x:{nodes:6,spaceLimit:52,acLimit:100,massLimit:2000},
    eight:{nodes:4,spaceLimit:42,acLimit:50,massLimit:2000},
    liquid:{nodes:8,spaceLimit:52,acLimit:80,massLimit:2000}
  };
  const sources = {
    eight:"https://docs.nvidia.com/dgx/dgxh100-user-guide/introduction-to-dgxh100.html",
    layout:"https://docs.nvidia.com/dgx-superpod/design-guides/dgx-superpod-data-center-design-h100/latest/planning.html",
    power:"https://docs.nvidia.com/dgx-superpod/design-guides/dgx-superpod-data-center-design-h100/latest/electrical.html",
    nvl:"https://docs.nvidia.com/dgx/dgxgb200-user-guide/hardware.html",
    gb300:"https://www.nvidia.com/en-us/data-center/gb300-nvl72/",
    mi355x:"https://www.amd.com/en/products/accelerators/instinct/mi350/mi355x.html",
    split:"https://docs.nvidia.com/multi-node-nvlink-systems/partition-guide-v1-2.pdf#page=8",
    gpu:"https://docs.nvidia.com/mission-control/docs/systems-administration-guide/2.1.0/prs/faq.html",
    shelf:"https://www.opencompute.org/products/430/delta-33kw-1ou-open-rack-v3-power-shelf",
    shelf18:"https://www.opencompute.org/products/431/delta-18kw-1ou-open-rack-v3-power-shelf",
    pitch:"https://www.opencompute.org/documents/google-implementation-orv3-spec-1-pdf/",
    optics:"https://networking-docs.nvidia.com/qm97x0hw/specifications"
  };
  const shelfReferences = {18:sources.shelf18,33:sources.shelf};
  const fix = n => Number(n).toLocaleString("ko-KR",{maximumFractionDigits:2});
  const link = (href,title) => '<a href="'+href+'" target="_blank" rel="noopener">'+title+'</a>';
  const numeric = (id,label,min,max,step) => '<label for="'+id+'">'+label+'<input type="number" id="'+id+'" name="'+id+'" value="'+defaults[id]+'" min="'+min+'" max="'+max+'" step="'+step+'" required></label>';
  function renderControls() {
    const ratings = shelfRatings.map(kw => '<option value="'+kw+'"'+(kw===defaults.rkShelfKW?' selected':'')+'>'+kw+' kW</option>').join("");
    return '<div class="fields rk-controls">'+numeric("rkEta","PSU·셸프 변환효율 (%)",50,100,0.1)+
      numeric("rkOpticW","400G 링크 끝단당 전력 (W)",0,35,0.1)+'</div>'+
      '<p id="rkOemNotice" class="micro" hidden>DGX H100과 NVL72(GB200·GB300)는 제조사 고정 전원 셸프·PSU 구성을 사용합니다.</p>'+
      '<div id="rkShelfGroup"><p id="rkShelfHelp" class="micro">Open Rack(AMD MI355X·사용자 정의) 전원 셸프 설정. 18·33 kW는 Delta 정격 참조, 70 kW는 설계 가정입니다.</p>'+
      '<div class="fields rk-controls">'+numeric("rkShelves","Open Rack 전원 셸프 수",1,12,1)+
      '<label for="rkShelfFault">Open Rack 셸프 검토 조건<select id="rkShelfFault" name="rkShelfFault"><option value="n1" selected>셸프 1대 정지 (N−1)</option><option value="normal">전체 정상 (N)</option></select></label>'+
      '<label for="rkShelfKW">셸프 1대의 DC 출력 정격<select name="rkShelfKW" id="rkShelfKW" aria-describedby="rkShelfHelp" required>'+ratings+'</select></label>'+
      numeric("rkShelfOU","셸프 1대의 장착 높이 (OU, 가정)",0.5,52,0.5)+
      numeric("rkShelfKg","셸프 1대의 운전 중량 (kg, 가정)",0.1,2000,"any")+'</div></div>'+
      '<div class="fields rk-controls"><label for="rkOversub">외부망 다운링크:업링크 목표<select name="rkOversub" id="rkOversub"><option value="1">1:1</option><option value="2">2:1</option><option value="4">4:1</option></select></label>'+
      numeric("rkFabricKW","외부 스위치 1대의 기준 AC (kW)",0.1,3,0.01)+'</div>';
  }
  // Each rail is independent. Vendor cases keep compute-fabric switches outside the
  // compute rack. The custom rack has one local 32-port leaf on each of two rails.
  function fabric(profile,nodes,racks,oversub,switchKW,opticalKW) {
    const local = profile === "liquid";
    const rails = (profile === "eight" || profile === "mi355x") ? 8 : (profile === "nvl" || profile === "gb300") ? 4 : 2;
    const opticScale = profile === "gb300" ? 2 : 1; // GB300 uses 800G ConnectX-8 ports (2×400G optical equiv).
    const portOpticalKW = opticalKW * opticScale;
    const switchesPerRail = local ? racks : Math.ceil(nodes*racks / Math.floor(64*oversub/(oversub+1)));
    const radix = local ? 32 : 64;
    const endpoints = nodes*racks;
    const groupMax = local ? nodes : Math.floor(64*oversub/(oversub+1));
    const last = endpoints - (switchesPerRail-1)*groupMax;
    let spine = switchesPerRail <= 1 ? 0 : 1;
    let uplinks=0,largest=0;
    if(spine) {
      // At least one connection from each leaf to each spine. Matching port count
      // is a planning bound; routing and cable assignments are verified separately.
      for(let pass=0;pass<8;pass++) {
        largest=Math.max(Math.ceil(groupMax/oversub),spine);
        uplinks=(switchesPerRail-1)*largest+Math.max(Math.ceil(last/oversub),spine);
        const next=Math.ceil(uplinks/64);
        if(next===spine) break;
        spine=next;
        if(switchesPerRail>64) {
          // A 64-port spine cannot fan out past 64 leaves; sync uplink/port bounds with `spine` before stopping.
          largest=Math.max(Math.ceil(groupMax/oversub),spine);
          uplinks=(switchesPerRail-1)*largest+Math.max(Math.ceil(last/oversub),spine);
          break;
        }
      }
    }
    const computeLinks=rails*endpoints, upLinks=rails*uplinks;
    const leafCount=rails*switchesPerRail, spineCount=rails*spine;
    const remoteSwitches=(local?0:leafCount)+spineCount;
    const externalEnds=local?upLinks:computeLinks + 2*upLinks;
    const sharedOp=remoteSwitches*switchKW+externalEnds*portOpticalKW;
    const sharedDesign=remoteSwitches*switchKW*1.25+externalEnds*portOpticalKW;
    const peakDown=switchesPerRail===1?last:groupMax;
    return {rails,radix,opticScale,computeLinks,upLinks,leafCount,spineCount,remoteSwitches,externalEnds,
      leafPorts:peakDown+largest,leavesPerRail:switchesPerRail,spinesPerRail:spine,
      localLeafEndsPerRack:local?(computeLinks+upLinks)/racks:0,sharedOp,sharedDesign,
      oversub,hostEndsPerRack:nodes*rails};
  }
  function positiveOpt(v) {
    return v!==null && v!==undefined && v!=="" && Number.isFinite(Number(v)) && Number(v)>0 ? Number(v) : null;
  }
  function evaluate(input,work) {
    const s={...defaults,...input},profile=s.profile || "eight";
    const cabinet=profile==="nvl" || profile==="gb300";
    const nodes=cabinet?18:Math.max(1,Math.round(s.nodes??presets[profile].nodes));
    const racks=Math.max(1,Math.round(s.racks??1));
    const custPer=profile==="liquid"?positiveOpt(s.custGpusPerTray):null;
    const per=cabinet?4:custPer?Math.max(1,Math.min(16,Math.round(custPer))):8;
    const eta=Number(s.rkEta)/100;
    const optic=Number(s.rkOpticW)/1000;
    const net=fabric(profile,nodes,racks,Number(s.rkOversub),Number(s.rkFabricKW),optic);
    const rated=work.hw?.ratedCap?work.hw.ratedCap/1000:(cabinet||profile==="mi355x"?1.4:0.7);
    const gpuOp=work.boardOp/1000, gpuPeak=work.boardDesign/1000;
    const a=Math.max(0,Math.min(1,gpuOp/Math.max(rated,0.01)));
    const cappedDesign=Boolean(work.hw?.capInDesign && work.hw?.isCapped);
    const rows=[], checks=[], notes=[], unknowns=[];
    function row(name,count,unitOp,unitPeak,boundary) {
      rows.push({name,count,op:count*unitOp,design:count*unitPeak,boundary});
    }
    function check(key,label,need,cap,unit,group) { checks.push({key,label,need,cap,unit,group}); }
    let nodeOp,nodeDesign,rackOp,rackDesign,liqOp=0,liqDesign=0,mass,space,spaceUnit,
      nodeLabel,nativeDescription,reference,shelfOu=0,shelfCount=0,shelfCap=null,dcPeak=0,bom=[],trayOU=4;
    row("GPU 보드 · HBM 포함",nodes*per,gpuOp,gpuPeak,"트레이 DC");
    const hostOpticUnit=optic*net.opticScale;
    row(net.opticScale===2?"호스트측 800G 광모듈 환산 (2×400G)":"호스트측 400G 광모듈 환산",net.hostEndsPerRack,hostOpticUnit,hostOpticUnit,"트레이 DC");
    if(profile==="eight") {
      nodeLabel="DGX 서버"; spaceUnit="U"; reference=sources.eight; trayOU=8;
      const base=0.85+1.35*a;
      row("CPU·DIMM·내장 NVSwitch·NIC·팬·SSD",nodes,base,2.4,"서버 DC · 가정");
      nodeOp=(8*gpuOp+8*optic+base)/eta;
      const componentPeak=(8*gpuPeak+8*optic+2.4)/eta;
      const reserve=cappedDesign?0:Math.max(0,10.2-componentPeak);
      nodeDesign=componentPeak+reserve;
      row("내장 PSU 변환 손실",nodes,nodeOp*(1-eta),componentPeak*(1-eta),"서버 AC");
      if(reserve>0 || !cappedDesign) row("제조사 10.2 kW 상한까지 설계 여유",nodes,0,reserve,"AC 예산");
      rackOp=nodeOp*nodes; rackDesign=nodeDesign*nodes;
      mass=nodes*130.45+240;space=nodes*8+2;
      bom=[["8U 서버",nodes,"8 U · 최대 130.45 kg"],["프레임·PDU·케이블",1,"240 kg 가정"],["서비스 공간",1,"2 U 가정"]];
      nativeDescription="19인치 EIA 랙. DGX H100은 서버당 8 U, 최대 130.45 kg, 10.2 kW AC이며 공랭식입니다. 표준 배치 시 랙당 최대 4대 권장 조건을 별도로 검사합니다.";
      check("dgxNode","DGX 1대 모델 설계 / 제조사 최대",componentPeak,10.2,"kW","전원");
      check("dgxDensity","NVIDIA 권장 랙 밀도",nodes,4,"대","배치");
      notes.push("GPU와 호스트 DC 합계에 내장 PSU 효율을 한 번 적용합니다. CPU·DIMM·내장 NVSwitch·NIC·팬·SSD 합은 운전 0.85 + 1.35×GPU 상대부하 kW, 설계 2.40 kW/서버로 가정합니다."+(cappedDesign?" 하드웨어 Power Cap을 설계 예산에 반영해 제조사 10.2 kW 명판 보정을 생략했습니다.":" 설계 부하는 제조사 AC 최대 10.2 kW/서버 이상으로 잡습니다."));
      unknowns.push("6×3.3 kW 내장 PSU(4+2)와 rPDU 간 실제 결선, 회로 감액·상별 전류·장애 후 피드 여유", "서버 깊이 897.1 mm에 맞는 레일·후면 케이블 여유, 실제 프레임·배선 중량과 바닥 점하중");
    } else if(profile==="nvl") {
      nodeLabel="컴퓨트 트레이";spaceUnit="캐비닛";reference=sources.nvl;trayOU=1;
      const cpu=0.17+0.33*a,platform=0.09+0.03*a,sw=0.16+0.19*a;
      const nodeDC=4*gpuOp+4*optic+cpu+platform, nodeDCPeak=4*gpuPeak+4*optic+0.50+0.12;
      nodeOp=nodeDC;nodeDesign=nodeDCPeak;
      row("Grace CPU 2개/트레이",18,cpu,0.50,"트레이 DC · 가정");
      row("NIC·DPU·스토리지·팬·보드",18,platform,0.12,"트레이 DC · 가정");
      row("NVLink switch tray",9,sw,0.35,"랙 DC · 가정");
      row("관리 ToR",2,0.09,0.09,"랙 DC · 가정");
      const dc=nodes*nodeDC+9*sw+2*0.09;
      dcPeak=nodes*nodeDCPeak+9*0.35+2*0.09;
      const componentPeak=dcPeak/eta;
      const reserve=cappedDesign?0:Math.max(0,120-componentPeak);
      rackOp=dc/eta;rackDesign=componentPeak+reserve;
      row("랙 셸프 변환 손실",1,rackOp-dc,componentPeak-dcPeak,"랙 AC");
      if(reserve>0 || !cappedDesign) row("120 kW 참조값까지 설계 여유",1,0,reserve,"AC 예산 · 시안");
      // Reference capture is a whole-rack approximation for the design partition.
      liqOp=0.85*rackOp;liqDesign=0.85*rackDesign;
      mass=2900*0.45359237;space=1;shelfCount=8;shelfCap=4*33;
      bom=[["컴퓨트 트레이",18,"각 1 RU · Grace 2 + Blackwell 4"],["NVLink switch tray",9,"각 1 RU · ASIC 2개"],["관리 ToR",2,"BMC/OOB용"],["전원 셸프",8,"6×5.5 kW/셸프 · N+N"],["통합 프레임",1,"버스바·매니폴드·구리 백플레인 포함"]];
      nativeDescription="72 GPU 단일 NVLink 도메인 전체를 전용 캐비닛 1대로 배치합니다. 18개 컴퓨트·9개 스위치 트레이의 높이가 각각 1 RU입니다. 제조사 완성 랙의 잔여 슬롯·센터 반입 높이는 별도 설치도로 검증합니다.";
      check("nvlDc","NVL72 N+N 잔존 셸프 DC",cappedDesign?dcPeak:Math.max(dcPeak,120*eta),shelfCap,"kW","전원");
      notes.push("NVIDIA의 약 120 kW는 랙 참조값입니다."+(cappedDesign?" 현재 하드웨어 Power Cap이 설계 예산에 반영되어 120 kW 참조 하한 대신 캡 적용 부품합/효율을 사용합니다.":" 시안은 부품합/효율과 120 kW 중 큰 값을 계획 전력으로 사용하며, 계약 정격은 OEM BOM에 따릅니다.")+" 트레이 DC에는 외부 NVLink 스위치·셸프 손실이 포함되지 않습니다.");
      notes.push("CPU 2개 0.17–0.50 kW(상한은 NVIDIA PRS 예시), 나머지 트레이 0.09–0.12 kW, 스위치 트레이 0.16–0.35 kW, 관리 ToR 0.09 kW/대는 운전 추정 계수입니다. GPU 상대부하로 구간을 선형 보간합니다.");
      notes.push("참조 그림의 랙 전체 약 85% 액체/15% 공기 및 약 2,900 lb를 사용합니다. 이 열분율을 운전점에도 일정하게 적용했습니다. 네트워크·스토리지·팬·전원부의 잔여 공랭이 필요합니다.");
      unknowns.push("발주 SKU의 실제 장착·운송/운전중량(참조값의 wet/dry 미명시), 외형 높이·폭·깊이, 캐스터 점하중 및 서비스 동선","50–51 V DC 버스바·커넥터 전류, A/B 전원 결선·과도응답, 실제 capture ratio와 최악 분기 유압");
    } else if(profile==="gb300") {
      nodeLabel="컴퓨트 트레이";spaceUnit="캐비닛";reference=sources.gb300;trayOU=1;
      const cpu=0.19+0.36*a,platform=0.14+0.11*a,sw=0.22+0.28*a;
      const nodeDC=4*gpuOp+4*hostOpticUnit+cpu+platform, nodeDCPeak=4*gpuPeak+4*hostOpticUnit+0.55+0.25;
      nodeOp=nodeDC;nodeDesign=nodeDCPeak;
      row("Grace CPU 2개/트레이",18,cpu,0.55,"트레이 DC · 가정");
      row("ConnectX-8·DPU·SSD·팬·보드",18,platform,0.25,"트레이 DC · 가정");
      row("NVLink 5 switch tray",9,sw,0.50,"랙 DC · 가정");
      row("관리 ToR",2,0.12,0.12,"랙 DC · 가정");
      const dc=nodes*nodeDC+9*sw+2*0.12;
      dcPeak=nodes*nodeDCPeak+9*0.50+2*0.12;
      const componentPeak=dcPeak/eta;
      const reserve=cappedDesign?0:Math.max(0,135-componentPeak);
      rackOp=dc/eta;rackDesign=componentPeak+reserve;
      row("랙 셸프 변환 손실",1,rackOp-dc,componentPeak-dcPeak,"랙 AC");
      if(reserve>0 || !cappedDesign) row("135 kW 참조값까지 설계 여유",1,0,reserve,"AC 예산 · 시안");
      // GB300 NVL72 expands liquid cooling to ConnectX-8 / switch / compute trays (~90% liquid / 10% air).
      liqOp=0.90*rackOp;liqDesign=0.90*rackDesign;
      mass=1580;space=1;shelfCount=8;shelfCap=4*33;
      bom=[["B300 컴퓨트 트레이",18,"각 1 RU · Grace 2 + B300 4 (288GB HBM3e)"],["NVLink 5 switch tray",9,"각 1 RU · 1.8 TB/s/GPU"],["관리 ToR",2,"BMC/OOB용"],["전원 셸프",8,"8×33 kW ORv3 · N+N (잔존 132 kW DC)"],["통합 MGX 프레임",1,"버스바·매니폴드·구리 백플레인 · 약 1,580 kg"]];
      nativeDescription="72 GPU 단일 NVLink 5 도메인 전체를 NVIDIA MGX 전용 캐비닛 1대로 배치합니다. GPU당 288 GB HBM3e(총 20.7 TB/랙), 1,400 W TDP, ConnectX-8 800 Gb/s 기반이며 랙 공칭 135 kW AC·액체 포집 90%를 참조합니다.";
      check("gb300Dc","GB300 N+N 잔존 셸프 DC",dcPeak,shelfCap,"kW","전원");
      notes.push("NVIDIA GB300 NVL72의 공칭 135 kW AC를 랙 참조값으로 사용합니다."+(cappedDesign?" 현재 하드웨어 Power Cap이 설계 예산에 반영되어 135 kW 참조 하한 대신 캡 적용 부품합/효율을 사용합니다.":" 시안은 부품합/효율과 135 kW 중 큰 값을 AC 계획 전력으로 사용하며, 피크(최대 155 kW) 및 계약 정격은 OEM BOM에 따릅니다.")+" 셸프 DC 검사는 PSU 효율과 무관한 실제 부품 DC 합(약 "+fix(dcPeak)+" kW DC)을 8×33 kW N+N 잔존 출력(132 kW DC)과 대조합니다.");
      notes.push("트레이당 ConnectX-8 800 Gb/s 4개(400G 끝단 2배 환산), Grace CPU 0.19–0.55 kW, 기타 보드 0.14–0.25 kW, NVLink 5 스위치 트레이 0.22–0.50 kW, 관리 ToR 0.12 kW/대를 가정합니다.");
      notes.push("확대된 수랭 콜드플레이트 기준 랙 전체 90% 액체 / 10% 공기 열분율과 운전 중량 약 1,580 kg(약 3,480 lb)을 참조합니다.");
      unknowns.push("발주 SKU별 BBU/캐패시터 셸프 구성, 135 kW 공칭 대비 순간 피크(155 kW) 차단기 협조, 실제 wet 중량 및 캐스터 점하중","800G OSFP 광모듈·DAC 전력 실측, 50 V DC 버스바 전류 및 최악 분기 차압");
    } else if(profile==="mi355x") {
      nodeLabel="MI355X DLC 노드";spaceUnit="OU";trayOU=4;
      const shelfKW=Number(s.rkShelfKW),heightPerShelf=Number(s.rkShelfOU),massPerShelf=Number(s.rkShelfKg);
      reference=sources.mi355x;
      const cpu=0.28+0.62*a,host=0.45+0.35*a;
      nodeOp=8*gpuOp+8*optic+cpu+host;nodeDesign=8*gpuPeak+8*optic+0.90+0.80;
      row("호스트 EPYC CPU 2개/노드",nodes,cpu,0.90,"노드 DC · 가정");
      row("DRAM·NIC(8×400G)·UBB·SSD·팬",nodes,host,0.80,"노드 DC · 가정");
      row("관리 ToR · 랙 제어",1,0.12,0.18,"랙 DC · 가정");
      const dc=nodes*nodeOp+0.12;
      dcPeak=nodes*nodeDesign+0.18;
      rackOp=dc/eta;rackDesign=dcPeak/eta;
      row("셸프 변환 손실",1,rackOp-dc,rackDesign-dcPeak,"랙 AC");
      // Direct liquid cooling: 95% GPU OAM capture, 80% EPYC CPU capture.
      liqOp=nodes*(0.95*8*gpuOp+0.80*cpu);
      liqDesign=nodes*(0.95*8*gpuPeak+0.80*0.90);
      shelfCount=Number(s.rkShelves);
      const shelfFault=s.rkShelfFault!=="normal";
      const survivingShelves=shelfFault?Math.max(0,shelfCount-1):shelfCount;
      shelfCap=survivingShelves*shelfKW;
      shelfOu=shelfCount*heightPerShelf;
      space=nodes*trayOU+shelfOu+2;
      mass=320+nodes*145+shelfCount*massPerShelf+16;
      const shelfSpec="각 "+fix(shelfKW)+" kW DC · "+fix(heightPerShelf)+" OU · "+fix(massPerShelf)+" kg";
      bom=[["MI355X 8-GPU DLC 노드",nodes,"각 4 OU · 145 kg · 8×288GB HBM3e"],["전원 셸프",shelfCount,shelfSpec],["관리 ToR · 매니폴드 예비",1,"2 OU · 16 kg + 프레임 320 kg"]];
      nativeDescription="AMD Instinct MI355X 8-GPU OAM(1,400 W TBP · 288 GB HBM3e) 직접 수랭 Open Rack 구성입니다. 노드당 4 OU·145 kg, 노드 내부 Infinity Fabric 8-GPU 메시와 8개 외부 400G 레일(외부 leaf/spine)을 적용합니다.";
      check("customShelf",shelfFault?"셸프 전체 1대 정지 후 DC":"정상 셸프 전체 DC",dcPeak,shelfCap,"kW","전원");
      notes.push(shelfFault
        ?"공통 DC 버스에서 셸프 1대가 정지하면 나머지 "+survivingShelves+"대가 각 "+fix(shelfKW)+" kW DC를 공급해 총 "+fix(shelfCap)+" kW DC가 남습니다."
        :"정상 운전 조건에서 설치된 셸프 "+shelfCount+"대가 총 "+fix(shelfCap)+" kW DC를 공급합니다. N−1 시 잔존 DC는 "+fix(Math.max(0,shelfCount-1)*shelfKW)+" kW입니다.");
      notes.push("노드당 EPYC CPU 2개 0.28–0.90 kW, UBB·NIC·DRAM·팬 0.45–0.80 kW, 관리 ToR 0.12–0.18 kW/랙을 GPU 상대부하로 선형 보간합니다.");
      notes.push("직접 수랭(DLC) 액체 포집률은 MI355X GPU 95%, EPYC CPU 80%로 가정합니다. 나머지 보드·NIC·셸프 손실은 랙 공랭으로 귀속합니다.");
      unknowns.push("ODM 섀시별 실제 OU/U 높이·습식 중량·매니폴드 차압, UEC/RoCEv2 400G/800G NIC 구성 및 외부 패브릭 배치","CDU 접근온도·글리콜 조성과 고밀도(7–8노드/랙) 시 버스바 전류 여유");
    } else {
      nodeLabel="커스텀 트레이";spaceUnit="OU";
      const shelfKW=Number(s.rkShelfKW),heightPerShelf=Number(s.rkShelfOU),massPerShelf=Number(s.rkShelfKg);
      const custOU=positiveOpt(s.custTrayOU), custKg=positiveOpt(s.custTrayKg);
      const hasCapPct=s.custCapturePct!==null && s.custCapturePct!==undefined && s.custCapturePct!=="" && Number.isFinite(Number(s.custCapturePct)) && Number(s.custCapturePct)>=0 && Number(s.custCapturePct)<=100;
      trayOU=custOU??4;
      const trayKg=custKg??138;
      const gpuCapture=hasCapPct?Number(s.custCapturePct)/100:0.94;
      reference=shelfReferences[shelfKW]??null;
      const cpu=0.23+0.55*a,host=0.45+0.25*a,sw=0.31+0.41*a;
      nodeOp=per*gpuOp+2*optic+cpu+host;nodeDesign=per*gpuPeak+2*optic+0.78+0.70;
      row("호스트 CPU",nodes,cpu,0.78,"트레이 DC · 가정");
      row("DRAM·NIC·SSD·팬·보드",nodes,host,0.70,"트레이 DC · 가정");
      row("랙 scale-up switch tray",2,sw,0.72,"랙 DC · 가정");
      row("랙 scale-out leaf 섀시",2,0.35+0.15*a,0.50,"랙 DC · 가정");
      row("로컬 leaf측 광모듈 환산",net.localLeafEndsPerRack,optic,optic,"랙 DC · 가정");
      const dc=nodes*nodeOp+2*sw+2*(0.35+0.15*a)+net.localLeafEndsPerRack*optic;
      dcPeak=nodes*nodeDesign+2*0.72+2*0.50+net.localLeafEndsPerRack*optic;
      rackOp=dc/eta;rackDesign=dcPeak/eta;
      row("셸프 변환 손실",1,rackOp-dc,rackDesign-dcPeak,"랙 AC");
      liqOp=nodes*(gpuCapture*per*gpuOp+0.75*cpu)+0.8*2*sw;
      liqDesign=nodes*(gpuCapture*per*gpuPeak+0.75*0.78)+0.8*2*0.72;
      shelfCount=Number(s.rkShelves);
      const shelfFault=s.rkShelfFault!=="normal";
      const survivingShelves=shelfFault?Math.max(0,shelfCount-1):shelfCount;
      shelfCap=survivingShelves*shelfKW;
      shelfOu=shelfCount*heightPerShelf;
      space=nodes*trayOU+shelfOu+2+2+2;mass=320+nodes*trayKg+shelfCount*massPerShelf+2*30+2*16;
      const shelfSpec="각 "+fix(shelfKW)+" kW DC · "+fix(heightPerShelf)+" OU · "+fix(massPerShelf)+" kg";
      bom=[[per+" GPU 트레이",nodes,"각 "+fix(trayOU)+" OU · "+fix(trayKg)+" kg"],["전원 셸프",shelfCount,shelfSpec],["Scale-up tray",2,"각 1 OU · 30 kg"],["Scale-out leaf",2,"각 1 OU · 16 kg"],["프레임·배관·예비 공간",1,"2 OU · 320 kg"]];
      nativeDescription="52 OU·2,000 kg를 검토하는 사용자 정의 Open Rack 수랭 트레이입니다. 가속기(GPU/NPU) 칩 사양과 트레이 높이·중량·포집률을 직접 편집해 차세대 하드웨어를 시뮬레이션할 수 있습니다.";
      check("customShelf",shelfFault?"셸프 전체 1대 정지 후 DC":"정상 셸프 전체 DC",dcPeak,shelfCap,"kW","전원");
      notes.push(shelfFault
        ?"공통 DC 버스에서 셸프 1대가 정지하면 나머지 "+survivingShelves+"대가 각 "+fix(shelfKW)+" kW DC를 공급할 수 있어 총 "+fix(shelfCap)+" kW DC가 남습니다. 생존 셸프의 모든 전원 모듈이 정상인 조건입니다."
        :"정상 운전 조건에서 설치된 셸프 "+shelfCount+"대가 각 "+fix(shelfKW)+" kW DC를 공급해 총 "+fix(shelfCap)+" kW DC를 확보합니다. 셸프 1대 정지(N−1) 시 잔존 DC는 "+fix(Math.max(0,shelfCount-1)*shelfKW)+" kW입니다.");
      notes.push((reference?"선택한 정격은 Delta ORv3 셸프의 최대 DC 출력입니다.":"선택한 "+fix(shelfKW)+" kW DC는 설계 대안으로 가정한 출력입니다.")+
        " 셸프의 장착 높이와 운전 중량은 정격과 독립된 설계 입력이며, 랙 AC 수요는 DC 부하와 입력한 변환효율로 계산합니다.");
      notes.push("CPU 0.23–0.78 kW, 기타 호스트 0.45–0.70 kW, scale-up 0.31–0.72 kW 및 leaf 0.35–0.50 kW/대는 GPU 상대부하로 보간합니다."+(per!==8?" (현재 트레이당 "+per+"칩 설정에서도 호스트 CPU·DRAM과 로컬 2-레일 scale-out은 트레이당 기본 기준값을 유지하므로 고밀도 커스텀 트레이에서는 실물 호스트·NIC 전력을 별도 검증하세요.)":""));
      notes.push("액체 포집률은 GPU "+fix(gpuCapture*100)+"%, CPU 75%, scale-up 트레이 80%로 가정합니다. 남은 열과 셸프 손실은 랙 공랭으로 귀속합니다.");
      unknowns.push("DC 버스바 전류·배선·레일 호환, 랙 하중 분포·운송하중 및 실제 장착 위치");
    }
    check("leafPorts","컴퓨트 leaf 1대 최대 사용 포트",net.leafPorts,net.radix,"포트","인터커넥트");
    if(net.spinesPerRail) check("fabricWidth","2단 패브릭 · 레일당 leaf 수",net.leavesPerRail,64,"대","인터커넥트");
    unknowns.push("케이블 길이·커넥터/브레이크아웃·굽힘 반경, 실제 표준품 전력, 스토리지/관리 상위망·공유 네트워크 랙 전원 및 공간");
    return {profile,nodes,racks,gpus:nodes*per,gpusPerNode:per,trayOU,nodeLabel,nodeOp,nodeDesign,
      nodeBoundary:profile==="eight"?"AC":"DC",rackOp,rackDesign,liqOp,liqDesign,
      liquidOp:liqOp,liquidDesign:liqDesign,airOp:rackOp-liqOp,airDesign:rackDesign-liqDesign,
      mass,space,spaceLimit:cabinet?1:Number(s.spaceLimit??presets[profile].spaceLimit),spaceUnit,
      shelfOu,shelfCap,shelfCount,rows,checks,unknowns,notes,reference,nativeDescription,bom,net,
      sharedOp:net.sharedOp,sharedDesign:net.sharedDesign};
  }
  function renderResult(s,r,c=null,workloadOk=true) {
    const lines = items => items.map(x=>'<li>'+x+'</li>').join("");
    const net=r.net;
    const mode=r.profile==="liquid"?"컴퓨트 랙마다 로컬 leaf 한 쌍. spine은 외부 네트워크 랙에 배치합니다.":"컴퓨트망 leaf와 spine을 외부 네트워크 랙에 배치합니다.";
    const sourceSet=r.profile==="eight"
      ?[link(sources.eight,"DGX H100 서버"),link(sources.layout,"H100 배치·공랭"),link(sources.power,"전원 장애 도메인")]
      :r.profile==="nvl"
        ?[link(sources.nvl,"DGX GB 랙 구성"),link(sources.split,"NVL72 그림 2 · 중량/열분율"),link(sources.gpu,"PRS 전력 예산")]
        :r.profile==="gb300"
          ?[link(sources.gb300,"NVIDIA GB300 NVL72"),link(sources.nvl,"DGX GB 랙 하드웨어"),link(sources.shelf,"OCP ORv3 33 kW 셸프")]
          :r.profile==="mi355x"
            ?[link(sources.mi355x,"AMD Instinct MI355X"),link(sources.pitch,"OCP OU 피치"),link(sources.shelf,"OCP ORv3 33 kW 셸프")]
            :[link(sources.pitch,"OCP OU 피치")];
    if(r.profile==="liquid" && r.reference) sourceSet.unshift(link(r.reference,"Delta ORv3 셸프 출력 정격"));
    const bomRows=[...r.bom];
    if(c && c.inRack && c.count>0) {
      bomRows.push(["In-rack CDU",c.count,"각 "+fix(c.occOU/c.count)+" OU · "+fix(c.occKg/c.count)+" kg (냉각 설정)"]);
    }
    const linkSpeedLabel=net.opticScale===2?"800 Gb/s (2×400G 환산)":"400 Gb/s";
    return '<section class="card module"><h3>실장 구성과 전력 명세</h3><p>'+r.nativeDescription+'</p><div class="table-wrap"><table><thead><tr><th>랙 내 장비</th><th>수량</th><th>실장 조건</th></tr></thead><tbody>'+
      bomRows.map(x=>'<tr><td>'+x[0]+'</td><td>'+x[1]+'</td><td>'+x[2]+'</td></tr>').join("")+
      '</tbody></table></div>'+(workloadOk?'':'<p><strong>워크로드 배치 불가</strong> · 랙 운전 전력은 모든 GPU에 부하를 가정한 가상값입니다.</p>')+
      '<div class="table-wrap"><table><thead><tr><th>랙 내 전력 항목</th><th>수량</th><th>운전 kW'+(workloadOk?'':' (가상)')+'</th><th>설계 kW</th><th>경계</th></tr></thead><tbody>'+
      r.rows.map(x=>'<tr><td>'+x.name+'</td><td>'+fix(x.count)+'</td><td>'+fix(x.op)+'</td><td>'+fix(x.design)+'</td><td>'+x.boundary+'</td></tr>').join("")+
      '<tr><th>랙 IT 입력</th><td>1</td><th>'+fix(r.rackOp)+'</th><th>'+fix(r.rackDesign)+'</th><td>랙 AC · CDU 제외</td></tr></tbody></table></div></section>'+
      '<section class="card module"><h3>컴퓨트 scale-out 패브릭</h3><p>'+mode+' 포트 예산은 독립 레일별 '+linkSpeedLabel+' 링크와 전용 2단 패브릭을 가정합니다. 레일당 leaf가 1대면 spine은 0대입니다.</p><div class="table-wrap"><table><thead><tr><th>레일</th><th>호스트 ↔ leaf</th><th>leaf ↔ spine</th><th>Leaf / spine</th><th>외부 장비 입력</th></tr></thead><tbody><tr><td>'+net.rails+'개</td><td>'+net.computeLinks+'링크</td><td>'+net.upLinks+'링크</td><td>'+net.leafCount+' / '+net.spineCount+'대</td><td>'+fix(r.sharedOp)+' kW 운전 · '+fix(r.sharedDesign)+' kW 설계</td></tr></tbody></table></div><p>호스트 '+linkSpeedLabel+' 끝단은 트레이에, 반대쪽은 연결된 스위치에 귀속합니다. 광모듈 W는 논리 400G 끝단 환산값(800G는 2배)입니다. 실제 twin-port 모듈·DAC·AEC는 물리 케이지와 양단 사양을 대조해야 합니다. 외부 스위치 섀시 설계 전력은 기준 AC의 1.25배입니다. 독립 스토리지망 및 상위 관리망은 별도 예산입니다.</p></section>'+
      '<section class="card module"><h3>가정과 현장 확인 항목</h3><ul>'+lines(r.notes)+'</ul><ul>'+lines(r.unknowns)+'</ul><p>'+sourceSet.join(" · ")+' · '+link(sources.optics,"스위치·케이블 전력 조건")+'</p></section>';
  }
  window.PARack={defaults,presets,shelfRatings,evaluate,renderControls,renderResult,sources};
})();

/* Water-side and room-side budgets. Convention: heat kWth, AC electrical input kWe. */
window.PACool = (() => {
  'use strict';
  const defaults = {
    cduPlace:'row',coolUnits:2,coolFault:'normal',cduRackKW:100,cduRowKW:600,cduRackOU:5,cduRackKg:120,
    primaryIn:22,primaryRise:10,primaryFlow:900,secondarySupply:28,secondaryRise:10,
    branchFlow:180,pathDrop:1.1,airBudget:50,plantAir:220,dewPoint:16,coolMargin:10
  };
  const heatPerLpmK = 4.18/60;
  const eps = window.PATerms.eps;
  const fl = (v,digits=1) => Number.isFinite(v) ? v.toLocaleString('ko-KR',{maximumFractionDigits:digits}) : '—';
  const statusNames = window.PATerms.states;
  const tones = {pass:'var(--pa-pass)',watch:'var(--pa-watch)',unknown:'var(--pa-unknown)',fail:'var(--pa-fail)'};
  const statusPill = st => '<strong style="color:'+tones[st]+'">'+statusNames[st]+'</strong>';
  const nvent='https://www.nvent.com/sites/default/files/acquiadam_assets/2022-09/Spec-01467.pdf';
  const vertiv='https://www.vertiv.com/492d9c/globalassets/products/thermal-management/high-density-solutions/liebert-xdu1350-coolant-distribution-unit-application-and-planning-guide-sl-70618.pdf#page=25';
  const num = (key,label,unit,min,max,step='any') =>
    '<label id="lbl-'+key+'" for="'+key+'">'+label+' <span class="cool-unit">'+unit+'</span><input type="number" id="'+key+'" name="'+key+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+defaults[key]+'"></label>';
  const choice = (key,label,options) => '<label id="lbl-'+key+'">'+label+'<select name="'+key+'" id="'+key+'">'+options.map(([v,t])=>'<option value="'+v+'" '+(v===defaults[key]?'selected':'')+'>'+t+'</option>').join('')+'</select></label>';
  function renderControls(){
    return '<p id="coolAirNotice" class="micro" hidden>DGX H100은 공랭 전용 플랫폼입니다. 랙·행 공랭 예산과 여유율 기준만 조정합니다.</p>'+
      '<div id="coolLiquidGroup">'+
      '<div class="cool-fields">'+choice('cduPlace','CDU 배치',[['row','In-row · 행 공유'],['rack','In-rack · 랙 내부']])+
      num('coolUnits','CDU 설치 대수','대/급수 구역',1,128,1)+choice('coolFault','검토할 냉각 상태',[['normal','전체 정상 · 병렬 운전'],['unit','CDU 섀시 1대 정지']])+
      num('cduRowKW','In-row CDU 기준 열용량','kWth/대',0,10000)+num('cduRackKW','In-rack CDU 기준 열용량','kWth/대',0,2000)+
      num('cduRackOU','In-rack CDU 높이','OU/대 (가정)',0.5,52,0.5)+num('cduRackKg','In-rack CDU 운전 중량','kg/대 (가정)',0.1,2000)+'</div>'+
      '<details open><summary>공급수·유량 운전점</summary><div class="cool-fields">'+
      num('primaryIn','시설수 1차 공급','°C',0,60)+num('primaryRise','1차 허용 온도 상승','K',0,40)+num('primaryFlow','행 전체 1차 유량','L/min',0,500000)+
      num('secondarySupply','장비측 2차 공급 목표','°C',1,65)+num('secondaryRise','2차 허용 온도 상승','K',0,40)+num('branchFlow','랙별 2차 분기 유량','L/min',0,5000)+'</div></details>'+
      '<details><summary>유압·결로 조건</summary><div class="cool-fields">'+num('pathDrop','분기 최악 경로 차압','bar',0,10)+
      num('dewPoint','현장 공기 이슬점','°C',-30,55)+'</div></details></div>'+
      '<div class="cool-fields cool-air-fields">'+num('airBudget','컴퓨트 랙 공랭 예산','kWth/랙',0,1000)+num('plantAir','행 전체 공랭 예산','kWth/행',0,50000)+
      num('coolMargin','여유 작음 표시 기준','%',0,50)+'</div>';
  }
  // Dimensionless study curve; manufacturer reference values are shown separately in the UI.
  function approachFactor(atd){
    if(atd<4-eps || atd>8+eps) return null;
    atd=Math.max(4,Math.min(8,atd));
    if(atd<=6) return 0.68 + 0.16*(atd-4);
    return 1 + 0.14*(atd-6);
  }
  function rollup(checks){
    for(const state of ['fail','unknown','watch']) if(checks.some(x=>x.state===state)) return state;
    return 'pass';
  }
  function evaluate(raw, rack){
    const s={...defaults,...raw};
    const racks=Number(s.racks);
    const useLiquid=s.profile!=='eight';
    const inRack=useLiquid && s.cduPlace==='rack';
    const domainRacks=inRack?1:racks;
    const count=useLiquid?Number(s.coolUnits):0;
    const live=useLiquid?Math.max(0,count-(s.coolFault==='unit'?1:0)):0;
    const checks=[];
    function add(key,name,need,limit,unit,scope,detail,{state,watch=true}={}){
      if(!state) {
        if(!Number.isFinite(need)||!Number.isFinite(limit)) state='unknown';
        else if(need>limit+eps) state='fail';
        else if(watch && Number(s.coolMargin)>0 && limit>0 && need>0 && 100*(limit-need)/limit<Number(s.coolMargin)-eps) state='watch';
        else state='pass';
      }
      checks.push({key:'cool-'+key,name,need,limit,unit,scope,detail,state});
    }
    const sharedDesign=Number(rack.sharedDesign ?? 0),sharedOp=Number(rack.sharedOp ?? 0);
    const atd=Number(s.secondarySupply)-Number(s.primaryIn);
    const ratio=approachFactor(atd);
    const baseKW=Number(inRack?s.cduRackKW:s.cduRowKW);
    const branch=Number(s.branchFlow), primary=Number(s.primaryFlow);
    // Four heat balances use the same fluid (water), target branch flow, and temperatures.
    const groupFlow=branch*domainRacks;
    const groupBaseElectrical=count*(inRack?0.16:0.30);
    const groupPump=useLiquid?Math.max(0,groupFlow*Number(s.pathDrop)/(600*0.60))+groupBaseElectrical:0;
    const rackAux=inRack?groupPump:0, rowAux=useLiquid&&!inRack?groupPump:0;
    const heatToWater=0.80;
    const pumpHeat=groupPump*heatToWater;
    const qDomain=useLiquid?rack.liquidDesign*domainRacks+pumpHeat:0;
    const qRow=useLiquid?rack.liquidDesign*racks+(rackAux*racks+rowAux)*heatToWater:0;
    const qRowOp=useLiquid?rack.liquidOp*racks+(rackAux*racks+rowAux)*heatToWater:0;
    const qAirRack=rack.airDesign+rackAux*(1-heatToWater);
    const qAirRow=qAirRack*racks+rowAux*(1-heatToWater)+sharedDesign;
    const qAirOp=(rack.airOp+rackAux*(1-heatToWater))*racks+rowAux*(1-heatToWater)+sharedOp;
    add('airrack','잔여 공랭 · 컴퓨트 랙',qAirRack,Number(s.airBudget),'kWth','랙','전원 변환·팬·스위치 등 공기로 배출되는 랙 열');
    add('airrow','공랭 · 행 전체',qAirRow,Number(s.plantAir),'kWth','행','컴퓨트 랙 + 외장 공유망 + CDU의 공기측 열');
    const coolant=(heat,flow)=>flow>0?heat/(heatPerLpmK*flow):null;
    const secRise=useLiquid?coolant(rack.liquidDesign,branch):null;
    const priRise=useLiquid?coolant(qRow,primary):null;
    const secReturn=secRise===null?null:Number(s.secondarySupply)+secRise;
    const priReturn=priRise===null?null:Number(s.primaryIn)+priRise;
    // The CDU hot-side inlet includes the pump heat assigned to the secondary coolant.
    const hxHotRise=useLiquid?coolant(qDomain,groupFlow):null;
    const hxHotIn=hxHotRise===null?null:Number(s.secondarySupply)+hxHotRise;
    let hxCap=null,head=null;
    if(useLiquid) {
      const scope=inRack?'영향받는 랙':'행 공유';
      const domainName=inRack?'랙':'행';
      add('branch','2차 분기 열수송',rack.liquidDesign,heatPerLpmK*branch*Number(s.secondaryRise),'kWth','랙','물 기준 · IT의 액체 포집열, CDU 내부 펌프열은 열교환기에 포함');
      add('primary','시설수 1차 열수송',qRow,heatPerLpmK*primary*Number(s.primaryRise),'kWth','행','모든 랙의 액체 열 + 펌프의 물측 열');
      add('direction','냉수측 온도 접근',Number(s.primaryIn),Number(s.secondarySupply),'°C',scope,'2차 공급 목표는 1차 입수보다 높아야 함',{state:atd>0?'pass':'fail',watch:false});
      add('dew','이슬점 + 2 K',Number(s.dewPoint)+2,Number(s.secondarySupply),'°C','랙','2차 공급 목표에 2 K 결로 여유를 가정',{watch:false});
      hxCap=live===0?0:ratio===null?null:baseKW*ratio*live;
      add('hx','CDU 열교환 · '+domainName,qDomain,hxCap,'kWth',scope,'ATD '+fl(atd)+' K · '+live+'대 가용'+(ratio===null?' · 4–8 K 보간 범위 밖':''));
      const flowEnd=inRack?150:1150, perUnitFlow=live>0?groupFlow/live:null;
      add('pump-flow','2차 펌프 유량 · '+domainName,groupFlow,flowEnd*live,'L/min',scope,'설계용 유량 곡선 상한 · 균등 병렬 분배 가정');
      if(live===0) head=0;
      else if(groupFlow>0 && perUnitFlow<=flowEnd) head=2.40-1.60*(perUnitFlow/flowEnd)**2;
      const dpDetail=live>0&&groupFlow<=0?' · 2차 유량 0 L/min (유압 운전점 미정)':head===null?' · 유량 곡선 범위 밖':'';
      add('dp','최악 분기 차압',Number(s.pathDrop),head,'bar',scope,'호스·QD·콜드플레이트·매니폴드·필터를 포함한 입력 차압'+dpDetail);
      if(priReturn!==null && hxHotIn!==null) {
        add('hot-pinch','고온단 온도 교차',priReturn,hxHotIn,'°C',scope,'1차 환수는 펌프의 물측 발열을 포함한 열교환기 2차 입수보다 낮아야 함',{state:priReturn<hxHotIn-eps?'pass':'fail',watch:false});
      }
    }
    const state=rollup(checks);
    const concerns=checks.filter(x=>x.state===state && state!=='pass');
    const summary=state==='pass'?'입력한 냉각 조건 충족':concerns.map(x=>x.name).join(' · ');
    return {state,summary,rackAux,rowAux,rackAuxDesign:rackAux,rowAuxDesign:rowAux,
      occOU:inRack?count*Number(s.cduRackOU):0,occKg:inRack?count*Number(s.cduRackKg):0,checks,useLiquid,inRack,count,live,
      groupFlow,domainRacks,racks,atd,ratio,baseKW,hxCap,head,qDomain,qRow,qRowOp,qAirRack,qAirRow,qAirOp,secReturn,priReturn,
      rackLiquidOp:rack.liquidOp,rackLiquidDesign:rack.liquidDesign,sharedDesign};
  }
  const row=cells=>'<tr>'+cells.map(x=>'<td>'+x+'</td>').join('')+'</tr>';
  const table=(headers,body)=>'<div class="cool-scroll"><table><thead><tr>'+headers.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
  function renderResult(raw,r,c,workloadOk=true){
    const s={...defaults,...raw},sw=Number(s.coolMargin);
    const tempSpan=(supply,ret)=>Number.isFinite(ret)?fl(supply)+' → '+fl(ret)+' °C':fl(supply)+' °C → —';
    const liqAmp=c.useLiquid?'<div><small>2차 공급 → 요구 환수</small><b>'+tempSpan(s.secondarySupply,c.secReturn)+'</b></div><div><small>1차 공급 → 요구 환수</small><b>'+tempSpan(s.primaryIn,c.priReturn)+'</b></div>':'';
    const graphic='<div class="cool-kpis"><div><small>설계 액체 열부하 · 행</small><b>'+fl(c.qRow)+' kWth</b></div><div><small>설계 공기 열부하 · 행</small><b>'+fl(c.qAirRow)+' kWth</b></div>'+liqAmp+'</div>';
    const checks=table(['설계 제약','범위','수요','가용·한도','판정'],c.checks.map(x=>row([x.name,x.scope,fl(x.need,2)+' '+x.unit,Number.isFinite(x.limit)?fl(x.limit,2)+' '+x.unit:'곡선 범위 밖',statusPill(x.state)])).join(''));
    const liquidNote=c.useLiquid?'<p>요구 환수는 지정 유량이 설계 열량을 모두 운반할 때의 열수지 값입니다. 냉각 조건이 초과되면 실제 출수·칩 온도는 미확정입니다.'+(c.live===0?' 현재 가용 CDU가 0대이지만, 시스템 전력 명세의 CDU 보조전력은 정상 운전 기준값을 유지합니다.':'')+'</p>':'<p>DGX H100 공랭 구성의 설계 열은 실내 공기로 방출됩니다. 컴퓨트 랙 공랭 예산과 행 전체 공조 예산을 바꿔 비교할 수 있습니다.</p>';
    const normalAux=c.rackAux*c.racks+c.rowAux;
    const operatingLabel=workloadOk?'운전 시':'<strong>워크로드 배치 불가</strong> · 가상 운전 시';
    const metrics='<p>'+operatingLabel+' 행의 액체 부하 <b>'+fl(c.qRowOp)+' kWth</b>, 공기 부하 <b>'+fl(c.qAirOp)+' kWth</b>, CDU 전기 입력 <b>'+fl(normalAux,2)+' kWe</b>. 시설 냉동기·CRAH 팬·1차 펌프 전력은 별도입니다.</p>';
    const sweepKey=c.useLiquid?(c.inRack?'cduRackKW':'cduRowKW'):'airBudget';
    const factors=[0.5,0.75,1,1.25,1.5];
    const sweep=table([c.useLiquid?'1대 기준 열용량':'랙 공랭 예산','현재 대비',c.useLiquid?'ATD·장애 반영 가용':'랙당 가용','설계 판정','제한 항목'],factors.map(scale=>{
      const capacity=Number(s[sweepKey])*scale, cf=evaluate({...s,[sweepKey]:capacity},r);
      const avail=c.useLiquid?(Number.isFinite(cf.hxCap)?fl(cf.hxCap)+' kWth':'곡선 범위 밖'):fl(capacity)+' kWth';
      return row([fl(capacity)+' kWth',Math.round(100*scale)+'%',avail,statusPill(cf.state),cf.state==='pass'?'—':cf.summary]);
    }).join(''));
    const sources='<details><summary>열수지·모델 곡선·실제 CDU 참조값</summary><p>물의 밀도 1 kg/L와 비열 4.18 kJ/(kg·K)로 Q = 4.18 × 유량(L/min) × ΔT(K) ÷ 60을 적용합니다. 100 L/min과 10 K이면 약 69.7 kWth입니다. 글리콜 농도에 따라 물성을 바꾸는 것이 정식 모델의 입력 조건입니다.</p>'+
      '<p>시안의 CDU는 사용자 정의 설비입니다. 기준 열용량은 ATD(2차 공급 − 1차 입수) 6 K에서 입력합니다. 가상 민감도 곡선의 (4, 6, 8 K) 계수 (0.68, 1.00, 1.28) 사이만 선형 보간합니다. 물측 유량·온도 조건, 냉매 조성 및 1·2차 유량별 실제 HX 곡선은 제품 선정 단계에서 대체해야 합니다.</p>'+
      '<p>2차 펌프 가용 차압(bar)은 설계 가정 2.4 − 1.6 × (운전 1대당 유량/기준유량)²입니다. 기준 유량은 in-rack 150, in-row 1,150 L/min이며 곡선 범위 밖이면 가용 차압을 비워 둡니다. 펌프·제어기 입력은 유량 × 최악 경로 차압 ÷ (600 × 0.60) + 운전대당 고정 보조전력(in-rack 0.16, in-row 0.30 kW)으로 추정합니다. 이 중 80%를 액체, 20%를 공기로 귀속합니다.</p>'+
      '<p>정상 시 설치된 CDU는 모두 병렬로 운전합니다. 섀시 정지를 선택하면 행 공유 또는 영향받는 랙에서 1대분의 용량·유량·차압을 제외합니다. 전력 표시는 정상 운전 기준이며 고장 검사는 설계 열과 정상 펌프 발열을 유지합니다. In-rack CDU는 기본값 대당 5 OU·운전 120 kg이며 냉각 입력에서 조정할 수 있습니다. 실제 제품의 19인치 U와 OpenU 호환성은 어댑터와 레일을 확인합니다.</p>'+
      '<p>실물 카탈로그에서 nVent CDU100은 6 K 접근온도·1차 100 L/min에 100 kWth, 기본 모드 820 W, 섀시 4U입니다. Vertiv XDU1350은 4 K 접근온도에서 1,368 kWth, 2펌프 모드 최대 1,200 L/min @ 외부 차압 2.44 bar, 해당 최대 유량·차압에서 13.7 kWe를 제시합니다. <a href="'+nvent+'" target="_blank" rel="noopener">nVent CDU100 사양</a> · <a href="'+vertiv+'" target="_blank" rel="noopener">Vertiv XDU1350 표 4.1</a></p></details>';
    return '<section class="cool-results"><h3>설계 열부하와 냉각 한계</h3>'+graphic+metrics+liquidNote+checks+'<p>같은 제약 안에서 남은 용량이 '+fl(sw)+'% 미만이면 검토 필요로 표시합니다. 공급·환수 온도 및 이슬점은 직접 비교합니다.</p><h3>냉각용량 민감도</h3><p>기준 용량만 바꾸고 시설수, 분기 유량, 차압, 공랭 조건을 고정해 모든 제약을 재계산합니다.</p>'+sweep+sources+'</section>';
  }
  return {defaults,renderControls,evaluate,renderResult,statusNames};
})();
