/* Meridian: queries for the Prediction Analytics page.  M.Api.predictionsOverview(f, modelId)
   Volume and latency come from the endpoint traffic series; class mix, confidence and failure shares from DB.perf / DB.predMix / DB.confHist
   (analytic formulas that use the same score model as the generator); samples, probabilities and feature contributions from DB.predictions
   (a sample of scored requests from the last 36 hours). */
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
const ML=M.ML,DAYS=DB.DAYS,N=90,jBase=DAYS-N,phi=U.phi,LOW_CONF=.58,REVIEW_RATE=.85;
const r4=v=>+v.toFixed(4);
const kde=(vals,lo,hi,K)=>{const n=vals.length,sd=U.std(vals)||(hi-lo)/20,h=Math.max(1.06*sd*Math.pow(n,-.2),(hi-lo)/60),out=[];
  for(let i=0;i<K;i++){const y=lo+(hi-lo)*i/(K-1);let s=0;for(let j=0;j<n;j++)s+=Math.exp(-.5*((y-vals[j])/h)**2);out.push([+y.toFixed(4),r4(s/n)])}return out};
const wq=(pts,qs)=>{pts=pts.slice().sort((a,b)=>a[0]-b[0]);const tot=U.sum(pts.map(p=>p[1]));return qs.map(q=>{let c=0;for(let i=0;i<pts.length;i++){c+=pts[i][1];if(c>=q*tot)return pts[i][0]}return pts[pts.length-1][0]})};
const arr=a=>Array.from(a,ML.nn);

