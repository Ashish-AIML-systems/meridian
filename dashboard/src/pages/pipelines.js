/* Page: Pipelines (operations module): Pipelines / Training jobs / Resources, plus a pipeline detail view (#pipelines--<pipelineId>).
   Debug routes select a tab: #pipelines--training-jobs and #pipelines--resources. Data: q_pipelines.js (+ q_training-runs.js for jobs). */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,XK=M.XK,E=U.esc;
const ENV=e=>DB.ENV_NAMES[e]||e;
const TABS=[['pipelines','Pipelines'],['training','Training jobs'],['resources','Resources']];
const PARAM_TAB={pipelines:'pipelines','training-jobs':'training',training:'training',resources:'resources'};
const EX_KIND={success:'ok',failed:'crit',running:'info'},EX_LABEL={success:'Succeeded',failed:'Failed',running:'Running'};
const exStatus=s=>UI.status(EX_KIND[s]||'neutral',EX_LABEL[s]||s,s==='running');
const EX_COLOR={success:C.olive,failed:C.terra,running:C.slate},EX_COLOR_DARK={success:C.olive300,failed:C.terra300,running:C.slate300};
const KIND_BADGE={data:'info',monitoring:'ok',training:'peach',batch:'neutral',evaluation:'outline'};
const kindBadge=(k,l)=>UI.badge(KIND_BADGE[k]||'neutral',l);
const rateColor=r=>r==null?C.mauve300:r>=.98?C.olive:r>=.9?C.peachDeep:C.terra;
const person=id=>DB.person(id).name;
const fmtMin=v=>v>=60?(v/60).toFixed(1)+' h':v>=1?Math.round(v)+' min':Math.round(v*60)+' s';
const until=ts=>{const s=Math.round((ts-DB.NOW)/1000);return s<=0?'now':'in '+XK.dur(s)};
const ribbon=(arr,n)=>'<span class="pl-rib" aria-label="Recent execution outcomes">'+arr.slice(-(n||24)).map(x=>'<i class="'+(x.s||x)+'" title="'+(x.t?U.dt(x.t)+' · ':'')+E(EX_LABEL[x.s||x]||x.s||x)+'"></i>').join('')+'</span>';

M.page('pipelines',{
  paramLabel:p=>{const t=PARAM_TAB[p];if(t)return TABS.find(x=>x[0]===t)[1];const q=DB.pipeline(String(p).split('--')[0]);return q?q.name:p},
  async load(ctx){
    const raw=ctx.param||'',j=raw.indexOf('--'),p=j<0?raw:raw.slice(0,j);   /* #pipelines--<pipelineId>[--<executionId>] opens the execution drawer */
    if(p&&!PARAM_TAB[p])return{mode:'detail',d:await M.Api.pipelinesDetail(ctx.f,p)};
    const [o,t,r]=await Promise.all([M.Api.pipelinesOverview(ctx.f),M.Api.pipelinesTraining(ctx.f),M.Api.pipelinesResources(ctx.f)]);
    return{mode:'tabs',o,t,r};
  },
  view(data,ctx){
    if(data.mode==='detail')return '<div class="pl-page">'+detailView(data.d,ctx)+'</div>';
    const st=ctx.state;if(ctx.param&&PARAM_TAB[ctx.param]&&st.paramApplied!==ctx.param){st.tab=PARAM_TAB[ctx.param];st.paramApplied=ctx.param}else if(!ctx.param)st.paramApplied=null;
    const tab=st.tab||'pipelines',f=ctx.f;
    const head=UI.pageHeader({eyebrow:'Infrastructure',title:'Pipelines',desc:'Scheduled data, training and evaluation pipelines, training jobs and resource utilisation for '+ENV(f.env)+' · '+data.o.win.label.toLowerCase()+', ending '+U.dtY(DB.NOW)+'.',actions:'<button class="btn" data-reload>'+I('refresh',14)+'Refresh</button>'});
    const tabs=UI.tabs([{id:'pipelines',label:'Pipelines',count:data.o.rows.length||null},{id:'training',label:'Training jobs',count:data.t.total||null},{id:'resources',label:'Resources'}],tab,'tab');
    return '<div class="pl-page">'+head+tabs+({pipelines:pipesTab,training:trainTab,resources:resTab})[tab](data,ctx)+'</div>';
  },
  mount(root,data,ctx){
    const R=root.querySelector('.pl-page')||root;
    UI.on(R,'click','[data-reload]',()=>ctx.reload());
    if(data.mode==='detail')return detailMount(R,data.d,ctx);
    UI.on(R,'click','[data-tab]',(e,t)=>{ctx.state.tab=t.dataset.tab;ctx.state.paramApplied=ctx.param;ctx.rerender();window.scrollTo(0,0)});
    ({pipelines:pipesMount,training:trainMount,resources:resMount})[ctx.state.tab||'pipelines'](R,data,ctx);
  }
});

/* ================================================================ execution drawer */
async function openExec(ctx,id){
  const x=await M.Api.pipelinesExecution(ctx.f,id);if(!x)return;
  const failed=x.status==='failed',delta=x.avgDurSec&&x.status!=='running'?(x.durSec-x.avgDurSec)/x.avgDurSec:null;
  const body='<div class="row gap8 wrap">'+exStatus(x.status)+UI.badge('neutral',x.trigger==='retry'?'Retry run':'Scheduled')+kindBadge(x.pipeline.kind,x.pipeline.kindLabel)+'</div>'+
    '<div class="mt16">'+UI.kv([['Pipeline','<a class="link" href="#pipelines--'+x.pipeline.id+'">'+E(x.pipeline.name)+'</a>',1],['Schedule',x.pipeline.schedule],['Started',U.dtY(x.start)],['Finished',x.status==='running'?'Still running':U.dtY(x.end)],
      ['Duration',XK.dur(x.durSec)+(delta!=null?'  ('+(delta>=0?'+':'−')+Math.abs(delta*100).toFixed(0)+'% vs the previous 10 successful runs, '+XK.dur(x.avgDurSec)+')':'')],['Cost',U.usd(x.cost,3)],
      ['Compute',x.pipeline.cpu+' vCPU · '+x.pipeline.mem+' GB'+(x.pipeline.gpu?' · '+x.pipeline.gpuType+' GPU':' · no GPU')],['GPU hours',x.pipeline.gpu?x.gpuHours.toFixed(2)+' h':'n/a (no GPU)'],['Owner',person(x.pipeline.owner)],['Model',x.pipeline.modelName||'Platform (no single model)']])+'</div>'+
    '<div class="mt16"><div class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.07em;font-weight:650;margin-bottom:6px">Neighbouring executions</div>'+ribbon(x.ribbon.slice().reverse(),12)+'</div>'+
    (failed&&x.diag?'<div class="panel ink mt16" style="padding:14px 16px"><div class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.07em;font-weight:650;margin-bottom:6px">Error</div><pre class="code" style="white-space:pre-wrap;color:var(--terra-300);background:var(--ink-2);border:1px solid var(--ink-line)">'+E(x.error)+'</pre><div style="font-size:15px;font-weight:620;color:var(--peach);margin:12px 0 4px">'+E(x.diag.title)+'</div><p style="font-size:13px;line-height:1.6">'+E(x.diag.cause)+'</p><div class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.07em;font-weight:650;margin:12px 0 4px">What to try</div><ol class="xp-story" style="list-style:none">'+x.diag.steps.map((s,i)=>'<li><span class="n">'+(i+1)+'</span><div>'+E(s)+'</div></li>').join('')+'</ol></div>':'')+
    (failed?'<div class="mt16">'+(x.alert?'<a class="btn" href="#alerts-incidents--'+M.param(x.alert.id)+'">'+I('alerts',14)+'Related alert '+E(x.alert.id)+'</a> <span class="muted" style="font-size:12.5px">'+E(x.alert.title)+'</span>':'<span class="muted" style="font-size:12.5px">No alert was raised for this failure.</span>')+'</div>':'');
  UI.drawer({title:x.pipelineName,sub:x.id+' · '+U.dtY(x.start),wide:true,body,foot:'<button class="btn" data-copycmd="'+E('meridianctl pipeline run '+x.pipeline.id+(failed?' --from-failed '+x.id:''))+'">'+I('copy',14)+'Copy rerun command</button><button class="btn" disabled data-tip="Re-running a pipeline needs backend integration and the ml-operator role. Not available in this demo.">'+I('refresh',14)+'Re-run</button>',
    onMount:b=>{const d=b.closest('.drawer');d.addEventListener('click',e=>{const t=e.target.closest('[data-copycmd]');if(t)UI.copy(t.dataset.copycmd,'Command copied')})}});
}

