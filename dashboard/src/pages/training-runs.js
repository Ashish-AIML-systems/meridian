/* Page: Training Runs. Live-looking run board across experiments, with a run detail view (#training-runs--<runId>).
   Experiment runs exist in Development and Staging. In Production the board lists scheduled training pipeline executions.
   Data: M.Api.trainingRunsBoard / trainingRunsDetail (src/data/q_training-runs.js). Shared helpers: M.XK. */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,XK=M.XK,E=U.esc;
const ENV=e=>DB.ENV_NAMES[e]||e;
const stKind=s=>XK.STATUS_KIND[s]||'neutral',stLab=s=>XK.STATUS_LABEL[s]||s;
const status=(s)=>UI.status(stKind(s),stLab(s),s==='running');
const fm=(k,v)=>XK.fmtMetric(k,v);
const ST_ORDER=['running','completed','failed','stopped'];
const ST_ON_DARK={completed:C.olive300,running:C.slate300,failed:C.terra300,stopped:C.mauve300};
const gpuText=r=>!r.gpu?'<span class="muted">n/a (CPU)</span>':r.gpuUtil!=null?'<b class="num">'+Math.round(r.gpuUtil)+'%</b> util<span class="sub">'+(r.gpuMemGB!=null?r.gpuMemGB+' GB memory':'memory not reported')+'</span>':'<span class="muted">not reported</span>';
const fmtMin=v=>v>=60?(v/60).toFixed(1)+' h':Math.round(v)+' min';

M.page('training-runs',{
  paramLabel:p=>{const r=DB.run(p);return r?r.name:(DB.executions.find(e=>e.id===p)?'Pipeline execution':p)},
  async load(ctx){
    if(ctx.param)return{mode:'detail',d:await M.Api.trainingRunsDetail(ctx.f,ctx.param)};
    return{mode:'board',b:await M.Api.trainingRunsBoard(ctx.f)};
  },
  view(data,ctx){return '<div class="tr-page">'+(data.mode==='detail'?detailView(data.d,ctx):boardView(data.b,ctx))+'</div>'},
  mount(root,data,ctx){const R=root.querySelector('.tr-page')||root;return data.mode==='detail'?detailMount(R,data.d,ctx):boardMount(R,data.b,ctx)}
});

