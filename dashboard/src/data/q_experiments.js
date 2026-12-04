/* Meridian: queries and shared helpers for the Experimentation pages (experiments, training-runs, model-comparison use M.XK).
   Pure functions over M.DB. Queries are exposed as M.Api.experimentsXxx. M.XK holds side-effect free helpers (formatting, diagnosis, insights). */
(function(){
const M=window.M,U=M.U,DB=M.DB,Q=M.Q,H=U.H;
const XK=M.XK={};
const HEX={slate:'#2D4354',olive:'#73766A',peach:'#FED7A5',peachDeep:'#E4A95F',terra:'#9E6752',mauve:'#534145',ink:'#20212B',slate300:'#7F9AAD',terra300:'#C99480',olive300:'#A3A692',mauve300:'#8A7A7E'};
XK.HEX=HEX;
/* run palette: mauve leads (experiments), terracotta is reserved for failures */
XK.RUN_COLORS=[HEX.mauve,HEX.slate,HEX.olive,HEX.peachDeep,HEX.slate300,HEX.mauve300,HEX.olive300,HEX.terra300];
XK.runColor=(expId,runId)=>{const x=DB.experiment(expId);const i=x?Math.max(0,x.runIds.indexOf(runId)):0;return XK.RUN_COLORS[i%XK.RUN_COLORS.length]};
XK.STATUS_KIND={completed:'ok',running:'info',failed:'crit',stopped:'neutral',queued:'warn',mixed:'warn',success:'ok'};
XK.STATUS_LABEL={completed:'Completed',running:'Running',failed:'Failed',stopped:'Stopped',queued:'Queued',mixed:'Mixed',success:'Succeeded'};
XK.STATUS_COLOR={completed:HEX.olive,success:HEX.olive,running:HEX.slate,failed:HEX.terra,stopped:HEX.mauve300,queued:HEX.peachDeep,mixed:HEX.peachDeep};
XK.isGpu=d=>!!d&&!/^CPU/.test(d);
XK.fmtMetric=(key,v)=>v==null||v!==v?'—':key==='pairAcc'?U.pct(v,1):Number(v).toFixed(3);
XK.metricLabel=key=>(DB.metricDefs[key]||{}).label||key;
XK.chance=(key,v)=>(key==='pairAcc'||key==='auc')&&v!=null&&v===v&&Math.abs(v-.5)<=.025;
XK.LN2=Math.log(2);
XK.dur=s=>U.dur(s).trim();
XK.ppText=d=>(d>=0?'+':'−')+Math.abs(d*100).toFixed(1)+' pp';
XK.hpFmt=(k,v)=>{if(v==null)return '—';if(typeof v==='number'){if(/learning_rate|_lr$/.test(k))return v>=.01?String(+v.toPrecision(3)):v.toExponential(1).replace('e-','e−');if(Math.abs(v)>=1000)return U.n(v);return String(+v.toPrecision(4))}return String(v)};
XK.shortId=id=>String(id).replace(/^run-/,'');
XK.runDisplayName=r=>r.name;
/* dataset name and version: "txn-events 2026.10-r4" -> ["txn-events","2026.10-r4"]; others use the model's dataset version (commit hash) */
XK.dataset=x=>{const m=DB.model(x.model),parts=String(x.dataset).split(' '),last=parts[parts.length-1];
  if(/^\d{4}\.\d{2}-r\d+$/.test(last))return{name:parts.slice(0,-1).join(' '),ver:last,kind:'snapshot'};
  return{name:String(x.dataset),ver:m&&m.datasetVer?m.datasetVer:'—',kind:m&&m.measured?'commit':'snapshot'}};

/* ---------------------------------------------------------------- run helpers */
function overlapFrac(r,ts0){const s=r.started,e=Math.min(DB.NOW,r.started+r.durSec*1000);if(e<=s)return s>=ts0&&s<=DB.NOW?1:0;const o=Math.max(0,e-Math.max(s,ts0));return o/(e-s)}
XK.overlapFrac=overlapFrac;
function runRow(r){
  const c=r.curve==='none'?null:DB.runCurves(r),x=DB.experiment(r.exp),m=DB.model(r.model);
  const kind=r.curve==='none'?'none':c?c.provenance:'none';
  const okNums=kind==='demo'||kind==='measured-final';
  const lastIdx=c?c.x.length-1:-1;
  const ft=c&&okNums&&lastIdx>=0?c.train[lastIdx]:null,fv=c&&okNums&&lastIdx>=0?c.val[lastIdx]:null;
  return{id:r.id,exp:r.exp,expName:x?x.name:r.exp,model:r.model,modelName:m?m.name:r.model,modelColor:m?m.color:'#999',name:r.name,status:r.status,env:r.env,started:r.started,end:r.started+r.durSec*1000,durSec:r.durSec,progress:r.progress,epochs:r.epochs,epochsDone:r.epochsDone,
    device:r.device,gpu:XK.isGpu(r.device),gpuUtil:r.gpuUtil===r.gpuUtil?r.gpuUtil:null,gpuMemGB:r.gpuMemGB===r.gpuMemGB&&r.gpuMemGB!=null?r.gpuMemGB:null,cost:r.cost,owner:r.owner,hp:r.hp,final:r.final,metric:r.metric,metricKey:r.metricKey,measured:!!r.measured,note:r.note||'',error:r.error,
    seed:r.seed,lrSchedule:r.lrSchedule,testLoss:r.testLoss==null?null:r.testLoss,ece:r.ece==null?null:r.ece,margin:r.margin==null?null:r.margin,valAcc:r.valAcc==null?null:r.valAcc,bestStep:r.bestStep||null,steps:r.steps||null,curveKind:kind,
    curve:c?{x:c.x,train:c.train,val:c.val,metric:c.metric,lr:c.lr,total:c.total,partial:c.partial,provenance:c.provenance}:null,
    finalTrain:ft,finalVal:fv,gap:ft!=null&&fv!=null?fv-ft:null,
    minVal:c&&okNums&&c.val.length?Math.min.apply(null,c.val):null,
    ckpts:(r.checkpoints||[]).map(k=>({step:k.step,metric:k.metric,ts:k.ts,sizeMB:k.sizeMB,selected:k.selected}))};
}
XK.runRow=runRow;
XK.expStatus=runs=>{const n={completed:0,running:0,failed:0,stopped:0};runs.forEach(r=>n[r.status]=(n[r.status]||0)+1);
  const t=runs.length;let s='completed';if(!t)s='empty';else if(n.running)s='running';else if(n.failed===t)s='failed';else if(n.failed||n.stopped)s=n.completed?'mixed':n.failed?'failed':'stopped';return{status:s,counts:n}};

/* Spearman rank correlation (n >= 3) */
XK.spearman=(xs,ys)=>{const n=xs.length;if(n<3)return NaN;const rk=a=>{const idx=a.map((v,i)=>[v,i]).sort((p,q)=>p[0]-q[0]),r=new Array(n);let i=0;while(i<n){let j=i;while(j+1<n&&idx[j+1][0]===idx[i][0])j++;const av=(i+j)/2+1;for(let k=i;k<=j;k++)r[idx[k][1]]=av;i=j+1}return r};
  const a=rk(xs),b=rk(ys),ma=U.mean(a),mb=U.mean(b);let num=0,da=0,db=0;for(let i=0;i<n;i++){num+=(a[i]-ma)*(b[i]-mb);da+=(a[i]-ma)**2;db+=(b[i]-mb)**2}return da&&db?num/Math.sqrt(da*db):NaN};

/* x-axis unit and shared curve option (builds a Ch.line option for runs that have a usable curve) */
XK.xUnit=r=>{const x=r&&r.exp?DB.experiment(r.exp):null;return x&&/XGBoost|LightGBM/.test(x.arch)?'Boosting round':'Epoch'};
XK.curveOption=function(runs,field,o){
  o=o||{};const Ch=M.Charts,live=runs.filter(r=>r.curve&&r.curveKind!=='none');
  if(!live.length)return null;
  const n=Math.max.apply(null,live.map(r=>r.curve.x.length)),x=U.range(n,i=>i+1);
  const series=live.map(r=>{const a=Array.from(r.curve[field]);while(a.length<n)a.push(NaN);return{name:r.name,color:o.color?o.color(r):r.color,data:a,dashed:o.dashed?o.dashed(r):false,width:r.isBest?2.6:2}});
  return Ch.line({x,series,yFmt:o.yFmt,scale:o.scale!==false,zoom:n>80&&o.zoom!==false,legend:o.legend!==false&&series.length>1,markLines:o.markLines,yName:o.yName,focus:'series',yMin:o.yMin,yMax:o.yMax});
};

/* ---------------------------------------------------------------- plain-language failure diagnosis (shared with the pipelines page) */
XK.diagnose=function(err,ctx){
  ctx=ctx||{};const e=String(err||'');
  const mem=/(\d+(?:\.\d+)?)\s*\/\s*(\d+)\s*GB/.exec(e);
  if(/out of memory|oom/i.test(e)){
    const used=mem?+mem[1]:null,tot=mem?+mem[2]:null,pc=used&&tot?Math.round(used/tot*100):null;
    return{kind:'memory',title:'The job ran out of memory',
      cause:'The process asked for more memory than the node can give'+(pc?' ('+used+' of '+tot+' GB, '+pc+'% of the host)':'')+', so the scheduler stopped it'+(ctx.epoch?' during epoch '+ctx.epoch:'')+'. This is a capacity problem, not a data or code bug. Host memory is system RAM, separate from GPU memory.',
      steps:['Lower the batch size or the number of histogram bins, or stream the training table in chunks instead of loading it whole.','Re-run on a node pool with more memory (the job asked for '+(tot||'64')+' GB).','Add a memory alert at 85% so the next run stops cleanly or scales before it is killed.']};
  }
  if(/schema mismatch/i.test(e))return{kind:'schema',title:'Upstream table changed shape',cause:'A column the job did not expect appeared in the input data, so the write was blocked to protect the feature store. The job itself is healthy.',steps:['Update the feature schema contract to include the new column, or drop it upstream.','Re-run the failed window once the schema is agreed.','Add a schema check as the first task so a mismatch fails in seconds, not after the full run.']};
  if(/validation gate/i.test(e))return{kind:'gate',title:'Stopped by the data validation gate',cause:'The gate did its job: some input features moved further than the allowed drift threshold, so training was refused on data that no longer matches production.',steps:['Open the validation report and confirm the shift is real and not an upstream bug.','If it is real, retrain on a refreshed snapshot and review the result before promotion.','Consider a lower-cost drift check earlier in the week so the weekly run is not the first to find it.']};
  if(/evaluation gate/i.test(e))return{kind:'gate',title:'Candidate did not pass the evaluation gate',cause:'Training finished, but the new model scored worse than the production model on the gated metric, so it was not promoted. The failure is a quality decision, not an infrastructure fault.',steps:['Compare the candidate with production on the gate metric slices.','Check whether the training window included an unusual period (campaign, outage).','Keep production as is; schedule another run when the cause is understood.']};
  if(/GPU contention|saturated/i.test(e))return{kind:'contention',title:'Evicted by GPU contention',cause:'The job shared a GPU node pool with a serving workload that needed the capacity, so the scheduler evicted the batch job to protect latency.',steps:['Run batch evaluation on its own node pool or a spot pool.','Shift the schedule away from peak serving hours.','Set a priority class so serving always wins and the job retries automatically.']};
  if(/null-rate/i.test(e))return{kind:'quality',title:'Data quality threshold exceeded',cause:'The share of missing values in a monitored column passed its limit, so the scan failed on purpose to flag bad input before it reaches models.',steps:['Find the upstream change that introduced the nulls.','Backfill or fix the source, then re-run the scan.','Link the check to the model that consumes this column so its owner is notified.']};
  if(/timeout/i.test(e))return{kind:'timeout',title:'Dependency timed out',cause:'The job waited longer than its limit for an upstream service (the feature store) and gave up.',steps:['Check the upstream service health at that time.','Raise the timeout or add a retry with backoff.','Alert on feature store lag so the cause is visible before jobs fail.']};
  if(/unavailable/i.test(e))return{kind:'dependency',title:'An upstream service was unavailable',cause:'A dependency (the vector store) did not respond, so the sync could not run. Nothing in the job itself was wrong.',steps:['Confirm the dependency recovered.','Re-run the sync for the missed window.','Add a retry with backoff for short outages.']};
  if(/transient/i.test(e))return{kind:'transient',title:'Transient infrastructure error',cause:'A short-lived platform problem interrupted the run. The scheduler retried it.',steps:['No action needed if the retry succeeded.','If these repeat, check node health for that window.']};
  return{kind:'unknown',title:'Unclassified failure',cause:'The error text did not match a known pattern.',steps:['Open the run log and look at the last 50 lines before the failure.','Compare configuration with the last successful run.']};
};

/* ---------------------------------------------------------------- run comparison insights (rule based, no randomness) */
XK.compareInsights=function(runs,exp){
  const out=[],key=exp.metricKey,lab=exp.metricLabel,hi=exp.higher!==false;   /* exp: {metricKey,metricLabel,higher} */
  const done=runs.filter(r=>r.status==='completed'&&r.metric!=null);
  const skipped=runs.filter(r=>!(r.status==='completed'&&r.metric!=null));
  if(done.length<2){out.push({tone:'info',title:'Not enough completed runs',text:'Select at least two completed runs with a final '+lab+' to compare. '+(skipped.length?skipped.map(r=>r.name+' ('+r.status+')').join(', ')+' cannot be ranked.':'')});return out}
  const sorted=done.slice().sort((a,b)=>hi?b.metric-a.metric:a.metric-b.metric),best=sorted[0],second=sorted[1],worst=sorted[sorted.length-1];
  const fm=v=>XK.fmtMetric(key,v);
  const d12=Math.abs(best.metric-second.metric);
  /* promotion */
  let promo=best,why='It has the highest '+lab+' ('+fm(best.metric)+')'+(d12>0?', '+XK.ppText(d12).replace('+','')+' ahead of '+second.name:'')+'.';
  const cheap=sorted.filter(r=>r!==best&&Math.abs(best.metric-r.metric)<=.002&&r.cost<best.cost*.9);
  if(cheap.length){const c=cheap.sort((a,b)=>a.cost-b.cost)[0];promo=c;why=c.name+' is within '+(Math.abs(best.metric-c.metric)*100).toFixed(2)+' pp of the best run ('+best.name+', '+fm(best.metric)+') and costs '+U.usd(c.cost)+' against '+U.usd(best.cost)+' ('+Math.round((1-c.cost/best.cost)*100)+'% less). A gap this small is inside typical run-to-run noise, so the cheaper run is the safer choice.'}
  else if(d12<.002)why+=' The margin is within typical run-to-run noise, so repeat with a second seed before promoting.';
  if(done.some(r=>r.measured)&&!best.measured)why+='';
  out.push({tone:'peach',title:'Promote '+promo.name,text:why});
  /* overfitting */
  const withGap=done.filter(r=>r.gap!=null);
  if(withGap.length){const g=withGap.slice().sort((a,b)=>b.gap-a.gap)[0],lo=withGap.slice().sort((a,b)=>a.gap-b.gap)[0];
    const sev=g.gap>.08?'crit':g.gap>.05?'warn':'ok';
    out.push({tone:sev==='crit'?'crit':sev==='warn'?'warn':'ok',title:'Overfitting check',text:'Train/validation loss gap at the last epoch is '+lo.gap.toFixed(3)+' ('+lo.name+') to '+g.gap.toFixed(3)+' ('+g.name+'). '+(g.gap>.08?g.name+' is clearly overfitting: validation loss is well above training loss. Prefer a run with earlier stopping or stronger regularisation.':g.gap>.05?g.name+' shows a moderate gap; watch it if the validation set is small.':'All selected runs generalise similarly; no run shows a large gap.')+(()=>{const o=withGap.filter(r=>r.minVal!=null&&r.finalVal>r.minVal*1.04);return o.length?' Validation loss ends more than 4% above its minimum in '+o.length+' of '+withGap.length+' runs'+(o.length<=3?' ('+o.map(r=>r.name).join(', ')+')':'')+', so earlier stopping or checkpoint selection would help.':''})()})}
  else if(done.some(r=>r.measured)){const m=done.find(r=>r.valAcc!=null&&r.metric!=null);
    out.push({tone:'info',title:'Overfitting check',text:'Loss curves for measured runs are illustrative, so a train/validation gap is not computed from them. '+(m?m.name+': validation accuracy '+U.pct(m.valAcc,1)+' against test accuracy '+U.pct(m.metric,1)+' ('+Math.abs((m.valAcc-m.metric)*100).toFixed(1)+' pp apart, both measured).':'')})}
  /* cost per point */
  const priced=done.filter(r=>r.cost>0);
  if(priced.length>=2&&best!==worst){const gain=best.metric-worst.metric,dc=best.cost-worst.cost,dt=best.durSec-worst.durSec;
    const cheapest=priced.slice().sort((a,b)=>a.cost-b.cost)[0],fastest=done.slice().sort((a,b)=>a.durSec-b.durSec)[0];
    out.push({tone:'info',title:'Cost and time per point',text:best.name+' against '+worst.name+': '+XK.ppText(gain)+' '+lab+', cost '+(dc>=0?'+':'−')+U.usd(Math.abs(dc))+', training time '+(dt>=0?'+':'−')+XK.dur(Math.abs(dt))+'.'+(Math.abs(gain)>.0005&&dc>0?' That is about '+U.usd(dc/(Math.abs(gain)*100))+' per extra point.':dc<=0&&gain>0?' The best run is also the cheaper one, so there is no cost trade-off.':'')+' Cheapest: '+cheapest.name+' ('+U.usd(cheapest.cost)+'). Fastest: '+fastest.name+' ('+XK.dur(fastest.durSec)+').'})}
  else if(done.every(r=>r.cost===0))out.push({tone:'info',title:'Cost and time',text:'All selected runs used free compute, so cost is not a differentiator. Fastest: '+done.slice().sort((a,b)=>a.durSec-b.durSec)[0].name+' ('+XK.dur(Math.min.apply(null,done.map(r=>r.durSec)))+').'});
  /* hyperparameter attribution */
  const keys=Object.keys(done[0].hp||{}).filter(k=>done.some(r=>r.hp[k]!==done[0].hp[k])&&done.every(r=>typeof r.hp[k]==='number'));
  const attrib=[];
  keys.forEach(k=>{const xs=done.map(r=>/learning_rate|_lr$/.test(k)?Math.log10(r.hp[k]):r.hp[k]),rho=XK.spearman(xs,done.map(r=>r.metric));if(rho===rho&&Math.abs(rho)>=.6)attrib.push({k,rho})});
  attrib.sort((a,b)=>Math.abs(b.rho)-Math.abs(a.rho));
  if(attrib.length){const a=attrib[0];out.push({tone:'info',title:'What moved the metric',text:'Across these '+done.length+' runs, higher '+a.k+' goes with '+(a.rho>0?'higher':'lower')+' '+lab+' (rank correlation '+a.rho.toFixed(2)+'). Treat it as a hint: with '+done.length+' runs the pattern is not statistically reliable.'})}
  else if(keys.length)out.push({tone:'info',title:'What moved the metric',text:done.length<3?'With two runs, differences in '+keys.join(', ')+' cannot be attributed to a single setting.':'The runs differ in '+keys.join(', ')+', but no single setting tracks '+lab+' closely in this sample.'});
  if(skipped.length)out.push({tone:'warn',title:'Excluded from ranking',text:skipped.map(r=>r.name+' ('+r.status+(r.error?': '+r.error:'')+')').join('; ')+'.'});
  return out;
};

/* ---------------------------------------------------------------- queries */
function reference(x){
  if(DB.model(x.model).kind==='multiclass')return null;   /* version scores for multiclass models are accuracy-based, experiments report macro F1: not like for like */
  const prod=DB.versions.find(v=>v.model===x.model&&v.stage==='production');
  if(prod){const o=DB.offline(prod.id);const val=o[x.metric.key];if(val!=null)return{label:'Production '+prod.version,value:val,versionId:prod.id}}
  const m=DB.model(x.model);
  if(m.kind==='preference'){const o=DB.offline(DB.versions.find(v=>v.model===x.model).id);if(o.baselineLonger!=null)return{label:'Longer-answer-wins baseline',value:o.baselineLonger,versionId:null}}
  return null;
}
function bestRunOf(x,runs){const hi=x.metric.higher!==false;const c=runs.filter(r=>r.status==='completed'&&r.metric!=null);if(!c.length)return null;return c.reduce((a,b)=>(hi?b.metric>a.metric:b.metric<a.metric)?b:a)}
function expSummary(x,ts0){
  const runs=x.runIds.map(DB.run),m=DB.model(x.model),st=XK.expStatus(runs),best=bestRunOf(x,runs),ref=reference(x),ds=XK.dataset(x);
  let inRange=0,spend=0,gpuH=0,rangeSec=0;
  runs.forEach(r=>{const f=overlapFrac(r,ts0);if(f>0){inRange++;spend+=r.cost*f;if(XK.isGpu(r.device))gpuH+=r.durSec*f/3600;rangeSec+=r.durSec*f}});
  const finals=runs.filter(r=>r.status==='completed'&&r.metric!=null).map(r=>r.metric);
  return{id:x.id,name:x.name,model:x.model,modelName:m.name,modelColor:m.color,kind:m.kind,ws:m.ws,arch:x.arch,dataset:ds.name,datasetVer:ds.ver,datasetKind:ds.kind,status:st.status,counts:st.counts,runCount:runs.length,metricKey:x.metric.key,metricLabel:x.metric.label,higher:x.metric.higher!==false,
    best:best?{runId:best.id,name:best.name,value:best.metric,durSec:best.durSec,cost:best.cost}:null,bestDurSec:best?best.durSec:null,totalDurSec:U.sum(runs.map(r=>r.durSec)),totalCost:U.sum(runs.map(r=>r.cost)),
    created:x.createdAt,owner:x.owner,measured:!!x.measured,desc:x.desc,envs:U.uniq(runs.map(r=>r.env)),
    chance:best?XK.chance(x.metric.key,best.metric):false,ref,delta:best&&ref?best.metric-ref.value:null,
    inRange,spend,gpuH,rangeSec,spread:finals.length>1?Math.max.apply(null,finals)-Math.min.apply(null,finals):null,lastStart:runs.length?Math.max.apply(null,runs.map(r=>r.started)):x.createdAt};
}
Q.experimentsList=function(f){
  const sc=Q.scope(f),w=sc.win,ids=new Set(sc.models.map(m=>m.id)),ts0=DB.NOW-w.hours*H;
  const rows=DB.experiments.filter(x=>ids.has(x.model)).map(x=>expSummary(x,ts0));
  const runsAll=DB.runs.filter(r=>ids.has(r.model));
  const nb=w.nb,bw=w.bucket*H,labels=w.labels,series={completed:new Array(nb).fill(0),running:new Array(nb).fill(0),failed:new Array(nb).fill(0),stopped:new Array(nb).fill(0)};
  runsAll.forEach(r=>{if(r.started<ts0)return;const b=Math.min(nb-1,Math.floor((r.started-ts0)/bw));if(b>=0)series[r.status][b]++});
  const inRangeRuns=runsAll.filter(r=>overlapFrac(r,ts0)>0);
  const statusN={};rows.forEach(r=>statusN[r.status]=(statusN[r.status]||0)+1);
  const kpi={experiments:rows.length,statusN,runs:runsAll.length,runsInRange:inRangeRuns.length,running:runsAll.filter(r=>r.status==='running').length,failed:runsAll.filter(r=>r.status==='failed').length,failedInRange:inRangeRuns.filter(r=>r.status==='failed').length,
    gpuH:U.sum(rows.map(r=>r.gpuH)),spend:U.sum(rows.map(r=>r.spend)),measured:rows.filter(r=>r.measured).length};
  const comparable=rows.filter(r=>r.delta!=null).sort((a,b)=>b.delta-a.delta);
  const topWin=comparable.find(r=>r.delta>0&&!r.measured)||comparable.find(r=>r.delta>0)||null;
  const models=sc.models.filter(m=>rows.some(r=>r.model===m.id)).map(m=>({id:m.id,name:m.name,color:m.color,n:rows.filter(r=>r.model===m.id).length}));
  return{rows,kpi,activity:{labels,series,bucketHours:w.bucket},models,topWin,comparable,win:{label:w.label,hours:w.hours,ts0},f};
};

Q.experimentsDetail=function(f,expId){
  const x=DB.experiment(expId);if(!x)return{missing:true,id:expId};
  const m=DB.model(x.model),ts0=DB.NOW-Q.window(f.range).hours*H;
  const runs=x.runIds.map(id=>runRow(DB.run(id)));
  runs.forEach((r,i)=>{r.color=XK.RUN_COLORS[i%XK.RUN_COLORS.length];r.idx=i});
  const sum=expSummary(x,ts0),best=sum.best?runs.find(r=>r.id===sum.best.runId):null;
  if(best)best.isBest=true;
  /* other experiments of the same model for the architecture box plot */
  const siblings=DB.experiments.filter(e=>e.model===x.model).map(e=>{const rr=e.runIds.map(DB.run).filter(r=>r.status==='completed'&&r.metric!=null);return{id:e.id,name:e.name,arch:e.arch,current:e.id===x.id,values:rr.map(r=>r.metric),metricKey:e.metric.key}}).filter(s=>s.values.length);
  const versions=DB.versions.filter(v=>v.exp===x.id).map(v=>({id:v.id,version:v.version,stage:v.stage,createdAt:v.createdAt,notes:v.notes||'',score:DB.primaryScore(v.id),deps:DB.deployments.filter(d=>d.versionId===v.id).map(d=>({id:d.id,env:d.env,status:d.status,traffic:d.traffic,since:d.since}))}));
  const pipes=DB.pipelines.filter(p=>p.model===x.model&&p.kind==='training').map(p=>({id:p.id,name:p.name,schedule:p.schedule}));
  const curveProv=U.uniq(runs.map(r=>r.curveKind));
  const ds=XK.dataset(x);
  return{missing:false,exp:{id:x.id,name:x.name,arch:x.arch,desc:x.desc,created:x.createdAt,owner:x.owner,measured:!!x.measured,metricKey:x.metric.key,metricLabel:x.metric.label,higher:x.metric.higher!==false,model:x.model},
    model:{id:m.id,name:m.name,color:m.color,kind:m.kind,framework:m.framework,team:m.team,task:m.task,offlineOnly:!!m.offlineOnly},summary:sum,runs,best,siblings,versions,pipelines:pipes,curveProv,dataset:ds,ref:sum.ref,
    refDelta:sum.delta,f,win:{label:Q.window(f.range).label}};
};
})();