/* ================================================================ pipelines tab */
function pipesTab(data,ctx){
  const o=data.o,k=o.kpi,f=ctx.f,a=o.attention;
  if(!o.prod)return UI.empty({icon:'pipeline',title:'No pipelines run in '+ENV(f.env),text:'In this dataset scheduled pipelines (feature refresh, drift monitor, retraining, evaluation) run in Production only. Training jobs and resource utilisation for '+ENV(f.env)+' are in the other tabs.',action:'<div class="row gap8 mt8"><button class="btn primary" data-tab="training">View training jobs</button><button class="btn" data-tab="resources">View resources</button></div>'});
  if(!o.rows.length)return UI.empty({icon:'pipeline',title:'No pipelines in this workspace',text:'Choose all workspaces to see platform pipelines such as feature refresh.'});
  const trendId=ctx.state.trend&&o.rows.some(r=>r.id===ctx.state.trend)?ctx.state.trend:o.rows.slice().sort((a,b)=>b.runs-a.runs)[0].id;
  ctx.state.trendUsed=trendId;
  const total=k.runs;
  return '<div class="grid">'+
    UI.kpi({cls:'c4',tone:'slate',lg:true,label:'Success rate',tip:'Succeeded executions divided by finished executions (succeeded plus failed) in the selected range. Running executions are not counted.',value:k.rate==null?'—':U.pct(k.rate,1),
      delta:k.rate!=null&&k.ratePrev!=null?UI.delta({cur:k.rate,prev:k.ratePrev,mode:'pp',good:'up',prevText:U.pct(k.ratePrev,1)}):'',meta:(k.runs-k.failed-k.running)+' succeeded · '+k.failed+' failed'+(k.running?' · '+k.running+' running':''),
      extra:'<div class="mt12">'+UI.mbar([{v:o.status.success,color:C.olive300,label:'Succeeded',text:String(o.status.success)},{v:o.status.failed,color:C.terra300,label:'Failed',text:String(o.status.failed)},{v:o.status.running,color:C.slate300,label:'Running',text:String(o.status.running)}])+'</div>'})+
    UI.kpi({cls:'c2',label:'Pipelines',value:String(k.pipelines),meta:o.rows.filter(r=>r.kind==='training').length+' training · '+o.rows.filter(r=>r.kind==='data').length+' data'})+
    UI.kpi({cls:'c2',label:'Executions',value:U.n(total),meta:k.running?k.running+' running now':'None running'})+
    UI.kpi({cls:'c2',label:'Avg duration',tip:'Mean wall-clock time of finished executions across all pipelines.',value:k.avgDurSec==null?'—':XK.dur(k.avgDurSec),meta:'per execution'})+
    UI.kpi({cls:'c2',label:'Pipeline cost',tip:'Compute cost of executions in the range at demo rates.',value:U.usd(k.cost,2),delta:UI.delta({cur:k.cost,prev:k.costPrev,good:'down',prevText:U.usd(k.costPrev,2)}),meta:k.gpuH>0?U.n(k.gpuH,1)+' GPU h':'no GPU time'})+

    UI.panel({cls:'c12',title:'Pipelines',sub:o.rows.length+' pipelines · click a row for its executions',flush:true,body:'<div id="pl-table"></div>'})+

    UI.panel({cls:'c8',tone:'ink',title:'Execution timeline',sub:'Each bar is one execution over the last '+(o.tl.hours>=48?Math.round(o.tl.hours/24)+' days':o.tl.hours+' hours')+(ctx.f.range==='30d'||ctx.f.range==='90d'?' (capped at 7 days)':'')+'. Click a bar for details',bodyCls:'fill',
      body:'<div class="legend-row" style="margin-bottom:6px"><span><i style="background:'+EX_COLOR_DARK.success+'"></i>Succeeded</span><span><i style="background:'+EX_COLOR_DARK.failed+'"></i>Failed</span><span><i style="background:'+EX_COLOR_DARK.running+'"></i>Running</span></div><div class="chart fill" id="ch-tl" style="min-height:'+Math.max(250,o.rows.length*32+50)+'px" role="img" aria-label="Gantt chart of pipeline executions"></div>'})+
    UI.chartPanel({cls:'c4',id:'ch-donut',h:250,title:'Job status distribution',sub:'Executions in the selected range',aria:'Donut chart of execution status',legend:'<div class="legend-row"><span><i style="background:'+EX_COLOR.success+'"></i>Succeeded <b style="color:var(--text)">'+o.status.success+'</b></span><span><i style="background:'+EX_COLOR.failed+'"></i>Failed <b style="color:var(--text)">'+o.status.failed+'</b></span><span><i style="background:'+EX_COLOR.running+'"></i>Running <b style="color:var(--text)">'+o.status.running+'</b></span></div>'})+

    (a?UI.panel({cls:'c4',tone:'peach',title:'Needs attention',sub:'Most recent failed execution',
      body:'<div style="font-size:15px;font-weight:620">'+E(a.pipelineName)+'</div><div class="muted" style="font-size:12.5px;margin:2px 0 10px">'+U.dtY(a.start)+' · '+U.rel(a.start)+'</div><div style="font-size:13px;line-height:1.5;font-weight:600">'+E(a.diag?a.diag.title:'Execution failed')+'</div><pre class="code" style="white-space:pre-wrap;margin-top:8px;font-size:11.5px;background:rgba(32,33,43,.9);color:#F0C9BA">'+E(a.error)+'</pre><p style="font-size:12.5px;line-height:1.5;margin-top:8px" class="muted">'+E(a.diag?a.diag.cause:'')+'</p>',
      foot:'<div class="row gap8"><button class="btn sm primary" data-exec="'+a.id+'">Open execution</button>'+(a.alert?'<a class="btn sm" href="#alerts-incidents--'+M.param(a.alert.id)+'">Alert '+E(a.alert.id)+'</a>':'')+'</div>'})
     :UI.panel({cls:'c4',tone:'peach',title:'Needs attention',sub:'Most recent failed execution',body:'<div style="font-size:15px;font-weight:620">No failures in range</div><p class="muted" style="font-size:12.5px;margin-top:6px">All '+total+' executions ran cleanly in '+E(o.win.label.toLowerCase())+'. Choose a longer range to see earlier failures.</p>'}))+
    UI.panel({cls:'c8',title:'Duration trend',sub:'Execution time per run, minutes. Terracotta points are failed executions',actions:UI.select({id:'pl-trend',options:o.rows.map(r=>({v:r.id,label:r.name})),value:trendId,attr:'trend'}),bodyCls:'fill',body:'<div class="chart fill" id="ch-trend" style="min-height:240px" role="img" aria-label="Line chart of execution duration"></div>'})+

    UI.panel({cls:'c12',title:'Failed executions',sub:o.failedRows.length+' in '+o.win.label.toLowerCase()+' · click a row for the diagnosis',flush:true,body:o.failedRows.length?'<div id="pl-fail"></div>':UI.empty({icon:'checkCircle',title:'No failed executions',text:'Every pipeline execution in this range succeeded or is still running.'})})+
  '</div>';
}
function pipesMount(root,data,ctx){
  const o=data.o;if(!o.prod||!o.rows.length)return;
  const rows=o.rows;
  UI.table(root.querySelector('#pl-table'),{id:'pl-list',columns:[
    {key:'name',label:'Pipeline',width:'210px',render:r=>'<span class="name">'+E(r.name)+'</span><span class="sub mono">'+E(r.id)+'</span>',sort:r=>r.name,text:r=>r.name+' '+r.id},
    {key:'kind',label:'Kind',render:r=>kindBadge(r.kind,r.kindLabel)+(r.gpu?'<span class="sub">'+E(r.gpuType)+' GPU</span>':''),sort:r=>r.kind,text:r=>r.kindLabel},
    {key:'schedule',label:'Schedule',cls:'nowrap',render:r=>E(r.schedule),sort:r=>r.cadenceH,text:r=>r.schedule},
    {key:'last',label:'Last run',cls:'nowrap',render:r=>r.last?exStatus(r.last.status)+'<span class="sub">'+U.rel(r.last.start)+' · '+(r.last.status==='running'?'in progress':XK.dur(r.last.durSec))+'</span>':'<span class="faint">never</span>',sort:r=>r.last?r.last.start:null,text:r=>r.last?r.last.status:''},
    {key:'rate',label:'Success rate',render:r=>r.rate==null?'<span class="faint">no finished runs</span>':'<div style="min-width:96px"><b class="num" style="font-size:12.5px">'+U.pct(r.rate,1)+'</b>'+UI.meter(r.rate*100,rateColor(r.rate))+'<span class="sub">'+r.success+' of '+(r.success+r.failed)+' runs'+(r.failed?' · '+r.failed+' failed':'')+'</span></div>',sort:r=>r.rate,text:r=>r.rate==null?'':(r.rate*100).toFixed(1)},
    {key:'avgDurSec',label:'Avg duration',align:'r',cls:'nowrap',render:r=>r.avgDurSec==null?'—':XK.dur(r.avgDurSec)+'<span class="sub">plan '+r.avgMinPlan+' min</span>',sort:r=>r.avgDurSec,text:r=>r.avgDurSec==null?'':Math.round(r.avgDurSec)},
    {key:'next',label:'Next run',cls:'nowrap',render:r=>U.dt(r.next)+'<span class="sub">'+until(r.next)+'</span>',sort:r=>r.next,text:r=>U.dt(r.next)},
    {key:'owner',label:'Owner',cls:'nowrap',render:r=>UI.person(r.owner),sort:r=>person(r.owner),text:r=>person(r.owner)},
    {key:'cost',label:'Cost',align:'r',cls:'nowrap',render:r=>U.usd(r.cost,2)+(r.gpuH>0?'<span class="sub">'+r.gpuH.toFixed(1)+' GPU h</span>':''),sort:r=>r.cost,text:r=>r.cost.toFixed(2)}
  ],rows,pageSize:9,exportName:'meridian-pipelines',initialSort:{key:'name',dir:'asc'},search:{placeholder:'Search pipelines'},onRowClick:r=>M.nav('pipelines',r.id)});
  /* gantt */
  const t=o.tl,names=t.rows;
  Ch.mount('#ch-tl',Ch.gantt({dark:true,rows:names,bars:t.bars.map(b=>({row:b.row,start:b.start,end:b.end,color:EX_COLOR_DARK[b.status],status:b.status,id:b.id,pipeline:b.pipeline,durSec:b.durSec,error:b.error,startReal:b.startReal})),min:t.min,max:t.max,labelWidth:150,
    xFmt:v=>t.hours<=48?U.time(v):U.date(v),tipFmt:b=>'<b>'+E(b.pipeline)+'</b><br>'+EX_LABEL[b.status]+' · '+U.dt(b.startReal)+'<br>'+(b.status==='running'?'in progress, '+XK.dur(b.durSec)+' so far':XK.dur(b.durSec))+(b.error?'<br>'+E(b.error):'')}),{onClick:p=>{const b=t.bars[p.dataIndex];if(b)openExec(ctx,b.id)}});
  /* donut */
  const s=o.status,items=[{name:'Succeeded',value:s.success,color:EX_COLOR.success},{name:'Failed',value:s.failed,color:EX_COLOR.failed},{name:'Running',value:s.running,color:EX_COLOR.running}];
  Ch.mount('#ch-donut',Ch.donut({legend:false,items,radius:['58%','82%'],center:{value:String(o.kpi.runs),title:'executions'},valueFmt:v=>v+' executions'}));
  /* duration trend */
  const trend=o.durByPipe[ctx.state.trendUsed]||[];
  const prow=rows.find(r=>r.id===ctx.state.trendUsed);
  if(trend.length){
    const x=trend.map(p=>U.dt(p.t)),op=Ch.line({x,series:[{name:prow.name,data:trend.map(p=>p.min),color:C.slate,symbols:trend.length<60,symbolSize:5}],yFmt:fmtMin,zoom:trend.length>30,legend:false,
      markLines:[{y:prow.avgMinPlan,label:'Plan '+prow.avgMinPlan+' min',color:C.olive,pos:'insideEndTop'}],
      markPoints:trend.map((p,i)=>p.status==='failed'?{x:i,y:p.min,color:C.terra}:null).filter(Boolean),tooltipFmt:ps=>{const p=trend[ps[0].dataIndex];return '<b>'+U.dtY(p.t)+'</b><br>'+fmtMin(p.min)+' · '+(p.status==='failed'?'failed':'succeeded')}});
    op.grid.right=34;
    Ch.mount('#ch-trend',op);
  }else Ch.mount('#ch-trend',null,{empty:{title:'No executions in this range',text:'Choose a longer range for '+(prow?prow.name:'this pipeline')+'.'}});
  /* failed executions */
  if(o.failedRows.length){
    UI.table(root.querySelector('#pl-fail'),{id:'pl-failed',rowKey:r=>r.id,rows:o.failedRows,pageSize:6,exportName:'meridian-failed-executions',initialSort:{key:'start',dir:'desc'},search:{placeholder:'Filter failures'},onRowClick:r=>openExec(ctx,r.id),columns:[
      {key:'start',label:'When',cls:'nowrap',render:r=>U.dt(r.start)+'<span class="sub">'+U.rel(r.start)+'</span>',sort:r=>r.start,text:r=>U.dt(r.start)},
      {key:'pipelineName',label:'Pipeline',cls:'nowrap',render:r=>'<span class="name">'+E(r.pipelineName)+'</span>',sort:r=>r.pipelineName,text:r=>r.pipelineName},
      {key:'error',label:'Error',render:r=>'<span style="color:var(--terra-700)">'+E(r.error)+'</span><span class="sub">'+E(r.diag?r.diag.title:'')+'</span>',sort:r=>r.error,text:r=>r.error+' '+(r.diag?r.diag.title:'')},
      {key:'durSec',label:'Ran for',align:'r',cls:'nowrap',render:r=>XK.dur(r.durSec),sort:r=>r.durSec,text:r=>Math.round(r.durSec)},
      {key:'alert',label:'Related alert',cls:'nowrap',render:r=>r.alert?'<a class="link" href="#alerts-incidents--'+M.param(r.alert.id)+'">'+E(r.alert.id)+'</a><span class="sub">'+E(r.alert.status)+'</span>':'<span class="faint">none raised</span>',sort:r=>r.alert?r.alert.id:'',text:r=>r.alert?r.alert.id:''}
    ]});
  }
  UI.on(root,'change','[data-trend]',(e,t)=>ctx.setState({trend:t.value}));
  UI.on(root,'click','[data-exec]',(e,t)=>openExec(ctx,t.dataset.exec));
}