/* ================================================================ board */
function filtered(b,st){return b.rows.filter(r=>(!st.fs||!st.fs.length||st.fs.indexOf(r.status)>=0)&&(!st.fe||st.fe==='all'||r.groupId===st.fe))}
function boardView(b,ctx){
  const f=ctx.f,st=ctx.state,n=b.counts,prod=b.mode==='pipelines';
  const wsName=f.ws==='all'?'all workspaces':DB.workspaces.find(w=>w.id===f.ws).name;
  const done=n.completed+n.failed,ok=done?n.completed/done:null;
  const longest=b.running.length?b.running.slice().sort((a,c)=>c.durSec-a.durSec)[0]:null;
  const rows=filtered(b,st);
  let out=UI.pageHeader({eyebrow:'Experimentation',title:'Training runs',desc:(prod?'Scheduled training pipeline executions in ':'Experiment runs in ')+ENV(f.env)+' · '+wsName+' · '+b.win.label.toLowerCase()+', ending '+U.dtY(DB.NOW)+'. Runs still in progress are always listed.',actions:'<button class="btn" data-reload>'+I('refresh',14)+'Refresh</button>'});
  if(prod)out+='<div class="callout" style="margin-bottom:16px;background:var(--slate-50);border-color:var(--slate-100);color:var(--slate)">'+I('info',15)+'<div><b>Production has no experiment runs.</b> Retraining here runs as scheduled pipelines, so this board lists their training executions (no epochs, GPU utilisation or evaluation metric are reported for them). Switch the environment to Development or Staging to see experiment runs. <a class="link" href="#pipelines--training-jobs">Open training jobs in Pipelines</a></div></div>';
  if(!b.total){
    return out+UI.empty({icon:'runs',title:'No training runs in this scope',text:'No '+(prod?'training pipeline executions':'experiment runs')+' in '+ENV(f.env)+' for '+wsName+' during '+b.win.label.toLowerCase()+'. Try a longer range, another environment or all workspaces.'});
  }
  out+='<div class="grid">'+
    UI.kpi({cls:'c2',tone:'ink',label:'Running now',tip:'Runs with status running at the end of the data window. Elapsed time and progress are simulated from the seed data.',value:'<span style="color:var(--peach)">'+n.running+'</span>',corner:n.running?'<span class="st st-info pulse"><span class="dot" style="color:var(--peach)"></span></span>':'',meta:longest?'Longest: '+XK.dur(longest.durSec):'Nothing in progress'})+
    UI.kpi({cls:'c2',label:'Queued',tip:'Jobs waiting for capacity. The demo scheduler never queues, so this is always zero.',value:'0',meta:'No job is waiting for GPU'})+
    UI.kpi({cls:'c2',label:'Completed',value:String(n.completed),meta:ok!=null?Math.round(ok*100)+'% of finished runs':'No finished runs'})+
    UI.kpi({cls:'c2',label:'Failed',tip:'Runs that ended with an error. A run you stopped is counted separately.',value:'<span style="color:'+(n.failed?'var(--terra)':'inherit')+'">'+n.failed+'</span>',meta:(n.stopped?n.stopped+' stopped':'None stopped')})+
    UI.kpi({cls:'c2',label:'GPU hours',tip:'Wall-clock hours on GPU devices, prorated to the selected range. CPU-only runs are not counted.',value:U.n(b.gpuH,1),unit:'h',meta:b.cpuH>0?U.n(b.cpuH,1)+' h on CPU not counted':'GPU only'})+
    UI.kpi({cls:'c2',label:'Training cost',tip:'Prorated to the selected range at demo device rates. Free Colab runs cost $0.',value:U.usd(b.spend,2),meta:U.usd(b.spend/Math.max(1,b.total),2)+' per run on average'})+

    UI.panel({cls:'c12',title:'Run board',sub:rows.length+' of '+b.total+' '+(prod?'executions':'runs')+' · click a row for details · tick runs of one experiment to compare them',flush:true,
      actions:(prod?'':'<button class="btn sm primary" data-cmp aria-disabled="true">'+I('compare',13)+'<span id="cmp-lbl">Compare</span></button>'),
      body:'<div class="fb" style="margin:0;border:0;border-bottom:1px solid var(--line);border-radius:0;gap:8px 18px"><div class="field"><span class="lab">Status</span><div class="row gap4 wrap">'+UI.chips(ST_ORDER.filter(s=>n[s]).map(s=>({v:s,label:stLab(s)+' '+n[s]})),st.fs||[],'fstatus')+'</div></div>'+
        UI.select({id:'tr-exp',label:prod?'Pipeline':'Experiment',options:[{v:'all',label:'All ('+b.experiments.length+')'}].concat(b.experiments.map(e=>({v:e.id,label:e.name}))),value:st.fe||'all',attr:'fexp'})+
        (((st.fs&&st.fs.length)||(st.fe&&st.fe!=='all'))?'<div class="field"><span class="lab">&nbsp;</span><button class="btn sm" data-clearf>Clear filters</button></div>':'')+'</div><div id="tr-table"></div>'})+

    (b.best?UI.panel({cls:'c3',tone:'peach',title:'Best run in view',sub:'Highest result, chance-level runs excluded',
      body:'<div class="xp-best-name" style="font-size:15px;font-weight:620">'+E(b.best.name)+'</div><div style="font-size:38px;font-weight:620;letter-spacing:-.04em;line-height:1.1;margin:6px 0 2px;font-variant-numeric:tabular-nums">'+E(fm(b.best.metricKey,b.best.metric))+'<small style="font-size:13px;font-weight:500;opacity:.65;letter-spacing:0;margin-left:6px">'+E(b.best.metricLabel)+'</small></div><div class="muted" style="font-size:12.5px">'+E(b.best.groupName)+'</div>'+
        '<div class="stat-row mt12"><div class="s"><span>Duration</span><b>'+XK.dur(b.best.durSec)+'</b></div><div class="s"><span>Cost</span><b>'+(b.best.cost>0?U.usd(b.best.cost):'Free')+'</b></div></div>',foot:'<button class="btn sm primary" data-open="'+b.best.id+'">Open run</button>'})
      :b.lastPipe?UI.panel({cls:'c3',tone:'peach',title:'Latest completed retrain',sub:'Most recent successful execution',
      body:'<div class="xp-best-name" style="font-size:15px;font-weight:620">'+E(b.lastPipe.groupName)+'</div><div style="font-size:34px;font-weight:620;letter-spacing:-.04em;line-height:1.1;margin:6px 0 2px">'+XK.dur(b.lastPipe.durSec)+'</div><div class="muted" style="font-size:12.5px">Finished '+U.rel(b.lastPipe.end)+' · '+E(b.lastPipe.device)+'</div><div class="stat-row mt12"><div class="s"><span>Cost</span><b>'+U.usd(b.lastPipe.cost,2)+'</b></div><div class="s"><span>Trigger</span><b>'+E(b.lastPipe.trigger)+'</b></div></div>',foot:'<button class="btn sm primary" data-open="'+b.lastPipe.id+'">Open execution</button>'})
      :UI.panel({cls:'c3',tone:'peach',title:'Best run in view',body:'<div class="xp-best-name" style="font-size:15px;font-weight:620">No finished run yet</div><p class="muted" style="font-size:12.5px;margin-top:6px">Runs in this range are still in progress or ended without a result.</p>'}))+
    UI.chartPanel({cls:'c3',id:'ch-status',h:190,title:'Status distribution',sub:'Click a segment to filter the board',legend:'<div class="legend-row">'+ST_ORDER.filter(s=>n[s]).map(s=>'<span><i style="background:'+XK.STATUS_COLOR[s]+'"></i>'+stLab(s)+' <b style="color:var(--text)">'+n[s]+'</b></span>').join('')+'</div>',aria:'Donut chart of run status'})+
    UI.chartPanel({cls:'c3',id:'ch-cost',h:230,title:'Cost per run',sub:'Most expensive runs, USD',aria:'Ranking of run cost'})+
    UI.chartPanel({cls:'c3',id:'ch-gpu',h:230,title:'GPU hours by device',sub:'Prorated to the range, GPU devices only',aria:'GPU hours by device'})+

    UI.panel({cls:'c7',tone:'ink',title:'Run timeline',sub:'One lane per '+(prod?'pipeline':'experiment')+'. Bars run from start to end; running runs end at now',bodyCls:'fill',
      body:'<div class="legend-row" style="margin-bottom:6px">'+ST_ORDER.map(s=>'<span><i style="background:'+ST_ON_DARK[s]+'"></i>'+stLab(s)+'</span>').join('')+'</div><div class="chart fill" id="ch-gantt" style="min-height:'+Math.max(240,b.lanes.length*30+50)+'px" role="img" aria-label="Gantt chart of runs"></div>'})+
    UI.panel({cls:'c5',title:'Duration comparison',sub:'Training time of completed runs, '+(st.dg==='model'?'by model':'by '+(prod?'pipeline':'experiment')),actions:UI.seg([{v:'group',label:prod?'Pipeline':'Experiment'},{v:'model',label:'Model'}],st.dg||'group','dg'),bodyCls:'fill',
      body:'<div class="chart fill" id="ch-dur" style="min-height:'+Math.max(240,b.lanes.length*28+40)+'px" role="img" aria-label="Box plot of run durations"></div>'})+
  '</div>';
  return out;
}
function boardMount(root,b,ctx){
  const st=ctx.state,prod=b.mode==='pipelines';
  if(!b.total)return;
  const rows=filtered(b,st);
  /* table */
  const cols=[
    {key:'started',label:prod?'Execution':'Run',width:'200px',render:r=>'<span class="name">'+E(r.dispName)+'</span>'+(r.measured?' '+UI.badge('ink','Measured'):'')+'<span class="sub mono" style="font-size:11px">'+(r.source==='run'?E(r.id)+' · ':'')+U.dt(r.started)+'</span>',sort:r=>r.started,text:r=>r.name+' '+r.id+' '+r.groupName},
    {key:'groupName',label:prod?'Pipeline · model':'Experiment · model',render:r=>E(r.groupName)+'<span class="sub row gap4" style="display:flex">'+(r.model?UI.modelDot(r.model):'<span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:#8A7A7E"></span>')+E(r.modelName)+'</span>',sort:r=>r.groupName,text:r=>r.groupName+' '+r.modelName},
    {key:'status',label:'Status',cls:'nowrap',render:r=>status(r.status)+(r.status==='failed'&&r.error?'<span class="sub truncate" style="max-width:150px" title="'+E(r.error)+'">'+E(r.error)+'</span>':''),sort:r=>r.status,text:r=>r.status},
    {key:'progress',label:'Progress',render:r=>{if(r.progress==null)return '<span class="faint">—</span>';const col=r.status==='failed'?C.terra:r.status==='running'?C.slate:r.status==='stopped'?C.mauve300:C.olive;return '<div style="min-width:104px">'+UI.meter(r.progress*100,col)+'<span class="sub">'+(r.epochs?r.epochsDone+' / '+r.epochs+' epochs':Math.round(r.progress*100)+'%'+(r.status==='running'?' (estimated)':''))+'</span></div>'},sort:r=>r.progress,text:r=>r.progress==null?'':Math.round(r.progress*100)+'%'},
    {key:'device',label:'Device',cls:'nowrap',render:r=>E(r.device),sort:r=>r.device,text:r=>r.device},
    {key:'gpuUtil',label:'GPU util · memory',render:gpuText,sort:r=>r.gpuUtil,text:r=>r.gpu?(r.gpuUtil!=null?Math.round(r.gpuUtil)+'% '+(r.gpuMemGB!=null?r.gpuMemGB+' GB':''):'not reported'):'n/a (CPU)'},
    {key:'durSec',label:'Duration',align:'r',cls:'nowrap',render:r=>XK.dur(r.durSec)+(r.status==='running'?'<span class="sub">so far</span>':''),sort:r=>r.durSec,text:r=>Math.round(r.durSec)},
    {key:'cost',label:'Cost',align:'r',render:r=>r.cost>0?U.usd(r.cost):'<span class="faint">free</span>',sort:r=>r.cost,text:r=>r.cost.toFixed(3)},
    {key:'metric',label:'Metric',align:'r',cls:'nowrap',render:r=>r.metric==null?'<span class="faint" '+(prod?'data-tip="Pipeline executions do not report an evaluation metric"':'')+'>—</span>':'<b class="num" style="'+(XK.chance(r.metricKey,r.metric)?'color:var(--terra-700)':'')+'">'+E(fm(r.metricKey,r.metric))+'</b><span class="sub">'+E(r.metricLabel)+(r.status==='running'?' (latest)':'')+'</span>',sort:r=>r.metric,text:r=>r.metric==null?'':fm(r.metricKey,r.metric)}
  ];
  const sel=new Set();
  UI.table(root.querySelector('#tr-table'),{id:'tr-board-'+ctx.f.env,columns:cols,rows:rows,pageSize:10,selectable:!prod,selected:sel,exportName:'meridian-training-runs-'+ctx.f.env,initialSort:{key:'started',dir:'desc'},search:{placeholder:'Search runs, experiments, models'},
    onRowClick:r=>M.nav('training-runs',r.id),
    onSelect:(sr,set)=>{const n=set.size,l=root.querySelector('#cmp-lbl'),btn=root.querySelector('[data-cmp]');if(l)l.textContent='Compare'+(n?' ('+n+')':'');const rs=sr,same=rs.length>=2&&rs.every(r=>r.groupId===rs[0].groupId);if(btn)btn.setAttribute('aria-disabled',same?'false':'true');ctx._sel=sr},
    empty:{icon:'runs',title:'No runs match',text:'Clear a filter to see more runs.'}});
  /* donut */
  const sc=ST_ORDER.filter(s=>b.counts[s]).map(s=>({name:stLab(s),value:b.counts[s],color:XK.STATUS_COLOR[s],key:s}));
  Ch.mount('#ch-status',Ch.donut({legend:false,items:sc,radius:['58%','82%'],center:{value:String(b.total),title:prod?'executions':'runs'},valueFmt:v=>v+' run'+(v>1?'s':'')}),{onClick:p=>{const s=sc.find(z=>z.name===p.name);if(s)ctx.setState({fs:(st.fs||[]).length===1&&st.fs[0]===s.key?[]:[s.key]})}});
  /* cost ranking */
  Ch.mount('#ch-cost',b.topCost.length?Ch.hbar({items:b.topCost,valueFmt:v=>U.usd(v,2),labelWidth:122,barWidth:11,rightPad:44,tooltipFmt:i=>'<b>'+E(i.name)+'</b><br>'+E(i.model)+'<br>'+U.usd(i.value,3)+' · '+stLab(i.status)}):null,b.topCost.length?{onClick:p=>M.nav('training-runs',b.topCost[p.dataIndex].id)}:{empty:{title:'No paid runs',text:'Runs on free compute have no cost to rank.'}});
  /* gpu hours by device */
  const dcol={'A10G 24GB':C.slate,'T4 16GB':C.olive,'Colab T4 (free)':C.peachDeep,'A100 40GB':C.mauve};
  Ch.mount('#ch-gpu',b.gpuDevices.length?Ch.hbar({items:b.gpuDevices.map(d=>({name:d.device,value:d.hours,color:dcol[d.device]||C.slate300,runs:d.runs,cost:d.cost})),valueFmt:v=>v.toFixed(1)+' h',labelWidth:96,barWidth:14,rightPad:44,tooltipFmt:i=>'<b>'+E(i.name)+'</b><br>'+i.value.toFixed(2)+' GPU hours<br>'+i.runs+' run'+(i.runs>1?'s':'')+' · '+U.usd(i.cost,2)}):null,b.gpuDevices.length?{}:{empty:{title:'No GPU runs',text:'Every run in this scope used a CPU device, which has no GPU hours.'}});
  /* gantt */
  const g=b.gantt,tipFmt=bar=>'<b>'+E(bar.name)+'</b><br>'+stLab(bar.status)+' · '+E(bar.device)+'<br>'+U.dt(bar.start)+' → '+(bar.status==='running'?'now':U.dt(bar.end))+'<br>'+XK.dur(bar.durSec)+' · '+(bar.cost>0?U.usd(bar.cost,2):'free');
  Ch.mount('#ch-gantt',Ch.gantt({dark:true,rows:b.lanes.map(l=>l.name),bars:b.bars.map(x=>({row:x.row,start:x.start,end:x.end,color:ST_ON_DARK[x.status],name:x.name,status:x.status,device:x.device,durSec:x.durSec,cost:x.cost})),min:g.min,max:g.max,labelWidth:150,tipFmt,xFmt:v=>b.win.hours<=48?U.time(v):U.date(v),zoom:false}),{onClick:p=>{const bar=b.bars[p.dataIndex];if(bar)M.nav('training-runs',bar.id)}});
  /* duration box */
  const grp=(st.dg==='model'?b.durByModel:b.durByGroup).filter(g=>g.values.length);
  const quart=a=>{const s=U.sorted(a);return[s[0],U.quantile(s,.25),U.quantile(s,.5),U.quantile(s,.75),s[s.length-1]]};
  Ch.mount('#ch-dur',grp.length?Ch.box({categories:grp.map(g=>g.name),boxes:grp.map(g=>quart(g.values)),colors:grp.map(g=>g.color),yFmt:fmtMin,scale:false,horizontal:true,xFmt:v=>v.length>24?v.slice(0,23)+'…':v,xInterval:0}):null,grp.length?{}:{empty:{title:'No completed runs',text:'Duration comparison needs at least one completed run.'}});
  /* events */
  const tg=(arr,v)=>{arr=(arr||[]).slice();const i=arr.indexOf(v);i>=0?arr.splice(i,1):arr.push(v);return arr};
  UI.on(root,'click','[data-fstatus]',(e,t)=>ctx.setState({fs:tg(ctx.state.fs,t.dataset.fstatus)}));
  UI.on(root,'change','[data-fexp]',(e,t)=>ctx.setState({fe:t.value}));
  UI.on(root,'click','[data-dg]',(e,t)=>ctx.setState({dg:t.dataset.dg}));
  UI.on(root,'click','[data-clearf]',()=>ctx.setState({fs:[],fe:'all'}));
  UI.on(root,'click','[data-open]',(e,t)=>M.nav('training-runs',t.dataset.open));
  UI.on(root,'click','[data-reload]',()=>ctx.reload());
  UI.on(root,'click','[data-cmp]',(e,t)=>{const sr=ctx._sel||[];if(t.getAttribute('aria-disabled')==='true'||sr.length<2){UI.toast('Tick two or more runs from the same experiment','crit');return}M.hint={compare:sr.map(r=>r.id)};M.nav('experiments',sr[0].groupId)});
}

