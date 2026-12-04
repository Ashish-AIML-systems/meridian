/* Meridian: shared query layer (pure functions over M.DB).
   Pages never read M.DB directly for aggregates; they call M.Api.<name>(params) which wraps every function on M.Q
   with simulated latency (adapters/api.js). To connect a real backend, reimplement the same names in the adapter
   and return the same shapes.

   Global filter object  f = { env:'prod'|'staging'|'dev', range:'24h'|'7d'|'30d'|'90d', ws:'all'|workspaceId }.
   Time buckets: 24h = 24 x 1h, 7d = 42 x 4h, 30d = 30 x 1d, 90d = 90 x 1d.
   Latency aggregation: request-weighted mean of the hourly percentile values (an approximation; documented in the UI). */
(function(){
const M=window.M,U=M.U,DB=M.DB,Q=M.Q={};
const NH=DB.NH;

/* ---------------------------------------------------------------- settings (thresholds) */
M.settings={psiWarn:.1,psiCrit:.25,perfWarnPct:3,perfCritPct:6,errSlo:null,costDailyBudget:{prod:1900,staging:120,dev:40}};
M.setSettings=p=>Object.assign(M.settings,p);

/* ---------------------------------------------------------------- windows */
const RANGES={'24h':{hours:24,bucket:1,label:'Last 24 hours'},'7d':{hours:168,bucket:4,label:'Last 7 days'},'30d':{hours:720,bucket:24,label:'Last 30 days'},'90d':{hours:2160,bucket:24,label:'Last 90 days'}};
M.RANGES=RANGES;
Q.window=function(range){
  const r=RANGES[range]||RANGES['7d'],nb=r.hours/r.bucket,i0=NH-r.hours,pi0=i0-r.hours;
  const t=U.range(nb,b=>DB.tsH(i0+b*r.bucket+r.bucket-1));
  return{range,label:r.label,hours:r.hours,bucket:r.bucket,nb,i0,i1:NH,prev:{i0:pi0,i1:i0},t,labels:t.map(ts=>r.bucket>=24?U.date(ts):U.dt(ts)),
    d0:Math.floor(i0/24),d1:Math.floor((NH-1)/24),pd0:Math.floor(pi0/24),pd1:Math.floor((i0-1)/24)};
};
/* shift a window to the previous period */
Q.prevWindow=w=>{const r=RANGES[w.range];const i0=w.prev.i0,nb=w.nb;const t=U.range(nb,b=>DB.tsH(i0+b*r.bucket+r.bucket-1));return Object.assign({},w,{i0:w.prev.i0,i1:w.prev.i1,t,labels:t.map(ts=>r.bucket>=24?U.date(ts):U.dt(ts))})};

/* ---------------------------------------------------------------- scope */
Q.scope=function(f){
  f=f||{env:'prod',range:'7d',ws:'all'};
  const models=DB.models.filter(m=>f.ws==='all'||m.ws===f.ws);
  const ids=new Set(models.map(m=>m.id));
  return{f,env:f.env,win:Q.window(f.range),models,endpoints:DB.endpoints.filter(e=>e.env===f.env&&ids.has(e.model)),deployments:DB.deployments.filter(d=>d.env===f.env&&ids.has(d.model))};
};
Q.workspaces=()=>DB.workspaces;

/* ---------------------------------------------------------------- bucket helpers */
function bsum(arr,i0,bucket,nb){const o=new Float64Array(nb);for(let b=0;b<nb;b++){let s=0;for(let h=i0+b*bucket;h<i0+(b+1)*bucket;h++){const v=arr[h];if(v===v)s+=v}o[b]=s}return o}
function bwm(arr,w,i0,bucket,nb){const o=new Float64Array(nb);for(let b=0;b<nb;b++){let s=0,ws=0;for(let h=i0+b*bucket;h<i0+(b+1)*bucket;h++){const v=arr[h],x=w?w[h]:1;if(v===v&&x>0){s+=v*x;ws+=x}}o[b]=ws?s/ws:NaN}return o}
function bmax(arr,i0,bucket,nb){const o=new Float64Array(nb);for(let b=0;b<nb;b++){let m=-Infinity;for(let h=i0+b*bucket;h<i0+(b+1)*bucket;h++){const v=arr[h];if(v===v&&v>m)m=v}o[b]=m===-Infinity?NaN:m}return o}
Q._b={bsum,bwm,bmax};
const AVG_FACTOR=1.12;   // mean latency is modelled as 1.12 x p50

/* ---------------------------------------------------------------- traffic */
function trafficFor(eps,w){
  const nb=w.nb,B=w.bucket,i0=w.i0,out={t:w.t,labels:w.labels,nb,win:w};
  const z=()=>new Float64Array(nb);
  const keys=['req','err','to','cfix','cvar','tin','tout'];keys.forEach(k=>out[k]=z());
  const lat={p50:z(),p90:z(),p95:z(),p99:z()};const wsum=z();
  const cpu=z(),mem=z(),gpu=z(),gmem=z();const cw=z(),gw=z();
  const byEndpoint=[];
  eps.forEach(ep=>{
    const s=DB.series[ep.id];
    const req=bsum(s.req,i0,B,nb),err=bsum(s.err,i0,B,nb),to=bsum(s.to,i0,B,nb),cf=bsum(s.cfix,i0,B,nb),cv=bsum(s.cvar,i0,B,nb),ti=bsum(s.tin,i0,B,nb),tou=bsum(s.tout,i0,B,nb);
    const l50=bwm(s.p50,s.req,i0,B,nb),l90=bwm(s.p90,s.req,i0,B,nb),l95=bwm(s.p95,s.req,i0,B,nb),l99=bwm(s.p99,s.req,i0,B,nb);
    for(let b=0;b<nb;b++){out.req[b]+=req[b];out.err[b]+=err[b];out.to[b]+=to[b];out.cfix[b]+=cf[b];out.cvar[b]+=cv[b];out.tin[b]+=ti[b];out.tout[b]+=tou[b];
      if(req[b]>0&&l50[b]===l50[b]){lat.p50[b]+=l50[b]*req[b];lat.p90[b]+=l90[b]*req[b];lat.p95[b]+=l95[b]*req[b];lat.p99[b]+=l99[b]*req[b];wsum[b]+=req[b]}}
    const peak=Math.max(...Array.from(s.req.slice(i0,i0+w.hours)))/3600;
    const R=U.sum(req),E=U.sum(err),TO=U.sum(to);let ws=0,a50=0,a90=0,a95=0,a99=0;
    for(let b=0;b<nb;b++)if(req[b]>0&&l50[b]===l50[b]){ws+=req[b];a50+=l50[b]*req[b];a90+=l90[b]*req[b];a95+=l95[b]*req[b];a99+=l99[b]*req[b]}
    const cu=bwm(s.cpu,null,i0,B,nb),me=bwm(s.mem,null,i0,B,nb),gp=bwm(s.gpu,null,i0,B,nb),gm=bwm(s.gmem,null,i0,B,nb);
    for(let b=0;b<nb;b++){if(cu[b]===cu[b]){cpu[b]+=cu[b];cw[b]++}if(me[b]===me[b])mem[b]+=me[b];if(gp[b]===gp[b]){gpu[b]+=gp[b];gw[b]++}if(gm[b]===gm[b])gmem[b]+=gm[b]}
    byEndpoint.push({id:ep.id,slug:ep.slug,model:ep.model,env:ep.env,path:ep.path,req:R,err:E,to:TO,errRate:R?E/R*100:0,toRate:R?TO/R*100:0,p50:ws?a50/ws:NaN,p90:ws?a90/ws:NaN,p95:ws?a95/ws:NaN,p99:ws?a99/ws:NaN,avg:ws?a50/ws*AVG_FACTOR:NaN,
      rps:R/(w.hours*3600),peakRps:peak,cost:U.sum(cf)+U.sum(cv),tokensIn:U.sum(ti),tokensOut:U.sum(tou),slo:ep.slo,sloP95Breach:ws?a95/ws>ep.slo.p95:false,series:{req,err,p95:l95}});
  });
  ['p50','p90','p95','p99'].forEach(k=>{out[k]=z();for(let b=0;b<nb;b++)out[k][b]=wsum[b]?lat[k][b]/wsum[b]:NaN});
  out.avg=z();for(let b=0;b<nb;b++)out.avg[b]=out.p50[b]*AVG_FACTOR;
  out.errRate=z();out.toRate=z();out.rps=z();out.cost=z();
  for(let b=0;b<nb;b++){out.errRate[b]=out.req[b]?out.err[b]/out.req[b]*100:0;out.toRate[b]=out.req[b]?out.to[b]/out.req[b]*100:0;out.rps[b]=out.req[b]/(B*3600);out.cost[b]=out.cfix[b]+out.cvar[b]}
  const R=U.sum(out.req),E=U.sum(out.err),TO=U.sum(out.to);let ws=0,s50=0,s90=0,s95=0,s99=0;
  for(let b=0;b<nb;b++)if(wsum[b]>0){ws+=wsum[b];s50+=lat.p50[b];s90+=lat.p90[b];s95+=lat.p95[b];s99+=lat.p99[b]}
  out.totals={req:R,err:E,to:TO,errRate:R?E/R*100:0,toRate:R?TO/R*100:0,okReq:R-E-TO,rps:R/(w.hours*3600),peakRps:byEndpoint.reduce((a,e)=>a+e.peakRps,0),p50:ws?s50/ws:NaN,p90:ws?s90/ws:NaN,p95:ws?s95/ws:NaN,p99:ws?s99/ws:NaN,avg:ws?s50/ws*AVG_FACTOR:NaN,
    cost:U.sum(out.cfix)+U.sum(out.cvar),costPerReq:R?(U.sum(out.cfix)+U.sum(out.cvar))/R:NaN,tokensIn:U.sum(out.tin),tokensOut:U.sum(out.tout),throughputPerMin:R/(w.hours*60)};
  out.byEndpoint=byEndpoint;
  out.resources={cpu:Array.from(cpu,(v,b)=>cw[b]?v/cw[b]:NaN),mem:Array.from(mem,(v,b)=>cw[b]?v/cw[b]:NaN),gpu:Array.from(gpu,(v,b)=>gw[b]?v/gw[b]:NaN),gmem:Array.from(gmem,(v,b)=>gw[b]?v/gw[b]:NaN),hasGpu:eps.some(e=>e.def.inst.indexOf('gpu')===0)};
  return out;
}
/* endpoints: optional array of endpoint ids to restrict to */
Q.traffic=function(f,opts){
  opts=opts||{};const sc=Q.scope(f);let eps=sc.endpoints;if(opts.endpoints&&opts.endpoints.length)eps=eps.filter(e=>opts.endpoints.indexOf(e.id)>=0);
  const cur=trafficFor(eps,sc.win),prev=trafficFor(eps,Q.prevWindow(sc.win));cur.prevTotals=prev.totals;cur.prev=prev;cur.endpoints=eps;return cur;
};

/* ---------------------------------------------------------------- cost */
const STORAGE_PER_DAY={prod:38,staging:6,dev:1.5};
function trainingCostPerHour(env,w){
  const nb=w.nb,B=w.bucket,out=new Float64Array(nb),byRunTotal=[];
  const H=U.H;
  DB.runs.filter(r=>r.env===env&&r.cost>0).forEach(r=>{
    const start=r.started,end=r.started+r.durSec*1000,dur=Math.max(1,(end-start)/H);
    for(let b=0;b<nb;b++){const a=Math.max(start,DB.tsH(w.i0+b*B)-H/2),z=Math.min(end,DB.tsH(w.i0+(b+1)*B-1)+H/2);if(z>a)out[b]+=r.cost*((z-a)/H)/dur}
  });
  DB.executions.filter(e=>DB.pipeline(e.pipeline).env===env).forEach(e=>{const h=DB.hIdx(e.start);if(h>=w.i0&&h<w.i1){const b=Math.min(nb-1,Math.floor((h-w.i0)/B));out[b]+=e.cost}});
  return out;
}
Q.cost=function(f){
  const sc=Q.scope(f);
  const calc=w=>{
    const nb=w.nb,B=w.bucket,byModel={};let cpuC=0,gpuC=0,tok=0;
    const inferSeries=sc.models.map(m=>{const eps=sc.endpoints.filter(e=>e.model===m.id);const data=new Float64Array(nb);
      eps.forEach(ep=>{const s=DB.series[ep.id],gpu=ep.def.inst.indexOf('gpu')===0;const cf=bsum(s.cfix,w.i0,B,nb),cv=bsum(s.cvar,w.i0,B,nb);for(let b=0;b<nb;b++){data[b]+=cf[b]+cv[b]}
        const tc=U.sum(cf),vc=U.sum(cv);if(gpu)gpuC+=tc;else cpuC+=tc;if(ep.def.kind==='llm')tok+=vc;else if(gpu)gpuC+=vc;else cpuC+=vc});
      return{id:m.id,name:m.name,color:m.color,data}}).filter(s=>U.sum(s.data)>0);
    const train=trainingCostPerHour(f.env,w);const stor=new Float64Array(nb).fill(STORAGE_PER_DAY[f.env]/24*B);
    const total=U.sum(inferSeries.map(s=>U.sum(s.data)))+U.sum(train)+U.sum(stor);
    return{w,inferSeries,train,stor,total,breakdown:[{name:'Inference · CPU',value:cpuC,color:'#2D4354'},{name:'Inference · GPU',value:gpuC,color:'#9E6752'},{name:'LLM tokens',value:tok,color:'#534145'},{name:'Training and pipelines',value:U.sum(train),color:'#E4A95F'},{name:'Storage and egress',value:U.sum(stor),color:'#73766A'}]};
  };
  const cur=calc(sc.win),prev=calc(Q.prevWindow(sc.win));
  const series=cur.inferSeries.map(s=>({name:s.name,color:s.color,data:Array.from(s.data),id:s.id}));
  series.push({name:'Training and pipelines',color:'#E4A95F',data:Array.from(cur.train),id:'training'});series.push({name:'Storage and egress',color:'#73766A',data:Array.from(cur.stor),id:'storage'});
  return{t:sc.win.t,labels:sc.win.labels,series,total:cur.total,prevTotal:prev.total,breakdown:cur.breakdown,prevBreakdown:prev.breakdown,perDay:cur.total/(sc.win.hours/24),
    budgetPerDay:M.settings.costDailyBudget[f.env]};
};

/* ---------------------------------------------------------------- model health and model summary */
/* Combines infrastructure health, live quality versus its 14-day baseline, drift severity and open alerts. */
Q.modelHealth=function(f,modelId){
  const m=DB.model(modelId),env=f.env,reasons=[];
  if(m.offlineOnly)return{id:m.id,status:'offline',label:'Offline only',reasons:['No deployment. Evaluated offline.'],drop:null,maxPsi:null,dep:null};
  const dep=DB.deployments.find(d=>d.model===modelId&&d.env===env);
  if(!dep)return{id:m.id,status:'none',label:'Not deployed',reasons:['No deployment in '+DB.ENV_NAMES[env]],drop:null,maxPsi:null,dep:null};
  let level=0;const S=M.settings;
  if(dep.status==='degraded'){level=Math.max(level,1);reasons.push(dep.statusReason||'Deployment degraded')}
  /* quality drop: last 3 days vs the 14 days before that */
  const P=DB.perf(modelId,env).days,key=({binary:'auc',multiclass:'macroF1',regression:'r2',llm:'quality'})[m.kind];let drop=null;
  const cur=DB.aggregate(modelId,P.slice(NH/24-3));const base=DB.aggregate(modelId,P.slice(NH/24-17,NH/24-3));
  if(cur&&base&&key&&cur[key]===cur[key]&&base[key]){drop=(1-cur[key]/base[key])*100;
    if(drop>=S.perfCritPct){level=2;reasons.push(DB.primaryLabel[key]+' down '+drop.toFixed(1)+'% vs 14-day baseline')}else if(drop>=S.perfWarnPct){level=Math.max(level,1);reasons.push(DB.primaryLabel[key]+' down '+drop.toFixed(1)+'% vs baseline')}}
  const dr=DB.drift(modelId,env);let maxPsi=0,maxF=null,severe=0,mod=0;
  dr.features.forEach(x=>{const v=x.psi[NH/24-1];if(v===v){if(v>maxPsi){maxPsi=v;maxF=x.id}if(v>=S.psiCrit)severe++;else if(v>=S.psiWarn)mod++}});
  if(severe){level=Math.max(level,2);reasons.push(severe+' feature'+(severe>1?'s':'')+' with severe drift (max PSI '+maxPsi.toFixed(2)+' on '+maxF+')')}else if(mod){level=Math.max(level,1);reasons.push(mod+' feature'+(mod>1?'s':'')+' with moderate drift')}
  const open=DB.alerts.filter(a=>a.model===modelId&&a.env===env&&a.status!=='resolved'&&a.sev==='critical');
  if(open.length&&level<2){level=2;reasons.push(open.length+' open critical alert'+(open.length>1?'s':''))}
  if(!reasons.length)reasons.push('Within all thresholds');
  return{id:m.id,status:['healthy','warning','critical'][level],label:['Healthy','Needs attention','Critical'][level],reasons,drop,maxPsi,maxFeature:maxF,severe,moderate:mod,dep};
};
Q.modelsSummary=function(f){
  const sc=Q.scope(f);
  return sc.models.map(m=>{
    const h=Q.modelHealth(f,m.id),vs=DB.modelVersions(m.id),dep=h.dep;
    const prod=DB.deployments.find(d=>d.model===m.id&&d.env==='prod');const cur=dep?DB.version(dep.versionId):vs.slice().sort((a,b)=>b.createdAt-a.createdAt)[0];
    return Object.assign({},m,{health:h,versionsCount:vs.length,currentVersion:cur,deployedEnvs:DB.deployments.filter(d=>d.model===m.id).map(d=>d.env),score:cur?DB.primaryScore(cur.id):null,updatedAt:Math.max(...vs.map(v=>v.createdAt))});
  });
};

/* ---------------------------------------------------------------- dashboard KPIs */
Q.kpis=function(f){
  const sc=Q.scope(f),w=sc.win,pw=Q.prevWindow(w),tr=Q.traffic(f),cost=Q.cost(f);
  const registered=sc.models.length;
  const depCount=ts=>sc.models.filter(m=>DB.servingVersion(m.id,f.env,ts)!=null).length;
  const deployedNow=depCount(DB.NOW),deployedPrev=depCount(DB.tsH(w.prev.i1-1));
  const clf=sc.models.filter(m=>m.kind==='binary'||m.kind==='multiclass'&&!m.offlineOnly);
  const accFor=(d0,d1)=>{const vals=[];clf.forEach(m=>{const a=DB.aggregate(m.id,DB.perf(m.id,f.env).days.slice(d0,d1+1));if(a&&a.accuracy===a.accuracy)vals.push(a.accuracy)});return vals.length?U.mean(vals):NaN};
  const acc=accFor(w.d0,w.d1),accPrev=accFor(w.pd0,w.pd1);
  const accSpark=[];for(let k=13;k>=0;k--){const j=w.d1-k;accSpark.push(accFor(j,j))}
  const drift=DB.alerts.filter(a=>a.type==='data-drift'&&a.env===f.env&&a.status!=='resolved'&&sc.models.some(m=>m.id===a.model));
  let severeFeatures=0;sc.models.forEach(m=>{if(!DB.drift(m.id,f.env).features.length)return;DB.drift(m.id,f.env).features.forEach(x=>{const v=x.psi[NH/24-1];if(v>=M.settings.psiCrit)severeFeatures++})});
  const health=sc.models.map(m=>Q.modelHealth(f,m.id));
  const sparkN=14*(24/w.bucket>1?1:1);
  /* sparkline series: last 14 buckets from the traffic series */
  const tail=a=>Array.from(a).slice(-14);
  return{
    scope:sc,traffic:tr,costDetail:cost,health,
    models:{registered,byKind:U.groupBy(sc.models,m=>m.kind),byWs:U.groupBy(sc.models,m=>m.ws)},
    deployed:{now:deployedNow,prev:deployedPrev,of:registered},
    accuracy:{value:acc,prev:accPrev,spark:accSpark,models:clf.length},
    requests:{value:tr.totals.req,prev:tr.prevTotals.req,spark:tail(tr.req),rps:tr.totals.rps},
    latency:{avg:tr.totals.avg,prevAvg:tr.prevTotals.avg,p50:tr.totals.p50,p95:tr.totals.p95,p99:tr.totals.p99,prevP95:tr.prevTotals.p95,spark:tail(tr.avg)},
    errors:{value:tr.totals.errRate,prev:tr.prevTotals.errRate,timeouts:tr.totals.toRate,spark:tail(tr.errRate)},
    drift:{active:drift.length,severeFeatures,alerts:drift},
    cost:{value:cost.total,prev:cost.prevTotal,perDay:cost.perDay,budget:cost.budgetPerDay,spark:(function(){const tot=new Array(cost.labels.length).fill(0);cost.series.forEach(s=>s.data.forEach((v,i)=>tot[i]+=v));return tot.slice(-14)})()}
  };
};

/* ---------------------------------------------------------------- small shared lookups */
Q.models=f=>Q.scope(f).models;
Q.alertsFor=f=>{const ids=new Set(Q.scope(f).models.map(m=>m.id));return DB.alerts.filter(a=>a.env===f.env&&(!a.model||ids.has(a.model)||a.sourceKind==='pipeline'))};

/* ---------------------------------------------------------------- latency distribution (lognormal mixture per endpoint) */
/* Request-latency histogram built from each endpoint's p50 and p95 (sigma = ln(p95/p50)/1.645). Returns shares per log-spaced bin,
   stacked by model, so the chart and the percentile tiles come from the same numbers. */
Q.latencyDistribution=function(f,opts){
  const tr=Q.traffic(f,opts),nb=30,lo=0.5,hi=15000,edges=U.range(nb+1,i=>lo*Math.pow(hi/lo,i/nb));
  const labels=U.range(nb,i=>U.ms(Math.sqrt(edges[i]*edges[i+1])));
  const byModel={};let total=0;
  tr.byEndpoint.forEach(e=>{if(!(e.req>0)||!(e.p50>0))return;const mu=Math.log(e.p50),sg=Math.max(.15,Math.log(e.p95/e.p50)/1.645);
    const arr=byModel[e.model]||(byModel[e.model]=new Array(nb).fill(0));
    for(let i=0;i<nb;i++){const p=U.phi((Math.log(edges[i+1])-mu)/sg)-U.phi((Math.log(edges[i])-mu)/sg);arr[i]+=e.req*p}total+=e.req});
  const series=Object.keys(byModel).map(id=>({id,name:DB.model(id).name,color:DB.model(id).color,data:byModel[id].map(v=>total?v/total*100:0)}));
  const sum=new Array(nb).fill(0);series.forEach(s=>s.data.forEach((v,i)=>sum[i]+=v));
  const idx=ms=>{for(let i=0;i<nb;i++)if(edges[i+1]>=ms)return i;return nb-1};
  return{edges,labels,series,sum,markers:{p50:tr.totals.p50,p95:tr.totals.p95,p99:tr.totals.p99,p50Idx:idx(tr.totals.p50),p95Idx:idx(tr.totals.p95),p99Idx:idx(tr.totals.p99)},totals:tr.totals};
};

/* ---------------------------------------------------------------- dashboard bundle */
const PERF_KEY={binary:'auc',multiclass:'macroF1',regression:'r2',llm:'quality'};
Q.perfSeries=function(f,o){
  o=o||{};const sc=Q.scope(f),days=Math.min(90,Math.max(14,o.days||sc.win.hours/24)),j1=DB.DAYS-1,j0=j1-days+1;
  const labels=U.range(days,k=>DB.dayLabel(j0+k)),metric=o.metric||'accuracy',out=[];
  sc.models.forEach(m=>{
    if(m.offlineOnly)return;const P=DB.perf(m.id,f.env).days;
    if(metric==='accuracy'&&m.kind!=='binary'&&m.kind!=='multiclass')return;
    const key=metric==='accuracy'?'accuracy':(PERF_KEY[m.kind]);
    const data=U.range(days,k=>{const d=P[j0+k];return d&&d[key]!=null?d[key]:NaN});
    if(data.some(v=>v===v))out.push({id:m.id,name:m.name,color:m.color,key,data,kind:m.kind});
  });
  return{labels,series:out,metric,days};
};
Q.topDrift=function(f,limit){
  const sc=Q.scope(f),rows=[];
  sc.models.forEach(m=>{const dr=DB.drift(m.id,f.env);dr.features.forEach(x=>{const v=x.psi[DB.DAYS-1];if(v===v)rows.push({model:m.id,modelName:m.name,color:m.color,feature:x.id,type:x.type,psi:v,sev:DB.psiSeverity(v,M.settings.psiWarn,M.settings.psiCrit)})})});
  rows.sort((a,b)=>b.psi-a.psi);return rows.slice(0,limit||8);
};
Q.deploymentActivity=function(f,days){
  const sc=Q.scope(f);days=days||30;const t1=DB.NOW,t0=t1-days*U.D,weeks=Math.ceil(days/7),buckets=U.range(weeks,w=>({start:t0+w*7*U.D,deploy:0,rollback:0})),events=[];
  sc.deployments.forEach(d=>d.history.forEach(h=>{events.push(Object.assign({model:d.model,env:d.env,dep:d.id},h));if(h.ts>=t0){const w=Math.min(weeks-1,Math.floor((h.ts-t0)/(7*U.D)));buckets[w][h.type==='rollback'?'rollback':'deploy']++}}));
  const failed=DB.executions.filter(e=>e.status==='failed'&&e.start>=t0&&DB.pipeline(e.pipeline).kind==='training').length;
  events.sort((a,b)=>b.ts-a.ts);
  return{buckets,labels:buckets.map(b=>U.date(b.start)),events:events.slice(0,6),total:events.filter(e=>e.ts>=t0).length,failedTraining:failed};
};
Q.dashboard=function(f,o){
  o=o||{};
  const k=Q.kpis(f),health=k.health;
  const sc=k.scope;
  const alerts=Q.alertsFor(f).filter(a=>a.status!=='resolved').sort((a,b)=>({critical:0,warning:1,info:2})[a.sev]-({critical:0,warning:1,info:2})[b.sev]||b.ts-a.ts);
  const summary=Q.modelsSummary(f);
  return Object.assign({},k,{perf:Q.perfSeries(f,{metric:o.metric||'accuracy'}),perfPrimary:Q.perfSeries(f,{metric:'primary'}),topDrift:Q.topDrift(f,8),activity:Q.deploymentActivity(f,30),latDist:Q.latencyDistribution(f),openAlerts:alerts.slice(0,6),openAlertCount:alerts.length,summary});
};
})();