Q.predictionsOverview=function(f,modelId){
  const pk=ML.pick(f,modelId),m=pk.model,env=f.env,kind=m.kind;
  const out={selector:pk.options,withData:pk.withData,hasData:false,offlineOnly:pk.offlineOnly,env,range:f.range,model:ML.modelInfo(m)};
  if(m.offlineOnly||!pk.hasData)return out;
  const P=DB.perf(m.id,env),days=P.days,ep=DB.modelEndpoint(m.id,env),w=Q.window(f.range),tr=Q.traffic(f,{endpoints:ep?[ep.id]:[]}),ser=DB.series[ep.id];
  out.hasData=true;out.N=N;out.jBase=jBase;out.x=ML.labels(jBase,N);out.lowConf=LOW_CONF;out.reviewRate=REVIEW_RATE;
  out.win={k0:Math.max(0,w.d0-jBase),k1:w.d1-jBase,days:w.d1-w.d0+1,label:w.label,d0:w.d0,d1:w.d1,pd0:w.pd0,pd1:w.pd1,bucket:w.bucket};
  out.endpoint={id:ep.id,path:ep.path,slo:ep.slo};
  out.versions=U.uniq(days.filter(Boolean).map(d=>d.version));
  /* volume (bucketed by the global range) with the previous period */
  out.volume={labels:tr.labels,req:Array.from(tr.req),prevReq:Array.from(tr.prev.req),total:tr.totals.req,prevTotal:tr.prevTotals.req,rps:tr.totals.rps,peak:Math.max.apply(null,Array.from(tr.req))/(w.bucket*3600),
    p50:arr(tr.p50),p95:arr(tr.p95),p50Total:tr.totals.p50,p95Total:tr.totals.p95,prevP95:tr.prevTotals.p95,toRate:arr(tr.toRate),errRate:arr(tr.errRate),toTotal:tr.totals.toRate,errTotal:tr.totals.errRate,
    cost:Array.from(tr.cost),costPerReq:U.range(tr.nb,b=>tr.req[b]?tr.cost[b]/tr.req[b]:null),costPerReqTotal:tr.totals.costPerReq,prevCostPerReq:tr.prevTotals.costPerReq,tokensIn:tr.totals.tokensIn,tokensOut:tr.totals.tokensOut,
    tokOutPerReq:tr.totals.req?tr.totals.tokensOut/tr.totals.req:null,tokOutPerReqPrev:tr.prevTotals.req?tr.prevTotals.tokensOut/tr.prevTotals.req:null,tokInPerReq:tr.totals.req?tr.totals.tokensIn/tr.totals.req:null,slo:ep.slo};
  /* requests per day by serving version (hour by hour, so the day of a deployment is split correctly) */
  const vb={};out.versions.forEach(v=>vb[v]=new Array(N).fill(0));
  for(let i=0;i<N;i++)for(let h=(jBase+i)*24;h<(jBase+i)*24+24;h++){const v=DB.servingVersion(m.id,env,DB.tsH(h));if(v&&vb[v])vb[v][i]+=ser.req[h]}
  out.verBreak=vb;out.dayReq=U.range(N,i=>{let s=0;for(let h=(jBase+i)*24;h<(jBase+i)*24+24;h++)s+=ser.req[h];return s});
  const agg=(a,b)=>DB.aggregate(m.id,days.slice(Math.max(0,a),b+1).filter(Boolean));
  const cur=agg(w.d0,w.d1),prev=agg(w.pd0,w.pd1);out.cur=cur;out.prev=prev;
  /* ----- classification ----- */
  if(kind==='binary'||kind==='multiclass'){
    const mix=DB.predMix(m.id,env),keys=kind==='binary'?['negative','positive']:m.classes.slice();
    out.classes=keys.map(k=>({key:k,name:ML.className(m,k)}));out.mix={};keys.forEach(k=>out.mix[k]=U.range(N,i=>{const d=mix[jBase+i];return d?d.shares[k]:null}));
    out.nDay=U.range(N,i=>days[jBase+i]?days[jBase+i].n:0);
    const low=d=>{if(kind==='binary'){const t=U.phiInv(1-m.fpr),u=Math.log(LOW_CONF/(1-LOW_CONF))/1.6;return (1-m.pi)*(phi(t+u)-phi(t-u))+m.pi*(phi(t+u-d.d)-phi(t-u-d.d))}return d.accuracy*.00243+(1-d.accuracy)*.6222};
    out.lowShare=U.range(N,i=>{const d=days[jBase+i];return d?low(d):null});
    const lw=(a,b)=>{const L=days.slice(Math.max(0,a),b+1).filter(Boolean);return L.length?U.sum(L.map(d=>low(d)*d.n))/U.sum(L.map(d=>d.n)):null};out.lowCur=lw(w.d0,w.d1);out.lowPrev=lw(w.pd0,w.pd1);
    const ch=DB.confHist(m.id,env,w.d0,w.d1),chp=DB.confHist(m.id,env,w.pd0,w.pd1),mc=c=>c?U.sum(c.bins.map((v,i)=>v*(c.min+(c.max-c.min)*(i+.5)/c.bins.length)))/U.sum(c.bins):null;
    out.conf=ch?{bins:ch.bins,min:ch.min,max:ch.max,n:ch.n,mean:mc(ch)}:null;out.confPrevMean=mc(chp);
    /* output distribution per day: binary = positive-class probability p50/p90/p99; multiclass = top-class confidence p10/p50/p90 */
    out.bandNames=kind==='binary'?['p50','p90','p99']:['p10','p50','p90'];
    out.bands=U.range(N,i=>{const d=days[jBase+i];if(!d)return null;
      if(kind==='binary'){const t=U.phiInv(1-m.fpr),F=s=>(1-m.pi)*phi(s)+m.pi*phi(s-d.d),inv=q=>{let lo=-9,hi=d.d+9;for(let k=0;k<44;k++){const mid=(lo+hi)/2;if(F(mid)<q)lo=mid;else hi=mid}return (lo+hi)/2};return[.5,.9,.99].map(q=>1/(1+Math.exp(-1.6*(inv(q)-t))))}
      const K=160,pts=[];for(let a=0;a<K;a++){const r=(a+.5)/K;pts.push([.55+.45*Math.pow(r,.45),d.accuracy/K]);pts.push([.3+.45*r,(1-d.accuracy)/K])}return wq(pts,[.1,.5,.9])});
    /* funnel counts from the same confusion counts as Model Performance */
    if(kind==='binary'&&cur){const flagged=cur.tp+cur.fp;out.funnel={scored:cur.n,flagged,reviewed:Math.round(flagged*REVIEW_RATE),confirmed:Math.round(cur.tp*REVIEW_RATE),tp:cur.tp,fp:cur.fp,fn:cur.fn,tn:cur.tn,precision:cur.precision,recall:cur.recall}}
  }
  /* ----- regression ----- */
  if(kind==='regression'){
    out.scatter=DB.scatter(m.id,env,DAYS-1,240);const rh=DB.residualHist(m.id,env,w.d0,w.d1);out.resid=rh?{centers:rh.centers,counts:rh.counts,sigma:rh.sigma,bias:rh.bias,n:rh.n}:null;
    out.target=m.target;
    out.bands=U.range(N,i=>{const d=days[jBase+i];if(!d)return null;const s=Math.sqrt(m.target.sd**2+d.sigma**2),mu=m.target.mean+d.bias;return[-1.2816,0,1.2816].map(z=>mu+z*s)});out.bandNames=['p10','p50','p90'];
    out.sigmaDay=U.range(N,i=>days[jBase+i]?days[jBase+i].sigma:null);out.biasDay=U.range(N,i=>days[jBase+i]?days[jBase+i].bias:null);
  }
  /* ----- LLM ----- */
  if(kind==='llm'){
    const dsum=(a,j)=>{let s=0;for(let h=j*24;h<j*24+24;h++)s+=a[h];return s};
    out.tokIn=U.range(N,i=>{const r=dsum(ser.req,jBase+i);return r?dsum(ser.tin,jBase+i)/r:null});out.tokOut=U.range(N,i=>{const r=dsum(ser.req,jBase+i);return r?dsum(ser.tout,jBase+i)/r:null});
    out.fail={timeout:U.range(N,i=>{const r=dsum(ser.req,jBase+i);return r?dsum(ser.to,jBase+i)/r*100:null}),error:U.range(N,i=>{const r=dsum(ser.req,jBase+i);return r?dsum(ser.err,jBase+i)/r*100:null}),
      refusal:U.range(N,i=>days[jBase+i]?days[jBase+i].refusal:null),lowQ:U.range(N,i=>days[jBase+i]?phi((.55-days[jBase+i].quality)/.12)*100:null)};
    const mean=(a,x,y)=>{const v=a.slice(Math.max(0,x),y+1).filter(z=>z!=null);return v.length?U.mean(v):null};
    out.failCur={timeout:mean(out.fail.timeout,out.win.k0,out.win.k1),error:mean(out.fail.error,out.win.k0,out.win.k1),refusal:cur?cur.refusal:null,lowQ:mean(out.fail.lowQ,out.win.k0,out.win.k1)};
    out.failPrev={lowQ:mean(out.fail.lowQ,out.win.k0-out.win.days,out.win.k0-1)};
    out.quality={cur:cur?cur.quality:null,prev:prev?prev.quality:null};
  }
  /* ----- samples ----- */
  const rows=DB.predictions(m.id,env);out.sampleN=rows.length;
  out.rows=rows.map(r=>({id:r.id,ts:r.ts,version:r.version,latencyMs:r.latencyMs,features:r.features,flags:r.flags,anomaly:r.anomaly,contrib:r.contrib,
    predicted:kind==='binary'?ML.className(m,r.predicted):r.predicted,predictedKey:r.predicted,confidence:r.confidence==null?null:r.confidence,
    probs:r.probs?Object.keys(r.probs).map(k=>({name:kind==='binary'?ML.className(m,k):k,p:r.probs[k]})):null,
    actual:kind==='binary'&&r.actual?ML.className(m,r.actual):(r.actual==null?null:r.actual),correct:r.correct==null?null:r.correct,residual:r.residual==null?null:r.residual,interval:r.interval||null,
    tokensIn:r.tokensIn==null?null:r.tokensIn,tokensOut:r.tokensOut==null?null:r.tokensOut,quality:r.quality==null?null:r.quality,outcome:r.outcome||null,thumbs:r.thumbs||null}));
  if(kind==='binary'||kind==='multiclass'){
    const lo=kind==='binary'?.5:.2;out.confByClass=out.classes.map(c=>{const g=rows.filter(r=>r.predicted===c.key).map(r=>r.confidence);const s=U.sorted(g);return{name:c.name,n:g.length,dens:g.length>=8?kde(g,lo,1,34):null,med:s.length?U.quantile(s,.5):null,q:s.length>=8?[U.quantile(s,.25),U.quantile(s,.75)]:null}});
  }
  if(kind==='regression'){const lab=rows.filter(r=>r.actual!=null&&r.interval);out.coverage=lab.length?lab.filter(r=>r.actual>=r.interval[0]&&r.actual<=r.interval[1]).length/lab.length:null;out.coverageN=lab.length}
  out.anomalyRate=rows.length?rows.filter(r=>r.anomaly).length/rows.length:null;
  out.lowRate=rows.filter(r=>r.confidence!=null).length?rows.filter(r=>r.confidence!=null&&r.confidence<LOW_CONF).length/rows.filter(r=>r.confidence!=null).length:null;
  return out;
};
})();
