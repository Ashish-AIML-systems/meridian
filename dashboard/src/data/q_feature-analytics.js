/* Meridian: queries for the Feature Analytics page.  M.Api.featuresOverview(f, modelId)
   One row per feature (reference stats, current shift, missing %, importance, PSI), the correlation matrix, partial-dependence curves
   (illustrative), reference-vs-current distributions and distributions grouped by predicted class (from the prediction sample). */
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
const ML=M.ML,DAYS=DB.DAYS;
const r4=v=>+v.toFixed(4);
const kde=(vals,lo,hi,K)=>{const n=vals.length,mu=U.mean(vals),sd=U.std(vals)||(hi-lo)/20,h=Math.max(1.06*sd*Math.pow(n,-.2),(hi-lo)/80),out=[];
  for(let i=0;i<K;i++){const y=lo+(hi-lo)*i/(K-1);let s=0;for(let j=0;j<n;j++)s+=Math.exp(-.5*((y-vals[j])/h)**2);out.push([+y.toFixed(3),r4(s/n)])}return out};

Q.featuresOverview=function(f,modelId){
  const pk=ML.pick(f,modelId),m=pk.model,env=f.env;
  const out={selector:pk.options,withData:pk.withData,hasData:false,offlineOnly:pk.offlineOnly,env,range:f.range,model:ML.modelInfo(m),features:[]};
  const fs=DB.features[m.id]||[];
  if(m.offlineOnly||!pk.hasData||!fs.length)return out;
  const dr=DB.drift(m.id,env),q=DB.quality(m.id,env),w=Q.window(f.range),jL=DAYS-1,rng=(a,j0,j1)=>{const v=Array.from(a.slice(j0,j1+1)).filter(z=>z===z);return v.length?U.mean(v):null};
  out.hasData=true;out.win={label:w.label,days:w.d1-w.d0+1};out.nCur=Math.round(DB.dailyReq(m.id,env)[jL]);out.nRef=100000;
  out.features=fs.map((ft,i)=>{
    const dx=dr.features[i],qx=q.features[i],st=DB.driftAt(ft,jL),dist=DB.featureDist(m.id,ft.id,jL,env),pdp=DB.pdp(m.id,ft.id);
    const o={id:ft.id,type:ft.type,importance:ft.importance,unit:ft.unit||'',sign:ft.sign,psi:ML.nn(dx.psi[jL]),js:ML.nn(dx.js[jL]),kl:ML.nn(dx.kl[jL]),p:ML.nn(ft.type==='num'?dx.ksP[jL]:dx.chiP[jL]),
      psiTrail:Array.from(dx.psi.slice(jL-29,jL+1),ML.nn),missing:rng(qx.missing,w.d0,w.d1),missingToday:ML.nn(qx.missing[jL]),oor:ft.type==='num'?rng(qx.oor,w.d0,w.d1):null,
      dist:{type:dist.type,labels:dist.labels,ref:dist.ref.map(r4),cur:dist.cur.map(r4)},pdp};
    if(ft.type==='num'){o.refMean=ft.mean;o.refSd=ft.sd;o.mu=st.mu;o.sdr=st.sdr;o.curMean=ft.mean+ft.sd*st.mu;o.curSd=ft.sd*st.sdr}
    else{o.cats=ft.cats;o.refProbs=ft.probs;o.curProbs=dist.cur;o.maxShift=Math.max.apply(null,dist.cur.map((v,k)=>Math.abs(v-ft.probs[k])))}
    return o;
  });
  const c=DB.corr(m.id);out.corr={ids:c.ids,matrix:c.matrix};
  /* distribution of each feature grouped by the model's predicted class, from the prediction sample */
  const rows=DB.predictions(m.id,env);out.sample=rows.length;
  if(rows.length){
    let key,names,label;
    if(m.kind==='binary'){key=r=>r.predicted;names=['negative','positive'];label='Predicted class';out.groupNames=names.map(k=>ML.className(m,k))}
    else if(m.kind==='multiclass'){key=r=>r.predicted;names=m.classes.slice();label='Predicted class';out.groupNames=names}
    else if(m.kind==='regression'){const s=rows.map(r=>r.predicted).sort((a,b)=>a-b),t1=s[Math.floor(s.length/3)],t2=s[Math.floor(2*s.length/3)];key=r=>r.predicted<=t1?'low':r.predicted<=t2?'mid':'high';names=['low','mid','high'];label='Forecast tercile';out.groupNames=['Low forecast','Mid forecast','High forecast']}
    else{key=r=>r.outcome;names=['ok','low-quality','refusal','timeout'];label='Response outcome';out.groupNames=names.slice()}
    const grp=names.map(n=>rows.filter(r=>key(r)===n));
    out.groupLabel=label;out.groupN=grp.map(g=>g.length);
    out.byClass={};
    out.features.forEach(ft=>{
      if(ft.type==='num'){const lo=ft.refMean-3.5*ft.refSd,hi=ft.refMean+3.5*ft.refSd+Math.abs(ft.mu||0)*ft.refSd;
        out.byClass[ft.id]={type:'num',dens:grp.map(g=>g.length>=8?kde(g.map(r=>r.features[ft.id]),lo,hi,36):null),med:grp.map(g=>{const v=U.sorted(g.map(r=>r.features[ft.id]));return v.length?U.quantile(v,.5):null}),q:grp.map(g=>{const v=U.sorted(g.map(r=>r.features[ft.id]));return v.length>=8?[U.quantile(v,.25),U.quantile(v,.75)]:null})}}
      else out.byClass[ft.id]={type:'cat',cats:ft.cats,shares:ft.cats.map(c=>grp.map(g=>g.length?g.filter(r=>r.features[ft.id]===c).length/g.length:0))};
    });
  }
  return out;
};
})();
