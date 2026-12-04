/* Meridian: demo dataset (entities, traffic, incidents, pipelines, experiments, alerts, logs).
   EVERYTHING in the UI is derived from this one deterministic dataset (seeded PRNG), so KPIs, charts
   and tables always agree. It is DEMO DATA. One record family (the PreferenceLab reward model and its
   four training runs) carries measured values from the project README; it is flagged `measured:true`.
   Replace this module (and queries.js) with a real backend through adapters/api.js.

   Time model: 180 days of hourly data ending at U.NOW (2026-12-04 12:00 UTC).
     hour index h = 0..NH-1, ts = DB.tsH(h);   day index j = 0..DAYS-1 covers hours [24j, 24j+23].
*/
(function(){
const M=window.M,U=M.U;
const DB=M.DB={};
const NOW=U.NOW,H=U.H,D=U.D,DAYS=180,NH=DAYS*24,T=U.parseTs;
Object.assign(DB,{NOW,DAYS,NH,ENVS:['dev','staging','prod'],ENV_NAMES:{dev:'Development',staging:'Staging',prod:'Production'}});
DB.tsH=i=>NOW-(NH-1-i)*H;
DB.hIdx=ts=>NH-1-Math.round((NOW-ts)/H);
DB.dIdx=ts=>Math.floor(DB.hIdx(ts)/24);
DB.dayEnd=j=>DB.tsH(j*24+23);
DB.dayLabel=j=>U.date(DB.dayEnd(j));

/* ------------------------------------------------------------------ workspaces, people */
DB.workspaces=[
  {id:'ws-core',name:'Core ML Platform',initials:'CM',desc:'Risk, retention and supply-chain models'},
  {id:'ws-growth',name:'Growth Science',initials:'GS',desc:'Pricing and conversational products'},
  {id:'ws-research',name:'Reward Modeling Lab',initials:'RM',desc:'Preference and reward models'}
];
DB.people=[
  {id:'u-mo',name:'M. Okafor',role:'Senior ML Engineer',team:'Fraud Platform',tone:'slate'},
  {id:'u-si',name:'S. Iyer',role:'ML Engineer',team:'Retention Science',tone:'terra'},
  {id:'u-lb',name:'L. Brandt',role:'MLOps Engineer',team:'Supply Chain ML',tone:'olive'},
  {id:'u-dw',name:'D. Weiss',role:'Staff ML Engineer',team:'Conversational AI',tone:'mauve'},
  {id:'u-jm',name:'J. Moreau',role:'Research Engineer',team:'Vision Systems',tone:'slate'},
  {id:'u-rt',name:'R. Tanaka',role:'Data Scientist',team:'Pricing Science',tone:'terra'},
  {id:'u-you',name:'You',role:'Researcher',team:'Reward Modeling Lab',tone:'olive'}
];
DB.person=id=>DB.people.find(p=>p.id===id)||{id,name:id,role:'',team:'',tone:'mauve'};
DB.me={id:'u-demo',name:'Demo Analyst',role:'MLOps Engineer',team:'Platform'};

/* ------------------------------------------------------------------ models */
DB.models=[
  {id:'fraud-detector',name:'Fraud Detector',kind:'binary',framework:'XGBoost 2.0',ws:'ws-core',team:'Fraud Platform',owner:'u-mo',task:'Card-not-present fraud scoring',dataset:'txn-events',datasetVer:'2026.11-r7',color:'#2D4354',pi:.03,fpr:.012,nEval:5200,primary:'auc',labelDelayH:48,tags:['risk','real-time'],desc:'Gradient-boosted classifier that scores card-not-present transactions inside the payment authorisation path.'},
  {id:'churn-predictor',name:'Churn Predictor',kind:'binary',framework:'LightGBM 4.3',ws:'ws-core',team:'Retention Science',owner:'u-si',task:'30-day subscription churn',dataset:'customer-snapshots',datasetVer:'2026.10-r3',color:'#9E6752',pi:.14,fpr:.12,nEval:1800,primary:'auc',labelDelayH:720,tags:['retention','batch+online'],desc:'Predicts the probability that an active subscriber cancels within 30 days. Feeds the retention campaign scheduler.'},
  {id:'demand-forecaster',name:'Demand Forecaster',kind:'regression',framework:'PyTorch 2.3 · LSTM',ws:'ws-core',team:'Supply Chain ML',owner:'u-lb',task:'Daily SKU demand forecast',dataset:'sales-daily',datasetVer:'2026.11-r2',color:'#73766A',target:{name:'daily_units',unit:'units',mean:540,sd:210},nEval:320,primary:'r2',labelDelayH:24,tags:['supply-chain','forecast'],desc:'Sequence model forecasting next-day unit demand per SKU and region.'},
  {id:'support-assistant',name:'Support Assistant',kind:'llm',framework:'Llama 3.1 8B · LoRA',ws:'ws-growth',team:'Conversational AI',owner:'u-dw',task:'Customer-support drafting assistant',dataset:'support-transcripts',datasetVer:'2026.10-r5',color:'#534145',nEval:400,primary:'quality',labelDelayH:0,tags:['llm','customer-facing'],desc:'Fine-tuned instruction model that drafts replies for support agents. Quality is scored nightly by a judge model plus agent thumbs.'},
  {id:'defect-vision',name:'Defect Vision',kind:'multiclass',framework:'PyTorch 2.3 · ResNet-50',ws:'ws-core',team:'Vision Systems',owner:'u-jm',task:'Assembly-line surface defect classification',dataset:'line-images',datasetVer:'2026.10-r1',color:'#E4A95F',classes:['ok','scratch','dent','crack','discoloration'],freq:[.82,.07,.05,.03,.03],nEval:2400,primary:'macroF1',labelDelayH:24,tags:['vision','gpu'],desc:'Image classifier on the line cameras. Runs on T4 GPUs next to the production line.'},
  {id:'price-elasticity',name:'Price Elasticity',kind:'regression',framework:'LightGBM 4.3',ws:'ws-growth',team:'Pricing Science',owner:'u-rt',task:'Price elasticity estimate per product',dataset:'pricing-experiments',datasetVer:'2026.11-r1',color:'#7F9AAD',target:{name:'price_elasticity',unit:'',mean:-1.4,sd:.42},nEval:240,primary:'r2',labelDelayH:168,tags:['pricing'],desc:'Estimates demand elasticity used by the price quoting service.'},
  {id:'preferencelab-reward',name:'PreferenceLab Reward Model',kind:'preference',framework:'DeBERTa-v3-base',ws:'ws-research',team:'Reward Modeling Lab',owner:'u-you',task:'Pairwise human-preference scoring',dataset:'Anthropic HH-RLHF helpful-base',datasetVer:'09be8c5',color:'#C99480',offlineOnly:true,primary:'pairAcc',labelDelayH:0,tags:['reward-model','offline'],measured:true,desc:'Reward model trained with a Bradley-Terry loss. Evaluated offline on HH-RLHF helpful-base. Not deployed: no production telemetry exists for it.'}
];
DB.model=id=>DB.models.find(m=>m.id===id);

/* ------------------------------------------------------------------ versions */
const V=(model,version,stage,created,q,extra)=>Object.assign({id:model+'-'+version.replace(/\./g,'-'),model,version,stage,createdAt:T(created),q},extra||{});
DB.versions=[
  V('fraud-detector','4.0.2','archived','2026-08-12',.955,{exp:'exp-fraud-xgb-depth',notes:'Baseline before velocity features.'}),
  V('fraud-detector','4.1.0','archived','2026-10-10',.962,{exp:'exp-fraud-xgb-depth',notes:'Added velocity_24h and device_age_days.'}),
  V('fraud-detector','4.2.0','archived','2026-11-14',.968,{exp:'exp-fraud-lgbm-compare',notes:'Rolled back 19 Nov: p99 latency regression from deeper trees.'}),
  V('fraud-detector','4.2.1','production','2026-11-27',.969,{exp:'exp-fraud-lgbm-compare',notes:'Hotfix: tree depth capped at 9, inference unchanged in accuracy.'}),
  V('fraud-detector','4.3.0-rc1','staging','2026-11-30',.974,{exp:'exp-fraud-sequence-model',notes:'Adds sequence embedding feature. Under shadow evaluation.'}),
  V('churn-predictor','2.5.1','archived','2026-07-30',.881,{exp:'exp-churn-lgbm-refresh'}),
  V('churn-predictor','2.6.0','archived','2026-09-18',.889,{exp:'exp-churn-lgbm-refresh'}),
  V('churn-predictor','2.7.0','production','2026-10-28',.896,{exp:'exp-churn-lgbm-refresh',notes:'Trained on snapshots to 2026-10-20. Live performance has degraded since mid-November (drift).'}),
  V('churn-predictor','2.8.0','staging','2026-12-02',.905,{exp:'exp-churn-lgbm-refresh',notes:'Retrained on snapshots to 2026-11-28 to address drift.'}),
  V('demand-forecaster','3.0.0','archived','2026-09-01',70,{exp:'exp-demand-lstm-horizons'}),
  V('demand-forecaster','3.1.0','production','2026-11-03',62,{exp:'exp-demand-lstm-horizons',notes:'Promo features added. Rolled back once on 6 Nov, redeployed 9 Nov.'}),
  V('demand-forecaster','3.2.0','staging','2026-11-26',56,{exp:'exp-demand-tft',notes:'Temporal Fusion Transformer variant.'}),
  V('support-assistant','1.2.0','archived','2026-09-10',.78,{exp:'exp-support-lora-r'}),
  V('support-assistant','1.3.0','archived','2026-10-14',.80,{exp:'exp-support-lora-r'}),
  V('support-assistant','1.4.0','production','2026-11-10',.83,{exp:'exp-support-lora-r'}),
  V('support-assistant','1.5.0-beta','staging','2026-11-24',.86,{exp:'exp-support-dpo',notes:'DPO-tuned on agent preference pairs.'}),
  V('defect-vision','1.9.0','archived','2026-08-20',.930,{exp:'exp-defect-resnet-augment'}),
  V('defect-vision','2.0.0','production','2026-10-12',.945,{exp:'exp-defect-resnet-augment'}),
  V('defect-vision','2.1.0','development','2026-11-19',.952,{exp:'exp-defect-resnet-augment'}),
  V('price-elasticity','1.1.0','archived','2026-08-28',.17,{exp:'exp-price-gbm-features'}),
  V('price-elasticity','1.2.0','production','2026-11-18',.15,{exp:'exp-price-gbm-features'}),
  V('price-elasticity','1.3.0','staging','2026-11-30',.14,{exp:'exp-price-gbm-features',notes:'Canary at 10% of staging traffic.'}),
  V('preferencelab-reward','v1.0.0','archived','2026-12-03',.483,{exp:'exp-pl-v1',measured:true,notes:'Failed run: loss stuck at ln 2. bf16 emulated on a T4, rewards quantised, no collapse guard.'}),
  V('preferencelab-reward','v2.0.0','candidate','2026-12-04',.6618,{exp:'exp-pl-v2',measured:true,notes:'Response-aware pooling, fp32 master weights, learning gate. Evaluated offline only. Not deployed.'})
];
DB.version=id=>DB.versions.find(v=>v.id===id);
DB.modelVersions=mid=>DB.versions.filter(v=>v.model===mid);
DB.versions.forEach(v=>{const m=DB.model(v.model);v.framework=m.framework;v.artifact={uri:'s3://meridian-models/'+v.model+'/'+v.version+'/model'+(m.kind==='binary'||m.kind==='regression'?'.bin':'.safetensors'),sizeMB:m.kind==='llm'?Math.round(16200+(U.hash(v.id)%900)):m.kind==='multiclass'?98:m.kind==='preference'?738:Math.round(18+(U.hash(v.id)%40)),sha:('0000000'+U.hash(v.id).toString(16)).slice(-8)}});

/* ------------------------------------------------------------------ serving timelines (which version served when) */
const S=(from,to,version)=>({from:from?T(from):null,to:to?T(to):null,version});
DB.timeline={
  prod:{
    'fraud-detector':[S(null,'2026-10-14T09','4.0.2'),S('2026-10-14T09','2026-11-18T12','4.1.0'),S('2026-11-18T12','2026-11-19T21','4.2.0'),S('2026-11-19T21','2026-11-29T09','4.1.0'),S('2026-11-29T09',null,'4.2.1')],
    'churn-predictor':[S(null,'2026-10-30T10','2.6.0'),S('2026-10-30T10',null,'2.7.0')],
    'demand-forecaster':[S(null,'2026-11-05T09','3.0.0'),S('2026-11-05T09','2026-11-06T15','3.1.0'),S('2026-11-06T15','2026-11-09T10','3.0.0'),S('2026-11-09T10',null,'3.1.0')],
    'support-assistant':[S(null,'2026-11-12T08','1.3.0'),S('2026-11-12T08',null,'1.4.0')],
    'defect-vision':[S(null,'2026-10-15T07','1.9.0'),S('2026-10-15T07',null,'2.0.0')],
    'price-elasticity':[S(null,'2026-11-20T14','1.1.0'),S('2026-11-20T14',null,'1.2.0')]
  },
  staging:{
    'fraud-detector':[S('2026-09-20T00','2026-11-30T10','4.2.1'),S('2026-11-30T10',null,'4.3.0-rc1')],
    'churn-predictor':[S('2026-09-20T00','2026-12-02T14','2.7.0'),S('2026-12-02T14',null,'2.8.0')],
    'demand-forecaster':[S('2026-09-20T00','2026-11-28T10','3.1.0'),S('2026-11-28T10',null,'3.2.0')],
    'support-assistant':[S('2026-09-20T00','2026-11-27T10','1.4.0'),S('2026-11-27T10',null,'1.5.0-beta')],
    'price-elasticity':[S('2026-09-20T00','2026-12-01T09','1.2.0'),S('2026-12-01T09',null,'1.3.0')]
  },
  dev:{
    'defect-vision':[S('2026-11-19T08',null,'2.1.0')],
    'support-assistant':[S('2026-11-24T08',null,'1.5.0-beta')]
  }
};
DB.servingVersion=(model,env,ts)=>{const tl=(DB.timeline[env]||{})[model];if(!tl)return null;for(const s of tl){if((s.from==null||ts>=s.from)&&(s.to==null||ts<s.to))return s.version}return null};
DB.dayVersion=(model,env,j)=>DB.servingVersion(model,env,DB.tsH(j*24+12));

/* ------------------------------------------------------------------ endpoints and deployments */
const EP=(slug,model,o)=>Object.assign({slug,model},o);
const EPDEF=[
  EP('fraud-score','fraud-detector',{path:'/v1/fraud/score',kind:'rest',shape:'consumer',rps:22,growth:.22,p50:16,r:[1.55,1.95,3.1],err:.08,to:.02,repl:6,rate:.19,inst:'cpu.c5.2xl',var:4e-6,slo:{p95:60,err:.5},auth:'mTLS'}),
  EP('churn-score','churn-predictor',{path:'/v1/churn/score',kind:'rest',shape:'business',rps:3.8,growth:.08,p50:38,r:[1.6,2.0,3.3],err:.12,to:.03,repl:3,rate:.19,inst:'cpu.c5.2xl',var:2e-5,slo:{p95:120,err:.5},auth:'OAuth2 client credentials'}),
  EP('demand-forecast','demand-forecaster',{path:'/v1/demand/forecast',kind:'rest',shape:'batch',rps:.9,growth:.05,p50:95,r:[1.7,2.2,3.6],err:.25,to:.05,repl:2,rate:.34,inst:'cpu.m5.4xl',var:4e-4,slo:{p95:400,err:1},auth:'OAuth2 client credentials'}),
  EP('support-chat','support-assistant',{path:'/v1/support/draft',kind:'llm',shape:'business',rps:5.6,growth:.35,p50:1650,r:[1.5,1.85,2.8],err:.45,to:.30,repl:4,rate:1.35,inst:'gpu.a10g',var:0,tin:640,tout:240,cin:1.5e-6,cout:6e-6,slo:{p95:4500,err:1.5},auth:'OAuth2 client credentials'}),
  EP('defect-detect','defect-vision',{path:'/v1/vision/classify',kind:'rest',shape:'line',rps:14,growth:.02,p50:52,r:[1.5,1.8,2.7],err:.20,to:.04,repl:3,rate:.55,inst:'gpu.t4',var:3e-6,slo:{p95:150,err:1},auth:'mTLS'}),
  EP('price-quote','price-elasticity',{path:'/v1/price/quote',kind:'rest',shape:'consumer',rps:9,growth:.12,p50:22,r:[1.6,2.0,3.2],err:.10,to:.02,repl:2,rate:.19,inst:'cpu.c5.2xl',var:3e-6,slo:{p95:80,err:.5},auth:'API key'})
];
const ENV_SCALE={prod:{k:1,repl:1},staging:{k:.04,repl:.34},dev:{k:.006,repl:.2}};
const ENV_START={staging:T('2026-09-20T00'),dev:null};
DB.endpoints=[];DB.deployments=[];
const AVAIL={prod:EPDEF.map(e=>e.slug),staging:['fraud-score','churn-score','demand-forecast','support-chat','price-quote'],dev:['defect-detect','support-chat']};
DB.envEndpoints=env=>DB.endpoints.filter(e=>e.env===env);
DB.endpoint=id=>DB.endpoints.find(e=>e.id===id);
['prod','staging','dev'].forEach(env=>{
  AVAIL[env].forEach(slug=>{
    const d=EPDEF.find(e=>e.slug===slug),sc=ENV_SCALE[env];
    const tl=DB.timeline[env][d.model];
    const startTs=tl[0].from||T('2026-06-01T00');
    const ep={id:env+':'+slug,env,slug,model:d.model,path:d.path,method:'POST',kind:d.kind,auth:d.auth,slo:Object.assign({},d.slo),shape:d.shape,rateLimit:Math.round(d.rps*sc.k*4)+20,startTs,def:d,scale:sc,repl:Math.max(1,Math.round(d.repl*sc.repl)),growth:d.growth,ownerTeam:DB.model(d.model).team};
    DB.endpoints.push(ep);
  });
});

/* ------------------------------------------------------------------ incident script (applied to series, referenced by alerts) */
DB.events=[];
const EV=(id,endpoint,from,to,fx)=>DB.events.push({id,endpoint,from:T(from),to:T(to),fx});
EV('ev-fraud-lat','prod:fraud-score','2026-11-18T13','2026-11-19T21',{lat:1.38,p99:3.4,err:.15});
EV('ev-support-to','prod:support-chat','2026-11-27T02','2026-11-27T08',{lat:1.6,to:6.5,err:3.2});
EV('ev-defect-gpu','prod:defect-detect','2026-11-08T09','2026-11-08T11',{err:38,req:.55});
EV('ev-price-up','prod:price-quote','2026-12-02T16','2026-12-02T19',{err:2.8,lat:1.4});
EV('ev-support-lat','prod:support-chat','2026-12-03T20','2026-12-04T13',{lat:1.3,p95:1.5,p99:1.9});
EV('ev-demand-null','prod:demand-forecast','2026-11-25T04','2026-11-26T02',{err:4.1});
EV('ev-fraud-campaign','prod:fraud-score','2026-11-26T18','2026-11-28T02',{req:1.5,lat:1.1});
(function genRandomEvents(){
  const r=U.rng('events-v2'),slugs=['fraud-score','churn-score','support-chat','defect-detect','price-quote','demand-forecast'];
  const when=[36,52,63,71,88,97,121,138,150,166];
  when.forEach((daysAgo,i)=>{
    const slug=slugs[Math.floor(r()*slugs.length)],start=NOW-daysAgo*D+Math.floor(r()*16)*H,hrs=2+Math.floor(r()*5);
    const kind=r()<.55?'lat':'err';
    DB.events.push({id:'ev-rnd-'+i,endpoint:'prod:'+slug,from:start,to:start+hrs*H,fx:kind==='lat'?{lat:1.5+r()*.9,p99:2+r()*1.5}:{err:1+r()*3,to:.5+r()}});
  });
})();
const evFx=(endpointId,ts)=>{const out=[];for(const e of DB.events)if(e.endpoint===endpointId&&ts>=e.from&&ts<e.to)out.push(e.fx);return out};

/* ------------------------------------------------------------------ hourly series per endpoint */
const KEYS=['req','err','to','p50','p90','p95','p99','cfix','cvar','tin','tout','cpu','mem','gpu','gmem','repl'];
DB.series={};
function trafficShape(kind,ts){
  const d=new Date(ts),hr=d.getUTCHours(),dow=d.getUTCDay(),wk=dow===0||dow===6;
  const peak=kind==='consumer'?19:kind==='business'?14:kind==='line'?10:5;
  const amp=kind==='batch'?.95:kind==='line'?.28:.55;
  let f=0.62+amp*(0.5+0.5*Math.cos((hr-peak)/24*2*Math.PI));
  if(kind==='consumer')f*=wk?1.14:1;else if(kind==='business')f*=wk?.52:1;else if(kind==='line')f*=(dow===0?.35:wk?.7:1);
  return f;
}
DB.endpoints.forEach(ep=>{
  const d=ep.def,r=U.rng('traffic-'+ep.id),sc=ep.scale,s={};
  KEYS.forEach(k=>s[k]=new Float32Array(NH));
  const gpu=d.inst.indexOf('gpu')===0;
  const startH=Math.max(0,DB.hIdx(ep.startTs));
  let driftN=0;
  for(let h=0;h<NH;h++){
    const ts=DB.tsH(h);
    if(h<startH){KEYS.forEach(k=>s[k][h]=(k==='req'||k==='err'||k==='to'||k==='tin'||k==='tout'||k==='cfix'||k==='cvar')?0:NaN);continue}
    driftN=.92*driftN+.08*U.gauss(r)*.5;
    const fx=evFx(ep.id,ts);
    let load=trafficShape(d.shape,ts)*(1+d.growth*h/NH)*Math.exp(driftN*.3)*Math.exp(.045*U.gauss(r));
    let reqMult=1,latMult=1,p95Mult=1,p99Mult=1,errAdd=0,toAdd=0;
    fx.forEach(f=>{if(f.req)reqMult*=f.req;if(f.lat)latMult*=f.lat;if(f.p95)p95Mult*=f.p95;if(f.p99)p99Mult*=f.p99;if(f.err)errAdd+=f.err;if(f.to)toAdd+=f.to});
    const req=Math.max(0,Math.round(d.rps*sc.k*3600*load*reqMult));
    const hrLoad=load*reqMult;
    const noise=()=>Math.exp(.05*U.gauss(r));
    const base=d.p50*(1+.22*Math.max(0,hrLoad-1.15))*latMult*noise();
    const p50=base,p90=base*d.r[0]*noise()*Math.sqrt(p95Mult),p95=base*d.r[1]*noise()*p95Mult,p99=base*d.r[2]*noise()*p99Mult*Math.max(1,p95Mult*.8);
    const errPct=Math.max(0,d.err*Math.exp(.25*U.gauss(r))+errAdd),toPct=Math.max(0,d.to*Math.exp(.3*U.gauss(r))+toAdd);
    s.req[h]=req;s.err[h]=Math.round(req*errPct/100);s.to[h]=Math.round(req*toPct/100);
    s.p50[h]=p50;s.p90[h]=Math.max(p90,p50*1.05);s.p95[h]=Math.max(p95,s.p90[h]*1.02);s.p99[h]=Math.max(p99,s.p95[h]*1.03);
    const repl=ep.repl;s.repl[h]=repl;
    s.cfix[h]=repl*d.rate*(1+.01*U.gauss(r));
    if(d.kind==='llm'){const ti=req*d.tin*Math.exp(.06*U.gauss(r)),to=req*d.tout*Math.exp(.06*U.gauss(r));s.tin[h]=ti;s.tout[h]=to;s.cvar[h]=ti*d.cin+to*d.cout}
    else{s.cvar[h]=req*d.var}
    const u=Math.min(1,hrLoad/2.1);
    s.cpu[h]=U.clamp((gpu?18:24)+46*u+3*U.gauss(r)+(fx.length?8:0),4,98);
    s.mem[h]=U.clamp((gpu?38:34)+22*u+2*U.gauss(r),10,96);
    if(gpu){s.gpu[h]=U.clamp(22+62*u+4*U.gauss(r)+(fx.length&&latMult>1?12:0),3,99);s.gmem[h]=U.clamp(52+18*u+2*U.gauss(r),20,96)}else{s.gpu[h]=NaN;s.gmem[h]=NaN}
  }
  DB.series[ep.id]=s;
});
DB.seriesKeys=KEYS;

/* ------------------------------------------------------------------ deployments */
DB.deployments=[];
DB.endpoints.forEach(ep=>{
  const tl=DB.timeline[ep.env][ep.model],cur=tl[tl.length-1],m=DB.model(ep.model);
  const hist=[];
  tl.forEach((seg,i)=>{
    if(seg.from==null||seg.from<NOW-DAYS*D+D)return;
    const prev=i>0?tl[i-1].version:null;
    const wasEarlier=prev&&(DB.versions.find(v=>v.model===ep.model&&v.version===prev).createdAt>DB.versions.find(v=>v.model===ep.model&&v.version===seg.version).createdAt);
    hist.push({ts:seg.from,type:wasEarlier?'rollback':'deploy',from:prev,to:seg.version,by:DB.person(m.owner).name,
      reason:wasEarlier?(ep.model==='fraud-detector'?'p99 latency regression on 4.2.0 (+240% vs 4.1.0)':'Forecast MAPE regression on promotional SKUs'):'Planned release',status:'succeeded'});
  });
  hist.sort((a,b)=>b.ts-a.ts);
  const sload=DB.series[ep.id];const last6=(k)=>{let a=0,n=0;for(let h=NH-6;h<NH;h++){const v=sload[k][h];if(v===v){a+=v;n++}}return n?a/n:NaN};
  const req6=U.sum(Array.from(sload.req.slice(NH-6))),err6=U.sum(Array.from(sload.err.slice(NH-6)));
  const errRate=req6?err6/req6*100:0,p95=last6('p95');
  let status='healthy',why='';
  if(errRate>ep.slo.err){status='degraded';why='Error rate '+errRate.toFixed(2)+'% above SLO '+ep.slo.err+'%'}
  else if(p95>ep.slo.p95){status='degraded';why='p95 '+U.ms(p95)+' above SLO '+U.ms(ep.slo.p95)}
  const canary=ep.env==='staging'&&ep.model==='price-elasticity';
  DB.deployments.push({id:'dep-'+ep.env+'-'+ep.model,env:ep.env,model:ep.model,version:cur.version,versionId:ep.model+'-'+cur.version.replace(/\./g,'-'),endpoint:ep.id,
    instance:ep.def.inst,replicas:{desired:ep.repl,ready:ep.repl,min:Math.max(1,Math.round(ep.repl*.5)),max:ep.repl*2},
    traffic:canary?10:100,strategy:canary?'canary':ep.env==='prod'?'rolling':'blue-green',status,statusReason:why,since:cur.from||ep.startTs,history:hist,
    cpu:last6('cpu'),mem:last6('mem'),gpu:last6('gpu'),gmem:last6('gmem'),p95,errRate,owner:m.owner});
});
DB.deployment=id=>DB.deployments.find(d=>d.id===id);

/* ------------------------------------------------------------------ pipelines and executions */
const P=(id,name,kind,sched,every,off,avgMin,o)=>Object.assign({id,name,kind,schedule:sched,everyH:every,offsetH:off,avgMin,env:'prod'},o);
DB.pipelines=[
  P('p-feature-refresh','Feature refresh','data','Every 6 hours',6,0,14,{cpu:8,mem:32,owner:'u-lb',gpu:false}),
  P('p-drift-monitor','Drift monitor','monitoring','Every 6 hours at :30',6,.5,9,{cpu:4,mem:16,owner:'u-mo',gpu:false}),
  P('p-dq-scan','Data quality scan','monitoring','Daily 02:00 UTC',24,2,22,{cpu:8,mem:32,owner:'u-lb',gpu:false}),
  P('p-fraud-retrain','Fraud retrain','training','Weekly, Sunday 03:00 UTC',168,51,74,{cpu:16,mem:64,owner:'u-mo',gpu:true,gpuType:'T4',model:'fraud-detector'}),
  P('p-churn-retrain','Churn retrain','training','Weekly, Tuesday 03:00 UTC',168,99,48,{cpu:16,mem:64,owner:'u-si',gpu:false,model:'churn-predictor'}),
  P('p-demand-batch','Demand batch forecast','batch','Daily 05:00 UTC',24,5,31,{cpu:16,mem:64,owner:'u-lb',gpu:false,model:'demand-forecaster'}),
  P('p-llm-eval','LLM nightly evaluation','evaluation','Daily 01:00 UTC',24,1,56,{cpu:8,mem:48,owner:'u-dw',gpu:true,gpuType:'A10G',model:'support-assistant'}),
  P('p-embed-sync','Embedding sync','data','Daily 03:30 UTC',24,3.5,18,{cpu:8,mem:32,owner:'u-dw',gpu:false}),
  P('p-defect-finetune','Defect model fine-tune','training','Every 30 days',720,6,230,{cpu:16,mem:96,owner:'u-jm',gpu:true,gpuType:'A10G',model:'defect-vision'})
];
DB.pipeline=id=>DB.pipelines.find(p=>p.id===id);
const FAIL=[
  ['p-feature-refresh','2026-11-25T00','schema mismatch: unexpected column promo_depth'],['p-feature-refresh','2026-11-25T06','schema mismatch: unexpected column promo_depth'],
  ['p-churn-retrain','2026-11-24T03','CUDA/host out of memory at epoch 6 (peak 61.8 / 64 GB)'],['p-churn-retrain','2026-12-01T03','data validation gate failed: 3 features exceed PSI 0.25'],
  ['p-llm-eval','2026-11-27T01','GPU contention with support-chat (node pool saturated)'],['p-dq-scan','2026-11-25T02','null-rate threshold exceeded on promo_flag (18.4%)'],
  ['p-drift-monitor','2026-10-30T12','timeout after 30 min waiting for feature store'],['p-fraud-retrain','2026-11-08T03','evaluation gate failed: recall regressed 3.1 points'],
  ['p-embed-sync','2026-10-22T03','upstream vector store unavailable']
];
DB.executions=[];
DB.pipelines.forEach(p=>{
  const r=U.rng('exec-'+p.id);
  const step=p.everyH*H;let n=0;
  const first=NOW-DAYS*D;
  const anchor=Date.UTC(2026,11,4,0,0)+p.offsetH*H;
  let t=anchor-Math.ceil((anchor-first)/step)*step;
  for(;t<=NOW;t+=step){
    const dur=Math.max(60,p.avgMin*60*Math.exp(.22*U.gauss(r)));
    let status='success',err=null;
    const f=FAIL.find(x=>x[0]===p.id&&Math.abs(T(x[1])-t)<2*H);
    if(f){status='failed';err=f[2]}
    else if(r()<.012){status='failed';err='transient infrastructure error (retried)'}
    const end=t+dur*1000;
    let st=status,d2=dur;
    if(end>NOW){st='running';d2=(NOW-t)/1000}
    const gh=p.gpu?d2/3600*(p.gpuType==='A10G'?1:1):0;
    const cost=d2/3600*((p.gpu?(p.gpuType==='A10G'?1.35:.55):0)+p.cpu*.045);
    DB.executions.push({id:'ex-'+p.id.slice(2,8)+'-'+(n++),pipeline:p.id,start:t,durSec:d2,status:st,error:err,trigger:f?'schedule':'schedule',cost,gpuHours:gh,cpuCores:p.cpu,memGB:p.mem});
    if(f&&status==='failed'&&(p.id==='p-churn-retrain'||p.id==='p-feature-refresh')){
      const rt=t+(p.id==='p-feature-refresh'?10:30)*H/(p.id==='p-feature-refresh'?10:1);
      if(rt<NOW){DB.executions.push({id:'ex-'+p.id.slice(2,8)+'-'+(n++),pipeline:p.id,start:rt,durSec:dur,status:'success',error:null,trigger:'retry',cost:dur/3600*((p.gpu?.55:0)+p.cpu*.045),gpuHours:p.gpu?dur/3600:0,cpuCores:p.cpu,memGB:p.mem})}
    }
  }
});
DB.executions.sort((a,b)=>b.start-a.start);

/* ------------------------------------------------------------------ experiments and training runs */
const GPUS={'T4 16GB':{rate:.55,mem:16},'A10G 24GB':{rate:1.35,mem:24},'A100 40GB':{rate:3.67,mem:40},'CPU 32c':{rate:1.4,mem:0},'Colab T4 (free)':{rate:0,mem:15}};
const X=(id,name,model,arch,dataset,owner,metric,opt,runsSpec,extra)=>Object.assign({id,name,model,arch,dataset,owner,metric,opt,runsSpec},extra||{});
const MET={
  auc:{key:'auc',label:'ROC-AUC',fmt:3,higher:true},
  prauc:{key:'prauc',label:'PR-AUC',fmt:3,higher:true},
  macroF1:{key:'macroF1',label:'Macro F1',fmt:3,higher:true},
  r2:{key:'r2',label:'R²',fmt:3,higher:true},
  quality:{key:'quality',label:'Judge quality',fmt:3,higher:true},
  pairAcc:{key:'pairAcc',label:'Pairwise accuracy',fmt:3,higher:true}
};
DB.metricDefs=MET;
const EXPS=[
  X('exp-fraud-xgb-depth','XGBoost depth × eta sweep','fraud-detector','XGBoost','txn-events 2026.10-r4','u-mo',MET.auc,{best:.969,lr:-1.0,depth:8},[['completed',6]],{created:'2026-10-02',desc:'Grid over max_depth and learning rate for the 4.1 release.'}),
  X('exp-fraud-lgbm-compare','LightGBM vs XGBoost','fraud-detector','LightGBM / XGBoost','txn-events 2026.11-r5','u-mo',MET.auc,{best:.971,lr:-1.2,depth:9},[['completed',3]],{created:'2026-11-06',desc:'Head-to-head with latency budget as a constraint.'}),
  X('exp-fraud-sequence-model','Transaction sequence encoder','fraud-detector','Transformer encoder','txn-events 2026.11-r7','u-mo',MET.auc,{best:.976,lr:-3.6,depth:4},[['completed',2],['running',1]],{created:'2026-11-24',desc:'Sequence embedding as an extra feature. Basis for 4.3.0-rc1.'}),
  X('exp-churn-lgbm-refresh','LightGBM refresh on recent snapshots','churn-predictor','LightGBM','customer-snapshots 2026.11-r2','u-si',MET.auc,{best:.905,lr:-1.3,depth:7},[['completed',5]],{created:'2026-11-28',desc:'Retrain after drift on support_tickets_30d and tenure_months.'}),
  X('exp-churn-tabnet','TabNet tabular baseline','churn-predictor','TabNet','customer-snapshots 2026.11-r2','u-si',MET.auc,{best:.889,lr:-2.4,depth:6},[['completed',2],['failed',1]],{created:'2026-11-29',desc:'Neural baseline. One run failed with a host OOM.'}),
  X('exp-demand-lstm-horizons','LSTM horizon and window study','demand-forecaster','LSTM','sales-daily 2026.10-r6','u-lb',MET.r2,{best:.915,lr:-2.7,depth:3},[['completed',4]],{created:'2026-10-20',desc:'Lookback window 28/56/90 days, horizon 1/7.'}),
  X('exp-demand-tft','Temporal Fusion Transformer','demand-forecaster','TFT','sales-daily 2026.11-r2','u-lb',MET.r2,{best:.931,lr:-3.0,depth:4},[['completed',2],['running',1]],{created:'2026-11-18',desc:'Candidate for 3.2.0 with promo covariates.'}),
  X('exp-support-lora-r','LoRA rank and alpha sweep','support-assistant','Llama 3.1 8B + LoRA','support-transcripts 2026.10-r5','u-dw',MET.quality,{best:.835,lr:-3.7,depth:16},[['completed',4],['running',1]],{created:'2026-10-26',desc:'Rank 8 to 64. Judge quality on 400 held-out tickets.'}),
  X('exp-support-dpo','DPO on agent preferences','support-assistant','Llama 3.1 8B + DPO','support-pairs 2026.11-r1','u-dw',MET.quality,{best:.862,lr:-5.2,depth:16},[['completed',3]],{created:'2026-11-19',desc:'Preference tuning from 18k agent-ranked reply pairs.'}),
  X('exp-defect-resnet-augment','ResNet-50 augmentation study','defect-vision','ResNet-50','line-images 2026.10-r1','u-jm',MET.macroF1,{best:.944,lr:-3.1,depth:50},[['completed',4]],{created:'2026-10-30',desc:'Photometric versus geometric augmentation.'}),
  X('exp-price-gbm-features','Elasticity feature sets','price-elasticity','LightGBM','pricing-experiments 2026.11-r1','u-rt',MET.r2,{best:.88,lr:-1.5,depth:6},[['completed',3]],{created:'2026-11-12',desc:'Competitor index and seasonality features.'}),
  X('exp-pl-v1','Reward model v1 (failed)','preferencelab-reward','DeBERTa-v3-base','HH-RLHF helpful-base','u-you',MET.pairAcc,{},[],{created:'2026-12-03',measured:true,desc:'First attempt. Three runs. Two finished at chance level; the third never finished.'}),
  X('exp-pl-v2','Reward model v2','preferencelab-reward','DeBERTa-v3-base','HH-RLHF helpful-base','u-you',MET.pairAcc,{},[],{created:'2026-12-04',measured:true,desc:'Response-aware pooling, fp32 weights, learning gate. Final model is main_10k.'})
];
DB.experiments=[];DB.runs=[];
const HP_NAMES={binary:['learning_rate','max_depth','n_estimators','subsample'],regression:['learning_rate','hidden_units','lookback_days','dropout'],llm:['learning_rate','lora_rank','lora_alpha','epochs'],multiclass:['learning_rate','batch_size','aug_strength','epochs']};
let runSeq=0;
EXPS.forEach(x=>{
  const m=DB.model(x.model),r=U.rng(x.id),runs=[];
  let created=T(x.created+'T08');
  if(!x.measured){
    let k=0;
    x.runsSpec.forEach(([status,count])=>{for(let i=0;i<count;i++){
      const lr=Math.pow(10,x.opt.lr+(U.gauss(r)*.7)),depth=Math.max(2,Math.round(x.opt.depth*(1+U.gauss(r)*.3)));
      const score=-(.5*Math.pow(Math.log10(lr)-x.opt.lr,2)+.35*Math.pow((depth-x.opt.depth)/Math.max(3,x.opt.depth*.6),2))+.02*U.gauss(r);
      const spread=x.metric.key==='r2'?.12:x.metric.key==='quality'?.06:.03;
      const fin=U.clamp(x.opt.best+spread*score,.4,.995);
      const gpuName=m.kind==='llm'?'A10G 24GB':m.kind==='multiclass'?'A10G 24GB':m.kind==='regression'&&/TFT|LSTM/.test(x.arch)?'T4 16GB':m.kind==='binary'&&/Transformer/.test(x.arch)?'A10G 24GB':'CPU 32c';
      const epochs=m.kind==='llm'?3:m.kind==='binary'&&!/Transformer/.test(x.arch)?400:m.kind==='multiclass'?30:40;
      const secPerEpoch=m.kind==='llm'?2400*Math.exp(.1*U.gauss(r)):m.kind==='binary'&&!/Transformer/.test(x.arch)?2.1*Math.exp(.1*U.gauss(r)):m.kind==='multiclass'?150*Math.exp(.1*U.gauss(r)):95*Math.exp(.15*U.gauss(r));
      const total=epochs*secPerEpoch;
      const startedAt=created+k*(.4+r())*D*1.1;
      let st=status,prog=1,dur=total;
      if(status==='running'){prog=.35+.4*r();dur=total*prog;st='running'}
      if(status==='failed'){prog=.1+.35*r();dur=total*prog}
      const started=status==='running'?NOW-dur*1000:Math.min(startedAt,NOW-total*1000-H);
      const names=HP_NAMES[m.kind]||HP_NAMES.binary;
      const hp={};hp[names[0]]=+lr.toExponential(2);
      if(m.kind==='llm'){hp.lora_rank=Math.max(8,Math.round(x.opt.depth*(.5+r())/8)*8);hp.lora_alpha=hp.lora_rank*2;hp.epochs=3}
      else if(m.kind==='multiclass'){hp.batch_size=[32,64,128][Math.floor(r()*3)];hp.aug_strength=+(r()*.8+.1).toFixed(2);hp.epochs=epochs}
      else if(m.kind==='regression'){hp.hidden_units=[64,128,256,512][Math.floor(r()*4)];hp.lookback_days=[28,56,90][Math.floor(r()*3)];hp.dropout=+(r()*.3).toFixed(2)}
      else{hp.max_depth=depth;hp.n_estimators=epochs;hp.subsample=+(.6+r()*.35).toFixed(2)}
      const run={id:'run-'+(++runSeq).toString(36).padStart(3,'0')+U.hash(x.id+i).toString(36).slice(0,3),exp:x.id,model:x.model,name:x.id.replace('exp-','').split('-').slice(0,2).join('-')+'-'+(k+1),status:st,env:(m.kind==='binary'||m.kind==='regression')&&st!=='failed'&&k>1?'staging':'dev',
        started,durSec:dur,progress:prog,epochs,epochsDone:Math.round(epochs*prog),device:gpuName,gpuUtil:gpuName==='CPU 32c'?NaN:U.clamp(58+30*r(),40,96),gpuMemGB:gpuName==='CPU 32c'?NaN:+(GPUS[gpuName].mem*(.4+.5*r())).toFixed(1),
        cost:dur/3600*GPUS[gpuName].rate,owner:x.owner,hp,dataset:x.dataset,final:st==='failed'?null:fin,metricKey:x.metric.key,seed:Math.floor(r()*1e4),lrSchedule:k%2?'cosine':'linear-warmup',
        error:st==='failed'?'Host out of memory (62.4 / 64 GB) during epoch '+Math.max(2,Math.round(epochs*prog)):null,
        checkpoints:[],measured:false};
      const nCk=Math.max(1,Math.round(run.epochsDone/Math.max(1,Math.round(epochs/5))));
      for(let c=1;c<=nCk;c++){const e=Math.min(run.epochsDone,c*Math.round(epochs/5));run.checkpoints.push({step:e,metric:null,ts:started+(e/epochs)*total*1000,sizeMB:m.kind==='llm'?168:m.kind==='multiclass'?98:24,selected:false})}
      runs.push(run);k++;
    }});
  }
  DB.experiments.push(Object.assign({},x,{createdAt:created,runIds:runs.map(rr=>rr.id)}));
  runs.forEach(rr=>DB.runs.push(rr));
});
/* measured PreferenceLab runs (final numbers are from the README / Colab output; curves are illustrative) */
(function(){
  const mk=(id,exp,name,status,start,durSec,o)=>DB.runs.push(Object.assign({id,exp,model:'preferencelab-reward',name,status,env:'dev',started:T(start),durSec,progress:1,epochs:1,epochsDone:1,device:'Colab T4 (free)',gpuUtil:NaN,gpuMemGB:NaN,cost:0,owner:'u-you',dataset:'HH-RLHF helpful-base',metricKey:'pairAcc',seed:42,lrSchedule:'linear-warmup',checkpoints:[],measured:true,error:null},o));
  mk('run-pl-v1-smoke','exp-pl-v1','smoke_3k (v1)','completed','2026-12-03T09',1500,{final:.497,hp:{learning_rate:2e-5,pairs:3000,precision:'bf16 (emulated)',pooling:'mean'},note:'Test accuracy 49.7%. Loss exactly ln 2 = 0.6931: the model learned nothing.',testLoss:.6931,curve:'flat'});
  mk('run-pl-v1-main','exp-pl-v1','main_10k (v1)','completed','2026-12-03T11',5100,{final:.483,hp:{learning_rate:2e-5,pairs:10000,precision:'bf16 (emulated)',pooling:'mean'},note:'Test accuracy 48.3%, about 85 min. Rewards quantised to multiples of 2^-10, so nearly every pair tied.',testLoss:.6931,curve:'flat'});
  mk('run-pl-v1-scale','exp-pl-v1','scale_30k (v1)','stopped','2026-12-03T14',0,{final:null,progress:0,epochsDone:0,hp:{learning_rate:2e-5,pairs:30000,precision:'bf16 (emulated)',pooling:'mean'},note:'Never finished. No result.',curve:'none'});
  mk('run-pl-v2-gate','exp-pl-v2','gate_3k (v2)','completed','2026-12-04T08',660,{final:.626,valAcc:.678,hp:{learning_rate:1.5e-5,pairs:3000,precision:'fp32 weights, fp16 autocast',pooling:'cls_resp'},note:'Learning gate. Validation 67.8%, test 62.6% on a 500-pair sample (noisy). 11 min.',curve:'illustrative'});
  mk('run-pl-v2-main','exp-pl-v2','main_10k (v2)','completed','2026-12-04T09',1140,{final:.6618,valAcc:.686,testLoss:.598,ece:.021,margin:.44,hp:{learning_rate:1.5e-5,head_lr:2e-4,pairs:10000,batch:32,warmup:.1,max_len:512,precision:'fp32 weights, fp16 autocast',pooling:'cls_resp',seed:42},note:'Final model. Test accuracy 66.2% on 2,339 pairs; longer-wins baseline 60.1%. 19 min, 8.2 GB peak.',curve:'illustrative',gpuMemGB:8.2,steps:313,bestStep:250});
})();
DB.experiments.forEach(e=>{if(e.measured)e.runIds=DB.runs.filter(r=>r.exp===e.id).map(r=>r.id)});
DB.run=id=>DB.runs.find(r=>r.id===id);
DB.experiment=id=>DB.experiments.find(e=>e.id===id);

/* training/validation curves for a run: deterministic; final epoch equals the run's headline number */
DB.runCurves=function(run){
  if(DB._curves&&DB._curves[run.id])return DB._curves[run.id];
  const r=U.rng('curve-'+run.id),n=run.measured?(run.curve==='flat'?20:run.steps?32:16):run.epochs;
  const done=run.measured?n:Math.max(2,Math.round(n*run.progress)),x=[],tr=[],va=[],met=[],lr=[];
  const lr0=(run.hp.learning_rate||1e-3),warm=Math.max(1,Math.round(n*.1));
  const L0=run.measured?.6931:.69,Linf=run.measured?(run.curve==='flat'?.6931:.585):.18+.1*r(),tau=n/4*(.7+.6*r());
  const m0=run.measured?.5:(run.metricKey==='r2'?.2:.5),minf=run.final==null?.8:run.final;
  for(let e=0;e<done;e++){
    const t=e/(n-1);x.push(e+1);
    const base=Linf+(L0-Linf)*Math.exp(-e/tau);
    const noise=run.curve==='flat'?0:.012*U.gauss(r);
    tr.push(base+noise);
    const gap=run.curve==='flat'?0:(.02+.05*Math.pow(t,1.4))*(run.measured?.4:1);
    va.push(base+gap+(run.curve==='flat'?0:.012*U.gauss(r)));
    met.push(m0+(minf-m0)*(1-Math.exp(-(e+1)/tau))/(1-Math.exp(-n/tau))+(run.curve==='flat'?0:.003*U.gauss(r)));
    const sched=run.lrSchedule==='cosine'?.5*(1+Math.cos(Math.PI*t)):e<warm?(e+1)/warm:Math.max(.02,1-(e-warm)/(n-warm));
    lr.push(lr0*sched);
  }
  if(run.final!=null&&!run.measured&&met.length){const k=met.length-1;if(run.status==='completed')met[k]=run.final}
  if(run.final!=null&&run.measured&&met.length)met[met.length-1]=run.final;
  const out={x,train:tr,val:va,metric:met,lr,total:n,partial:done<n,provenance:run.measured?(run.curve==='flat'?'measured-final':'illustrative'):'demo'};
  (DB._curves=DB._curves||{})[run.id]=out;
  if(!run.measured&&run.checkpoints.length&&run.final!=null){run.checkpoints.forEach((c,i)=>{const idx=Math.min(met.length-1,Math.max(0,c.step-1));c.metric=met[idx]});const best=run.checkpoints.reduce((a,b)=>(b.metric>a.metric?b:a),run.checkpoints[0]);best.selected=true}
  return out;
};
DB.runs.forEach(r=>DB.runCurves(r));
/* run.metric = headline number to show: final for completed runs, latest curve value while running, null otherwise */
DB.runs.forEach(r=>{const c=DB._curves[r.id];r.metric=r.status==='completed'?r.final:r.status==='running'?c.metric[c.metric.length-1]:null});

/* ------------------------------------------------------------------ alerts and incidents */
DB.alerts=[];
const AL=(id,sev,type,title,desc,src,srcKind,model,ep,env,ts,status,owner,o)=>DB.alerts.push(Object.assign({id,sev,type,title,desc,source:src,sourceKind:srcKind,model,endpoint:ep,env,ts:T(ts),status,owner,ackAt:null,resolvedAt:null,runbook:'',metric:null},o||{}));
const FIN=(a,ackMin,resMin)=>{if(ackMin!=null)a.ackAt=a.ts+ackMin*60e3;if(resMin!=null)a.resolvedAt=a.ts+resMin*60e3;return a};
AL('ALR-1061','critical','data-drift','Dataset drift on 3 features','support_tickets_30d (PSI 0.34), tenure_months (PSI 0.29) and plan_tier (PSI 0.27) exceed the 0.25 severe threshold.','churn-predictor','model','churn-predictor','prod:churn-score','prod','2026-12-01T06:00','acknowledged','u-si',{ackAt:T('2026-12-01T06:40'),metric:{kind:'drift',model:'churn-predictor',feature:'support_tickets_30d'},runbook:'Compare reference and current distributions, confirm the upstream change, then trigger the retrain pipeline. Candidate 2.8.0 is in staging.'});
AL('ALR-1064','critical','model-degradation','ROC-AUC down 6.1% against the 14-day baseline','Live ROC-AUC for churn-predictor 2.7.0 fell from 0.896 to 0.842. Recall at the operating point dropped 14 points.','churn-predictor','model','churn-predictor','prod:churn-score','prod','2026-12-02T08:00','open','u-si',{metric:{kind:'perf',model:'churn-predictor',key:'auc'},runbook:'Check the drift alert ALR-1061 first. If drift is confirmed, promote 2.8.0 after the shadow comparison.'});
AL('ALR-1066','warning','latency','p95 latency above SLO for 8 hours','support-chat p95 reached 6.9 s against a 4.5 s SLO during long-context traffic.','support-chat','endpoint','support-assistant','prod:support-chat','prod','2026-12-03T21:10','acknowledged','u-dw',{ackAt:T('2026-12-03T21:32'),metric:{kind:'latency',endpoint:'prod:support-chat',from:T('2026-12-03T14'),to:T('2026-12-04T12')},runbook:'Check GPU memory pressure and the long-context queue. Consider capping max_new_tokens for tier-3 tickets.'});
AL('ALR-1067','warning','data-drift','Prompt length drift on support-assistant','prompt_tokens PSI 0.14 (moderate). Mean prompt length is up 0.4 standard deviations since 27 Nov.','support-assistant','model','support-assistant','prod:support-chat','prod','2026-12-02T11:00','open','u-dw',{metric:{kind:'drift',model:'support-assistant',feature:'prompt_tokens'}});
AL('ALR-1062','warning','pipeline-failure','churn-retrain failed: data validation gate','The weekly retrain stopped at the validation gate because 3 input features exceed PSI 0.25. A manual rerun produced candidate 2.8.0.','p-churn-retrain','pipeline',null,null,'prod','2026-12-01T03:20','open','u-si',{metric:{kind:'pipeline',pipeline:'p-churn-retrain'},runbook:'Review the validation report, then rerun with the refreshed snapshot.'});
AL('ALR-1069','warning','cost','Inference spend 41% above the 7-day average','support-chat accounts for 86% of the increase, driven by longer prompts and generation lengths.','support-chat','endpoint','support-assistant','prod:support-chat','prod','2026-12-04T06:00','open',null,{metric:{kind:'cost',endpoint:'prod:support-chat'}});
AL('ALR-1058','info','deployment','Candidate 2.8.0 deployed to staging','churn-predictor 2.8.0 is serving staging shadow traffic.','churn-predictor','model','churn-predictor','staging:churn-score','staging','2026-12-02T14:00','resolved','u-si',{});
AL('ALR-1057','info','deployment','Canary 1.3.0 at 10% of staging traffic','price-elasticity 1.3.0 is receiving 10% of staging traffic.','price-elasticity','model','price-elasticity','staging:price-quote','staging','2026-12-01T09:00','resolved','u-rt',{});
AL('ALR-1049','warning','api-failure','price-quote error rate 2.9% (upstream catalogue)','5xx responses from the catalogue service. Retries absorbed part of the impact.','price-quote','endpoint','price-elasticity','prod:price-quote','prod','2026-12-02T16:10','resolved','u-rt',{metric:{kind:'error',endpoint:'prod:price-quote',from:T('2026-12-02T10'),to:T('2026-12-03T00')}});
AL('ALR-1040','critical','api-failure','support-chat timeout rate 6.8%','LLM node pool saturated after a batch evaluation job started on the same GPUs.','support-chat','endpoint','support-assistant','prod:support-chat','prod','2026-11-27T02:10','resolved','u-dw',{metric:{kind:'error',endpoint:'prod:support-chat',from:T('2026-11-26T20'),to:T('2026-11-27T14')},runbook:'Isolate evaluation on a separate node pool.'});
AL('ALR-1031','warning','data-quality','promo_flag null rate 18.4% (baseline 0.9%)','A schema change upstream renamed the promo columns. The forecaster received nulls for promotional SKUs.','demand-forecaster','model','demand-forecaster','prod:demand-forecast','prod','2026-11-25T04:30','resolved','u-lb',{metric:{kind:'quality',model:'demand-forecaster',feature:'promo_flag'}});
AL('ALR-1032','warning','model-degradation','Forecast MAE up 34% for 30 hours','MAE rose from 49 to 66 units while promo_flag was null. Recovered after the fix.','demand-forecaster','model','demand-forecaster','prod:demand-forecast','prod','2026-11-25T10:00','resolved','u-lb',{metric:{kind:'perf',model:'demand-forecaster',key:'mae'}});
AL('ALR-1030','critical','pipeline-failure','feature-refresh failed: schema mismatch','Unexpected column promo_depth blocked the feature write. Two runs failed before the schema was updated.','p-feature-refresh','pipeline',null,null,'prod','2026-11-25T00:20','resolved','u-lb',{metric:{kind:'pipeline',pipeline:'p-feature-refresh'}});
AL('ALR-1036','warning','data-drift','velocity_1h drift during an attack campaign','velocity_1h PSI peaked at 0.21. Traffic was 50% above normal.','fraud-detector','model','fraud-detector','prod:fraud-score','prod','2026-11-26T20:00','resolved','u-mo',{metric:{kind:'drift',model:'fraud-detector',feature:'velocity_1h'}});
AL('ALR-1038','warning','model-degradation','Fraud recall dipped 7 points during the campaign','Recall at the operating threshold fell from 0.60 to 0.53 while the attack pattern was new.','fraud-detector','model','fraud-detector','prod:fraud-score','prod','2026-11-27T09:00','resolved','u-mo',{metric:{kind:'perf',model:'fraud-detector',key:'recall'}});
AL('ALR-1022','critical','latency','fraud-score p99 latency 3.4× baseline','Version 4.2.0 deeper trees increased tail latency. Rolled back to 4.1.0 on 19 Nov at 21:00.','fraud-score','endpoint','fraud-detector','prod:fraud-score','prod','2026-11-18T15:00','resolved','u-mo',{metric:{kind:'latency',endpoint:'prod:fraud-score',from:T('2026-11-18T06'),to:T('2026-11-20T06')},runbook:'Roll back, cap tree depth, redeploy as 4.2.1.'});
AL('ALR-1011','critical','api-failure','defect-detect error rate 38%','A GPU node was lost. Replicas rescheduled within 2 hours.','defect-detect','endpoint','defect-vision','prod:defect-detect','prod','2026-11-08T09:10','resolved','u-jm',{metric:{kind:'error',endpoint:'prod:defect-detect',from:T('2026-11-08T02'),to:T('2026-11-08T20')}});
AL('ALR-1009','warning','pipeline-failure','Fraud retrain failed evaluation gate','Recall regressed 3.1 points against the production model. Not promoted.','p-fraud-retrain','pipeline','fraud-detector',null,'prod','2026-11-08T04:15','resolved','u-mo',{metric:{kind:'pipeline',pipeline:'p-fraud-retrain'}});
AL('ALR-1004','warning','pipeline-failure','llm-eval failed: GPU contention','Nightly evaluation shared GPUs with support-chat and was evicted.','p-llm-eval','pipeline','support-assistant',null,'prod','2026-11-27T01:30','resolved','u-dw',{metric:{kind:'pipeline',pipeline:'p-llm-eval'}});
/* alerts generated from the random incident events so the related metrics are real */
DB.events.filter(e=>e.id.indexOf('ev-rnd-')===0).forEach((e,i)=>{
  const ep=DB.endpoint(e.endpoint),isLat=!!e.fx.lat,hrs=Math.round((e.to-e.from)/H);
  const a={id:'ALR-0'+(900+i*7),sev:isLat?'warning':'critical',type:isLat?'latency':'api-failure',title:isLat?ep.slug+' latency '+e.fx.lat.toFixed(1)+'× baseline for '+hrs+'h':ep.slug+' error rate up '+e.fx.err.toFixed(1)+' points',
    desc:isLat?'p95 breached the '+U.ms(ep.slo.p95)+' SLO. Auto-scaling recovered capacity.':'Upstream dependency returned 5xx. Retries and a circuit breaker limited impact.',
    source:ep.slug,sourceKind:'endpoint',model:ep.model,endpoint:ep.id,env:'prod',ts:e.from+30*60e3,status:'resolved',owner:DB.model(ep.model).owner,ackAt:e.from+55*60e3,resolvedAt:e.to+20*60e3,runbook:'',metric:{kind:isLat?'latency':'error',endpoint:ep.id,from:e.from-6*H,to:e.to+8*H},timeline:null};
  DB.alerts.push(a);
});
/* ack/resolution timestamps for the scripted resolved alerts */
const RES={'ALR-1049':[22,180],'ALR-1040':[18,380],'ALR-1031':[35,1290],'ALR-1032':[60,1200],'ALR-1030':[25,700],'ALR-1036':[40,1900],'ALR-1038':[55,1500],'ALR-1022':[28,1860],'ALR-1011':[12,130],'ALR-1009':[70,560],'ALR-1004':[45,330],'ALR-1058':[null,0],'ALR-1057':[null,0]};
DB.alerts.forEach(a=>{const r=RES[a.id];if(r){if(r[0]!=null&&!a.ackAt)a.ackAt=a.ts+r[0]*60e3;if(!a.resolvedAt)a.resolvedAt=a.ts+r[1]*60e3}});
DB.alerts.sort((a,b)=>b.ts-a.ts);
DB.alerts.forEach(a=>{
  if(!a.timeline){
    a.timeline=[{ts:a.ts,text:'Alert opened by '+(a.sourceKind==='pipeline'?'pipeline scheduler':'monitor')+' ('+a.type+')',kind:'crit'}];
    if(a.ackAt)a.timeline.push({ts:a.ackAt,text:'Acknowledged by '+(a.owner?DB.person(a.owner).name:'on-call'),kind:'info'});
    if(a.resolvedAt)a.timeline.push({ts:a.resolvedAt,text:'Resolved',kind:'ok'});
  }
});
DB.alert=id=>DB.alerts.find(a=>a.id===id);
DB.alertTypes={ 'model-degradation':'Model degradation','data-drift':'Data drift','data-quality':'Data quality','latency':'Latency breach','api-failure':'API failure','pipeline-failure':'Pipeline failure','cost':'Cost anomaly','deployment':'Deployment' };

/* ------------------------------------------------------------------ logs (generated on demand, deterministic) */
DB.logs=function(env){
  DB._logs=DB._logs||{};if(DB._logs[env])return DB._logs[env];
  const r=U.rng('logs-'+env),eps=DB.envEndpoints(env),out=[],from=NOW-72*H;
  const services=eps.map(e=>e.slug).concat(['gateway','scheduler','feature-store','registry']);
  const info={
    'fraud-score':['scored txn batch size=%n% p95=%ms%ms','model fraud-detector cache hit ratio %p%','threshold=0.50 flagged=%n%'],
    'churn-score':['scored %n% customers','feature join latency %ms%ms','batch window closed rows=%n%'],
    'demand-forecast':['forecast generated skus=%n% horizon=1d','lstm warm start complete in %ms%ms'],
    'support-chat':['draft generated tokens_in=%n% tokens_out=%m%','kv-cache utilisation %p%','request queued depth=%q%'],
    'defect-detect':['classified frame batch=%q% latency=%ms%ms','camera=C%q% stream healthy','gpu memory %p%'],
    'price-quote':['quote issued sku=%n% elasticity=-1.%q%','catalogue lookup %ms%ms'],
    gateway:['upstream route resolved','tls handshake ok','rate limit window reset'],scheduler:['pipeline tick','lease acquired','job queued'],'feature-store':['online store sync lag %ms%ms','materialisation complete rows=%n%'],registry:['artifact fetched','stage transition validated']
  };
  const rnd=(a,b)=>Math.floor(a+r()*(b-a));
  const fill=t=>t.replace('%n%',rnd(40,4000)).replace('%m%',rnd(80,420)).replace('%ms%',rnd(4,120)).replace('%p%',rnd(40,96)).replace('%q%',rnd(1,9));
  for(let h=0;h<72;h++){
    const base=from+h*H;
    services.forEach(s=>{
      const n=1+Math.floor(r()*2);
      for(let i=0;i<n;i++){
        const ts=base+Math.floor(r()*H),ep=eps.find(e=>e.slug===s);
        let lvl='INFO';const x=r();
        const ev=ep?evFx(ep.id,ts):[];
        if(ev.length){lvl=x<.5?'ERROR':x<.85?'WARN':'INFO'}else if(x<.035)lvl='WARN';else if(x<.04)lvl='ERROR';else if(x<.2)lvl='DEBUG';
        const tpl=(info[s]||['heartbeat'])[Math.floor(r()*(info[s]||['x']).length)];
        let msg=fill(tpl);
        if(lvl==='WARN'&&!ev.length)msg=['slow upstream response ('+rnd(400,1200)+'ms)','retry attempt 1/3','queue depth above soft limit','connection pool near capacity'][Math.floor(r()*4)];
        if(lvl==='ERROR'&&!ev.length)msg=['upstream 503 from dependency','request deadline exceeded','failed to deserialize payload'][Math.floor(r()*3)];
        if(ev.length&&lvl!=='INFO')msg=lvl==='ERROR'?(s==='support-chat'?'generation timeout after 12000ms (node pool saturated)':s==='price-quote'?'catalogue upstream returned 503':'request failed: dependency unavailable'):'latency above SLO: p95 elevated, autoscaler evaluating';
        out.push({ts,level:lvl,service:s,msg,trace:('t'+U.hash(s+ts).toString(16)).slice(0,10)});
      }
    });
  }
  /* scripted pipeline lines */
  DB.executions.filter(e=>e.start>=from&&e.status==='failed').forEach(e=>{const p=DB.pipeline(e.pipeline);out.push({ts:e.start+e.durSec*1000,level:'ERROR',service:'scheduler',msg:p.name+' failed: '+e.error,trace:('x'+U.hash(e.id).toString(16)).slice(0,10)})});
  out.sort((a,b)=>b.ts-a.ts);
  return DB._logs[env]=out;
};
})();
