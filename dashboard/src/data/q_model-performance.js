/* Meridian: queries for the Model Performance page.  M.Api.performanceModel(f, modelId)
   Returns the last 90 daily records of live metrics (arrays aligned with x), per-version live and offline results,
   period / previous-period / 14-day-baseline aggregates, curves, error distributions and degradation series.
   The page slices by the global range and by the version selector, so changing those does not need a refetch. */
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
const ML=M.ML,DAYS=DB.DAYS,N=90,jBase=DAYS-N,phi=U.phi;
const PRIMARY={binary:'auc',multiclass:'macroF1',regression:'r2',llm:'quality'};
const DEGR_KEYS={binary:['auc','recall','precision','f1'],multiclass:['macroF1','accuracy','macroRecall','macroPrecision'],regression:['r2','mae','rmse'],llm:['quality','hallucination','thumbsUp','refusal']};

/* error distribution by confidence of the prediction (classification). Bin masses come from the same score model as
   DB.perf / DB.confHist, then are scaled so correct and wrong totals equal the confusion counts of the period. */
function errConf(m,a){
  const K=20,cor=Array(K).fill(0),wr=Array(K).fill(0),labels=[];let nCor,nWr;
  if(m.kind==='binary'){
    const t=U.phiInv(1-m.fpr),pi=m.pi,u=c=>Math.log(c/(1-c))/1.6;nCor=a.tp+a.tn;nWr=a.fp+a.fn;
    for(let b=0;b<K;b++){
      const u0=b===0?0:u(.5+.5*b/K),u1=u(Math.min(.5+.5*(b+1)/K,.99999));labels.push((50+2.5*b)+'%');
      [[0,1-pi],[a.d,pi]].forEach(([mu,w],y)=>{
        const mp=phi(t+u1-mu)-phi(t+u0-mu),mn=phi(t-u0-mu)-phi(t-u1-mu);
        if(y===1){cor[b]+=w*mp;wr[b]+=w*mn}else{cor[b]+=w*mn;wr[b]+=w*mp}
      });
    }
  }else{
    const Fc=c=>Math.pow(U.clamp((c-.55)/.45,0,1),1/.45),Fw=c=>U.clamp((c-.3)/.45,0,1),acc=a.accuracy;nCor=Math.round(a.n*acc);nWr=a.n-nCor;
    for(let b=0;b<K;b++){const c0=b/K,c1=(b+1)/K;labels.push((b*5)+'%');cor[b]=acc*(Fc(c1)-Fc(c0));wr[b]=(1-acc)*(Fw(c1)-Fw(c0))}
  }
  const sc=(arr,tot)=>{const s=U.sum(arr)||1;return arr.map(v=>Math.round(v/s*tot))};
  return{labels,correct:sc(cor,nCor),wrong:sc(wr,nWr),from:m.kind==='binary'?.5:0};
}
/* judge-quality distribution for an LLM: truncated normal around the period mean (sd 0.12), 16 bins from 0.2 to 1.0 */
function llmDist(a){
  const mu=a.quality,sd=.12,K=16,bins=[],labels=[];
  for(let b=0;b<K;b++){const lo=.2+.05*b,hi=lo+.05,pl=b===0?0:phi((lo-mu)/sd),ph=b===K-1?1:phi((hi-mu)/sd);bins.push(Math.round(a.n*(ph-pl)));labels.push(lo.toFixed(2))}
  return{kind:'llm',labels,bins,lowShare:phi((.55-mu)/sd),threshold:.55};
}