/* ================================================================ training jobs tab */
function trainTab(data,ctx){
  const t=data.t,f=ctx.f,n=t.counts,prod=t.prod;
  const wsName=f.ws==='all'?'all workspaces':DB.workspaces.find(w=>w.id===f.ws).name;
  if(!t.total)return UI.empty({icon:'runs',title:'No training jobs in this scope',text:'No '+(prod?'training pipeline executions':'experiment runs')+' in '+ENV(f.env)+' for '+wsName+' during '+t.win.label.toLowerCase()+'.'});
  const nextP=prod?t.fresh.slice().sort((a,b)=>a.next-b.next)[0]:null;
  const note=prod?'Production training jobs are scheduled pipeline executions. Experiment runs run in Development and Staging.':'Experiment runs in '+ENV(f.env)+'. Scheduled retraining pipelines run in Production.';
  return '<div class="callout" style="margin-bottom:16px;background:var(--slate-50);border-color:var(--slate-100);color:var(--slate)">'+I('info',15)+'<div>'+E(note)+' <a class="link" href="#training-runs">Open the full run board</a></div></div>'+
  '<div class="grid">'+
    UI.kpi({cls:'c2',tone:'ink',label:'Running',value:'<span style="color:var(--peach)">'+n.running+'</span>',meta:t.running.length?'Longest '+XK.dur(Math.max.apply(null,t.running.map(r=>r.durSec))):'Nothing in progress'})+
    UI.kpi({cls:'c2',label:'Queued',tip:'Jobs waiting for capacity. The demo scheduler never queues.',value:'0',meta:'No job is waiting'})+
    UI.kpi({cls:'c2',label:'Completed',value:String(n.completed),meta:n.completed+n.failed?Math.round(n.completed/(n.completed+n.failed)*100)+'% of finished':'—'})+
    UI.kpi({cls:'c2',label:'Failed',value:'<span style="color:'+(n.failed?'var(--terra)':'inherit')+'">'+n.failed+'</span>',meta:n.stopped?n.stopped+' stopped':'None stopped'})+
    UI.kpi({cls:'c2',label:'GPU hours',value:U.n(t.gpuH,1),unit:'h',meta:t.cpuH>0?U.n(t.cpuH,1)+' h CPU not counted':'GPU only'})+
    UI.kpi({cls:'c2',label:'Training cost',value:U.usd(t.spend,2),meta:'prorated to the range'})+

    UI.chartPanel({cls:'c6',id:'ch-dmodel',h:260,title:'Training duration comparison',sub:'Mean duration of completed jobs by model',aria:'Bar chart of mean training duration by model'})+
    UI.chartPanel({cls:'c6',id:'ch-dbox',h:260,title:'Job duration distribution',sub:'Box plot per '+(prod?'pipeline':'experiment')+': median, quartiles and range of completed jobs',aria:'Box plot of job durations'})+

    (prod?UI.panel({cls:'c5',title:'Retrain freshness',sub:'Time since the last successful run against the schedule',body:t.fresh.map(r=>{const col=r.state==='on schedule'?C.olive:r.state==='due'?C.peachDeep:C.terra;return '<div class="list-row" style="align-items:flex-start;gap:12px"><span style="margin-top:4px">'+(r.model?UI.modelDot(r.model):'')+'</span><div class="grow"><div class="row between"><b style="font-size:13px">'+E(r.name)+'</b>'+UI.badge(r.state==='on schedule'?'ok':r.state==='due'?'warn':'crit',r.state==='never'?'Never ran':r.state==='on schedule'?'On schedule':r.state==='due'?'Due':'Overdue')+'</div>'+UI.meter(Math.min(100,(r.ratio||0)*100/1.5),col)+'<div class="muted" style="font-size:12px;margin-top:4px">'+(r.lastOkAt?'Last success '+U.rel(r.lastOkAt)+' · '+E(r.schedule):'No successful run')+(r.lastFailed?' · latest run failed':'')+'</div></div></div>'}).join('')||UI.empty({title:'No training pipelines'})})
      :UI.panel({cls:'c5',title:'Retrain freshness',sub:'Scheduled pipelines',body:UI.empty({icon:'pipeline',title:'No scheduled retraining here',text:'Retraining pipelines run in Production. In '+ENV(f.env)+' training is launched as experiment runs.',action:'<a class="btn mt8" href="#experiments">Open experiments</a>'})}))+
    UI.chartPanel({cls:'c4',id:'ch-reasons',h:250,title:'Failure reasons',sub:'Failed jobs grouped by the plain-language diagnosis',aria:'Bar chart of failure reasons'})+
    (nextP?UI.panel({cls:'c3',tone:'peach',title:'Next scheduled retrain',sub:'Earliest upcoming training pipeline',body:'<div style="font-size:15px;font-weight:620">'+E(nextP.name)+'</div><div style="font-size:30px;font-weight:620;letter-spacing:-.03em;margin:6px 0 2px">'+until(nextP.next)+'</div><div class="muted" style="font-size:12.5px">'+U.dtY(nextP.next)+'</div><div class="stat-row mt12"><div class="s"><span>Plan</span><b>'+nextP.avgMinPlan+' min</b></div><div class="s"><span>Cadence</span><b>'+(nextP.cadenceH>=168?Math.round(nextP.cadenceH/168)+' wk':nextP.cadenceH>=24?Math.round(nextP.cadenceH/24)+' d':nextP.cadenceH+' h')+'</b></div></div>',foot:'<a class="btn sm primary" href="#pipelines--'+nextP.id+'">Open pipeline</a>'})
      :t.best?UI.panel({cls:'c3',tone:'peach',title:'Best run',sub:'Highest result, chance-level runs excluded',body:'<div style="font-size:15px;font-weight:620">'+E(t.best.name)+'</div><div style="font-size:32px;font-weight:620;letter-spacing:-.03em;margin:6px 0 2px">'+E(XK.fmtMetric(t.best.metricKey,t.best.metric))+'</div><div class="muted" style="font-size:12.5px">'+E(t.best.metricLabel)+' · '+E(t.best.groupName)+'</div>',foot:'<a class="btn sm primary" href="#training-runs--'+t.best.id+'">Open run</a>'})
      :UI.panel({cls:'c3',tone:'peach',title:'Next scheduled retrain',body:'<p class="muted" style="font-size:12.5px">Nothing is scheduled in this scope.</p>'}))+

    UI.panel({cls:'c12',title:'Recent training jobs',sub:(prod?'Pipeline executions':'Experiment runs')+' in '+t.win.label.toLowerCase()+' · click a row for details',flush:true,body:'<div id="tj-table"></div>'})+
  '</div>';
}
function trainMount(root,data,ctx){
  const t=data.t;if(!t.total)return;
  const quart=a=>{const s=U.sorted(a);return[s[0],U.quantile(s,.25),U.quantile(s,.5),U.quantile(s,.75),s[s.length-1]]};
  const dm=t.durByModel.map(g=>({name:g.name,value:U.mean(g.values),color:g.color,n:g.values.length})).sort((a,b)=>b.value-a.value);
  Ch.mount('#ch-dmodel',dm.length?Ch.hbar({items:dm,valueFmt:fmtMin,labelWidth:130,barWidth:14,rightPad:60,tooltipFmt:i=>'<b>'+E(i.name)+'</b><br>'+fmtMin(i.value)+' mean · '+i.n+' completed job'+(i.n>1?'s':'')}):null,dm.length?{}:{empty:{title:'No completed jobs',text:'Duration needs at least one completed job.'}});
  const g=t.durByGroup.filter(x=>x.values.length);
  Ch.mount('#ch-dbox',g.length?Ch.box({categories:g.map(x=>x.name),boxes:g.map(x=>quart(x.values)),colors:g.map(x=>x.color),yFmt:fmtMin,horizontal:true,xFmt:v=>v.length>22?v.slice(0,21)+'…':v,xInterval:0}):null,g.length?{}:{empty:{title:'No completed jobs'}});
  const r=t.reasons;
  Ch.mount('#ch-reasons',r.length?Ch.hbar({items:r.map(x=>({name:x.title,value:x.n,color:C.terra,ex:x.examples})),valueFmt:v=>v+' job'+(v>1?'s':''),labelWidth:176,barWidth:14,rightPad:54,tooltipFmt:i=>'<b>'+E(i.name)+'</b><br>'+i.value+' failed job'+(i.value>1?'s':'')+'<br>'+i.ex.map(E).join(', ')}):null,r.length?{}:{empty:{title:'No failed jobs',text:'Every job in this range finished or is still running.'}});
  UI.table(root.querySelector('#tj-table'),{id:'tj-list',rowKey:r=>r.id,rows:t.rows,pageSize:8,exportName:'meridian-training-jobs',initialSort:{key:'started',dir:'desc'},search:{placeholder:'Search jobs'},onRowClick:r=>M.nav('training-runs',r.id),columns:[
    {key:'started',label:'Job',render:r=>'<span class="name">'+E(r.dispName)+'</span><span class="sub">'+E(r.groupName)+' · '+U.dt(r.started)+'</span>',sort:r=>r.started,text:r=>r.name+' '+r.groupName},
    {key:'source',label:'Source',cls:'nowrap',render:r=>UI.badge(r.source==='run'?'neutral':'peach',r.source==='run'?'Experiment run':'Pipeline'),sort:r=>r.source,text:r=>r.source},
    {key:'status',label:'Status',cls:'nowrap',render:r=>UI.status(XK.STATUS_KIND[r.status]||'neutral',XK.STATUS_LABEL[r.status]||r.status,r.status==='running'),sort:r=>r.status,text:r=>r.status},
    {key:'device',label:'Device',cls:'nowrap',render:r=>E(r.device)+'<span class="sub">'+(r.gpu?'GPU':'n/a (CPU)')+'</span>',sort:r=>r.device,text:r=>r.device},
    {key:'durSec',label:'Duration',align:'r',cls:'nowrap',render:r=>XK.dur(r.durSec),sort:r=>r.durSec,text:r=>Math.round(r.durSec)},
    {key:'cost',label:'Cost',align:'r',render:r=>r.cost>0?U.usd(r.cost,2):'<span class="faint">free</span>',sort:r=>r.cost,text:r=>r.cost.toFixed(2)},
    {key:'metric',label:'Metric',align:'r',cls:'nowrap',render:r=>r.metric==null?'<span class="faint">—</span>':'<b class="num">'+E(XK.fmtMetric(r.metricKey,r.metric))+'</b>',sort:r=>r.metric,text:r=>r.metric==null?'':XK.fmtMetric(r.metricKey,r.metric)}
  ]});
}

