/* Meridian: queries for the Model Comparison page (2 to 4 model versions).
   Offline metrics come from DB.offline(version). Live metrics, latency, cost and drift are computed ONLY from the hours and days in the
   selected range during which that exact version was serving (DB.servingVersion), in one environment. The preference model
   (PreferenceLab) is offline only: it never gets live, latency, cost or drift values. */
(function(){
const M=window.M,U=M.U,DB=M.DB,Q=M.Q,XK=M.XK,H=U.H,NH=DB.NH;
const SLOT=['#2D4354','#9E6752','#73766A','#534145'];   /* slate (baseline), terracotta (challenger), olive, mauve */
const FAM={
  binary:[['auc','ROC-AUC','f3',1],['prauc','PR-AUC','f3',1],['accuracy','Accuracy','p1',1],['precision','Precision','p1',1],['recall','Recall','p1',1],['f1','F1 score','p1',1],['fpr','False positive rate','p2',0]],
  multiclass:[['accuracy','Accuracy','p1',1],['macroPrecision','Macro precision','f3',1],['macroRecall','Macro recall','f3',1],['macroF1','Macro F1','f3',1]],
  regression:[['r2','R²','f3',1],['rmse','RMSE','n3',0],['mae','MAE','n3',0]],
  llm:[['quality','Judge quality','f3',1],['hallucination','Hallucination rate','pc',0],['refusal','Refusal rate','pc',0],['thumbsUp','Thumbs up rate','pc',1]],
  preference:[['pairAcc','Pairwise accuracy','p1',1],['loss','Test loss','f3',0],['ece','Calibration error (ECE)','f3',0],['margin','Mean reward margin','f2',1]]
};
const LIVE_KEY={binary:'auc',multiclass:'macroF1',regression:'r2',llm:'quality'};
XK.fmtVal=(fmt,v)=>v==null||v!==v?'—':fmt==='ms'?U.ms(v):fmt==='usd'?U.usd(v):fmt==='f3'?v.toFixed(3):fmt==='p1'?U.pct(v,1):fmt==='p2'?U.pct(v,2):fmt==='n3'?(Math.abs(v)>=10?v.toFixed(1):v.toFixed(3)):fmt==='pc'?v.toFixed(2)+'%':fmt==='f2'?v.toFixed(2):String(v);
const isFrac=fmt=>fmt==='f3'||fmt==='p1'||fmt==='p2';
const dmodeOf=key=>['loss','ece','margin'].indexOf(key)>=0?'abs':['rmse','mae','hallucination','refusal','thumbsUp'].indexOf(key)>=0?'pct':'pp';
const stageRank={production:0,staging:1,candidate:2,development:3,archived:4,failed:5};

function versionMeta(v,slot){
  const m=DB.model(v.model),o=DB.offline(v.id),pk=m.primary;
  return{id:v.id,version:v.version,model:v.model,modelName:m.name,modelColor:m.color,kind:m.kind,stage:v.stage,createdAt:v.createdAt,framework:m.framework,artifactMB:v.artifact.sizeMB,notes:v.notes||'',measured:!!(v.measured||m.measured),offlineOnly:!!m.offlineOnly,
    label:m.name+' '+v.version,short:v.version,color:SLOT[slot%SLOT.length],slot,evalN:o.n,primaryKey:pk,primary:o[pk]!=null?o[pk]:null,offline:o,exp:v.exp||null};
}
function servedWindow(v,env,w){
  const tl=(DB.timeline[env]||{})[v.model];if(!tl)return false;const a=DB.tsH(w.i0),b=DB.NOW;
  return tl.some(s=>s.version===v.version&&(s.to==null||s.to>a)&&(s.from==null||s.from<b));
}
function liveFor(v,env,w){
  const m=DB.model(v.model),P=DB.perf(v.model,env).days,days=[];
  for(let j=w.d0;j<=w.d1;j++){const d=P[j];if(d&&d.version===v.version)days.push(d)}
  const agg=days.length?DB.aggregate(v.model,days):null,key=LIVE_KEY[m.kind];
  const series=U.range(w.d1-w.d0+1,k=>{const d=P[w.d0+k];return d&&d.version===v.version&&d[key]!=null?d[key]:NaN});
  const vals=series.filter(x=>x===x),mean=vals.length?U.mean(vals):null,sd=vals.length>2?U.std(vals):null;
  return{days:days.length,agg,key,series,cv:mean&&sd!=null?sd/Math.abs(mean)*100:null,n:agg?agg.n:0};
}
function opsFor(v,env,w){
  const ep=DB.modelEndpoint(v.model,env);if(!ep)return null;
  const s=DB.series[ep.id];let req=0,err=0,to=0,cost=0,s50=0,s95=0,s99=0,hrs=0;
  for(let h=w.i0;h<NH;h++){if(DB.servingVersion(v.model,env,DB.tsH(h))!==v.version)continue;const r=s.req[h];hrs++;req+=r;err+=s.err[h];to+=s.to[h];cost+=s.cfix[h]+s.cvar[h];if(r>0){s50+=s.p50[h]*r;s95+=s.p95[h]*r;s99+=s.p99[h]*r}}
  if(!hrs)return null;
  return{endpoint:ep.id,slug:ep.slug,instance:ep.def.inst,replicas:ep.repl,hours:hrs,req,errRate:req?err/req*100:null,toRate:req?to/req*100:null,p50:req?s50/req:null,p95:req?s95/req:null,p99:req?s99/req:null,cost,costPer1k:req?cost/req*1000:null,slo:ep.slo,kind:ep.def.kind};
}
/* Drift is reported two ways. "since training": PSI of today's inputs against the inputs on the day the version was created (a proxy for its training data),
   which is what separates versions of one model. "monitor": the platform PSI against the fixed reference (the same number as the Data Drift page). */
const psiBins=(a,b)=>{let s=0;for(let i=0;i<a.length;i++){const x=Math.max(b[i],1e-4),y=Math.max(a[i],1e-4);s+=(x-y)*Math.log(x/y)}return s};
function driftFor(v,env,w){
  const m=DB.model(v.model),fs=DB.features[m.id]||[];if(!fs.length)return null;
  const dr=DB.drift(v.model,env),P=DB.perf(v.model,env).days,S=M.settings;let lastJ=-1;
  for(let j=w.d0;j<=w.d1;j++){const d=P[j];if(d&&d.version===v.version)lastJ=j}
  if(lastJ<0)return null;
  const jt=Math.max(0,Math.min(DB.DAYS-1,DB.dIdx(v.createdAt))),j=lastJ;
  const feats=fs.map(f=>{const a=DB.featureDist(m.id,f.id,jt,env),b=DB.featureDist(m.id,f.id,j,env),mf=dr.features.find(z=>z.id===f.id);return{id:f.id,psi:a&&b?psiBins(a.cur,b.cur):NaN,monitor:mf?mf.psi[j]:NaN}}).filter(x=>x.psi===x.psi);
  const bySince=feats.slice().sort((a,b)=>b.psi-a.psi),byMon=feats.filter(x=>x.monitor===x.monitor).sort((a,b)=>b.monitor-a.monitor);
  const cnt=(arr,key)=>({severe:arr.filter(x=>x[key]>=S.psiCrit).length,moderate:arr.filter(x=>x[key]>=S.psiWarn&&x[key]<S.psiCrit).length});
  const cs=cnt(feats,'psi'),cm=cnt(byMon,'monitor');
  return{maxPsi:bySince[0]?bySince[0].psi:0,maxFeature:bySince[0]?bySince[0].id:null,severe:cs.severe,moderate:cs.moderate,top:bySince.slice(0,3).map(x=>({id:x.id,psi:x.psi})),status:cs.severe?'severe':cs.moderate?'moderate':'none',
    monitor:{maxPsi:byMon[0]?byMon[0].monitor:0,maxFeature:byMon[0]?byMon[0].id:null,severe:cm.severe,moderate:cm.moderate},sinceDay:DB.dayEnd(jt),asOf:DB.dayEnd(j)};
}
const norm=(vals,higher)=>{const n=vals.filter(x=>x!=null&&x===x);if(n.length<2)return vals.map(()=>null);const lo=Math.min.apply(null,n),hi=Math.max.apply(null,n);if(hi-lo<1e-12)return vals.map(x=>x==null?null:100);return vals.map(x=>x==null?null:40+60*((higher?x-lo:hi-x)/(hi-lo)))};

Q.modelComparisonCatalog=function(f){
  const sc=Q.scope(f),ids=new Set(sc.models.map(m=>m.id));
  const versions=DB.versions.filter(v=>ids.has(v.model)).map(v=>{const m=DB.model(v.model),o=DB.offline(v.id);
    const env=DB.ENVS.filter(e=>DB.servingVersion(v.model,e,DB.NOW)===v.version);
    return{id:v.id,version:v.version,model:v.model,modelName:m.name,modelColor:m.color,kind:m.kind,stage:v.stage,createdAt:v.createdAt,primaryKey:m.primary,primary:o[m.primary]!=null?o[m.primary]:null,servingEnvs:env,measured:!!(v.measured||m.measured)}})
    .sort((a,b)=>a.modelName<b.modelName?-1:a.modelName>b.modelName?1:b.createdAt-a.createdAt);
  const presets=sc.models.map(m=>{
    const vs=DB.modelVersions(m.id).slice().sort((a,b)=>b.createdAt-a.createdAt);if(vs.length<2)return null;
    const prod=vs.find(v=>v.stage==='production'),cand=vs.find(v=>v!==prod&&(v.stage==='staging'||v.stage==='candidate'||v.stage==='development'));
    if(prod&&cand)return{model:m.id,modelName:m.name,color:m.color,kind:m.kind,candidate:cand.id,baseline:prod.id,mode:'production',label:cand.version+' vs production '+prod.version};
    const prev=vs.find(v=>v!==vs[0]);return{model:m.id,modelName:m.name,color:m.color,kind:m.kind,candidate:vs[0].id,baseline:prev.id,mode:'previous',label:vs[0].version+' vs previous '+prev.version};
  }).filter(Boolean);
  return{versions,presets};
};

Q.modelComparisonCompare=function(f,rawIds){
  const ids=U.uniq((rawIds||[]).filter(id=>DB.version(id))).slice(0,4);
  const w=Q.window(f.range);
  if(ids.length<2)return{ids,count:ids.length,items:[]};
  const vers=ids.map((id,i)=>versionMeta(DB.version(id),i));
  const kinds=U.uniq(vers.map(v=>v.kind)),sameKind=kinds.length===1;
  /* metric family: full family for one kind, otherwise only keys every kind shares */
  let fam=[];
  if(sameKind)fam=FAM[kinds[0]];else{const keySets=kinds.map(k=>FAM[k].map(x=>x[0]));fam=FAM[kinds[0]].filter(x=>keySets.every(ks=>ks.indexOf(x[0])>=0))}
  const rows=fam.map(([key,label,fmt,higher])=>{const vals=vers.map(v=>v.offline[key]!=null&&v.offline[key]===v.offline[key]?v.offline[key]:null);
    const nums=vals.filter(x=>x!=null),best=nums.length>1&&nums.some(x=>x!==nums[0])?(higher?Math.max:Math.min).apply(null,nums):null;
    return{key,label,fmt,higher:!!higher,vals,best,primary:vers.every(v=>v.primaryKey===key)}});
  /* evaluation environment: common to every deployed version when possible */
  const deployable=vers.filter(v=>!v.offlineOnly);
  const envOrder=U.uniq([f.env,'prod','staging','dev']);
  const common=deployable.length>=2?envOrder.find(e=>deployable.every(v=>servedWindow(DB.version(v.id),e,w))):null;
  const per=vers.map(v=>{
    if(v.offlineOnly)return{evalEnv:null,reason:'Offline only: the model has no deployment, so no live, latency, cost or drift data exists.'};
    const ver=DB.version(v.id);
    let env=common&&servedWindow(ver,common,w)?common:envOrder.find(e=>servedWindow(ver,e,w))||null;
    if(!env)return{evalEnv:null,reason:'Not deployed in any environment during '+w.label.toLowerCase()+'.'};
    return{evalEnv:env,reason:null};
  });
  const out=vers.map((v,i)=>{
    const env=per[i].evalEnv,o={meta:v,evalEnv:env,reason:per[i].reason,live:null,ops:null,drift:null,deployedNow:DB.ENVS.filter(e=>DB.servingVersion(v.model,e,DB.NOW)===v.version)};
    if(env){const ver=DB.version(v.id);o.live=liveFor(ver,env,w);o.ops=opsFor(ver,env,w);o.drift=driftFor(ver,env,w)}
    return o;
  });
  const sameEnv=out.every(o=>o.evalEnv&&o.evalEnv===out[0].evalEnv);
  /* live metric rows (same family, aggregate over the days the version served) */
  const liveFam=sameKind&&kinds[0]!=='preference'?fam:[];
  const liveRows=liveFam.map(([key,label,fmt,higher])=>({key,label,fmt,higher:!!higher,vals:out.map(o=>o.live&&o.live.agg&&o.live.agg[key]!=null&&o.live.agg[key]===o.live.agg[key]?o.live.agg[key]:null)}));
  /* radar: relative dimensions (worst 40, best 100); an axis appears only when every selected version has a value */
  const dims=[],omitted=[];
  const qv=vers.map(v=>sameKind?v.primary:null);
  if(sameKind&&qv.every(x=>x!=null))dims.push({key:'quality',label:'Quality (offline)',raw:qv,score:norm(qv,true),fmt:v=>XK.fmtVal(FAM[kinds[0]].find(x=>x[0]===vers[0].primaryKey)[2],v)});else omitted.push({dim:'Quality',reason:sameKind?'no offline score':'these versions use different task types, so scores are not comparable'});
  const lat=out.map(o=>o.ops?o.ops.p95:null);
  if(lat.every(x=>x!=null))dims.push({key:'latency',label:'Latency (p95, lower is better)',raw:lat,score:norm(lat,false),fmt:v=>U.ms(v)});else omitted.push({dim:'Latency',reason:'some versions have no serving traffic in the range'});
  const cst=out.map(o=>o.ops?o.ops.costPer1k:null);
  if(cst.every(x=>x!=null)&&sameEnv)dims.push({key:'cost',label:'Cost (per 1K requests)',raw:cst,score:norm(cst,false),fmt:v=>U.usd(v)});else omitted.push({dim:'Cost',reason:sameEnv?'some versions have no serving traffic in the range':'versions were measured in different environments, where fixed costs are spread over very different traffic'});
  const stb=out.map(o=>o.live&&o.live.cv!=null?o.live.cv:null);
  if(stb.every(x=>x!=null))dims.push({key:'stability',label:'Stability (daily variation, lower is better)',raw:stb,score:norm(stb,false),fmt:v=>v.toFixed(2)+'%'});else omitted.push({dim:'Stability',reason:'needs at least three days of live data for every version'});
  const dr=out.map(o=>o.drift?o.drift.maxPsi:null);
  if(dr.every(x=>x!=null))dims.push({key:'drift',label:'Drift (max PSI, lower is better)',raw:dr,score:dr.map(x=>Math.max(0,100*(1-Math.min(1,x/M.settings.psiCrit)))),fmt:v=>v.toFixed(3)});else omitted.push({dim:'Drift',reason:'no drift data for at least one version'});
  /* ROC and PR overlay for binary versions */
  const bin=vers.filter(v=>v.kind==='binary');
  const roc=bin.map(v=>({id:v.id,name:v.label,color:v.color,auc:v.offline.auc,points:v.offline.roc.map(p=>[p[0],p[1]]),op:v.offline.op?{x:v.offline.fpr,y:v.offline.recall}:null}));
  const pr=bin.map(v=>({id:v.id,name:v.label,color:v.color,prauc:v.offline.prauc,points:v.offline.pr.map(p=>[p[0],p[1]])}));
  /* live trend (primary live metric per day) */
  const trend=sameKind&&LIVE_KEY[kinds[0]]?{labels:U.range(w.d1-w.d0+1,k=>DB.dayLabel(w.d0+k)),key:LIVE_KEY[kinds[0]],label:XK.metricLabel(LIVE_KEY[kinds[0]])||LIVE_KEY[kinds[0]],series:out.map(o=>({name:o.meta.label,color:o.meta.color,data:o.live?o.live.series:[]}))}:null;
  /* delta table versus the first selected version */
  const base=0;
  const deltaRows=[];
  rows.forEach(r=>deltaRows.push({group:'Offline',key:r.key,label:r.label,fmt:r.fmt,higher:r.higher,vals:r.vals,frac:isFrac(r.fmt),dmode:dmodeOf(r.key)}));
  liveRows.filter(r=>r.vals.some(x=>x!=null)).forEach(r=>deltaRows.push({group:'Live ('+(sameEnv?DB.ENV_NAMES[out[0].evalEnv]:'mixed environments')+')',key:'live-'+r.key,label:r.label,fmt:r.fmt,higher:r.higher,vals:r.vals,frac:isFrac(r.fmt),dmode:dmodeOf(r.key)}));
  const opsRow=(key,label,fmt,get,higher)=>{const vals=out.map(o=>o.ops?get(o.ops):null);if(vals.some(x=>x!=null))deltaRows.push({group:'Operations',key:'ops-'+key,label,fmt,higher,vals,frac:false,dmode:'pct'})};
  opsRow('p95','Latency p95','ms',o=>o.p95,false);opsRow('p99','Latency p99','ms',o=>o.p99,false);opsRow('cost','Cost per 1K requests','usd',o=>o.costPer1k,false);opsRow('err','Error rate','pc',o=>o.errRate,false);
  if(out.some(o=>o.drift))deltaRows.push({group:'Operations',key:'drift',label:'Max PSI (drift)',fmt:'f3',higher:false,vals:out.map(o=>o.drift?o.drift.maxPsi:null),frac:false,dmode:'abs'});
  const insights=buildInsights(out,rows,sameKind,sameEnv,f,w);
  return{ids,count:ids.length,items:out,sameKind,kinds,rows,liveRows,common,sameEnv,radar:{dims,omitted,indicators:dims.map(d=>({name:d.label.replace(/\s*\(.*\)/,''),max:100,min:0}))},roc,pr,trend,deltaRows,insights,win:{label:w.label,hours:w.hours},env:f.env};
};

/* rule-based insights; every number comes from the objects above */
function buildInsights(out,rows,sameKind,sameEnv,f,w){
  const list=[],b=out[0],ch=out.slice(1),pr=rows.find(r=>r.primary)||rows[0];
  const fmt=(r,v)=>XK.fmtVal(r.fmt,v);
  const dtxt=(r,x,y)=>isFrac(r.fmt)?(((x-y)*100>=0?'+':'−')+Math.abs((x-y)*100).toFixed(1)+' pp'):(((x-y)>=0?'+':'−')+Math.abs((x-y)/Math.abs(y)*100).toFixed(1)+'%');
  let score={};
  ch.forEach((c,ci)=>{
    const k=ci+1,lines=[],S={s:0};
    const nm=c.meta.version;
    /* quality */
    if(sameKind&&pr&&pr.vals[k]!=null&&pr.vals[0]!=null){
      const d=pr.vals[k]-pr.vals[0],good=pr.higher?d:-d,mag=isFrac(pr.fmt)?Math.abs(d)*100:Math.abs(d/pr.vals[0])*100;
      const sig=mag>=.5;S.s+=sig?(good>0?1:-1)*Math.min(3,mag):0;
      list.push({tone:!sig?'info':good>0?'ok':'warn',title:'Offline quality: '+b.meta.version+' to '+nm,text:pr.label+' '+fmt(pr,pr.vals[0])+' to '+fmt(pr,pr.vals[k])+' ('+dtxt(pr,pr.vals[k],pr.vals[0])+'). '+(!sig?'The difference is within normal evaluation noise, so quality does not separate the two.':good>0?nm+' is better on the same holdout protocol.':nm+' is worse than the baseline on its own holdout.')+(c.meta.model!==b.meta.model?' These are different models evaluated on different datasets, so read the gap as indicative only.':'')});
    }else if(!sameKind&&k===1)list.push({tone:'info',title:'Quality is not comparable',text:'The selected versions solve different tasks ('+out.map(o=>o.meta.kind).join(', ')+'), so their accuracy-style scores are not placed side by side. Only operational and descriptive items are compared.'});
    /* live */
    const lr=sameKind?rows.find(r=>r.primary):null,lrow=lr&&c.live&&c.live.agg&&b.live&&b.live.agg?[b.live.agg[lr.key],c.live.agg[lr.key]]:null;
    if(lrow&&lrow[0]!=null&&lrow[1]!=null&&b.evalEnv===c.evalEnv){const d=lrow[1]-lrow[0],good=lr.higher?d:-d;const lm=isFrac(lr.fmt)?Math.abs(d)*100:Math.abs(d/lrow[0])*100;S.s+=lm>=.5?(good>0?1:-1)*Math.min(3,lm):0;
      list.push({tone:lm<.5?'info':good>0?'ok':'warn',title:'Live quality in '+DB.ENV_NAMES[b.evalEnv],text:'Over the days each version was serving, '+lr.label+' is '+fmt(lr,lrow[0])+' for '+b.meta.version+' and '+fmt(lr,lrow[1])+' for '+nm+' ('+dtxt(lr,lrow[1],lrow[0])+'), on '+U.compact(b.live.n)+' and '+U.compact(c.live.n)+' labelled rows.'+(c.live.days<3||b.live.days<3?' One of them has fewer than three days of data, so treat this as early.':'')})}
    else if(c.live&&c.evalEnv&&b.evalEnv&&b.evalEnv!==c.evalEnv)list.push({tone:'info',title:'Live quality is not directly comparable',text:b.meta.version+' was measured in '+DB.ENV_NAMES[b.evalEnv]+' and '+nm+' in '+DB.ENV_NAMES[c.evalEnv]+'. Traffic mix and volume differ between environments, so live metrics are shown but not differenced.'});
    /* latency and cost */
    if(b.ops&&c.ops&&b.ops.p95&&c.ops.p95){const dl=(c.ops.p95-b.ops.p95)/b.ops.p95*100;S.s+=dl>15?-1.5:dl<-15?.5:0;let t=nm+' p95 latency is '+U.ms(c.ops.p95)+' against '+U.ms(b.ops.p95)+' ('+(dl>=0?'+':'−')+Math.abs(dl).toFixed(0)+'%)';
      if(sameEnv&&b.ops.costPer1k&&c.ops.costPer1k){const dc=(c.ops.costPer1k-b.ops.costPer1k)/b.ops.costPer1k*100;S.s+=dc>20?-1:0;t+='; cost per 1K requests is '+U.usd(c.ops.costPer1k)+' against '+U.usd(b.ops.costPer1k)+' ('+(dc>=0?'+':'−')+Math.abs(dc).toFixed(0)+'%)'}
      t+='.'+(c.ops.slo&&c.ops.p95>c.ops.slo.p95?' That is above the '+U.ms(c.ops.slo.p95)+' p95 objective for this endpoint.':'');
      list.push({tone:dl>15?'warn':'info',title:'Latency and cost',text:t})}
    /* drift */
    if(b.drift||c.drift){
      const dd=x=>x?(x.status==='none'?'no feature moved past PSI '+M.settings.psiWarn.toFixed(2):x.severe?x.severe+' feature'+(x.severe>1?'s':'')+' moved past PSI '+M.settings.psiCrit.toFixed(2)+' (worst '+x.maxFeature+', PSI '+x.maxPsi.toFixed(2)+')':x.moderate+' feature'+(x.moderate>1?'s':'')+' at moderate drift (worst '+x.maxFeature+', PSI '+x.maxPsi.toFixed(2)+')')+' since its training date':'no drift data';
      if(b.drift&&b.drift.status==='severe'&&c.drift&&c.drift.status==='none')S.s+=2;else if(c.drift&&c.drift.status==='severe'&&!(b.drift&&b.drift.status==='severe'))S.s-=2;
      list.push({tone:(c.drift&&c.drift.status==='severe')?'crit':(b.drift&&b.drift.status==='severe')?'warn':'info',title:'Drift status',text:b.meta.version+' ('+DB.ENV_NAMES[b.evalEnv||f.env]+'): '+dd(b.drift)+'. '+nm+' ('+DB.ENV_NAMES[c.evalEnv||f.env]+'): '+dd(c.drift)+'. Each version is measured against the inputs on the day it was created, so a version trained on fresher data starts closer to today. The monitor PSI against the shared reference is '+(b.drift?b.drift.monitor.maxPsi.toFixed(2):'n/a')+' and '+(c.drift?c.drift.monitor.maxPsi.toFixed(2):'n/a')+', as on the Data Drift page.'});
    }
    /* readiness */
    const st=c.meta.stage;
    list.push({tone:st==='production'||c.meta.offlineOnly?'info':'warn',title:'Readiness of '+nm,text:nm+' is in the '+st+' stage'+(c.deployedNow.length?' and serving '+c.deployedNow.map(e=>DB.ENV_NAMES[e]).join(', '):' and not serving any environment')+'. '+(c.meta.offlineOnly?'The model has no deployment, so there is nothing to promote to production.':st==='production'?'It already serves production traffic.':'Promotion changes live behaviour and needs the ml-deployer role; it is not available from this demo.')+(c.meta.measured?' Its offline numbers are measured (PreferenceLab), not generated.':'')});
    score[k]=S.s;
  });
  /* recommendation */
  const bestK=Object.keys(score).sort((a,c)=>score[c]-score[a])[0],bestS=score[bestK],cand=out[+bestK];
  let head,text;
  const prim=pr;
  if(!sameKind){head='Compare operations, not accuracy';text='These versions are different kinds of model, so there is no like-for-like quality winner. Use the latency, cost, drift and readiness rows to decide which is fit for the job.'}
  else if(cand.meta.offlineOnly&&bestS>=1.5){head=cand.meta.version+' is the stronger result';text=cand.meta.version+' scores '+XK.fmtVal(prim.fmt,prim.vals[+bestK])+' against '+XK.fmtVal(prim.fmt,prim.vals[0])+' for '+b.meta.version+' on '+prim.label.toLowerCase()+'. This is an offline result: the model has no deployment and no production telemetry, so nothing about live behaviour can be concluded.'}
  else if(bestS>=1.5){head='Promote '+cand.meta.version+' over '+b.meta.version;text=cand.meta.version+' is ahead on quality'+(b.drift&&b.drift.status==='severe'&&cand.drift&&cand.drift.status==='none'?' and does not show the drift that '+b.meta.version+' currently carries':'')+(cand.ops&&b.ops&&cand.ops.p95>b.ops.p95*1.15?', at the cost of higher latency':'')+'. '+(cand.meta.stage==='production'?'':'It is still in '+cand.meta.stage+', so confirm with a longer shadow or canary run before switching traffic.')}
  else if(bestS<=-1.5){head='Keep '+b.meta.version;text='None of the challengers beats '+b.meta.version+' once quality, latency, cost and drift are weighed together. The strongest challenger, '+cand.meta.version+', trails on at least one of them.'}
  else{head='No clear winner yet';text='The differences between '+b.meta.version+' and '+cand.meta.version+' are small or pull in opposite directions. Run a longer comparison on the same traffic before deciding.'}
  return{list,recommendation:{headline:head,text,scores:Object.keys(score).map(k=>({version:out[+k].meta.version,score:+score[k].toFixed(1)}))}};
}
})();