/* ================================================================ detail */
function detailView(d,ctx){
  if(d.missing)return UI.pageHeader({eyebrow:'Experimentation',title:'Run not found',desc:'No run or execution has the id "'+d.id+'".'})+UI.empty({icon:'runs',title:'Unknown run',text:'It may belong to another environment or have been removed.',action:'<a class="btn mt8" href="#training-runs">Back to training runs</a>'});
  return d.kind==='pipeline'?pipeDetailView(d):runDetailView(d,ctx);
}
function diagPanel(dg,errText,extra){
  return UI.panel({cls:'c12',tone:'ink',title:'Why it failed',sub:'Plain-language reading of the error. A diagnosis is a rule-based hint, not a verified root cause',
    body:'<div class="grid" style="gap:20px"><div class="c5"><div class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.07em;font-weight:650;margin-bottom:6px">Error</div><pre class="code" style="white-space:pre-wrap;color:var(--terra-300);background:var(--ink-2);border:1px solid var(--ink-line)">'+E(errText)+'</pre>'+(extra||'')+'</div>'+
      '<div class="c7"><div style="font-size:15px;font-weight:620;color:var(--peach);margin-bottom:6px">'+E(dg.title)+'</div><p style="font-size:13px;line-height:1.6;color:var(--on-dark)">'+E(dg.cause)+'</p><div class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.07em;font-weight:650;margin:14px 0 4px">What to try</div><ol class="xp-story" style="list-style:none">'+dg.steps.map((s,i)=>'<li><span class="n">'+(i+1)+'</span><div>'+E(s)+'</div></li>').join('')+'</ol></div></div>'});
}
function runDetailView(d,ctx){
  const r=d.run,x=d.exp,m=d.model,done=r.status==='completed';
  const rankTxt=d.rank?'Rank '+d.rank+' of '+d.doneCount+' completed runs':r.status==='running'?'In progress':r.status==='failed'?'No result':r.status==='stopped'?'Stopped before a result':'';
  const chance=XK.chance(r.metricKey,r.metric);
  let out='<a class="link xp-back" href="#training-runs">'+I('chevronLeft',14)+'Back to training runs</a>'+
    UI.pageHeader({eyebrow:'Experimentation',title:r.name,desc:'Run '+r.id+' in experiment '+x.name+' · '+m.name+' · '+x.arch,actions:'<a class="btn" href="#experiments--'+x.id+'">'+I('experiments',14)+'Open experiment</a><button class="btn" data-copy="'+E(r.id)+'">'+I('copy',14)+'Copy run id</button>'})+
    '<div class="xp-meta">'+status(r.status)+(r.measured?UI.badge('ink','Measured','check'):'')+(chance?UI.badge('crit','Chance-level result'):'')+'<span class="sep"></span><span>Environment '+UI.envTag(r.env)+'</span><span>Device <b>'+E(r.device)+'</b></span><span>Owner <b>'+E(DB.person(r.owner).name)+'</b></span><span>Started <b>'+U.dtY(r.started)+'</b></span><span>Model <a class="link" href="#model-registry--'+m.id+'"><b>'+E(m.name)+'</b></a></span><span>Dataset <b>'+E(x.dataset)+'</b></span></div>'+
    '<div class="grid">';
  /* KPI row */
  const prog=r.progress==null?0:r.progress;
  out+=UI.kpi({cls:'c3',tone:r.status==='running'?'ink':'',label:'Status and progress',value:'<span style="color:'+(r.status==='failed'?'var(--terra)':r.status==='running'?'var(--peach)':'inherit')+'">'+E(stLab(r.status))+'</span>',
    meta:r.epochs?r.epochsDone+' of '+r.epochs+' '+E(XK.xUnit(r).toLowerCase())+'s':'',extra:'<div class="mt8">'+UI.meter(prog*100,r.status==='failed'?C.terra:r.status==='running'?C.peach:C.olive)+'<div class="muted" style="font-size:11.5px;margin-top:5px">'+Math.round(prog*100)+'% of planned work'+(d.eta?' · about '+XK.dur(d.eta)+' left':'')+'</div></div>'});
  out+=UI.kpi({cls:'c3',tone:chance?'':'slate',lg:false,label:x.metricLabel,tip:r.status==='running'?'Latest evaluation value of a run that is still training.':'Final evaluation value on the held-out set.',value:r.metric==null?'—':E(fm(r.metricKey,r.metric)),
    meta:r.metric==null?(r.status==='failed'?'The run stopped before evaluation':'No result recorded'):rankTxt+(r.status==='running'?' · latest value':''),
    extra:chance?'<div class="callout crit mt8" style="padding:6px 10px">The model did not learn: this is chance level.</div>':''});
  out+=UI.kpi({cls:'c3',label:'Duration and cost',value:XK.dur(r.durSec),meta:(r.cost>0?U.usd(r.cost,2):'Free compute')+(r.cost>0?' · '+U.usd(r.cost/Math.max(.01,r.durSec/3600),2)+' per hour':''),extra:'<div class="muted" style="font-size:11.5px;margin-top:4px">'+(r.status==='running'?'Still running, figures are so far':'Wall-clock time of the whole run')+'</div>'});
  out+=r.gpu?UI.kpi({cls:'c3',label:'GPU',tip:'Average utilisation and peak memory reported by the run.',value:r.gpuUtil!=null?Math.round(r.gpuUtil)+'<small>% util</small>':'<span style="font-size:18px">Not reported</span>',meta:r.gpuMemGB!=null?r.gpuMemGB+' GB'+(d.mem?' of '+d.mem+' GB':''):'GPU memory not reported',extra:r.gpuMemGB!=null&&d.mem?'<div class="mt8">'+UI.meter(r.gpuMemGB/d.mem*100,r.gpuMemGB/d.mem>.85?C.terra:C.slate)+'</div>':''})
    :UI.kpi({cls:'c3',label:'GPU',value:'<span style="font-size:20px">n/a (CPU)</span>',meta:'This run used '+E(r.device),extra:'<div class="muted" style="font-size:11.5px;margin-top:4px">GPU metrics do not exist for CPU runs'+(d.hostMem?'. Host memory: '+d.hostMem+' GB available':'')+'</div>'});
  /* failure */
  if(r.status==='failed'&&d.diagnosis)out+=diagPanel(d.diagnosis,r.error,'<div class="row gap8 mt12"><button class="btn sm" disabled data-tip="Re-running a job needs backend integration and the ml-operator role. Not available in this demo.">'+I('refresh',13)+'Retry run</button><button class="btn sm" data-copy="'+E('meridianctl run retry '+r.id)+'">'+I('copy',13)+'Copy retry command</button></div>');
  else if(r.status==='stopped')out+='<div class="c12"><div class="callout">'+I('info',15)+'<div><b>Stopped without a result.</b> '+E(r.note||'The run was stopped before it produced a metric.')+' Stopped runs are not failures and are excluded from rankings.</div></div></div>';
  /* curves */
  const live=r.curve&&r.curveKind!=='none';
  out+=UI.chartPanel({cls:'c7',id:'ch-loss',h:290,title:'Training and validation loss',sub:live?('Per '+XK.xUnit(r).toLowerCase()+(r.curveKind==='illustrative'?' · illustrative shape, only the final metric is measured':r.curveKind==='measured-final'?' · flat at ln 2 = 0.6931 (measured)':'')+(r.curve&&r.curve.partial?(r.status==='running'?' · in progress, '+r.epochsDone+' of '+r.epochs+' done':' · stopped at '+r.epochsDone+' of '+r.epochs):'')):'No curve recorded',aria:'Training and validation loss'});
  out+=UI.chartPanel({cls:'c5',id:'ch-met',h:290,title:'Evaluation metric and learning rate',sub:x.metricLabel+' (left) and learning rate (right)'+(r.curveKind==='illustrative'||r.curveKind==='measured-final'?' · path to the measured final value is illustrative':''),aria:'Metric and learning rate'});
  /* config + checkpoints */
  out+=UI.panel({cls:'c5',title:'Configuration',sub:'Hyperparameters and run setup',body:UI.kv(Object.keys(r.hp).map(k=>[k,XK.hpFmt(k,r.hp[k])]).concat([['Seed',String(r.seed)],['LR schedule',r.lrSchedule],['Device',r.device],['Environment',ENV(r.env)]]))});
  out+=UI.panel({cls:'c7',title:'Checkpoints',sub:r.ckpts.length?r.ckpts.length+' saved · the selected one has the best validation metric':'',flush:true,
    body:r.ckpts.length?'<div class="tbl-wrap"><table class="dt"><thead><tr><th>Step</th><th class="r">Metric</th><th class="r">Size</th><th>Saved</th><th>Selection</th></tr></thead><tbody>'+r.ckpts.map(k=>'<tr><td>'+k.step+' <span class="muted">of '+r.epochs+'</span></td><td class="r num">'+(k.metric==null?'—':E(fm(r.metricKey,k.metric)))+'</td><td class="r">'+U.bytes(k.sizeMB*1048576)+'</td><td>'+U.dt(k.ts)+'</td><td>'+(k.selected?UI.badge('peach','Selected'):'<span class="faint">kept</span>')+'</td></tr>').join('')+'</tbody></table></div>':
      (r.bestStep?'<div style="padding:16px"><div class="callout">'+I('info',15)+'<div>This measured run reports its best step only: <b>step '+r.bestStep+' of '+r.steps+'</b>, validation accuracy '+U.pct(r.valAcc,1)+'. Intermediate checkpoints were not recorded.</div></div></div>':UI.empty({icon:'layers',title:r.status==='failed'?'No checkpoint before the failure':'No checkpoints saved',text:r.status==='failed'?'The run stopped before the first save, so there is nothing to resume from.':'This run did not save a checkpoint.'}))});
  /* siblings */
  out+=UI.panel({cls:'c12',title:'Other runs in this experiment',sub:'Open one to compare, or compare them all in the experiment',actions:'<a class="btn sm" href="#experiments--'+x.id+'">View experiment</a>',
    body:'<div class="xp-chiprow">'+d.siblings.map(s=>'<a class="chip" aria-pressed="'+s.current+'" href="#training-runs--'+s.id+'" style="text-decoration:none"><i class="sw" style="background:'+s.color+'"></i>'+E(s.name)+' · '+(s.metric!=null?E(fm(s.metricKey,s.metric)):E(stLab(s.status)))+'</a>').join('')+'</div>'});
  return out+'</div>';
}
function pipeDetailView(d){
  const r=d.row,p=d.pipeline,failed=r.status==='failed';
  const delta=d.avgDurSec&&r.durSec?(r.durSec-d.avgDurSec)/d.avgDurSec:null;
  return '<a class="link xp-back" href="#training-runs">'+I('chevronLeft',14)+'Back to training runs</a>'+
    UI.pageHeader({eyebrow:'Experimentation',title:r.name,desc:'Scheduled execution of '+p.name+' ('+p.schedule+'). Pipeline executions do not report epochs, GPU utilisation or an evaluation metric.',actions:'<a class="btn" href="#pipelines--'+p.id+'">'+I('pipeline',14)+'Open pipeline</a>'})+
    '<div class="xp-meta">'+status(r.status)+'<span class="sep"></span><span>Environment '+UI.envTag(r.env)+'</span><span>Device <b>'+E(r.device)+'</b></span><span>Owner <b>'+E(DB.person(p.owner).name)+'</b></span><span>Started <b>'+U.dtY(r.started)+'</b></span><span>Trigger <b>'+E(r.trigger)+'</b></span></div>'+
    '<div class="grid">'+
    UI.kpi({cls:'c3',label:'Duration',value:XK.dur(r.durSec),meta:delta!=null?(delta>=0?'+':'−')+Math.abs(delta*100).toFixed(0)+'% against the last 10 successful runs ('+XK.dur(d.avgDurSec)+')':'No successful run to compare with'})+
    UI.kpi({cls:'c3',label:'Cost',value:U.usd(r.cost,2),meta:'Compute for this execution'})+
    UI.kpi({cls:'c3',label:'GPU',value:r.gpu?'<span style="font-size:20px">'+E(r.device)+'</span>':'<span style="font-size:20px">n/a (CPU)</span>',meta:r.gpu?(r.gpuHoursReported?r.gpuHoursReported.toFixed(2)+' GPU hours':'GPU utilisation not reported'):'No GPU on this pipeline'})+
    UI.kpi({cls:'c3',label:'Resources requested',value:p.cpu+'<small>vCPU</small>',meta:p.mem+' GB memory'})+
    (failed&&d.diagnosis?diagPanel(d.diagnosis,r.error,(d.alert?'<div class="mt12"><a class="btn sm" href="#alerts-incidents--'+M.param(d.alert.id)+'">'+I('alerts',13)+'Related alert '+E(d.alert.id)+'</a></div>':''))
      :UI.panel({cls:'c12',title:'Outcome',body:UI.kv([['Status',stLab(r.status)],['Started',U.dtY(r.started)],['Finished',r.status==='running'?'Still running':U.dtY(r.end)],['Pipeline',p.name+' · '+p.schedule]])}))+'</div>';
}
function detailMount(root,d,ctx){
  if(d.missing)return;
  UI.on(root,'click','[data-copy]',(e,t)=>UI.copy(t.dataset.copy));
  if(d.kind!=='run')return;
  const r=d.run,x=d.exp;
  if(r.curve&&r.curveKind!=='none'){
    const c=r.curve,ln2=x.measured?[{y:XK.LN2,label:'ln 2 = 0.6931',color:C.terra}]:undefined;
    const mp=r.status==='failed'||r.status==='running'?[{x:c.x.length-1,y:c.train[c.train.length-1],label:r.status==='failed'?'Failed':'Now',color:r.status==='failed'?C.terra:C.slate}]:undefined;
    const ill=r.curveKind==='illustrative';
    const op=Ch.line({x:c.x,series:[{name:'Training',data:c.train,color:C.slate,dashed:ill},{name:'Validation',data:c.val,color:C.peachDeep,dashed:ill}],yFmt:v=>v.toFixed(3),scale:true,zoom:c.x.length>80,markLines:ln2,markPoints:mp,focus:'series'});
    Ch.mount('#ch-loss',op);
    const op2=Ch.line({x:c.x,series:[{name:x.metricLabel,data:c.metric,color:C.olive,dashed:r.curveKind!=='demo'},{name:'Learning rate',data:c.lr,color:C.peachDeep,yAxisIndex:1,width:1.6}],yFmt:v=>x.metricKey==='pairAcc'?U.pct(v,0):v.toFixed(3),scale:true,zoom:c.x.length>80,focus:'series'});
    op2.yAxis=[op2.yAxis,Ch.merge(op2.yAxis,{splitLine:{show:false},position:'right',axisLabel:{formatter:v=>v>=.1?String(+v.toPrecision(2)):v===0?'0':v.toExponential(1).replace('e-','e−')},name:undefined})];
    op2.grid.right=10;
    Ch.mount('#ch-met',op2);
  }else{
    Ch.mount('#ch-loss',null,{empty:{title:'No curve recorded',text:r.status==='stopped'?'This run was stopped before it logged any step.':'The run logged no training curve.'}});
    Ch.mount('#ch-met',null,{empty:{title:'No metric curve'}});
  }
}
})();
