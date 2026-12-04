/* Queries for the Reports page.
   Q.reportsOverview(f, id) -> { catalog:[{id,title,desc,icon,summary}], report:{ id,title,desc,scope,headline[],tables[],chart,generated } }
   Every report is a plain object (tables with typed columns, a chart spec, headline sentences) so the page can render a preview and export it
   as CSV, JSON or Markdown from the same numbers. Nothing here is sent anywhere. */
(function(){const M=window.M,U=M.U,DB=M.DB,Q=M.Q,H=U.H,D=U.D,NOW=DB.NOW;
const PERF_KEY={binary:'auc',multiclass:'macroF1',regression:'r2',llm:'quality'};
const KEY_LABEL={auc:'ROC-AUC',macroF1:'Macro F1',r2:'R²',quality:'Judge quality'};
const mean=a=>{a=a.filter(v=>v===v&&v!=null);return a.length?a.reduce((s,x)=>s+x,0)/a.length:NaN};
const CATALOG=[
  {id:'weekly-model-health',title:'Weekly model health',icon:'health',desc:'Status, live quality, drift and open alerts for every model in scope.'},
  {id:'drift-summary',title:'Drift summary',icon:'drift',desc:'Features ranked by population stability index, with days above each threshold.'},
  {id:'cost-usage',title:'Cost and usage',icon:'dollar',desc:'Spend by category and model, cost per request and token usage.'},
  {id:'slo-compliance',title:'SLO compliance',icon:'quality',desc:'Latency and error objectives per endpoint, with error-budget use.'},
  {id:'experiment-summary',title:'Experiment summary',icon:'experiments',desc:'Runs by status, best results and compute cost per experiment.'},
  {id:'alert-digest',title:'Alert digest',icon:'alerts',desc:'Alerts raised in the range, response times and what is still open.'}
];
const col=(key,label,fmt,extra)=>{if(fmt&&typeof fmt==='object'){extra=fmt;fmt='text'}return Object.assign({key,label,fmt:fmt||'text'},extra||{})};

/* ------------------------------------------------------------ individual reports */
function weeklyHealth(f,sc,w){
  const sum=Q.modelsSummary(f),tr=Q.traffic(f),rows=[];
  sum.forEach(m=>{
    const h=m.health,key=PERF_KEY[m.kind],ep=tr.byEndpoint.find(e=>e.model===m.id);
    let cur=NaN,prev=NaN;
    if(key&&h.status!=='offline'&&h.status!=='none'){const P=DB.perf(m.id,f.env).days;const a=DB.aggregate(m.id,P.slice(w.d0,w.d1+1)),b=DB.aggregate(m.id,P.slice(w.pd0,w.pd1+1));cur=a?a[key]:NaN;prev=b?b[key]:NaN}
    const off=m.offlineOnly?DB.offline(m.currentVersion.id):null;
    rows.push({model:m.name,kind:m.kind,version:m.currentVersion?m.currentVersion.version:'—',status:h.label,statusKey:h.status,metric:key?KEY_LABEL[key]:(m.offlineOnly?'Pairwise acc. (offline)':'—'),
      value:m.offlineOnly?(off?off.pairAcc:NaN):cur,change:cur===cur&&prev===prev?cur-prev:NaN,severe:h.severe||0,moderate:h.moderate||0,
      critical:DB.alerts.filter(a=>a.model===m.id&&a.env===f.env&&a.status!=='resolved'&&a.sev==='critical').length,p95:ep?ep.p95:NaN,errRate:ep?ep.errRate:NaN,note:h.reasons[0]});
  });
  const tracked=rows.filter(r=>r.statusKey!=='offline'&&r.statusKey!=='none'),healthy=tracked.filter(r=>r.statusKey==='healthy').length;
  const worst=tracked.filter(r=>r.change===r.change).sort((a,b)=>a.change-b.change)[0];
  const headline=[tracked.length+' model'+(tracked.length===1?' is':'s are')+' deployed in '+DB.ENV_NAMES[f.env]+'; '+healthy+' healthy, '+(tracked.length-healthy)+' need attention.',
    worst&&worst.change<0?'Largest live quality change: '+worst.model+' '+worst.metric+' '+U.signed(worst.change,3)+' versus the previous period.':'No model lost quality versus the previous period.',
    rows.reduce((a,r)=>a+r.critical,0)+' open critical alert'+(rows.reduce((a,r)=>a+r.critical,0)===1?'':'s')+' on these models.'];
  if(rows.some(r=>r.statusKey==='offline'))headline.push('PreferenceLab reward model is offline only: its figure is a measured offline result, not production telemetry.');
  const ps=Q.perfSeries(f,{metric:'primary',days:Math.max(14,w.hours/24)});
  return{id:'weekly-model-health',headline,tables:[{id:'models',title:'Model health',columns:[col('model','Model',{cls:'nowrap'}),col('version','Version'),col('status','Status',{render:'health',statusKey:'statusKey'}),col('metric','Primary metric'),col('value','Value','f3',{align:'r'}),col('change','Change','sgn3',{align:'r'}),col('severe','Severe drift','int',{align:'r'}),col('critical','Critical alerts','int',{align:'r'}),col('p95','p95','ms',{align:'r'}),col('errRate','Errors','pct2',{align:'r'})],rows}],
    chart:{type:'line',title:'Primary metric over time',sub:'Daily live value per model (each model uses its own primary metric)',labels:ps.labels,series:ps.series.map(s=>({name:s.name,data:s.data,color:s.color})),fmt:'frac'},
    summary:healthy+' of '+tracked.length+' deployed models healthy'};
}
function driftSummary(f,sc,w){
  const S=M.settings,rows=[];
  sc.models.forEach(m=>{if(m.offlineOnly)return;DB.drift(m.id,f.env).features.forEach(x=>{const now=x.psi[DB.DAYS-1];if(now!==now)return;let peak=0,dw=0,dc=0;for(let j=w.d0;j<=w.d1;j++){const v=x.psi[j];if(v===v){if(v>peak)peak=v;if(v>=S.psiWarn)dw++;if(v>=S.psiCrit)dc++}}
    rows.push({model:m.name,feature:x.id,type:x.type==='num'?'numeric':'categorical',now,peak,daysWarn:dw,daysCrit:dc,severity:DB.psiSeverity(now,S.psiWarn,S.psiCrit)})})});
  rows.sort((a,b)=>b.now-a.now);
  const sev=rows.filter(r=>r.severity==='severe').length,mod=rows.filter(r=>r.severity==='moderate').length;
  const top=rows[0];
  const headline=[rows.length+' features monitored in '+DB.ENV_NAMES[f.env]+': '+sev+' severe (PSI at or above '+S.psiCrit.toFixed(2)+'), '+mod+' moderate (at or above '+S.psiWarn.toFixed(2)+').',
    top?'Highest PSI today: '+top.feature+' on '+top.model+' at '+top.now.toFixed(3)+'.':'No drift data for this environment.',
    'PSI compares the current feature distribution with its reference window. Thresholds come from Settings and apply to every page.'];
  return{id:'drift-summary',headline,tables:[{id:'features',title:'Features by drift (top 25)',columns:[col('model','Model'),col('feature','Feature'),col('type','Type'),col('now','PSI today','f3',{align:'r'}),col('peak','Peak in range','f3',{align:'r'}),col('daysWarn','Days above warning','int',{align:'r'}),col('daysCrit','Days above critical','int',{align:'r'}),col('severity','Severity now','text',{render:'drift'})],rows:rows.slice(0,25)}],
    chart:{type:'hbar',title:'Highest PSI today',sub:'Top 10 features · colour shows severity at the current thresholds',items:rows.slice(0,10).map(r=>({name:r.feature,value:r.now,sev:r.severity,model:r.model}))},
    summary:sev+' severe, '+mod+' moderate of '+rows.length+' features'};
}
function costUsage(f,sc,w){
  const c=Q.cost(f),tr=Q.traffic(f),T=tr.totals;
  const brk=c.breakdown.map((b,i)=>({category:b.name,spend:b.value,share:c.total?b.value/c.total*100:0,prev:c.prevBreakdown[i].value,change:c.prevBreakdown[i].value?(b.value/c.prevBreakdown[i].value-1)*100:NaN,color:b.color}));
  const models=tr.byEndpoint.map(e=>({model:DB.model(e.model).name,endpoint:e.slug,requests:e.req,spend:e.cost,perK:e.req?e.cost/e.req*1000:NaN,tokens:e.tokensIn+e.tokensOut,share:0}));
  const tot=models.reduce((a,r)=>a+r.spend,0);models.forEach(r=>r.share=tot?r.spend/tot*100:0);models.sort((a,b)=>b.spend-a.spend);
  const budget=c.budgetPerDay,use=budget?c.perDay/budget*100:NaN;
  const headline=['Total spend '+U.usd(c.total)+' over '+w.label.toLowerCase()+' ('+U.usd(c.perDay)+' per day), '+(c.prevTotal?U.signed((c.total/c.prevTotal-1)*100,1)+'% versus the previous period.':'no previous period to compare.'),
    'Daily budget for '+DB.ENV_NAMES[f.env]+' is '+U.usd(budget)+'; average use is '+(use===use?use.toFixed(0)+'%':'n/a')+'.',
    'Average cost per 1,000 requests across endpoints: '+U.usd(T.req?T.cost/T.req*1000:NaN)+(T.tokensIn?'; LLM endpoints used '+U.compact(T.tokensIn+T.tokensOut)+' tokens.':'.')];
  return{id:'cost-usage',headline,tables:[
    {id:'breakdown',title:'Spend by category',columns:[col('category','Category'),col('spend','Spend','usd',{align:'r'}),col('share','Share','pct1',{align:'r'}),col('prev','Previous period','usd',{align:'r'}),col('change','Change','sgnpct',{align:'r'})],rows:brk},
    {id:'endpoints',title:'Inference spend by endpoint',columns:[col('model','Model'),col('endpoint','Endpoint'),col('requests','Requests','compact',{align:'r'}),col('spend','Spend','usd',{align:'r'}),col('perK','Per 1,000 requests','usd',{align:'r'}),col('tokens','Tokens','compact',{align:'r'}),col('share','Share of inference','pct1',{align:'r'})],rows:models}],
    chart:{type:'donut',title:'Where the money goes',sub:'Spend by category · '+w.label.toLowerCase(),items:brk.map(b=>({name:b.category,value:b.spend,color:b.color}))},
    summary:U.usd(c.total)+' · '+U.usd(c.perDay)+' per day'};
}
function sloCompliance(f,sc,w){
  const rows=sc.endpoints.map(ep=>{const s=DB.series[ep.id];let hrs=0,hl=0,he=0,R=0,E=0,ws=0,p95=0;
    for(let h=w.i0;h<w.i1;h++){if(s.req[h]>0){hrs++;if(s.p95[h]<=ep.slo.p95)hl++;if(s.err[h]/s.req[h]*100<=ep.slo.err)he++;R+=s.req[h];E+=s.err[h];p95+=s.p95[h]*s.req[h];ws+=s.req[h]}}
    const act=ws?p95/ws:NaN,er=R?E/R*100:0,budget=R?E/(R*ep.slo.err/100)*100:0;
    const met=act<=ep.slo.p95&&er<=ep.slo.err;
    return{endpoint:ep.slug,model:DB.model(ep.model).name,sloP95:ep.slo.p95,p95:act,sloErr:ep.slo.err,errRate:er,hoursLat:hrs?hl/hrs*100:NaN,hoursErr:hrs?he/hrs*100:NaN,budgetUsed:budget,verdict:met?'Met':'Missed',verdictKey:met?'ok':'crit'}});
  const met=rows.filter(r=>r.verdict==='Met').length,worst=rows.slice().sort((a,b)=>a.hoursLat-b.hoursLat)[0];
  const headline=[met+' of '+rows.length+' endpoints met both objectives over '+w.label.toLowerCase()+' (range-average p95 and error rate).',
    worst?'Lowest latency compliance: '+worst.endpoint+' was inside its p95 SLO in '+(worst.hoursLat===worst.hoursLat?worst.hoursLat.toFixed(1)+'%':'n/a')+' of hours.':'No endpoints in scope.',
    'Hours inside SLO is the share of hours whose p95 (or error rate) was at or below the objective. It catches incidents that a range average hides.'];
  return{id:'slo-compliance',headline,tables:[{id:'slo',title:'Objectives per endpoint',columns:[col('endpoint','Endpoint',{cls:'nowrap'}),col('model','Model',{cls:'nowrap'}),col('sloP95','p95 SLO','ms',{align:'r'}),col('p95','p95 actual','ms',{align:'r'}),col('sloErr','Error SLO','pct2',{align:'r'}),col('errRate','Error actual','pct2',{align:'r'}),col('hoursLat','Latency compliance','pct1',{align:'r'}),col('hoursErr','Error compliance','pct1',{align:'r'}),col('budgetUsed','Budget used','pct0',{align:'r'}),col('verdict','Verdict','text',{render:'verdict',statusKey:'verdictKey'})],rows}],
    chart:{type:'groupedBar',title:'Hours inside SLO',sub:'Percent of hours meeting each objective · '+w.label.toLowerCase(),labels:rows.map(r=>r.endpoint),series:[{name:'Latency SLO',data:rows.map(r=>r.hoursLat),color:'#2D4354'},{name:'Error SLO',data:rows.map(r=>r.hoursErr),color:'#73766A'}],fmt:'pct1',yMin:0,yMax:100},
    summary:met+' of '+rows.length+' endpoints met both SLOs'};
}
function experimentSummary(f,sc,w){
  const ids=new Set(sc.models.map(m=>m.id)),from=NOW-w.hours*H,rows=[];
  DB.experiments.filter(x=>ids.has(x.model)).forEach(x=>{
    const all=DB.runs.filter(r=>r.exp===x.id),inr=all.filter(r=>r.started>=from);
    const cnt=s=>inr.filter(r=>r.status===s).length,done=all.filter(r=>r.status==='completed'&&r.final!=null),best=done.length?Math.max.apply(null,done.map(r=>r.final)):NaN;
    rows.push({experiment:x.name,model:DB.model(x.model).name,arch:x.arch,owner:DB.person(x.owner).name,runs:inr.length,completed:cnt('completed'),running:cnt('running'),failed:cnt('failed')+cnt('stopped'),metric:x.metric.label,best,cost:inr.reduce((a,r)=>a+(r.cost||0),0),last:all.length?Math.max.apply(null,all.map(r=>r.started)):NaN,measured:!!x.measured});
  });
  rows.sort((a,b)=>b.runs-a.runs||b.last-a.last);
  const totalRuns=rows.reduce((a,r)=>a+r.runs,0),failed=rows.reduce((a,r)=>a+r.failed,0),cost=rows.reduce((a,r)=>a+r.cost,0);
  const headline=[totalRuns+' training run'+(totalRuns===1?'':'s')+' started in '+w.label.toLowerCase()+' across '+rows.filter(r=>r.runs).length+' of '+rows.length+' experiments; '+failed+' failed or stopped.',
    'Compute cost of those runs: '+U.usd(cost)+'.',
    'Experiments are not tied to an environment, so the environment filter does not apply here. Rows marked Measured come from the PreferenceLab README results; every other experiment is generated demo data.'];
  const active=rows.filter(r=>r.runs>0);
  return{id:'experiment-summary',headline,tables:[{id:'experiments',title:'Experiments',columns:[col('experiment','Experiment',{width:'26%'}),col('model','Model'),col('owner','Owner',{cls:'nowrap'}),col('runs','Runs','int',{align:'r'}),col('completed','Done','int',{align:'r'}),col('failed','Failed','int',{align:'r'}),col('metric','Metric'),col('best','Best','f3',{align:'r'}),col('cost','Cost','usd',{align:'r'}),col('last','Last run','dt'),col('measured','Origin','text',{render:'origin'})],rows:rows.map(r=>Object.assign({},r))}],
    chart:{type:'stackedBarH',title:'Runs by status',sub:'Runs started in '+w.label.toLowerCase(),labels:active.map(r=>r.experiment),series:[{name:'Completed',data:active.map(r=>r.completed),color:'#73766A'},{name:'Running',data:active.map(r=>r.running),color:'#2D4354'},{name:'Failed or stopped',data:active.map(r=>r.failed),color:'#9E6752'}]},
    summary:totalRuns+' runs across '+rows.length+' experiments'};
}
function alertDigest(f,sc,w){
  const ids=new Set(sc.models.map(m=>m.id)),from=NOW-w.hours*H;
  const all=DB.alerts.filter(a=>a.env===f.env&&(!a.model||ids.has(a.model)||a.sourceKind==='pipeline'));
  const inr=all.filter(a=>a.ts>=from),open=all.filter(a=>a.status!=='resolved');
  const rows=all.filter(a=>a.ts>=from||a.status!=='resolved').map(a=>({id:a.id,title:a.title,sev:a.sev,type:DB.alertTypes[a.type]||a.type,source:a.source,status:a.status,owner:a.owner?DB.person(a.owner).name:'Unassigned',created:a.ts,ack:a.ackAt?(a.ackAt-a.ts)/60000:NaN,res:a.resolvedAt?(a.resolvedAt-a.ts)/60000:NaN})).sort((a,b)=>b.created-a.created);
  const inc=inr.filter(a=>a.sev!=='info'),mtta=mean(inc.filter(a=>a.ackAt).map(a=>(a.ackAt-a.ts)/60000)),mttr=mean(inc.filter(a=>a.resolvedAt).map(a=>(a.resolvedAt-a.ts)/60000));
  const bySev=s=>inr.filter(a=>a.sev===s).length;
  const nb=Math.min(90,Math.max(7,Math.round(w.hours/24))),f0=NOW-nb*D,sev={critical:new Array(nb).fill(0),warning:new Array(nb).fill(0),info:new Array(nb).fill(0)};
  inr.forEach(a=>{const i=Math.min(nb-1,Math.floor((a.ts-f0)/D));if(i>=0)sev[a.sev][i]++});
  const headline=[inr.length+' alert'+(inr.length===1?'':'s')+' raised in '+DB.ENV_NAMES[f.env]+' over '+w.label.toLowerCase()+': '+bySev('critical')+' critical, '+bySev('warning')+' warning, '+bySev('info')+' informational.',
    open.length+' still open or acknowledged ('+open.filter(a=>a.sev==='critical').length+' critical).',
    inc.length?'Mean time to acknowledge '+(mtta===mtta?U.dur(mtta*60):'n/a')+'; mean time to resolve '+(mttr===mttr?U.dur(mttr*60):'n/a')+' (warning and critical only).':'No warning or critical alerts were raised in this range.'];
  return{id:'alert-digest',headline,tables:[{id:'alerts',title:'Alerts in range and still open',columns:[col('id','Alert'),col('title','Title'),col('sev','Severity','text',{render:'sev'}),col('type','Type'),col('source','Source'),col('status','Status','text',{render:'alertStatus'}),col('owner','Owner'),col('created','Created','dt'),col('ack','Minutes to acknowledge','int',{align:'r'}),col('res','Minutes to resolve','int',{align:'r'})],rows}],
    chart:{type:'stackedBar',title:'Alerts per day',sub:'Stacked by severity · '+w.label.toLowerCase(),labels:U.range(nb,i=>U.date(f0+(i+1)*D)),series:[{name:'Critical',data:sev.critical,color:'#9E6752'},{name:'Warning',data:sev.warning,color:'#E4A95F'},{name:'Info',data:sev.info,color:'#7F9AAD'}]},
    summary:inr.length+' alerts, '+open.length+' still open'};
}

const BUILD={'weekly-model-health':weeklyHealth,'drift-summary':driftSummary,'cost-usage':costUsage,'slo-compliance':sloCompliance,'experiment-summary':experimentSummary,'alert-digest':alertDigest};

Q.reportsOverview=function(f,id){
  const sc=Q.scope(f),w=sc.win,built={};
  CATALOG.forEach(c=>{built[c.id]=BUILD[c.id](f,sc,w)});
  const sel=CATALOG.find(c=>c.id===id)||CATALOG[0],ws=f.ws==='all'?null:DB.workspaces.find(x=>x.id===f.ws);
  const rep=Object.assign({title:sel.title,desc:sel.desc,generated:NOW,
    scope:{env:f.env,envName:DB.ENV_NAMES[f.env],range:f.range,rangeLabel:w.label,ws:f.ws,wsName:ws?ws.name:'All workspaces',from:DB.tsH(w.i0),to:NOW}},built[sel.id]);
  return{f,catalog:CATALOG.map(c=>Object.assign({},c,{summary:built[c.id].summary})),report:rep};
};
})();
