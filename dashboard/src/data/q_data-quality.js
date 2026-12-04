/* Meridian: queries for the Data Quality page.  M.Api.qualityOverview(f, modelId)
   Last 90 days of per-feature missing / out-of-range %, duplicates, freshness, score and its penalty components,
   null-per-row distributions, schema changes and incidents detected from the series (linked to alerts and model impact). */
(function(){
const M=window.M,U=M.U,DB=M.DB,Q=M.Q;
/*ML-COMMON-BEGIN*/
/* ---- shared analytics helpers (identical copy in each q_*.js of the five ML analytics pages; guarded so it runs once) ---- */
(function(){
const M=window.M;if(M.ML)return;
const U=M.U,DB=M.DB,Q=M.Q,ML=M.ML={};
ML.KIND={binary:'Binary classifier',multiclass:'Multiclass classifier',regression:'Regression',llm:'LLM',preference:'Preference model'};
ML.CLASS_NAMES={'fraud-detector':['Legitimate','Fraud'],'churn-predictor':['Retained','Churned']};
ML.classNames=m=>m.kind==='binary'?(ML.CLASS_NAMES[m.id]||['Negative','Positive']):(m.classes||[]);
/* a predicted-class key in DB.predictions rows ('negative'/'positive' for binary) -> display name */
ML.className=(m,k)=>m.kind==='binary'?(ML.classNames(m)[k==='positive'?1:0]):k;
ML.hasData=(id,env)=>{const m=DB.model(id);if(!m||m.offlineOnly)return false;return DB.perf(id,env).days.some(Boolean)};
/* resolve the model for a page: route param, else the first in-scope model with data in the environment */
ML.pick=function(f,param){
  const scope=Q.scope(f).models,m0=param?DB.model(param):null,withData=scope.filter(x=>ML.hasData(x.id,f.env));
  const m=m0||withData[0]||scope[0]||DB.models[0];
  const list=scope.indexOf(m)>=0?scope:scope.concat([m]);
  const info=x=>({id:x.id,name:x.name,color:x.color,kind:x.kind,hasData:ML.hasData(x.id,f.env),offline:!!x.offlineOnly});
  return{model:m,options:list.map(info),hasData:ML.hasData(m.id,f.env),offlineOnly:!!m.offlineOnly,withData:withData.map(info)};
};
ML.modelInfo=m=>({id:m.id,name:m.name,kind:m.kind,color:m.color,primary:m.primary,framework:m.framework,task:m.task,team:m.team,measured:!!m.measured,target:m.target||null,classes:m.classes||null,classNames:ML.classNames(m),fpr:m.fpr==null?null:m.fpr,pi:m.pi==null?null:m.pi,labelDelayH:m.labelDelayH});
/* last N day indices ending today */
ML.lastDays=(n)=>({N:n,jBase:DB.DAYS-n});
ML.labels=(jBase,N)=>U.range(N,k=>DB.dayLabel(jBase+k));
ML.sev=psi=>DB.psiSeverity(psi,M.settings.psiWarn,M.settings.psiCrit);
ML.tail=(a,n)=>Array.from(a).slice(-n);
const nn=v=>v==null||v!==v?null:v;ML.nn=nn;
/* events that explain a change in a model: deployments / rollbacks and drift, quality and degradation alerts */
ML.events=function(modelId,env,j0,j1){
  const out=[],tl=(DB.timeline[env]||{})[modelId]||[],t0=DB.dayEnd(j0)-864e5,t1=DB.dayEnd(j1);
  tl.forEach((s,i)=>{if(s.from==null||s.from<t0||s.from>t1||i===0)return;const prev=tl[i-1].version;
    const a=DB.versions.find(v=>v.model===modelId&&v.version===prev),b=DB.versions.find(v=>v.model===modelId&&v.version===s.version);
    const rb=a&&b&&a.createdAt>b.createdAt;out.push({j:DB.dIdx(s.from),ts:s.from,kind:rb?'rollback':'deploy',label:(rb?'Rollback to ':'Deploy ')+s.version,version:s.version})});
  DB.alerts.filter(a=>a.model===modelId&&a.env===env&&a.ts>=t0&&a.ts<=t1&&/data-drift|model-degradation|data-quality/.test(a.type)).forEach(a=>out.push({j:DB.dIdx(a.ts),ts:a.ts,kind:a.type==='data-drift'?'drift':a.type==='data-quality'?'quality':'degradation',label:a.title,id:a.id,sev:a.sev}));
  return out.sort((x,y)=>x.ts-y.ts);
};
/* ---- metric registry (UI side formatting). t: pct | pct2 | f3 | pc (percent number) | num ---- */
ML.METRICS={
  binary:[{k:'accuracy',l:'Accuracy',t:'pct',up:1,tip:'Share of all predictions that were correct. Misleading when one class is rare.'},{k:'precision',l:'Precision',t:'pct',up:1,tip:'Of the cases flagged positive, the share that really were positive: TP / (TP + FP).'},{k:'recall',l:'Recall',t:'pct',up:1,tip:'Of all real positives, the share the model caught: TP / (TP + FN).'},{k:'f1',l:'F1 score',t:'pct',up:1,tip:'Harmonic mean of precision and recall at the operating threshold.'},{k:'auc',l:'ROC-AUC',t:'f3',up:1,tip:'Probability that a random positive scores above a random negative. Independent of the threshold.'},{k:'prauc',l:'PR-AUC',t:'f3',up:1,tip:'Area under the precision-recall curve. More informative than ROC-AUC when positives are rare.'},{k:'fpr',l:'False positive rate',t:'pct2',up:0,tip:'Share of real negatives that were flagged positive: FP / (FP + TN).'},{k:'fnr',l:'False negative rate',t:'pct2',up:0,tip:'Share of real positives that were missed: FN / (FN + TP).'}],
  multiclass:[{k:'accuracy',l:'Accuracy',t:'pct',up:1,tip:'Share of images assigned to the correct class.'},{k:'macroPrecision',l:'Macro precision',t:'pct',up:1,tip:'Unweighted mean of per-class precision. Rare classes count as much as common ones.'},{k:'macroRecall',l:'Macro recall',t:'pct',up:1,tip:'Unweighted mean of per-class recall.'},{k:'macroF1',l:'Macro F1',t:'pct',up:1,tip:'Unweighted mean of per-class F1. The primary metric for this model.'}],
  regression:[{k:'mae',l:'MAE',t:'num',up:0,tip:'Mean absolute error, in the units of the target.'},{k:'mse',l:'MSE',t:'num',up:0,tip:'Mean squared error (units squared). Penalises large misses.'},{k:'rmse',l:'RMSE',t:'num',up:0,tip:'Root mean squared error, in the units of the target.'},{k:'r2',l:'R²',t:'f3',up:1,tip:'Share of target variance explained by the forecasts.'}],
  llm:[{k:'quality',l:'Judge quality',t:'f3',up:1,tip:'Mean score from the nightly judge model, 0 to 1.'},{k:'hallucination',l:'Hallucination rate',t:'pc',up:0,tip:'Share of responses the judge flagged as containing unsupported claims.'},{k:'refusal',l:'Refusal rate',t:'pc',up:0,tip:'Share of requests the assistant declined to answer.'},{k:'thumbsUp',l:'Thumbs-up rate',t:'pc',up:1,tip:'Share of rated responses that agents marked helpful.'}]
};
ML.nf=v=>v==null||v!==v?'—':v===0?'0':(Math.abs(v)>=100?v.toFixed(0):Math.abs(v)>=10?v.toFixed(1):Math.abs(v)>=1?v.toFixed(2):v.toFixed(3));
ML.fmt=(d,v)=>{if(v==null||v!==v)return '—';return d.t==='pct'?U.pct(v,1):d.t==='pct2'?U.pct(v,2):d.t==='f3'?U.f(v,3):d.t==='pc'?U.pc(v,1):ML.nf(v)};
ML.delta=(d,cur,prev,prevText)=>{const o={cur,prev,good:d.up?'up':'down',prevText:prevText!=null?prevText:ML.fmt(d,prev)};
  if(d.t==='pct'||d.t==='pct2'){o.mode='pp';o.dp=d.t==='pct2'?2:1}else if(d.t==='f3'){o.mode='abs';o.dp=3;o.eps=5e-4}else if(d.t==='pc'){o.mode='abs';o.dp=1;o.suffix=' pp';o.eps=.05}else{o.mode='pct';o.dp=1}
  return M.UI.delta(o)};
/* ---- UI helpers ---- */
ML.modelSelect=(d,id)=>M.UI.select({id:id||'ml-model',label:'Model',attr:'mlmodel',value:d.model.id,options:d.selector.map(o=>({v:o.id,label:o.name+(o.offline?' · offline only':o.hasData?'':' · no data in this environment')}))});
ML.bindModel=(root,slug)=>M.UI.on(root,'change','[data-mlmodel]',(e,t)=>M.nav(slug,t.value));
/* explicit empty state for a model without telemetry in the environment, with a way to switch model */
ML.noData=function(d,slug){
  const UI=M.UI,env=DB.ENV_NAMES[d.env];
  const alt=d.withData.filter(x=>x.id!==d.model.id);
  return UI.panel({cls:'c12',body:UI.empty({icon:'inbox',title:d.model.name+' has no telemetry in '+env,text:'This model is not deployed in '+env+' (or has not served traffic yet), so there are no live predictions to analyse here. Pick another model, or switch environment with the selector in the top bar.',
    action:'<div class="row wrap gap8" style="justify-content:center;margin-top:10px">'+(alt.length?alt.map(x=>'<a class="btn" href="#'+slug+'--'+x.id+'"><span class="sw-dot" style="display:inline-block;width:8px;height:8px;border-radius:2px;background:'+x.color+'"></span>'+U.esc(x.name)+'</a>').join(''):'<span class="muted">No model has telemetry in this environment.</span>')+'</div>'})});
};
/* click anywhere on a category-axis chart -> index of the nearest category */
ML.indexClick=(inst,fn)=>{if(!inst||!inst.getZr)return;inst.getZr().on('click',e=>{const pt=[e.offsetX,e.offsetY];if(!inst.containPixel('grid',pt))return;const v=inst.convertFromPixel({seriesIndex:0},pt);if(v&&v[0]!=null&&v[0]===v[0])fn(Math.round(v[0]))})};
/* add vertical marker lines / shaded areas to the first series of a Charts.line option */
ML.vlines=(opt,lines)=>{const s=opt.series[0];if(!s.markLine)s.markLine={silent:true,symbol:'none',animation:false,data:[]};
  lines.forEach(l=>s.markLine.data.push({xAxis:l.x,name:l.label||'',lineStyle:{color:l.color||'#534145',type:l.dash===false?'solid':'dashed',width:l.width||1.2},label:{show:!!l.label,formatter:l.label||'',position:l.pos||'insideEndTop',color:l.textColor||'#534145',fontSize:10.5,rotate:l.rotate,backgroundColor:l.bg||'rgba(253,251,247,.85)',padding:[1,3]}}));return opt};
ML.escape=U.esc;
/* round an axis range to tidy ticks: returns [min,max,splitNumber] */
ML.nice=(lo,hi,n)=>{n=n||4;const r=(hi-lo)||Math.abs(hi)*.1||1,raw=r/n,p=Math.pow(10,Math.floor(Math.log10(raw))),f=raw/p,step=(f<=1?1:f<=2?2:f<=5?5:10)*p,a=Math.floor(lo/step+1e-9)*step,b=Math.ceil(hi/step-1e-9)*step;return[+a.toFixed(10),+b.toFixed(10),Math.max(1,Math.round((b-a)/step))]};
})();
/*ML-COMMON-END*/
const ML=M.ML,DAYS=DB.DAYS,N=90,jBase=DAYS-N;
const median=a=>{const s=U.sorted(a);return s.length?U.quantile(s,.5):0};
const PRIMARY={binary:'auc',multiclass:'macroF1',regression:'r2',llm:'quality'};
const UP={auc:1,macroF1:1,r2:1,quality:1};

Q.qualityOverview=function(f,modelId){
  const pk=ML.pick(f,modelId),m=pk.model,env=f.env;
  const out={selector:pk.options,withData:pk.withData,hasData:false,offlineOnly:pk.offlineOnly,env,range:f.range,model:ML.modelInfo(m),features:[]};
  const fs=DB.features[m.id]||[];
  if(m.offlineOnly||!pk.hasData||!fs.length)return out;
  const q=DB.quality(m.id,env),w=Q.window(f.range);
  out.hasData=true;out.N=N;out.jBase=jBase;out.x=ML.labels(jBase,N);out.first=q.first;out.sla=q.freshSla;
  out.win={k0:Math.max(0,w.d0-jBase),k1:w.d1-jBase,pk0:w.pd0-jBase,pk1:w.pd1-jBase,days:w.d1-w.d0+1,label:w.label};
  const sl=a=>U.range(N,i=>ML.nn(a[jBase+i]));
  out.features=q.features.map((x,i)=>({id:x.id,type:x.type,importance:fs[i].importance,missing:sl(x.missing),oor:sl(x.oor)}));
  out.dup=sl(q.dup);out.fresh=sl(q.fresh);out.score=sl(q.score);out.avgMiss=sl(q.avgMiss);out.avgOor=sl(q.avgOor);
  /* breaking schema changes add a flat penalty on their day (see seed_ml); everything else is derived from the stored series */
  const sc=new Array(N).fill(0);q.schema.forEach(s=>{if(s.kind==='breaking'){const k=DB.dIdx(s.ts)-jBase;if(k>=0&&k<N)sc[k]+=1}});
  const pen={missing:[],oor:[],dup:[],fresh:[],schema:[],other:[]};
  for(let i=0;i<N;i++){
    const j=jBase+i;if(q.score[j]!==q.score[j]){Object.keys(pen).forEach(k=>pen[k].push(null));continue}
    const a=2.4*q.avgMiss[j],b=2*q.avgOor[j],c=6*Math.max(0,q.dup[j]-.3),d=Math.min(14,Math.max(0,(q.fresh[j]-q.freshSla)/q.freshSla*7)),e=sc[i]*6;
    pen.missing.push(a);pen.oor.push(b);pen.dup.push(c);pen.fresh.push(d);pen.schema.push(e);pen.other.push(Math.max(0,100-q.score[j]-a-b-c-d-e));
  }
  out.penalty=pen;
  out.nulls=U.range(N,i=>q.score[jBase+i]===q.score[jBase+i]?DB.nullDist(m.id,env,jBase+i):null);
  out.schema=q.schema.map(s=>({ts:s.ts,kind:s.kind,text:s.text,j:DB.dIdx(s.ts),k:DB.dIdx(s.ts)-jBase}));
  /* period aggregates for the KPI strip: current range and the previous range of equal length */
  const avg=(a,k0,k1)=>{const v=a.slice(Math.max(0,k0),k1+1).filter(z=>z!=null);return v.length?U.mean(v):null};
  const agg=(k0,k1)=>({score:avg(out.score,k0,k1),missing:avg(out.avgMiss,k0,k1),oor:avg(out.avgOor,k0,k1),dup:avg(out.dup,k0,k1),fresh:avg(out.fresh,k0,k1),
    freshOk:(()=>{const v=out.fresh.slice(Math.max(0,k0),k1+1).filter(z=>z!=null);return v.length?v.filter(z=>z<=q.freshSla).length/v.length:null})(),
    schema:out.schema.filter(s=>s.k>=k0&&s.k<=k1).length,breaking:out.schema.filter(s=>s.k>=k0&&s.k<=k1&&s.kind==='breaking').length});
  out.cur=agg(out.win.k0,out.win.k1);out.prev=agg(out.win.pk0,out.win.pk1);
  /* incidents detected from the data: spikes in missing / out-of-range, SLA breaches; each is linked to schema changes, alerts and model impact */
  const P=DB.perf(m.id,env).days,key=PRIMARY[m.kind],inc=[];
  const impact=(j0,j1)=>{const base=P.slice(Math.max(0,j0-15),j0-1).filter(d=>d&&d[key]!=null).map(d=>d[key]),dur=P.slice(j0,j1+3).filter(d=>d&&d[key]!=null);if(base.length<3||!dur.length)return null;
    const b=U.mean(base);let worst=dur[0];dur.forEach(d=>{if(UP[key]?d[key]<worst[key]:d[key]>worst[key])worst=d});return{key,label:DB.primaryLabel[key]||key,base:b,worst:worst[key],day:worst.j,pct:(UP[key]?worst[key]/b-1:b/worst[key]-1)*100}};
  const link=(j0,j1)=>({schema:q.schema.filter(s=>{const j=DB.dIdx(s.ts);return j>=j0-2&&j<=j1+1}).map(s=>({text:s.text,kind:s.kind,j:DB.dIdx(s.ts)})),
    alerts:DB.alerts.filter(a=>a.model===m.id&&a.env===env&&DB.dIdx(a.ts)>=j0-2&&DB.dIdx(a.ts)<=j1+3&&/data-quality|model-degradation|pipeline-failure/.test(a.type)).map(a=>({id:a.id,title:a.title,type:a.type,sev:a.sev,status:a.status})),impact:impact(j0,j1)});
  const runs=(arr,thr)=>{const o=[];let a=null;arr.forEach((v,i)=>{const on=v!=null&&thr(v);if(on&&a==null)a=i;if((!on||i===arr.length-1)&&a!=null){o.push([a,on?i:i-1]);a=null}});return o};
  out.features.forEach(ft=>['missing','oor'].forEach(kind=>{
    const med=median(ft[kind].filter(v=>v!=null));if(kind==='oor'&&ft.type!=='num')return;
    runs(ft[kind],v=>v>Math.max(3*med,med+1.5)).forEach(([a,b])=>{const pk2=Math.max.apply(null,ft[kind].slice(a,b+1));inc.push(Object.assign({kind,feature:ft.id,k0:a,k1:b,peak:pk2,base:med},link(jBase+a,jBase+b)))});
  }));
  runs(out.fresh,v=>v>q.freshSla).forEach(([a,b])=>inc.push(Object.assign({kind:'freshness',feature:null,k0:a,k1:b,peak:Math.max.apply(null,out.fresh.slice(a,b+1)),base:q.freshSla},link(jBase+a,jBase+b))));
  inc.sort((x,y)=>y.k0-x.k0);out.incidents=inc;
  return out;
};
})();