Q.performanceModel=function(f,modelId){
  const pk=ML.pick(f,modelId),m=pk.model,env=f.env,kind=m.kind;
  const out={selector:pk.options,withData:pk.withData,hasData:pk.hasData,offlineOnly:pk.offlineOnly,env,range:f.range,model:ML.modelInfo(m),versions:[]};
  const vs=DB.modelVersions(m.id).slice().sort((a,b)=>a.createdAt-b.createdAt);
  if(m.offlineOnly){
    out.versions=vs.map(v=>({id:v.id,version:v.version,stage:v.stage,createdAt:v.createdAt,notes:v.notes||'',measured:!!v.measured,offline:DB.offline(v.id)}));
    out.runs=DB.runs.filter(r=>r.model===m.id).map(r=>({id:r.id,exp:r.exp,name:r.name,status:r.status,final:r.final,valAcc:r.valAcc==null?null:r.valAcc,testLoss:r.testLoss==null?null:r.testLoss,note:r.note||'',pairs:r.hp&&r.hp.pairs||null}));
    return out;
  }
  if(!pk.hasData)return out;
  const P=DB.perf(m.id,env),w=Q.window(f.range),defs=ML.METRICS[kind],prim=PRIMARY[kind];
  const served={};P.days.forEach(d=>{if(d)(served[d.version]=served[d.version]||[]).push(d)});
  const curve=a=>kind==='binary'&&a?{roc:DB.rocCurve(a.d).map(p=>[p[0],p[1]]),pr:DB.prCurve(a.d,m.pi).map(p=>[p[0],p[1]]),op:{fpr:a.fpr,tpr:a.recall,precision:a.precision},auc:a.auc,prauc:a.prauc}:null;
  out.versions=vs.map(v=>{const L=served[v.version]||[],off=DB.offline(v.id),live=L.length?DB.aggregate(m.id,L):null;
    return{id:v.id,version:v.version,stage:v.stage,createdAt:v.createdAt,notes:v.notes||'',served:L.length>0,days:L.length,j0:L.length?L[0].j:null,j1:L.length?L[L.length-1].j:null,live,liveCurve:curve(live),offline:off}});
  out.serving=DB.servingVersion(m.id,env,DB.NOW);
  const keys=defs.map(d=>d.k).concat(kind==='regression'?['bias','sigma']:[]);
  out.N=N;out.jBase=jBase;out.x=ML.labels(jBase,N);out.primary=prim;out.first=DB.firstDay(m.id,env);
  out.series={};keys.forEach(k=>out.series[k]=U.range(N,i=>{const d=P.days[jBase+i];return d?ML.nn(d[k]):null}));
  out.ver=U.range(N,i=>{const d=P.days[jBase+i];return d?d.version:null});
  out.nDay=U.range(N,i=>{const d=P.days[jBase+i];return d?d.n:0});
  out.conf=U.range(N,i=>{const d=P.days[jBase+i];if(!d)return null;return kind==='binary'?[[d.tn,d.fp],[d.fn,d.tp]]:kind==='multiclass'?d.matrix:null});
  out.win={d0:w.d0,d1:w.d1,pd0:w.pd0,pd1:w.pd1,label:w.label,k0:Math.max(0,w.d0-jBase),k1:w.d1-jBase,days:w.d1-w.d0+1};
  const rng=(a,b)=>P.days.slice(Math.max(0,a),b+1).filter(Boolean);
  out.cur=DB.aggregate(m.id,rng(w.d0,w.d1));out.prev=DB.aggregate(m.id,rng(w.pd0,w.pd1));
  out.baseline=DB.aggregate(m.id,rng(DAYS-17,DAYS-4));out.baselineRange=[DB.dayLabel(DAYS-17),DB.dayLabel(DAYS-4)];
  out.curve=curve(out.cur);
  out.confPeriod=out.cur?(kind==='binary'?[[out.cur.tn,out.cur.fp],[out.cur.fn,out.cur.tp]]:kind==='multiclass'?out.cur.matrix:null):null;
  /* degradation: direction-normalised % change versus the baseline, so negative always means worse */
  const dk=DEGR_KEYS[kind],rel={};
  dk.forEach(k=>{const def=defs.find(x=>x.k===k),b=out.baseline&&out.baseline[k];rel[k]=U.range(N,i=>{const v=out.series[k][i];return v==null||!b?null:(def.up?1:-1)*(v/b-1)*100})});
  out.degr={keys:dk,labels:dk.map(k=>defs.find(x=>x.k===k).l),rel};
  out.events=ML.events(m.id,env,jBase,DAYS-1);
  const dr=DB.drift(m.id,env);
  out.features=(DB.features[m.id]||[]).map(ft=>{const x=dr.features.find(z=>z.id===ft.id);return{id:ft.id,type:ft.type,importance:ft.importance,psi:x?ML.nn(x.psi[DAYS-1]):null}}).sort((a,b)=>b.importance-a.importance);
  if(out.cur){
    if(kind==='binary'||kind==='multiclass')out.err=Object.assign({kind:'conf'},errConf(m,out.cur));
    else if(kind==='regression'){const h=DB.residualHist(m.id,env,w.d0,w.d1);out.err=h?{kind:'resid',centers:h.centers,counts:h.counts,sigma:h.sigma,bias:h.bias,n:h.n,unit:m.target.unit}:null}
    else if(kind==='llm')out.err=llmDist(out.cur);
  }
  return out;
};
})();
