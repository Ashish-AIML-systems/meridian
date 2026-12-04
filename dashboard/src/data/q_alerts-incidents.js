/* Queries for Alerts and incidents.
   Q.alertsOverview(f)            all alerts of the workspace (every environment) plus pre-computed statistics per environment scope
   Q.alertsDetail(f, alertId)     one alert with its related-metric series, runbook and navigation links
   MTTA = mean(ackAt - created), MTTR = mean(resolvedAt - created), over warning and critical alerts created inside the statistics window
   (the larger of the selected range and 30 days). Informational deployment notices are not incidents and are excluded. */
(function(){const M=window.M,U=M.U,DB=M.DB,Q=M.Q,D=U.D,H=U.H,NOW=DB.NOW;
const SEV_ORDER={critical:0,warning:1,info:2};
const TYPE_COLORS=['#2D4354','#9E6752','#73766A','#534145','#E4A95F','#7F9AAD','#C99480','#A3A692'];

function plain(a){
  const m=a.model?DB.model(a.model):null,pl=a.sourceKind==='pipeline'?DB.pipeline(a.source):null;
  const end=a.resolvedAt||NOW;
  return{id:a.id,sev:a.sev,type:a.type,typeName:DB.alertTypes[a.type]||a.type,title:a.title,desc:a.desc,source:a.source,sourceKind:a.sourceKind,sourceName:pl?pl.name:a.source,
    model:a.model,modelName:m?m.name:null,modelColor:m?m.color:null,endpoint:a.endpoint,env:a.env,ts:a.ts,ackAt:a.ackAt,resolvedAt:a.resolvedAt,status:a.status,owner:a.owner,ownerName:a.owner?DB.person(a.owner).name:'',
    age:Math.max(0,NOW-a.ts),ttack:a.ackAt?Math.max(0,a.ackAt-a.ts):null,ttres:a.resolvedAt?Math.max(0,a.resolvedAt-a.ts):null,end,isIncident:a.sev!=='info'};
}
const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:NaN;

function scopeStats(list,statDays){
  const from=NOW-statDays*D,pfrom=from-statDays*D;
  const inWin=list.filter(a=>a.ts>=from),inPrev=list.filter(a=>a.ts>=pfrom&&a.ts<from);
  const mt=(arr,k)=>{const v=arr.filter(a=>a.isIncident&&a[k]!=null).map(a=>a[k]/1000);return{n:v.length,v:mean(v)}};
  const act=list.filter(a=>a.status!=='resolved');
  const perDay=n=>{const f0=NOW-n*D,labels=U.range(n,i=>U.date(f0+(i+1)*D)),sev={critical:new Array(n).fill(0),warning:new Array(n).fill(0),info:new Array(n).fill(0)};
    list.forEach(a=>{if(a.ts>=f0&&a.ts<=NOW){const i=Math.min(n-1,Math.floor((a.ts-f0)/D));sev[a.sev][i]++}});return{labels,sev,total:list.filter(a=>a.ts>=f0).length}};
  const types={};inWin.forEach(a=>types[a.type]=(types[a.type]||0)+1);
  const typeKeys=Object.keys(DB.alertTypes);
  const byType=Object.keys(types).map(t=>({type:t,name:DB.alertTypes[t]||t,count:types[t],color:TYPE_COLORS[typeKeys.indexOf(t)%8]})).sort((a,b)=>b.count-a.count);
  const timeline=list.filter(a=>a.isIncident&&(a.end>=from)).sort((a,b)=>a.ts-b.ts).map(a=>({id:a.id,title:a.title,sev:a.sev,status:a.status,source:a.source,start:a.ts,ack:a.ackAt,end:a.end,open:a.status!=='resolved',owner:a.owner}));
  const oldest=act.length?Math.max(...act.map(a=>NOW-a.ts)):0;
  return{n:list.length,statDays,window:{n:inWin.length,prev:inPrev.length},
    openCritical:act.filter(a=>a.sev==='critical').length,openWarning:act.filter(a=>a.sev==='warning').length,openInfo:act.filter(a=>a.sev==='info').length,unassigned:act.filter(a=>!a.owner).length,oldestOpen:oldest,
    mtta:Object.assign(mt(inWin,'ttack'),{prev:mt(inPrev,'ttack').v}),mttr:Object.assign(mt(inWin,'ttres'),{prev:mt(inPrev,'ttres').v}),
    perDay:{30:perDay(30),90:perDay(90)},byType,timeline};
}

Q.alertsOverview=function(f){
  const sc=Q.scope(f),ids=new Set(sc.models.map(m=>m.id));
  const list=DB.alerts.filter(a=>!a.model||ids.has(a.model)||a.sourceKind==='pipeline').map(plain);
  const statDays=Math.max(30,M.RANGES[f.range].hours/24);
  const byEnv={all:scopeStats(list,statDays)};DB.ENVS.forEach(e=>byEnv[e]=scopeStats(list.filter(a=>a.env===e),statDays));
  const owners=[];list.forEach(a=>{if(a.owner&&!owners.some(o=>o.id===a.owner))owners.push({id:a.owner,name:a.ownerName})});
  return{f,alerts:list,byEnv,statDays,owners,people:DB.people.map(p=>({id:p.id,name:p.name,team:p.team})),types:Object.keys(DB.alertTypes).map(k=>({id:k,name:DB.alertTypes[k]})),
    history:list.filter(a=>a.isIncident&&a.status==='resolved').sort((a,b)=>b.resolvedAt-a.resolvedAt)};
};

/* ---------------------------------------------------------------- related metrics */
const HOURLY={latency:1,error:1};
function lastDays(n){const j1=DB.DAYS-1;return U.range(n,k=>j1-n+1+k)}
const GENERIC={
  'model-degradation':['Confirm the drop on Model Performance and rule out a labelling delay.','Check Data Drift and Data Quality for the same window.','Compare the staging candidate against production on the same days.','Promote the candidate or roll back, then watch the metric for 24 hours.'],
  'data-drift':['Open Data Drift and compare reference and current distributions for the feature.','Check whether the change is upstream (schema, new category, campaign) or real behaviour.','If it persists, retrain on recent data and evaluate against the production model.'],
  'data-quality':['Open Data Quality and find the first day the rate moved.','Check the schema-change log and the producer of the column.','Fix or mask the field, then re-run the quality scan.'],
  'latency':['Check Inference monitoring for the endpoint: traffic, replicas and GPU or CPU saturation.','Look at the log explorer for slow upstream calls and queue depth.','Scale replicas or cap request size; roll back if a new version coincides.'],
  'api-failure':['Open the endpoint detail and read the recent errors and status-code split.','Check upstream dependencies in the log explorer.','Fail over or roll back, then confirm the error rate returns inside its SLO.'],
  'pipeline-failure':['Open the pipeline run and read the failing step.','Fix the cause (schema, memory, gate) and rerun.','If the run feeds a model, check that serving is unaffected.'],
  'cost':['Compare spend per endpoint against the 7-day average.','Look for longer prompts, higher token counts or extra replicas.','Cap request size or reduce replicas if traffic does not justify them.'],
  'deployment':['Informational. No action is needed unless the rollout stalls or error rates rise.']
};

function relatedFor(a){
  const m=a.metric;if(!m)return null;
  const env=a.env;
  if(m.kind==='latency'||m.kind==='error'){
    const ep=DB.endpoint(m.endpoint);if(!ep)return null;const s=DB.series[ep.id];
    const h0=Math.max(0,DB.hIdx(m.from)),h1=Math.min(DB.NH-1,DB.hIdx(m.to)),x=[],lbl=[];
    for(let h=h0;h<=h1;h++){x.push(h);lbl.push(U.dt(DB.tsH(h)))}
    const ev=DB.events.filter(e=>e.endpoint===ep.id&&e.to>=m.from&&e.from<=m.to),bandFrom=Math.max(h0,DB.hIdx(ev.length?Math.min(...ev.map(e=>e.from)):a.ts)),bandTo=Math.min(h1,DB.hIdx(ev.length?Math.max(...ev.map(e=>e.to)):(a.resolvedAt||NOW)));
    const band={x0:lbl[Math.max(0,bandFrom-h0)],x1:lbl[Math.min(lbl.length-1,Math.max(0,bandTo-h0))],label:'Incident window'};
    const alertMark={x:lbl[Math.min(lbl.length-1,Math.max(0,DB.hIdx(a.ts)-h0))],text:'Alert opened'};
    if(m.kind==='latency')return{kind:'latency',title:'Latency around the incident',sub:ep.slug+' · hourly p50, p95 and p99 · dashed line is the '+U.ms(ep.slo.p95)+' p95 SLO',x:lbl,fmt:'ms',series:[{name:'p50',data:x.map(h=>s.p50[h]),color:'#73766A'},{name:'p95',data:x.map(h=>s.p95[h]),color:'#2D4354',width:2.4},{name:'p99',data:x.map(h=>s.p99[h]),color:'#C99480'}],markLines:[{y:ep.slo.p95,label:'p95 SLO '+U.ms(ep.slo.p95),color:'#9E6752'}],band,alertMark};
    return{kind:'error',title:'Error and timeout rate around the incident',sub:ep.slug+' · hourly percent of requests · dashed line is the '+ep.slo.err+'% error SLO',x:lbl,fmt:'pct2',series:[{name:'Error rate (5xx)',data:x.map(h=>s.req[h]?s.err[h]/s.req[h]*100:0),color:'#9E6752',area:true},{name:'Timeout rate',data:x.map(h=>s.req[h]?s.to[h]/s.req[h]*100:0),color:'#E4A95F'}],markLines:[{y:ep.slo.err,label:'SLO '+ep.slo.err+'%',color:'#534145'}],band,alertMark};
  }
  const dayIdx=DB.dIdx(a.ts),days=lastDays(60),x=days.map(j=>DB.dayLabel(j)),mark={x:DB.dayLabel(Math.min(DB.DAYS-1,Math.max(0,dayIdx))),text:'Alert opened'};
  if(m.kind==='perf'){
    const P=DB.perf(m.model,env).days,mod=DB.model(m.model),fraction=mod.kind==='binary'||mod.kind==='multiclass'||m.key==='r2'||m.key==='quality';
    const data=days.map(j=>{const d=P[j];return d&&d[m.key]!=null?d[m.key]:NaN});
    const base=(()=>{const v=[];for(let j=dayIdx-17;j<dayIdx-3;j++){const d=P[j];if(d&&d[m.key]===d[m.key])v.push(d[m.key])}return v.length?mean(v):NaN})();
    const label=({auc:'ROC-AUC',recall:'Recall',mae:'MAE',r2:'R²',accuracy:'Accuracy',quality:'Judge quality'})[m.key]||m.key;
    return{kind:'perf',title:label+' over time',sub:mod.name+' · daily live '+label+' from labelled predictions · dashed line is the 14-day baseline before the alert',x,fmt:fraction?'frac':'num',series:[{name:label,data,color:'#2D4354',width:2.4}],markLines:base===base?[{y:base,label:'Baseline '+(fraction?(base*100).toFixed(1)+'%':base.toFixed(0)),color:'#73766A'}]:[],alertMark:mark,base};
  }
  if(m.kind==='drift'){
    const dr=DB.drift(m.model,env).features.find(x=>x.id===m.feature);if(!dr)return null;
    return{kind:'drift',title:'PSI of '+m.feature,sub:DB.model(m.model).name+' · daily population stability index against the reference window · thresholds from Settings',x,fmt:'psi',series:[{name:'PSI '+m.feature,data:days.map(j=>dr.psi[j]),color:'#9E6752',width:2.4,area:true}],markLines:[{y:M.settings.psiWarn,label:'Moderate '+M.settings.psiWarn.toFixed(2),color:'#E4A95F'},{y:M.settings.psiCrit,label:'Severe '+M.settings.psiCrit.toFixed(2),color:'#9E6752'}],alertMark:mark};
  }
  if(m.kind==='quality'){
    const q=DB.quality(m.model,env).features.find(x=>x.id===m.feature);if(!q)return null;
    return{kind:'quality',title:'Missing values in '+m.feature,sub:DB.model(m.model).name+' · daily percent of rows with a null',x,fmt:'pct2',series:[{name:'Missing %',data:days.map(j=>q.missing[j]),color:'#73766A',width:2.4,area:true}],markLines:[],alertMark:mark};
  }
  if(m.kind==='pipeline'){
    const ex=DB.executions.filter(e=>e.pipeline===m.pipeline).slice(0,36).reverse(),pl=DB.pipeline(m.pipeline),near=ex.reduce((b,e,i)=>Math.abs(e.start-a.ts)<Math.abs(ex[b].start-a.ts)?i:b,0);
    return{kind:'pipeline',title:'Run durations of '+pl.name,sub:'Minutes per execution, newest on the right · terracotta runs failed',x:ex.map(e=>U.dt(e.start)),fmt:'min',bars:true,series:[{name:'Duration (min)',data:ex.map(e=>e.durSec/60)}],pointColors:ex.map(e=>e.status==='failed'?'#9E6752':e.status==='running'?'#7F9AAD':'#A3A692'),statuses:ex.map(e=>e.status),alertMark:{x:U.dt(ex[near].start),text:'Alert opened'},errors:ex.filter(e=>e.status==='failed').map(e=>({ts:e.start,error:e.error}))};
  }
  if(m.kind==='cost'){
    const ep=DB.endpoint(m.endpoint),s=DB.series[ep.id],data=days.map(j=>{let t=0;for(let h=j*24;h<j*24+24;h++)t+=s.cfix[h]+s.cvar[h];return t});
    const base=mean(data.slice(data.length-8,data.length-1));
    return{kind:'cost',title:'Daily inference spend',sub:ep.slug+' · USD per day · dashed line is the mean of the 7 days before the latest day',x,fmt:'usd',series:[{name:'Spend per day',data,color:'#2D4354',width:2.4,area:true}],markLines:[{y:base,label:'7-day mean '+U.usd(base),color:'#73766A'}],alertMark:{x:x[x.length-1],text:'Latest day'}};
  }
  return null;
}

Q.alertsDetail=function(f,id){
  const hit=M.byParam(DB.alerts,id,'id');if(!hit)return{notFound:true,param:id};
  const a=plain(hit);
  const links=[];
  if(a.model){links.push({label:'Model registry',href:'#model-registry--'+a.model});links.push({label:'Model performance',href:'#model-performance--'+a.model});if(a.type==='data-drift')links.push({label:'Data drift',href:'#data-drift--'+a.model});if(a.type==='data-quality')links.push({label:'Data quality',href:'#data-quality--'+a.model})}
  if(a.endpoint){links.push({label:'Endpoint detail',href:'#api-endpoints--'+M.param(a.endpoint)});links.push({label:'Inference monitoring',href:'#inference-monitoring--'+a.endpoint.split(':')[1]});links.push({label:'Logs',href:'#logs--'+a.endpoint.split(':')[1]})}
  if(a.sourceKind==='pipeline')links.push({label:'Pipeline',href:'#pipelines--'+a.source});
  const peers=DB.alerts.filter(x=>x.env===a.env).map(plain).sort((x,y)=>(x.status==='resolved')-(y.status==='resolved')||SEV_ORDER[x.sev]-SEV_ORDER[y.sev]||y.ts-x.ts);
  return{alert:a,timeline:hit.timeline.slice().sort((x,y)=>x.ts-y.ts),runbook:hit.runbook||'',steps:GENERIC[a.type]||[],localNote:hit.localNote||'',related:relatedFor(hit),links,peers,people:DB.people.map(p=>({id:p.id,name:p.name,team:p.team}))};
};
})();