/* ================================================================ resources tab */
const gpuNA=(f,why)=>UI.empty({icon:'gpu',title:'GPU telemetry not available',text:why||('No endpoint in '+ENV(f.env)+(f.ws==='all'?'':' for this workspace')+' runs on a GPU node pool, so there is no GPU data to chart. GPU series exist only for endpoints deployed on GPU instances.')});
function resTab(data,ctx){
  const r=data.r,f=ctx.f,s=r.stats;
  if(!r.endpointsN)return UI.empty({icon:'server',title:'No endpoints in this scope',text:'There are no deployed endpoints in '+ENV(f.env)+(f.ws==='all'?'':' for this workspace')+', so no utilisation telemetry exists. Offline-only models such as the PreferenceLab reward model have no serving resources.'});
  const gp=r.hasGpu,top=r.topCpu;
  const pct=v=>v==null?'—':v.toFixed(0)+'%';
  const gpuPanel=(id,title,sub)=>gp?UI.chartPanel({cls:'c6',id,h:220,title,sub,aria:title}):UI.panel({cls:'c6',title,sub,body:gpuNA(f)});
  const sev=v=>v==null?'':v>=85?'var(--terra)':v>=70?'var(--peach-deep)':'inherit';
  return '<div class="grid">'+
    UI.kpi({cls:'c2',label:'CPU utilisation',tip:'Average across endpoints per time bucket, then averaged over the range.',value:pct(s.cpuAvg),meta:'peak '+pct(s.cpuPeak),extra:'<div class="mt8">'+UI.meter(s.cpuAvg||0,s.cpuAvg>=85?C.terra:C.slate)+'</div>'})+
    UI.kpi({cls:'c2',label:'Memory',value:pct(s.memAvg),meta:'peak '+pct(s.memPeak),extra:'<div class="mt8">'+UI.meter(s.memAvg||0,s.memAvg>=85?C.terra:C.olive)+'</div>'})+
    (gp?UI.kpi({cls:'c2',label:'GPU utilisation',tip:'Average over endpoints on GPU instances only.',value:pct(s.gpuAvg),meta:'peak '+pct(s.gpuPeak)+' · '+r.gpuEndpoints+' endpoint'+(r.gpuEndpoints>1?'s':''),extra:'<div class="mt8">'+UI.meter(s.gpuAvg||0,s.gpuAvg>=85?C.terra:C.slate)+'</div>'})
      :UI.kpi({cls:'c2',label:'GPU utilisation',value:'<span style="font-size:17px;color:var(--text-muted)">Not available</span>',meta:'No GPU endpoints in scope'}))+
    (gp?UI.kpi({cls:'c2',label:'GPU memory',value:pct(s.gmemAvg),meta:'peak '+pct(s.gmemPeak),extra:'<div class="mt8">'+UI.meter(s.gmemAvg||0,s.gmemAvg>=85?C.terra:C.olive)+'</div>'})
      :UI.kpi({cls:'c2',label:'GPU memory',value:'<span style="font-size:17px;color:var(--text-muted)">Not available</span>',meta:'No GPU endpoints in scope'}))+
    UI.kpi({cls:'c2',label:'Storage (derived)',tip:'Estimated from model artifacts, training checkpoints and prediction logs (about 1.2 KB per request). Not measured storage telemetry.',value:U.n(r.storage.total[r.storage.total.length-1],r.storage.total[r.storage.total.length-1]>=100?0:1),unit:'GB',meta:'+'+U.n(r.storage.growthPerDay,1)+' GB per day'})+
    UI.kpi({cls:'c2',label:'Infrastructure cost',value:U.usd(r.costTotal),delta:UI.delta({cur:r.costTotal,prev:r.costPrev,good:'down',prevText:U.usd(r.costPrev)}),meta:U.usd(r.costPerDay)+' per day'})+

    UI.chartPanel({cls:'c6',id:'ch-cpu',h:220,title:'CPU utilisation',sub:'Average across endpoints, % of requested CPU',aria:'CPU utilisation over time'})+
    UI.chartPanel({cls:'c6',id:'ch-mem',h:220,title:'Memory utilisation',sub:'Average across endpoints, % of requested memory',aria:'Memory utilisation over time'})+
    gpuPanel('ch-gpu','GPU utilisation','Average across GPU endpoints, %')+
    gpuPanel('ch-gmem','GPU memory','Average across GPU endpoints, % of device memory')+

    (gp&&r.violin?UI.panel({cls:'c4',tone:'ink',title:'GPU usage distribution',sub:'Share of hours at each utilisation, per GPU endpoint. Dot is the median',bodyCls:'fill',body:'<div class="chart fill" id="ch-violin" style="min-height:260px" role="img" aria-label="Violin plot of GPU utilisation"></div>'})
      :UI.panel({cls:'c4',title:'GPU usage distribution',sub:'Hourly utilisation per GPU endpoint',body:gpuNA(f)}))+
    UI.chartPanel({cls:'c5',id:'ch-store',h:260,title:'Storage growth (derived)',sub:'GB added since the start of the range, by source. Derived from artifacts, checkpoints and logs (about 1.2 KB per request), not measured',aria:'Stacked area chart of derived storage'})+
    (top?UI.panel({cls:'c3',tone:'peach',title:'Most utilised endpoint',sub:'Highest average CPU in the range',body:'<div style="font-size:15px;font-weight:620">'+E(top.slug)+'</div><div class="muted" style="font-size:12.5px">'+E(top.modelName)+' · '+E(top.instance)+' × '+top.replicas+'</div><div style="font-size:36px;font-weight:620;letter-spacing:-.04em;line-height:1.1;margin:8px 0 2px">'+pct(top.cpuAvg)+'<small style="font-size:13px;font-weight:500;opacity:.65;letter-spacing:0;margin-left:5px">CPU avg</small></div><div class="stat-row mt12"><div class="s"><span>Peak</span><b>'+pct(top.cpuPeak)+'</b></div><div class="s"><span>Hours ≥85%</span><b>'+top.satHours+'</b></div></div>',foot:'<a class="btn sm primary" href="#inference-monitoring">Open inference monitoring</a>'}):'')+

    UI.chartPanel({cls:'c4',id:'ch-pie',h:210,title:'Infrastructure cost breakdown',sub:'Share of spend by category, '+r.win.label.toLowerCase(),legend:'<div class="hlist" style="margin-bottom:4px">'+r.breakdown.filter(b=>b.value>0).map(b=>'<div class="row between" style="padding:3px 0;font-size:12.5px"><span class="row gap8"><i style="width:9px;height:9px;border-radius:2px;background:'+b.color+';display:inline-block"></i>'+E(b.name)+'</span><span><b class="num">'+U.usd(b.value)+'</b> <span class="muted">'+Math.round(b.value/r.costTotal*100)+'%</span></span></div>').join('')+'</div>',aria:'Pie chart of infrastructure cost by category'})+
    UI.chartPanel({cls:'c8',id:'ch-cost',h:330,title:'Resource consumption over time',sub:'Spend per '+(r.win.bucket===1?'hour':r.win.bucket===4?'4 hours':'day')+', stacked by category, USD',aria:'Stacked area chart of cost by category'})+

    UI.panel({cls:r.pipeCompute.length?'c8':'c12',title:'Utilisation by endpoint',sub:r.perEp.length+' endpoint'+(r.perEp.length>1?'s':'')+' · averages over the range',flush:true,body:'<div id="rs-table"></div>'})+
    (r.pipeCompute.length?UI.chartPanel({cls:'c4',id:'ch-pc',h:300,title:'Batch compute by pipeline',sub:'vCPU hours consumed by scheduled executions',aria:'Bar chart of pipeline compute'}):'')+
  '</div>';
}
function resMount(root,data,ctx){
  const r=data.r,f=ctx.f;if(!r.endpointsN)return;
  const L=r.labels,pctFmt=v=>v==null?'—':v.toFixed(0)+'%',mk=(id,arr,color,name,warn)=>{const ok=arr.some(v=>v===v);const op=ok?Ch.line({x:L,series:[{name,data:arr,color,area:true,areaTop:.2}],yFmt:pctFmt,yMin:0,yMax:100,legend:false,markLines:warn?[{y:85,label:'Saturation 85%',color:C.terra,pos:'insideEndTop'}]:undefined,zoom:L.length>45}):null;if(op)op.grid.right=28;Ch.mount(id,op,ok?{}:{empty:{title:'No data in this range'}})};
  mk('#ch-cpu',r.res.cpu,C.slate,'CPU',true);mk('#ch-mem',r.res.mem,C.olive,'Memory',true);
  if(r.hasGpu){mk('#ch-gpu',r.res.gpu,C.terra,'GPU',true);mk('#ch-gmem',r.res.gmem,C.peachDeep,'GPU memory',true)}
  if(r.hasGpu&&r.violin){const v=r.violin;Ch.mount('#ch-violin',Ch.violin({dark:true,categories:v.categories,colors:v.categories.map((_,i)=>[C.peach,C.slate300,C.olive300,C.terra300][i%4]),densities:v.densities,medians:v.medians,q:v.q,yMin:0,yMax:100,yFmt:v=>v+'%',xInterval:0}))}
  /* storage */
  const sg=r.storage;
  const dl=(a,b)=>a.map(v=>Math.max(0,v-b));Ch.mount('#ch-store',Ch.stackedArea({x:sg.labels,series:[{name:'Model artifacts',data:dl(sg.artifacts,sg.base.artifacts),color:C.slate},{name:'Checkpoints',data:dl(sg.checkpoints,sg.base.checkpoints),color:C.mauve},{name:'Prediction logs',data:dl(sg.logs,sg.base.logs),color:C.olive}],yFmt:v=>v>=1000?(v/1000).toFixed(1)+' TB':v>=10?Math.round(v)+' GB':v.toFixed(1)+' GB',zoom:false}));
  /* cost pie + stacked area */
  const bd=r.breakdown.filter(b=>b.value>0);
  Ch.mount('#ch-pie',Ch.pie({legend:false,items:bd.map(b=>({name:b.name,value:b.value,color:b.color})),valueFmt:v=>U.usd(v)}));
  Ch.mount('#ch-cost',r.catSeries.length?Ch.stackedArea({x:L,series:r.catSeries,yFmt:v=>'$'+(v>=1000?(v/1000).toFixed(1)+'K':Math.round(v)),zoom:L.length>45,markLines:r.win.bucket===24&&r.budgetPerDay?[{y:r.budgetPerDay,label:'Daily budget '+U.usd(r.budgetPerDay),color:C.mauve}]:undefined}):null,r.catSeries.length?{}:{empty:{title:'No spend in this range'}});
  /* table */
  UI.table(root.querySelector('#rs-table'),{id:'rs-ep',rowKey:x=>x.id,rows:r.perEp,pageSize:8,exportName:'meridian-utilisation',search:false,initialSort:{key:'cpuAvg',dir:'desc'},columns:[
    {key:'slug',label:'Endpoint',cls:'nowrap',render:x=>'<span class="row gap8" style="display:inline-flex">'+UI.modelDot(x.model)+'<span class="name">'+E(x.slug)+'</span></span><span class="sub">'+E(x.modelName)+'</span>',sort:x=>x.slug,text:x=>x.slug},
    {key:'instance',label:'Instance',cls:'nowrap',render:x=>E(x.instance)+'<span class="sub">× '+x.replicas+' replicas</span>',sort:x=>x.instance,text:x=>x.instance},
    {key:'cpuAvg',label:'CPU avg · peak',align:'r',cls:'nowrap',render:x=>'<b class="num">'+pctFmt(x.cpuAvg)+'</b><span class="sub">peak '+pctFmt(x.cpuPeak)+'</span>',sort:x=>x.cpuAvg,text:x=>x.cpuAvg==null?'':x.cpuAvg.toFixed(1)},
    {key:'memAvg',label:'Memory avg · peak',align:'r',cls:'nowrap',render:x=>'<b class="num">'+pctFmt(x.memAvg)+'</b><span class="sub">peak '+pctFmt(x.memPeak)+'</span>',sort:x=>x.memAvg,text:x=>x.memAvg==null?'':x.memAvg.toFixed(1)},
    {key:'gpuAvg',label:'GPU avg · memory',align:'r',cls:'nowrap',render:x=>x.gpu?'<b class="num">'+pctFmt(x.gpuAvg)+'</b><span class="sub">memory '+pctFmt(x.gmemAvg)+'</span>':'<span class="muted">n/a (CPU)</span>',sort:x=>x.gpuAvg,text:x=>x.gpuAvg==null?'n/a':x.gpuAvg.toFixed(1)},
    {key:'satHours',label:'Hours ≥85% CPU',align:'r',cls:'nowrap',render:x=>x.satHours?'<span style="color:var(--terra-700);font-weight:600">'+x.satHours+'</span>':'0',sort:x=>x.satHours,text:x=>x.satHours}
  ]});
  if(r.pipeCompute.length){
    const pc=r.pipeCompute.slice().sort((a,b)=>b.cpuH-a.cpuH);
    Ch.mount('#ch-pc',Ch.hbar({items:pc.map(p=>({name:p.name,value:p.cpuH,color:p.gpuH>0?C.terra:C.slate,gpuH:p.gpuH,cost:p.cost,runs:p.runs})),valueFmt:v=>v>=10?Math.round(v)+' h':v.toFixed(1)+' h',labelWidth:120,barWidth:12,rightPad:50,tooltipFmt:i=>'<b>'+E(i.name)+'</b><br>'+i.value.toFixed(1)+' vCPU hours · '+i.runs+' runs<br>'+(i.gpuH>0?i.gpuH.toFixed(1)+' GPU hours · ':'')+U.usd(i.cost,2)}));
  }
}

/* ================================================================ pipeline detail */
function detailView(d,ctx){
  const back='<a class="link xp-back" href="#pipelines">'+I('chevronLeft',14)+'Back to pipelines</a>';
  if(d.missing)return back+UI.pageHeader({eyebrow:'Infrastructure',title:'Pipeline not found',desc:'No pipeline has the id "'+d.id+'".'})+UI.empty({icon:'pipeline',title:'Unknown pipeline',text:'It may have been removed. Return to the list to choose another.'});
  if(d.notInEnv)return back+UI.pageHeader({eyebrow:'Infrastructure',title:d.pipeline.name,desc:'This pipeline runs in '+ENV(d.pipeline.env)+'.'})+UI.empty({icon:'pipeline',title:'Not available in '+ENV(ctx.f.env),text:'Pipelines in this dataset run in '+ENV(d.pipeline.env)+' only. Switch the environment to see its executions.',action:'<a class="btn mt8" href="#pipelines">Back to pipelines</a>'});
  const p=d.pipeline,s=d.stats,last=d.last;
  const failedRows=d.rows.filter(r=>r.status==='failed');
  return back+UI.pageHeader({eyebrow:'Infrastructure',title:p.name,desc:p.kindLabel+' pipeline · '+p.schedule+(p.modelName?' · retrains '+p.modelName:''),actions:'<button class="btn" data-copycmd="'+E('meridianctl pipeline run '+p.id)+'">'+I('copy',14)+'Copy run command</button><button class="btn" disabled data-tip="Triggering a run needs backend integration and the ml-operator role. Not available in this demo.">'+I('play',14)+'Run now</button>'})+
  '<div class="xp-meta">'+(last?exStatus(last.status):'')+kindBadge(p.kind,p.kindLabel)+'<span class="sep"></span><span>Owner <b>'+E(person(p.owner))+'</b></span><span>Compute <b>'+p.cpu+' vCPU · '+p.mem+' GB'+(p.gpu?' · '+E(p.gpuType)+' GPU':'')+'</b></span><span>Next run <b>'+U.dt(d.next)+'</b> <span class="muted">('+until(d.next)+')</span></span>'+(p.model?'<span>Model <a class="link" href="#model-registry--'+p.model+'"><b>'+E(p.modelName)+'</b></a></span>':'')+'<span class="mono">'+E(p.id)+'</span></div>'+
  '<div class="grid">'+
    UI.kpi({cls:'c3',tone:'slate',label:'Success rate',value:s.rate==null?'—':U.pct(s.rate,1),meta:s.runs+' executions · '+s.failed+' failed',extra:'<div class="mt8">'+ribbon(d.ribbon,30)+'</div>'})+
    UI.kpi({cls:'c3',label:'Average duration',value:s.avgDurSec==null?'—':XK.dur(s.avgDurSec),meta:s.p95DurSec!=null?'p95 '+XK.dur(s.p95DurSec)+' · plan '+p.avgMinPlan+' min':'No finished execution'})+
    UI.kpi({cls:'c3',label:'Cost in range',value:U.usd(s.cost,2),meta:s.gpuH>0?s.gpuH.toFixed(1)+' GPU hours':(p.gpu?'No GPU time in range':'CPU only')})+
    UI.kpi({cls:'c3',label:'Last run',value:last?U.rel(last.start):'never',meta:last?XK.dur(last.durSec)+(last.status==='running'?' so far':'')+' · '+(EX_LABEL[last.status]||last.status):''})+
    UI.panel({cls:'c8',title:'Duration trend',sub:'Execution time per run, minutes. Terracotta points failed',bodyCls:'fill',body:d.series.length?'<div class="chart fill" id="ch-trend" style="min-height:250px" role="img" aria-label="Line chart of execution duration"></div>':UI.empty({title:'No finished executions in this range',text:'Choose a longer range.'})})+
    UI.panel({cls:'c4',tone:failedRows.length?'':'',title:'Alerts for this pipeline',sub:d.alerts.length+' on record',body:d.alerts.length?d.alerts.map(a=>'<a class="alert-li" href="#alerts-incidents--'+M.param(a.id)+'"><span class="st st-'+(a.sev==='critical'?'crit':a.sev==='warning'?'warn':'info')+'" style="margin-top:3px"><span class="dot"></span></span><div class="grow"><div class="t">'+E(a.title)+'</div><div class="m">'+E(a.id)+' · '+U.rel(a.ts)+' · '+E(a.status)+'</div></div></a>').join(''):UI.empty({icon:'checkCircle',title:'No alerts',text:'This pipeline has never raised an alert.'})})+
    UI.panel({cls:'c12',title:'Executions',sub:d.rows.length+' in '+d.win.label.toLowerCase()+' · click a row for details',flush:true,body:'<div id="pd-table"></div>'})+
  '</div>';
}
function detailMount(root,d,ctx){
  UI.on(root,'click','[data-copycmd]',(e,t)=>UI.copy(t.dataset.copycmd,'Command copied'));
  if(d.missing||d.notInEnv)return;
  const raw=ctx.param||'',j=raw.indexOf('--'),exId=(M.hint&&M.hint.exec)||(j<0?null:raw.slice(j+2));if(M.hint&&M.hint.exec)M.hint=null;
  if(exId&&ctx.state.openedEx!==exId){ctx.state.openedEx=exId;setTimeout(()=>openExec(ctx,exId),60)}else if(!exId)ctx.state.openedEx=null;
  const p=d.pipeline;
  if(d.series.length){
    const x=d.series.map(q=>U.dt(q.t));
    const op=Ch.line({x,series:[{name:p.name,data:d.series.map(q=>q.min),color:C.slate,symbols:d.series.length<60,symbolSize:5}],yFmt:fmtMin,zoom:d.series.length>30,legend:false,markLines:[{y:p.avgMinPlan,label:'Plan '+p.avgMinPlan+' min',color:C.olive,pos:'insideStartTop'}],
      markPoints:d.series.map((q,i)=>q.status==='failed'?{x:i,y:q.min,color:C.terra}:null).filter(Boolean),tooltipFmt:ps=>{const q=d.series[ps[0].dataIndex];return '<b>'+U.dtY(q.t)+'</b><br>'+fmtMin(q.min)+' · '+(q.status==='failed'?'failed':'succeeded')}});op.grid.right=34;Ch.mount('#ch-trend',op,{onClick:ps=>{const q=d.series[ps.dataIndex];if(q)openExec(ctx,q.id)}});
  }
  UI.table(root.querySelector('#pd-table'),{id:'pd-'+p.id,rowKey:r=>r.id,rows:d.rows,pageSize:10,exportName:'meridian-'+p.id+'-executions',initialSort:{key:'start',dir:'desc'},search:{placeholder:'Filter executions'},onRowClick:r=>openExec(ctx,r.id),columns:[
    {key:'start',label:'Started',cls:'nowrap',render:r=>U.dt(r.start)+'<span class="sub">'+U.rel(r.start)+'</span>',sort:r=>r.start,text:r=>U.dt(r.start)},
    {key:'status',label:'Status',cls:'nowrap',render:r=>exStatus(r.status)+(r.trigger==='retry'?'<span class="sub">retry run</span>':''),sort:r=>r.status,text:r=>r.status},
    {key:'durSec',label:'Duration',align:'r',cls:'nowrap',render:r=>XK.dur(r.durSec)+(r.status==='running'?'<span class="sub">so far</span>':''),sort:r=>r.durSec,text:r=>Math.round(r.durSec)},
    {key:'cost',label:'Cost',align:'r',render:r=>U.usd(r.cost,3),sort:r=>r.cost,text:r=>r.cost.toFixed(3)},
    {key:'error',label:'Error',render:r=>r.error?'<span style="color:var(--terra-700)">'+E(r.error)+'</span><span class="sub">'+E(r.diag?r.diag.title:'')+'</span>':'<span class="faint">—</span>',sort:r=>r.error||'',text:r=>r.error||''},
    {key:'alert',label:'Alert',cls:'nowrap',render:r=>r.alert?'<a class="link" href="#alerts-incidents--'+M.param(r.alert.id)+'">'+E(r.alert.id)+'</a>':'<span class="faint">—</span>',sort:r=>r.alert?r.alert.id:'',text:r=>r.alert?r.alert.id:''}
  ]});
}
})();
