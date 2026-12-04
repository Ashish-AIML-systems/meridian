/* Page: Experiments. List of experiments with a detail view (#experiments--<expId>[--<tab>]) and run comparison.
   Data: M.Api.experimentsList / experimentsDetail (src/data/q_experiments.js). Shared helpers: M.XK. */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,XK=M.XK,E=U.esc;
const fm=(k,v)=>XK.fmtMetric(k,v);
const runStatus=r=>UI.status(XK.STATUS_KIND[r.status]||'neutral',XK.STATUS_LABEL[r.status]||r.status,r.status==='running');
const expStatus=(s,n)=>{const k=({completed:'ok',running:'info',failed:'crit',mixed:'warn',stopped:'neutral',empty:'neutral'})[s]||'neutral';return UI.status(k,({completed:'Completed',running:'Running',failed:'Failed',mixed:'Mixed',stopped:'Stopped',empty:'No runs'})[s]||s,s==='running')};
const TABS=[['overview','Overview'],['curves','Curves'],['hparams','Hyperparameters'],['checkpoints','Checkpoints'],['lineage','Dataset and lineage'],['notes','Notes'],['compare','Compare']];
const TAB_IDS=TABS.map(t=>t[0]);
const ENV=e=>DB.ENV_NAMES[e]||e;
const hpTags=(hp,n)=>{const ks=Object.keys(hp).slice(0,n||4);return '<div class="xp-tags">'+ks.map(k=>'<span class="tag" title="'+E(k+' '+hp[k])+'">'+E(k.replace('learning_rate','lr').replace('n_estimators','trees').replace('max_depth','depth'))+' '+E((v=>v.length>16?v.slice(0,15)+'…':v)(XK.hpFmt(k,hp[k])))+'</span>').join('')+(Object.keys(hp).length>ks.length?'<span class="tag">+'+(Object.keys(hp).length-ks.length)+'</span>':'')+'</div>'};
const personName=id=>DB.person(id).name;
const quart=a=>{const s=U.sorted(a);return s.length?[s[0],U.quantile(s,.25),U.quantile(s,.5),U.quantile(s,.75),s[s.length-1]]:null};

/* ================================================================ page */
M.page('experiments',{
  paramLabel:p=>{const x=DB.experiment(String(p).split('--')[0]);return x?x.name:p},
  async load(ctx){
    const id=(ctx.param||'').split('--')[0];
    if(id)return{mode:'detail',d:await M.Api.experimentsDetail(ctx.f,id)};
    return{mode:'list',l:await M.Api.experimentsList(ctx.f)};
  },
  view(data,ctx){return '<div class="xp-page">'+(data.mode==='detail'?detailView(data.d,ctx):listView(data.l,ctx))+'</div>'},
  mount(root,data,ctx){const R=root.querySelector('.xp-page')||root;return data.mode==='detail'?detailMount(R,data.d,ctx):listMount(R,data.l,ctx)}
});

/* ================================================================ list */
function filteredRows(l,st){
  return l.rows.filter(r=>(!st.fs||!st.fs.length||st.fs.indexOf(r.status)>=0)&&(!st.fm||!st.fm.length||st.fm.indexOf(r.model)>=0)&&(!st.inRange||r.inRange>0));
}
function listView(l,ctx){
  const st=ctx.state,k=l.kpi,f=ctx.f;
  const sN=k.statusN,total=k.experiments||1;
  const onDark={running:C.peach,completed:C.olive300,mixed:C.peachDeep,failed:C.terra300,stopped:C.mauve300};
  const parts=['running','completed','mixed','failed'].filter(s=>sN[s]).map(s=>({v:sN[s],color:onDark[s],label:XK.STATUS_LABEL[s],text:sN[s]+' experiment'+(sN[s]>1?'s':'')}));
  const statusChips=Object.keys(sN).map(s=>({v:s,label:(XK.STATUS_LABEL[s]||s)+' '+sN[s]}));
  const rows=filteredRows(l,st);
  const t=l.topWin;
  const body=UI.pageHeader({eyebrow:'Experimentation',title:'Experiments',desc:k.experiments+' experiments across '+l.models.length+' models in '+(f.ws==='all'?'all workspaces':DB.workspaces.find(w=>w.id===f.ws).name)+'. Run counts, GPU hours and spend below cover '+l.win.label.toLowerCase()+'; the table lists every experiment.',
      actions:'<button class="btn" data-reload>'+I('refresh',14)+'Refresh</button>'})+
  '<div class="grid">'+
    UI.kpi({cls:'c4',tone:'slate',lg:true,label:'Experiments',tip:'Experiments in the selected workspace. Status is derived from the runs inside each one.',value:String(k.experiments),
      meta:(sN.running||0)+' running · '+(sN.completed||0)+' completed'+(sN.mixed?' · '+sN.mixed+' mixed':'')+(sN.failed?' · '+sN.failed+' failed':''),extra:'<div class="mt12">'+UI.mbar(parts)+'</div>'+(k.measured?'<div class="mt8" style="font-size:12px;color:var(--on-dark-muted)">'+UI.badge('ink','Measured')+' '+k.measured+' with measured results (PreferenceLab)</div>':'')})+
    UI.kpi({cls:'c2',label:'Runs in range',tip:'Training runs that were active during '+l.win.label.toLowerCase()+'.',value:String(k.runsInRange),meta:'of '+k.runs+' runs in total'})+
    UI.kpi({cls:'c2',label:'Failed runs',tip:'Runs with status failed that were active in this range. A stopped run is not counted as a failure.',value:'<span style="color:'+(k.failedInRange?'var(--terra)':'inherit')+'">'+k.failedInRange+'</span>',meta:k.running+' running now'})+
    UI.kpi({cls:'c2',label:'GPU hours',tip:'Wall-clock hours on GPU devices, prorated to the selected range. CPU runs are not counted.',value:U.n(k.gpuH,1),unit:'h',meta:'CPU runs excluded'})+
    UI.kpi({cls:'c2',label:'Training spend',tip:'Run cost prorated to the selected range. Free Colab runs cost $0.',value:U.usd(k.spend,2),meta:'demo pricing per device'})+

    UI.panel({cls:'c5',tone:'ink',title:'Best run against production',sub:'Difference in percentage points on the same metric. Reference is the production version, or a baseline when none exists',tip:'Each bar is the best completed run minus the production version score on the same evaluation metric. Multiclass experiments are left out because the registry scores them with a different metric.',
      bodyCls:'fill',body:l.comparable.length?'<div class="chart fill" id="ch-delta" style="min-height:'+Math.max(230,l.comparable.length*26+30)+'px"></div>':UI.empty({title:'No comparable experiments',text:'Experiments need a completed run and a production score on the same metric.'})})+
    UI.chartPanel({cls:'c4',id:'ch-activity',h:250,title:'Run activity',sub:'Runs started per '+(l.activity.bucketHours===1?'hour':l.activity.bucketHours===24?'day':l.activity.bucketHours+' hours')+', by outcome',aria:'Stacked bar chart of runs started by status'})+
    (t?UI.panel({cls:'c3',tone:'peach',title:'Strongest improvement',sub:'Largest gain over production',
      body:'<div class="xp-best-name">'+E(t.name)+'</div><div class="xp-best-val">'+XK.ppText(t.delta).replace('−','-')+'<small>'+E(t.metricLabel)+'</small></div><div class="xp-best-ref">'+E(fm(t.metricKey,t.best.value))+' against '+E(t.ref.label)+' '+E(fm(t.metricKey,t.ref.value))+'</div>'+
        '<div class="stat-row"><div class="s"><span>Best run</span><b style="font-size:13px">'+E(t.best.name)+'</b></div><div class="s"><span>Runs</span><b>'+t.runCount+'</b></div><div class="s"><span>Duration</span><b>'+XK.dur(t.best.durSec)+'</b></div></div>'+
        '<div class="hr" style="background:rgba(32,33,43,.15)"></div><div style="font-size:11px;text-transform:uppercase;letter-spacing:.07em;font-weight:650;opacity:.65;margin-bottom:6px">Next best</div>'+
        l.comparable.filter(r=>r!==t&&r.delta>0).slice(0,3).map(r=>'<a class="list-row" style="text-decoration:none;color:inherit;border-color:rgba(32,33,43,.12)" href="#experiments--'+r.id+'"><span class="grow truncate" style="font-size:12.5px">'+E(r.name)+'</span><b class="num" style="font-size:12.5px">'+E(XK.ppText(r.delta).replace('−','-'))+'</b></a>').join('')+
        '<p class="muted" style="font-size:12px;margin-top:10px;line-height:1.45">Differences under about 0.5 pp are within typical run-to-run noise.</p>',
      foot:'<button class="btn sm primary" data-open="'+t.id+'">Open experiment</button>'})
     :UI.panel({cls:'c3',tone:'peach',title:'Strongest improvement',body:'<div class="xp-best-name">No run beats production</div><p class="muted" style="font-size:12.5px;margin-top:6px">No experiment in this workspace has a completed run ahead of its production reference yet.</p>'}))+

    UI.panel({cls:'c12',title:'All experiments',sub:rows.length+' of '+l.rows.length+' shown · click a row to open',flush:true,
      actions:'<div class="xp-chiprow">'+UI.chips([{v:'1',label:'Active in range'}],st.inRange?['1']:[],'inrange')+'</div>',
      body:'<div class="fb" style="margin:0;border:0;border-bottom:1px solid var(--line);border-radius:0;gap:8px 18px"><div class="field"><span class="lab">Status</span><div class="xp-chiprow">'+UI.chips(statusChips,st.fs||[],'fstatus')+'</div></div><div class="field"><span class="lab">Model</span><div class="xp-chiprow">'+UI.chips(l.models.map(m=>({v:m.id,label:m.name,color:m.color})),st.fm||[],'fmodel')+'</div></div>'+((st.fs&&st.fs.length)||(st.fm&&st.fm.length)||st.inRange?'<div class="field"><span class="lab">&nbsp;</span><button class="btn sm" data-clearf>Clear filters</button></div>':'')+'</div><div id="xp-table"></div>'})+
  '</div>';
  return body;
}
function listMount(root,l,ctx){
  const st=ctx.state,rows=filteredRows(l,st);
  /* delta chart (ink panel, diverging bars, percentage points) */
  if(l.comparable.length){
    const items=l.comparable.map(r=>({name:r.name,v:r.delta*100,r}));
    const mx=Math.max(2,Math.ceil(Math.max.apply(null,items.map(i=>Math.abs(i.v)))));
    const B=Ch.base({legend:false,dark:true});
    Ch.mount('#ch-delta',Ch.merge(B,{grid:{left:4,right:44,top:4,bottom:22,containLabel:true},
      xAxis:{type:'value',min:-mx,max:mx,splitNumber:4,axisLabel:{color:'rgba(237,230,218,.62)',formatter:v=>(v>0?'+':v<0?'−':'')+Math.abs(v)},splitLine:{lineStyle:{color:'rgba(237,230,218,.10)'}},axisLine:{show:false},axisTick:{show:false}},
      yAxis:{type:'category',inverse:true,data:items.map(i=>i.name),axisLine:{show:false,onZero:false},axisTick:{show:false},axisLabel:{color:'#EDE6DA',fontSize:11.5,width:150,overflow:'truncate',margin:10}},
      series:[{type:'bar',barWidth:12,data:items.map(i=>({value:+i.v.toFixed(2),itemStyle:{color:i.r.chance?C.terra300:i.v>=0?(i.r===l.topWin?C.peach:C.olive300):C.terra300,borderRadius:i.v>=0?[0,3,3,0]:[3,0,0,3]}})),
        label:{show:true,position:'right',color:'#EDE6DA',fontSize:11,formatter:p=>(p.value>=0?'+':'−')+Math.abs(p.value).toFixed(1)},
        markLine:{silent:true,symbol:'none',animation:false,data:[{xAxis:0,lineStyle:{color:'rgba(237,230,218,.5)',width:1,type:'solid'},label:{show:false}}]}}],
      tooltip:{trigger:'item',formatter:p=>{const r=items[p.dataIndex].r;return '<b>'+E(r.name)+'</b><br>Best run '+E(r.best.name)+': '+fm(r.metricKey,r.best.value)+'<br>'+E(r.ref.label)+': '+fm(r.metricKey,r.ref.value)+'<br>'+XK.ppText(r.delta)+(r.chance?'<br>Chance-level result':'')}}})
      ,{onClick:p=>M.nav('experiments',items[p.dataIndex].r.id)});
  }
  /* activity */
  const a=l.activity,hasAct=['completed','running','failed','stopped'].some(s=>U.sum(a.series[s])>0);
  Ch.mount('#ch-activity',hasAct?Ch.bar({x:a.labels,stack:true,series:[{name:'Completed',data:a.series.completed,color:C.olive},{name:'Running',data:a.series.running,color:C.slate},{name:'Failed',data:a.series.failed,color:C.terra},{name:'Stopped',data:a.series.stopped,color:C.mauve300}],yFmt:v=>String(v),splitNumber:3,barMaxWidth:26,xInterval:a.labels.length>30?6:'auto'}):null,hasAct?{}:{empty:{title:'No runs started in this range',text:'Choose a longer range to see earlier runs.'}});
  /* table */
  const cols=[
    {key:'name',label:'Experiment',width:'210px',render:r=>'<span class="name">'+E(r.name)+'</span> '+(r.measured?UI.badge('ink','Measured'):'')+'<span class="sub mono">'+E(r.id)+'</span>',sort:r=>r.name,text:r=>r.name+' '+r.id},
    {key:'modelName',label:'Model · architecture',render:r=>'<span class="row gap8" style="display:inline-flex;align-items:flex-start"><span style="margin-top:4px">'+UI.modelDot(r.model)+'</span><span><span class="name">'+E(r.modelName)+'</span><span class="sub">'+E(r.arch)+'</span></span></span>',sort:r=>r.modelName,text:r=>r.modelName+' '+r.arch},
    {key:'dataset',label:'Dataset · version',render:r=>E(r.dataset)+'<span class="sub mono">'+(r.datasetKind==='commit'?'commit ':'')+E(r.datasetVer)+'</span>',sort:r=>r.dataset,text:r=>r.dataset+' '+r.datasetVer},
    {key:'status',label:'Training status',cls:'nowrap',render:r=>expStatus(r.status)+(r.chance?'<span class="sub" style="color:var(--terra-700)">Chance-level result</span>':'<span class="sub">'+r.runCount+' run'+(r.runCount===1?'':'s')+(r.counts.failed?' · '+r.counts.failed+' failed':'')+(r.counts.stopped?' · '+r.counts.stopped+' stopped':'')+'</span>'),sort:r=>r.status,text:r=>r.status},
    {key:'best',label:'Primary metric · best run',align:'r',cls:'nowrap',render:r=>r.best?'<b class="num" style="'+(r.chance?'color:var(--terra-700)':'')+'">'+E(fm(r.metricKey,r.best.value))+'</b> '+(r.delta==null?'':UI.delta({cur:r.best.value,prev:r.ref.value,mode:'pp',good:r.higher?'up':'down',prevText:r.ref.label+' '+fm(r.metricKey,r.ref.value)}))+'<span class="sub">'+E(r.metricLabel)+(r.ref?' vs '+E(r.ref.label.replace('Longer-answer-wins baseline','baseline')):'')+'</span>':'<span class="faint">No completed run</span>',sort:r=>r.best?r.best.value:null,text:r=>r.best?fm(r.metricKey,r.best.value):''},
    {key:'dur',label:'Duration · best / total',align:'r',cls:'nowrap',render:r=>r.bestDurSec==null?'<span class="faint">—</span>':XK.dur(r.bestDurSec)+'<span class="sub">of '+XK.dur(r.totalDurSec)+' total</span>',sort:r=>r.bestDurSec,text:r=>r.bestDurSec==null?'':XK.dur(r.bestDurSec)+' / '+XK.dur(r.totalDurSec)},
    {key:'created',label:'Created · owner',cls:'nowrap',render:r=>U.dateY(r.created)+'<span class="sub">'+E(personName(r.owner))+'</span>',sort:r=>r.created,text:r=>U.dateY(r.created)+' '+personName(r.owner)}
  ];
  UI.table(root.querySelector('#xp-table'),{id:'xp-list',columns:cols,rows:rows,pageSize:8,exportName:'meridian-experiments',initialSort:{key:'created',dir:'desc'},search:{placeholder:'Search experiments, models, datasets'},onRowClick:r=>M.nav('experiments',r.id),
    empty:{icon:'experiments',title:'No experiments match',text:'Clear a filter or choose another workspace.'}});
  const tg=(arr,v)=>{arr=(arr||[]).slice();const i=arr.indexOf(v);i>=0?arr.splice(i,1):arr.push(v);return arr};
  UI.on(root,'click','[data-fstatus]',(e,t)=>ctx.setState({fs:tg(ctx.state.fs,t.dataset.fstatus)}));
  UI.on(root,'click','[data-fmodel]',(e,t)=>ctx.setState({fm:tg(ctx.state.fm,t.dataset.fmodel)}));
  UI.on(root,'click','[data-inrange]',()=>ctx.setState({inRange:!ctx.state.inRange}));
  UI.on(root,'click','[data-clearf]',()=>ctx.setState({fs:[],fm:[],inRange:false}));
  UI.on(root,'click','[data-open]',(e,t)=>M.nav('experiments',t.dataset.open));
  UI.on(root,'click','[data-reload]',()=>ctx.reload());
}

/* ================================================================ detail */
function tabState(ctx,d){
  const st=ctx.state,seg=(ctx.param||'').split('--'),key=d.exp.id;
  if(st.tabFor!==key){
    st.tabFor=key;st.tab=TAB_IDS.indexOf(seg[1])>=0?seg[1]:'overview';
    st.sel=st.sel||{};
    if(M.hint&&M.hint.compare){st.sel[key]=M.hint.compare.filter(id=>d.runs.some(r=>r.id===id));st.tab='compare';M.hint=null}
    else if(seg[1]==='compare'&&!(st.sel[key]||[]).length)st.sel[key]=autoPick(d);
  }
  return st.tab||'overview';
}
function autoPick(d){const hi=d.exp.higher;return d.runs.filter(r=>r.status==='completed'&&r.metric!=null).sort((a,b)=>hi?b.metric-a.metric:a.metric-b.metric).slice(0,3).map(r=>r.id)}
function selOf(ctx,d){const s=(ctx.state.sel||{})[d.exp.id]||[];return s.filter(id=>d.runs.some(r=>r.id===id))}

function detailView(d,ctx){
  if(d.missing)return UI.pageHeader({eyebrow:'Experimentation',title:'Experiment not found',desc:'No experiment has the id "'+d.id+'".'})+UI.empty({icon:'experiments',title:'Unknown experiment',text:'It may have been removed. Return to the list to choose another.',action:'<a class="btn mt8" href="#experiments">Back to experiments</a>'});
  const tab=tabState(ctx,d),x=d.exp,m=d.model,sm=d.summary,sel=selOf(ctx,d);
  const dsn=d.dataset;
  const head='<a class="link xp-back" href="#experiments">'+I('chevronLeft',14)+'Back to all experiments</a>'+
    UI.pageHeader({eyebrow:'Experimentation',title:x.name,desc:x.desc,actions:'<button class="btn" data-exportruns>'+I('download',14)+'Export runs</button>'+(tab!=='compare'?'<button class="btn primary" data-gocompare>'+I('compare',14)+'Compare'+(sel.length?' ('+sel.length+')':'')+'</button>':'')})+
    '<div class="xp-meta">'+expStatus(sm.status)+(sm.chance?UI.badge('crit','Chance-level result'):'')+(x.measured?UI.badge('ink','Measured','check'):'')+'<span class="sep"></span>'+
      '<span>Model <a class="link" href="#model-registry--'+m.id+'"><b>'+E(m.name)+'</b></a></span><span>Architecture <b>'+E(x.arch)+'</b></span><span>Dataset <b>'+E(dsn.name)+'</b> <span class="mono">'+E(dsn.ver)+'</span></span><span>Owner <b>'+E(personName(x.owner))+'</b></span><span>Created <b>'+U.dateY(x.created)+'</b></span><span class="mono">'+E(x.id)+'</span></div>'+
    UI.tabs(TABS.map(t=>({id:t[0],label:t[1],count:t[0]==='compare'&&sel.length?sel.length:t[0]==='checkpoints'?ckptRows(d).length:t[0]==='overview'?d.runs.length:null})),tab,'tab');
  const fn={overview:overviewView,curves:curvesView,hparams:hparamsView,checkpoints:checkpointsView,lineage:lineageView,notes:notesView,compare:compareView}[tab];
  return head+fn(d,ctx);
}

/* ---------------- overview */
function bestCard(d){
  const b=d.best,x=d.exp;
  if(!b)return UI.panel({cls:'c4',title:'Best run',sub:'No completed run yet',body:UI.empty({icon:'runs',title:'Nothing to rank',text:d.runs.some(r=>r.status==='running')?'Runs are still in progress. The best run appears when one completes.':'No run finished with a metric.'})});
  const ref=d.ref,ru=d.runs.filter(r=>r.status==='completed'&&r.metric!=null&&r!==b).sort((p,q)=>x.higher?q.metric-p.metric:p.metric-q.metric)[0];
  return UI.panel({cls:'c4',tone:'peach',title:d.summary.chance?'Best run, still at chance level':'Best run',sub:'Highest '+x.metricLabel+' among completed runs',actions:'<button class="btn sm" data-openrun="'+b.id+'">Open run</button>',
    body:'<div class="xp-best-name">'+E(b.name)+(b.measured?' '+UI.badge('ink','Measured'):'')+'</div><div class="xp-best-val">'+E(fm(x.metricKey,b.metric))+'<small>'+E(x.metricLabel)+'</small></div>'+
      (ref?'<div class="xp-best-ref">'+UI.delta({cur:b.metric,prev:ref.value,mode:'pp',good:x.higher?'up':'down',prevText:ref.label+' '+fm(x.metricKey,ref.value)})+'<span>vs '+E(ref.label)+' '+E(fm(x.metricKey,ref.value))+'</span></div>':'<div class="xp-best-ref muted">No production reference for this metric.</div>')+
      hpTags(b.hp,6)+
      '<div class="stat-row mt12"><div class="s"><span>Duration</span><b>'+XK.dur(b.durSec)+'</b></div><div class="s"><span>Cost</span><b>'+(b.cost>0?U.usd(b.cost):'Free')+'</b></div><div class="s"><span>Device</span><b style="font-size:13px">'+E(b.device)+'</b></div></div>'+
      (ru?'<div class="hr" style="background:rgba(32,33,43,.15)"></div><p style="font-size:12.5px;line-height:1.5">Runner-up <b>'+E(ru.name)+'</b> ('+E(fm(x.metricKey,ru.metric))+') is '+(Math.abs(b.metric-ru.metric)*100).toFixed(1)+' pp behind'+(Math.abs(b.metric-ru.metric)<.005?', inside typical run-to-run noise':'')+'.</p>':'')});
}
function storyPanel(d){
  if(!d.exp.measured)return '';
  const rs=d.runs,li=(n,t)=>'<li><span class="n">'+n+'</span><div>'+t+'</div></li>';
  const lab=(t)=>'<div class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:.07em;font-weight:650;margin-bottom:8px">'+t+'</div>';
  const v1m=DB.run('run-pl-v1-main'),v2m=DB.run('run-pl-v2-main'),v2g=DB.run('run-pl-v2-gate');
  if(d.summary.chance){
    const done=rs.filter(r=>r.metric!=null),stopped=rs.find(r=>r.status==='stopped');
    return UI.panel({cls:'c12',tone:'ink',title:'Why this experiment failed, and what it shows',sub:'A Bradley-Terry loss of exactly ln 2 = 0.6931 means the model scores both answers of every pair the same. Both finished runs sat on that value.',
      body:'<div class="grid" style="gap:20px"><div class="c7"><ol class="xp-story" style="list-style:none">'+
        li(1,'<b>Loss pinned at ln 2.</b> Training and validation loss stayed at 0.6931: the reward head never separated the chosen from the rejected answer. This is measured, not illustrative.')+
        li(2,'<b>Accuracy at chance.</b> '+done.map(r=>E(r.name)+' scored '+U.pct(r.metric,1)).join(' and ')+' on held-out pairs. A coin flip scores 50%, and a rule that always prefers the longer answer scores 60.1%.')+
        li(3,'<b>Rewards were quantised.</b> bf16 was emulated on a T4 GPU, so rewards snapped to multiples of 2<sup>-10</sup> and nearly every pair tied. Margins sat at ±0.0009765625.')+
        li(4,'<b>Nothing stopped the run.</b> There was no collapse guard, so the main run used about 85 minutes of free-tier GPU time before the result showed it had learned nothing.')+
        li(5,'<b>'+E(stopped?stopped.name:'The 30k run')+' never finished.</b> It was stopped without a result and is not counted as a score.')+'</ol></div>'+
        '<div class="c5">'+lab('What changed in v2')+(v2m&&v1m?UI.kv([['Precision',E(v1m.hp.precision)+' → '+E(v2m.hp.precision),1],['Pooling',E(v1m.hp.pooling)+' → '+E(v2m.hp.pooling),1],['Learning rate',XK.hpFmt('learning_rate',v1m.hp.learning_rate)+' → '+XK.hpFmt('learning_rate',v2m.hp.learning_rate)+' (head '+XK.hpFmt('learning_rate',v2m.hp.head_lr)+')',1],['Guards','Learning gate on 3,000 pairs and a not-learning check added'],['Test accuracy',U.pct(v1m.metric,1)+' → '+U.pct(v2m.final,1),1]])+'<a class="btn sm mt12" href="#experiments--exp-pl-v2">Open reward model v2</a>':'')+'</div></div>'});
  }
  return UI.panel({cls:'c12',tone:'ink',title:'What worked',sub:'v2 learned a usable reward signal after the failed v1 attempt. Final values are measured; curve shapes are illustrative.',
    body:'<div class="grid" style="gap:20px"><div class="c7"><ol class="xp-story" style="list-style:none">'+
      li(1,'<b>Learning gate first.</b> The 3,000-pair gate run reached '+(v2g?U.pct(v2g.valAcc,1):'—')+' validation accuracy in '+(v2g?XK.dur(v2g.durSec):'—')+' (test '+(v2g?U.pct(v2g.metric,1):'—')+' on a noisy 500-pair sample), which showed the pipeline learns before the main run started.')+
      li(2,'<b>Measured result.</b> '+(v2m?E(v2m.name)+' scored '+U.pct(v2m.final,1)+' on 2,339 test pairs, test loss '+v2m.testLoss.toFixed(3)+', ECE '+v2m.ece.toFixed(3)+', mean margin '+v2m.margin.toFixed(2)+'. The longer-answer-wins baseline scores 60.1%, so the model is '+((v2m.final-.601)*100).toFixed(1)+' pp ahead of a trivial rule.':''))+
      li(3,'<b>Final model.</b> main_10k is the final model for this project. Validation accuracy ('+(v2m?U.pct(v2m.valAcc,1):'—')+') is a little higher than test accuracy, as expected when a checkpoint is picked on validation.')+'</ol></div>'+
      '<div class="c5">'+lab('Against v1')+(v1m&&v2m?UI.kv([['Test accuracy',U.pct(v1m.metric,1)+' → '+U.pct(v2m.final,1),1],['Loss',XK.LN2.toFixed(4)+' → '+v2m.testLoss.toFixed(3),1],['Precision',E(v1m.hp.precision)+' → '+E(v2m.hp.precision),1]])+'<a class="btn sm mt12" href="#experiments--exp-pl-v1">Open failed v1</a>':'')+'</div></div>'});
}
function overviewView(d,ctx){
  const x=d.exp,sm=d.summary,c=sm.counts,sel=selOf(ctx,d);
  const parts=['completed','running','failed','stopped'].filter(s=>c[s]).map(s=>({v:c[s],color:XK.STATUS_COLOR[s],label:XK.STATUS_LABEL[s],text:c[s]+' run'+(c[s]>1?'s':'')}));
  const gpuH=U.sum(d.runs.filter(r=>r.gpu).map(r=>r.durSec/3600));
  return '<div class="grid">'+bestCard(d)+
    UI.panel({cls:'c3',title:'Run outcomes',sub:d.runs.length+' runs',body:UI.mbar(parts)+'<div class="mt12"><div class="legend-row" style="flex-direction:column;gap:6px">'+parts.map(p=>'<span><i style="background:'+p.color+'"></i>'+E(p.label)+' <b style="color:var(--text)">'+p.v+'</b></span>').join('')+'</div></div>'+
      '<div class="hr"></div>'+UI.kv([['Total training',XK.dur(sm.totalDurSec)],['GPU hours',gpuH?gpuH.toFixed(1)+' h':'none (CPU only)'],['Total cost',sm.totalCost>0?U.usd(sm.totalCost):'Free compute'],['Spread',sm.spread!=null?(sm.spread*100).toFixed(1)+' pp between best and worst':'n/a']])})+
    UI.chartPanel({cls:'c5',id:'ch-ranks',h:230,title:'Final metric by run',sub:x.metricLabel+' of completed runs'+(d.ref?' against '+d.ref.label:''),aria:'Bar chart of the final metric per run'})+
    storyPanel(d)+
    UI.panel({cls:'c12',title:'Runs',sub:'Tick two or more completed runs to compare them side by side',flush:true,
      actions:'<button class="btn sm primary" data-gocompare '+(sel.length<2?'aria-disabled="true"':'')+'>'+I('compare',13)+'<span id="cmp-lbl">Compare'+(sel.length?' ('+sel.length+')':'')+'</span></button>',body:'<div id="xp-runs"></div>'})+
    '</div>';
}
function overviewMount(root,d,ctx){
  const x=d.exp,sel=new Set(selOf(ctx,d));
  const rs=d.runs.filter(r=>r.metric!=null).sort((a,b)=>x.higher?b.metric-a.metric:a.metric-b.metric);
  if(rs.length){
    const vals=rs.map(r=>r.metric).concat(d.ref?[d.ref.value]:[]),lo=Math.min.apply(null,vals),hi=Math.max.apply(null,vals),pad=Math.max((hi-lo)*.3,.01);
    const mn=Math.max(0,Math.floor((lo-pad)*100)/100),mx=Math.min(1,Math.ceil((hi+pad)*100)/100);
    Ch.mount('#ch-ranks',Ch.merge(Ch.base({legend:false}),{grid:{left:10,right:56,top:14,bottom:6,containLabel:true},
      xAxis:{type:'value',min:mn,max:mx,axisLabel:{color:C.axis,formatter:v=>x.metricKey==='pairAcc'?Math.round(v*100)+'%':v.toFixed(2)},splitLine:{lineStyle:{color:C.grid}},axisLine:{show:false},axisTick:{show:false},splitNumber:4},
      yAxis:{type:'category',inverse:true,data:rs.map(r=>r.name),axisLine:{show:false},axisTick:{show:false},axisLabel:{color:C.ink,fontSize:12,width:130,overflow:'truncate'}},
      series:[{type:'bar',barWidth:14,data:rs.map(r=>({value:r.metric,itemStyle:{color:r.color,borderRadius:[0,3,3,0],borderColor:r.isBest?C.peachDeep:undefined,borderWidth:r.isBest?2:0}})),label:{show:true,position:'right',color:C.ink,fontSize:11.5,formatter:p=>fm(x.metricKey,p.value)},
        markLine:d.ref?{silent:true,symbol:'none',animation:false,data:[{xAxis:d.ref.value,lineStyle:{color:C.terra,type:'dashed',width:1.4},label:{formatter:d.ref.label,position:'start',color:C.terra,fontSize:11,distance:4}}]}:undefined}],
      tooltip:{trigger:'item',formatter:p=>{const r=rs[p.dataIndex];return '<b>'+E(r.name)+'</b><br>'+E(x.metricLabel)+': '+fm(x.metricKey,r.metric)+(r.status==='running'?' (latest, in progress)':'')+'<br>'+XK.dur(r.durSec)+' · '+(r.cost>0?U.usd(r.cost):'free compute')}}}),{onClick:p=>M.nav('training-runs',rs[p.dataIndex].id)});
  }else Ch.mount('#ch-ranks',null,{empty:{title:'No finished run',text:'A bar appears for each run that reports a final metric.'}});
  const cols=[
    {key:'name',label:'Run',render:r=>'<span class="row gap8" style="display:inline-flex;align-items:flex-start"><i class="xp-sw" style="background:'+r.color+';margin-top:5px"></i><span><span class="name">'+E(r.name)+'</span> '+(r.isBest?UI.badge('peach','Best'):'')+(r.measured?' '+UI.badge('ink','Measured'):'')+'<span class="sub mono">'+E(r.id)+'</span></span></span>',sort:r=>r.name,text:r=>r.name+' '+r.id},
    {key:'status',label:'Status',render:r=>runStatus(r)+(r.status==='running'?'<span class="sub">'+Math.round(r.progress*100)+'% · epoch '+r.epochsDone+'/'+r.epochs+'</span>':''),sort:r=>r.status,text:r=>r.status},
    {key:'metric',label:x.metricLabel,align:'r',render:r=>{if(r.metric==null)return '<span class="faint">—</span>';const ch=XK.chance(r.metricKey,r.metric);return '<b class="num" style="'+(ch?'color:var(--terra-700)':'')+'">'+E(fm(r.metricKey,r.metric))+'</b>'+(r.status==='running'?'<span class="sub">latest</span>':ch?'<span class="sub" style="color:var(--terra-700)">chance level</span>':'')},sort:r=>r.metric,text:r=>r.metric==null?'':fm(r.metricKey,r.metric)},
    {key:'ftr',label:'Train loss',align:'r',render:r=>r.finalTrain!=null?r.finalTrain.toFixed(3):'<span class="faint" data-tip="'+(r.curveKind==='illustrative'?'Curve shape is illustrative for this measured run':'No curve recorded')+'">—</span>',sort:r=>r.finalTrain,text:r=>r.finalTrain==null?'':r.finalTrain.toFixed(3)},
    {key:'fva',label:'Val loss',align:'r',render:r=>r.finalVal!=null?r.finalVal.toFixed(3):'<span class="faint">—</span>',sort:r=>r.finalVal,text:r=>r.finalVal==null?'':r.finalVal.toFixed(3)},
    {key:'hp',label:'Hyperparameters',sortable:false,render:r=>hpTags(r.hp,4),text:r=>Object.keys(r.hp).map(k=>k+'='+r.hp[k]).join(' ')},
    {key:'dur',label:'Duration',align:'r',render:r=>XK.dur(r.durSec),sort:r=>r.durSec,text:r=>XK.dur(r.durSec)},
    {key:'cost',label:'Cost',align:'r',render:r=>r.cost>0?U.usd(r.cost):'<span class="faint">free</span>',sort:r=>r.cost,text:r=>r.cost.toFixed(2)},
    {key:'device',label:'Device',render:r=>E(r.device)+'<span class="sub">'+E(ENV(r.env))+'</span>',sort:r=>r.device,text:r=>r.device}
  ];
  UI.table(root.querySelector('#xp-runs'),{id:'xp-runs-'+x.id,columns:cols,rows:d.runs,pageSize:8,selectable:true,selected:sel,exportName:'meridian-'+x.id+'-runs',initialSort:{key:'metric',dir:x.higher?'desc':'asc'},search:{placeholder:'Filter runs'},
    onRowClick:r=>M.nav('training-runs',r.id),
    onSelect:(rows,set)=>{ctx.state.sel=ctx.state.sel||{};ctx.state.sel[x.id]=Array.from(set);const n=set.size,l=root.querySelector('#cmp-lbl');if(l)l.textContent='Compare'+(n?' ('+n+')':'');root.querySelectorAll('[data-gocompare]').forEach(b=>b.setAttribute('aria-disabled',n<2?'true':'false'));const cc=root.querySelector('[data-tab="compare"] .count');if(cc)cc.textContent=n}});
}

/* ---------------- curves */
function curvesView(d,ctx){
  const off=((ctx.state.off||{})[d.exp.id])||[],active=d.runs.filter(r=>off.indexOf(r.id)<0&&r.curveKind!=='none').map(r=>r.id);
  const prov=d.curveProv,illus=prov.indexOf('illustrative')>=0,flat=prov.indexOf('measured-final')>=0,none=d.runs.filter(r=>r.curveKind==='none');
  const unit=XK.xUnit({exp:d.exp.id}).toLowerCase();
  const notes=[];
  if(flat)notes.push('Loss is flat at ln 2 = 0.6931 for the failed v1 runs. That value is measured; the 20 steps on the x axis are drawn for display.');
  if(illus)notes.push('Curve shapes for the measured v2 runs are illustrative (dashed). Only the final accuracy, test loss, ECE and margin are measured.');
  if(flat||illus)notes.push('The accuracy trend and learning-rate path are drawn to end at the measured final value; they are not logged curves.');
  if(none.length)notes.push(none.map(r=>r.name).join(', ')+' produced no curve: the run never finished.');
  return '<div class="fb"><div class="field grow"><span class="lab">Legend and run toggles (click a run to hide it)</span><div class="xp-chiprow">'+UI.chips(d.runs.map(r=>({v:r.id,label:r.name+(r.curveKind==='none'?' (no curve)':''),color:r.color})),active,'runtog')+'</div></div></div>'+
    (notes.length?'<div class="callout mt8" style="margin:-4px 0 16px">'+I('info',15)+'<div>'+notes.map(E).join(' ')+'</div></div>':'')+
    '<div class="grid">'+
    UI.chartPanel({cls:'c6',id:'ch-train',h:280,title:'Training loss',sub:'Per '+unit+(illus?' · illustrative shape for measured runs':''),aria:'Training loss per run'})+
    UI.chartPanel({cls:'c6',id:'ch-val',h:280,title:'Validation loss',sub:'Per '+unit+(illus?' · illustrative shape for measured runs':''),aria:'Validation loss per run'})+
    UI.chartPanel({cls:'c6',id:'ch-met',h:280,title:'Evaluation metric trend',sub:d.exp.metricLabel+' per '+unit+(d.ref?' · dashed line is '+d.ref.label:''),aria:'Evaluation metric per run'})+
    UI.chartPanel({cls:'c6',id:'ch-lr',h:280,title:'Learning-rate schedule',sub:'Learning rate per '+unit+', log scale · warm-up then decay (linear) or cosine',aria:'Learning rate schedule per run'})+'</div>';
}
function curvesMount(root,d,ctx){
  const off=((ctx.state.off||{})[d.exp.id])||[];
  const runs=d.runs.filter(r=>off.indexOf(r.id)<0),x=d.exp;
  const ln2=x.measured?[{y:XK.LN2,label:'ln 2 = 0.6931 (random guessing)',color:C.terra}]:undefined;
  const lossFmt=v=>v.toFixed(3),empty={empty:{title:'No curve to show',text:'Turn a run on above, or open a run that finished.'}};
  const mk=(sel,field,o)=>{const op=XK.curveOption(runs,field,o);Ch.mount(sel,op,op?{}:empty)};
  mk('#ch-train','train',{yFmt:lossFmt,markLines:ln2,legend:false,dashed:r=>r.curveKind==='illustrative'});
  mk('#ch-val','val',{yFmt:lossFmt,markLines:ln2,legend:false,dashed:r=>r.curveKind==='illustrative'});
  const mlines=[];if(d.ref)mlines.push({y:d.ref.value,label:d.ref.label,color:C.terra,pos:'insideStartTop'});if(x.metricKey==='pairAcc')mlines.push({y:.5,label:'Chance 50%',color:C.mauve300,pos:'insideEndBottom'});
  mk('#ch-met','metric',{yFmt:v=>x.metricKey==='pairAcc'?U.pct(v,1):v.toFixed(3),markLines:mlines.length?mlines:undefined,legend:false,dashed:r=>r.curveKind==='illustrative'||r.curveKind==='measured-final'});
  {const op=XK.curveOption(runs,'lr',{yFmt:v=>v>=1?String(+v.toPrecision(2)):v>=.01?String(+v.toPrecision(2)):v.toExponential(0).replace('e-','e−'),legend:false,scale:false});if(op){op.yAxis.type='log';op.yAxis.min=undefined;op.yAxis.max=undefined;op.yAxis.splitNumber=4}Ch.mount('#ch-lr',op,op?{}:empty)}
  UI.on(root,'click','[data-runtog]',(e,t)=>{const o=ctx.state.off=ctx.state.off||{},cur=(o[x.id]||[]).slice(),i=cur.indexOf(t.dataset.runtog);i>=0?cur.splice(i,1):cur.push(t.dataset.runtog);o[x.id]=cur;ctx.rerender()});
}

/* ---------------- hyperparameters */
function hpKeys(d){return U.uniq([].concat.apply([],d.runs.map(r=>Object.keys(r.hp))))}
function groupRuns(d,key){
  const rs=d.runs.filter(r=>r.metric!=null&&r.status==='completed');
  const val=r=>key==='device'?r.device:key==='env'?ENV(r.env):key==='lrSchedule'?r.lrSchedule:r.hp[key];
  const vals=rs.map(val),nums=vals.every(v=>typeof v==='number'),uniq=U.uniq(vals);
  if(!nums||uniq.length<=4){const keys=nums?uniq.sort((a,b)=>a-b):uniq;return keys.map(k=>({label:key+' '+(nums?XK.hpFmt(key,k):k),runs:rs.filter(r=>val(r)===k)}))}
  const s=rs.slice().sort((a,b)=>val(a)-val(b)),n=s.length,cut=[Math.ceil(n/3),Math.ceil(2*n/3)];
  return [s.slice(0,cut[0]),s.slice(cut[0],cut[1]),s.slice(cut[1])].filter(g=>g.length).map((g,i)=>({label:['low','mid','high'][i]+' '+key+' ('+XK.hpFmt(key,val(g[0]))+(g.length>1?' to '+XK.hpFmt(key,val(g[g.length-1])):'')+')',runs:g}));
}
function hparamsView(d,ctx){
  const keys=hpKeys(d),gopts=keys.concat(['device','env']).filter(k=>k!=='epochs');
  const grp=(ctx.state.grp&&gopts.indexOf(ctx.state.grp)>=0)?ctx.state.grp:(keys.find(k=>/learning_rate/.test(k))||gopts[0]);
  ctx.state.grpUsed=grp;
  const rows=[];
  keys.forEach(k=>{const vs=d.runs.map(r=>r.hp[k]);const diff=U.uniq(vs.map(v=>JSON.stringify(v))).length>1;rows.push({k,vs,diff})});
  const meta=[['Learning-rate schedule',r=>r.lrSchedule],['Random seed',r=>r.seed],['Device',r=>r.device],['Planned '+XK.xUnit({exp:d.exp.id}).toLowerCase()+'s',r=>r.epochs],['Environment',r=>ENV(r.env)]];
  const mrows=meta.map(([lab,fn])=>{const vs=d.runs.map(fn);return{k:lab,vs,diff:U.uniq(vs.map(String)).length>1}});
  const th='<th>Setting</th>'+d.runs.map(r=>'<th><span class="xp-rt"><i class="xp-sw" style="background:'+r.color+'"></i>'+E(r.name)+'</span></th>').join('');
  const body=rows.map(r=>'<tr class="'+(r.diff?'':'xp-same')+'"><td class="k">'+E(r.k)+'</td>'+r.vs.map(v=>'<td class="v '+(r.diff?'xp-diff':'')+'">'+E(XK.hpFmt(r.k,v))+'</td>').join('')+'</tr>').join('')+
    '<tr class="sec"><td colspan="'+(d.runs.length+1)+'">Run setup</td></tr>'+mrows.map(r=>'<tr class="'+(r.diff?'':'xp-same')+'"><td class="k">'+E(r.k)+'</td>'+r.vs.map(v=>'<td class="v '+(r.diff?'xp-diff':'')+'">'+E(v)+'</td>').join('')+'</tr>').join('');
  return '<div class="fb" style="padding:8px 12px"><div class="xp-chiprow"><span class="muted" style="font-size:12px;font-weight:600">Runs</span>'+UI.legendRow(d.runs.map(r=>({color:r.color,label:r.name}))).replace('class="legend-row"','class="legend-row" style="gap:6px 16px"')+'</div></div><div class="grid">'+
    UI.panel({cls:'c12',title:'Configuration',sub:'Highlighted rows differ between runs; greyed rows are identical in every run',flush:true,body:'<div class="tbl-wrap"><table class="xp-cfg"><thead><tr>'+th+'</tr></thead><tbody>'+body+'</tbody></table></div>'})+
    UI.chartPanel({cls:'c7',id:'ch-par',h:300,title:'Parallel coordinates',sub:'Each line is a run, coloured as elsewhere. Settings that differ, then the final '+d.exp.metricLabel,tip:'Follow a line across the axes to see which combination of settings produced which result. Drag on an axis to brush a range.',aria:'Parallel coordinates of hyperparameters and metric'})+
    UI.chartPanel({cls:'c5',id:'ch-lrs',h:300,title:'Metric against learning rate',sub:d.exp.metricLabel+' by learning rate, log scale'+(d.ref?'. Dashed line: '+d.ref.label:''),aria:'Scatter of metric against learning rate'})+
    UI.chartPanel({cls:'c6',id:'ch-box1',h:260,title:'Metric by architecture',sub:'Final '+d.exp.metricLabel+' of completed runs in each experiment for this model. Current experiment in mauve',aria:'Box plot of the metric per experiment'})+
    UI.panel({cls:'c6',title:'Metric by group',sub:'Completed runs of this experiment grouped by a setting',actions:UI.select({id:'xp-grp',options:gopts.map(k=>({v:k,label:'Group by '+k})),value:grp,attr:'grp'}),bodyCls:'fill',body:'<div class="chart fill" id="ch-box2" style="min-height:236px"></div>'})+'</div>';
}
function hparamsMount(root,d,ctx){
  const x=d.exp,rs=d.runs.filter(r=>r.metric!=null);
  const lrKey=hpKeys(d).find(k=>/learning_rate/.test(k));
  /* parallel coordinates */
  const keys=hpKeys(d).filter(k=>new Set(rs.map(r=>JSON.stringify(r.hp[k]))).size>1).slice(0,6);
  if(rs.length>=2&&keys.length){
    const axes=keys.map((k,i)=>{const vals=rs.map(r=>r.hp[k]),num=vals.every(v=>typeof v==='number'),log=/learning_rate|_lr$/.test(k);
      const base={dim:i,name:k.replace('learning_rate','lr'),nameLocation:'end',nameTextStyle:{color:C.ink,fontSize:11.5,fontWeight:600},axisLabel:{color:C.axis,fontSize:10.5,formatter:v=>typeof v==='number'?XK.hpFmt(k,v):v},axisLine:{lineStyle:{color:C.line}},axisTick:{show:false}};
      if(num&&log){const lo=Math.min.apply(null,vals),hi=Math.max.apply(null,vals);return Object.assign(base,{type:'log',min:lo/1.6,max:hi*1.6})}
      if(num){const lo=Math.min.apply(null,vals),hi=Math.max.apply(null,vals),p=(hi-lo)*.1||1;return Object.assign(base,{type:'value',min:lo-p,max:hi+p})}
      return Object.assign(base,{type:'category',data:U.uniq(vals.map(String))});});
    const mv=rs.map(r=>r.metric),lo=Math.min.apply(null,mv),hi=Math.max.apply(null,mv),pd=(hi-lo)*.15||.01;
    axes.push({dim:keys.length,name:x.metricLabel,nameLocation:'end',type:'value',min:lo-pd,max:hi+pd,nameTextStyle:{color:C.ink,fontSize:11.5,fontWeight:600},axisLabel:{color:C.axis,fontSize:10.5,formatter:v=>x.metricKey==='pairAcc'?U.pct(v,1):v.toFixed(3)},axisLine:{lineStyle:{color:C.peachDeep,width:2}},axisTick:{show:false}});
    Ch.mount('#ch-par',Ch.merge(Ch.base({legend:false}),{parallel:{left:36,right:56,top:44,bottom:18,parallelAxisDefault:{areaSelectStyle:{width:14,color:Ch.rgba(C.peachDeep,.25),borderColor:C.peachDeep}}},parallelAxis:axes,
      series:[{type:'parallel',smooth:false,lineStyle:{width:2,opacity:.9},inactiveOpacity:.12,activeOpacity:1,data:rs.map(r=>({name:r.name,value:keys.map(k=>typeof r.hp[k]==='number'?r.hp[k]:String(r.hp[k])).concat(r.metric),lineStyle:{color:r.color,width:r.isBest?3.6:2}}))}],
      tooltip:{trigger:'item',formatter:p=>{const r=rs.find(z=>z.name===p.name);return '<b>'+E(p.name)+'</b>'+(r&&r.isBest?' (best)':'')+'<br>'+keys.map((k,i)=>E(k)+': '+E(typeof p.value[i]==='number'?XK.hpFmt(k,p.value[i]):p.value[i])).join('<br>')+'<br>'+E(x.metricLabel)+': '+fm(x.metricKey,p.value[keys.length])}}}));
  }else Ch.mount('#ch-par',null,{empty:{title:'Nothing to compare yet',text:rs.length<2?'At least two runs with a final metric are needed.':'All runs share the same settings, so there is no axis to plot.'}});
  /* scatter metric vs lr */
  if(lrKey&&rs.length){
    const op=Ch.scatter({series:rs.map(r=>({name:r.name,data:[[r.hp[lrKey],r.metric]],color:r.color,size:r.isBest?15:10,opacity:.85})),xName:'Learning rate (log scale)',yName:x.metricLabel,xFmt:v=>v>=.01?String(v):v.toExponential(0).replace('e-','e−'),yFmt:v=>x.metricKey==='pairAcc'?U.pct(v,0):v.toFixed(3),lines:d.ref?[{y:d.ref.value,color:C.terra}]:undefined,legend:false,
      tooltipFmt:p=>'<b>'+E(p.seriesName)+'</b><br>lr '+XK.hpFmt(lrKey,p.value[0])+'<br>'+E(x.metricLabel)+' '+fm(x.metricKey,p.value[1])});
    op.xAxis.type='log';op.xAxis.scale=undefined;
    Ch.mount('#ch-lrs',op);
  }else Ch.mount('#ch-lrs',null,{empty:{title:'No learning rate recorded',text:'This experiment has no learning_rate setting to plot.'}});
  /* box: per experiment of this model */
  const sib=d.siblings;
  if(sib.length){
    Ch.mount('#ch-box1',Ch.box({categories:sib.map(s=>s.arch),boxes:sib.map(s=>quart(s.values)),colors:sib.map(s=>s.current?C.mauve:C.olive300),yFmt:v=>x.metricKey==='pairAcc'?U.pct(v,0):v.toFixed(3),scale:true,xFmt:v=>v.length>16?v.slice(0,15)+'…':v,xInterval:0,name:x.metricLabel}),{onClick:p=>{const s=sib[p.dataIndex];if(s&&!s.current)M.nav('experiments',s.id)}});
  }else Ch.mount('#ch-box1',null,{empty:{title:'No completed runs'}});
  const gp=groupRuns(d,ctx.state.grpUsed);
  if(gp.length&&gp.some(g=>g.runs.length)){
    Ch.mount('#ch-box2',Ch.box({categories:gp.map(g=>g.label),boxes:gp.map(g=>quart(g.runs.map(r=>r.metric))),colors:gp.map((g,i)=>XK.RUN_COLORS[i%XK.RUN_COLORS.length]),yFmt:v=>x.metricKey==='pairAcc'?U.pct(v,0):v.toFixed(3),scale:true,xFmt:v=>v.length>22?v.slice(0,21)+'…':v,xInterval:0,name:x.metricLabel}));
  }else Ch.mount('#ch-box2',null,{empty:{title:'No completed runs to group'}});
  UI.on(root,'change','[data-grp]',(e,t)=>ctx.setState({grp:t.value}));
}

/* ---------------- checkpoints */
function ckptRows(d){
  const out=[];
  d.runs.forEach(r=>{
    if(r.ckpts.length)r.ckpts.forEach(k=>out.push({key:r.id+'-'+k.step,run:r,step:k.step,metric:k.metric,sizeMB:k.sizeMB,ts:k.ts,selected:k.selected,measured:false}));
    else if(r.bestStep&&r.measured){const v=DB.versions.find(v=>v.exp===d.exp.id);out.push({key:r.id+'-'+r.bestStep,run:r,step:r.bestStep,metric:r.valAcc,sizeMB:v?v.artifact.sizeMB:null,ts:null,selected:true,measured:true,of:r.steps,metricName:'validation accuracy'})}
  });
  return out;
}
function checkpointsView(d,ctx){
  const rows=ckptRows(d),total=U.sum(rows.map(r=>r.sizeMB||0)),sel=rows.filter(r=>r.selected);
  if(!rows.length)return UI.empty({icon:'layers',title:'No checkpoints saved',text:'None of these runs saved a checkpoint. Failed or stopped runs usually stop before the first save.'});
  return '<div class="grid">'+
    UI.panel({cls:'c8',title:'Checkpoints',sub:rows.length+' checkpoints · '+(total>=1024?(total/1024).toFixed(1)+' GB':total+' MB')+' on disk · the selected checkpoint per run is the best validation metric',flush:true,body:'<div id="xp-ck"></div>'})+
    UI.chartPanel({cls:'c4',id:'ch-ck',h:300,title:'Metric at each checkpoint',sub:d.exp.metricLabel+' by saved step. Peach marks the selected checkpoint',aria:'Metric at each checkpoint step'})+
    (rows.some(r=>r.measured)?'<div class="c12"><div class="callout">'+I('info',15)+'<div>The measured v2 run reports only its best step (250 of 313) and validation accuracy. Intermediate checkpoints and their times were not recorded, so none are shown.</div></div></div>':'')+'</div>';
}
function checkpointsMount(root,d,ctx){
  const rows=ckptRows(d);if(!rows.length)return;
  const x=d.exp;
  UI.table(root.querySelector('#xp-ck'),{id:'xp-ck-'+x.id,rowKey:r=>r.key,pageSize:8,exportName:'meridian-'+x.id+'-checkpoints',search:{placeholder:'Filter checkpoints'},rows:rows,initialSort:{key:'run',dir:'asc'},
    columns:[
      {key:'run',label:'Run',render:r=>'<span class="row gap8" style="display:inline-flex"><i class="xp-sw" style="background:'+r.run.color+'"></i><span class="name">'+E(r.run.name)+'</span></span>',sort:r=>r.run.name,text:r=>r.run.name},
      {key:'step',label:'Step',align:'r',render:r=>r.step+(r.of?'<span class="sub">of '+r.of+'</span>':'<span class="sub">of '+r.run.epochs+'</span>'),sort:r=>r.step,text:r=>r.step},
      {key:'metric',label:'Metric',align:'r',render:r=>r.metric==null?'<span class="faint">—</span>':'<b class="num">'+E(fm(r.run.metricKey,r.metric))+'</b>'+(r.metricName?'<span class="sub">'+E(r.metricName)+' · measured</span>':''),sort:r=>r.metric,text:r=>r.metric==null?'':fm(r.run.metricKey,r.metric)},
      {key:'sizeMB',label:'Size',align:'r',render:r=>r.sizeMB==null?'—':U.bytes(r.sizeMB*1048576),sort:r=>r.sizeMB,text:r=>r.sizeMB},
      {key:'ts',label:'Saved',render:r=>r.ts?U.dt(r.ts):'<span class="faint">not recorded</span>',sort:r=>r.ts,text:r=>r.ts?U.dt(r.ts):''},
      {key:'selected',label:'Selection',render:r=>r.selected?UI.badge('peach','Selected'):'<span class="faint">kept</span>',sort:r=>r.selected?1:0,text:r=>r.selected?'selected':'kept'}
    ]});
  const steps=U.uniq([].concat.apply([],rows.map(r=>r.step))).sort((a,b)=>a-b);
  const runs=d.runs.filter(r=>rows.some(k=>k.run===r&&k.metric!=null));
  if(runs.length){
    const op=Ch.line({x:steps,series:runs.map(r=>({name:r.name,color:r.color,symbols:true,data:steps.map(s=>{const k=rows.find(z=>z.run===r&&z.step===s);return k&&k.metric!=null?k.metric:NaN}),width:2})),yFmt:v=>x.metricKey==='pairAcc'?U.pct(v,0):v.toFixed(3),scale:true,connectNulls:true,legend:false});
    op.series.forEach((s,i)=>{const r=runs[i],sk=rows.find(z=>z.run===r&&z.selected&&z.metric!=null);if(sk){s.markPoint={symbol:'circle',symbolSize:13,animation:false,data:[{coord:[steps.indexOf(sk.step),sk.metric],itemStyle:{color:C.peach,borderColor:C.ink,borderWidth:2}}],label:{show:false}}}});
    Ch.mount('#ch-ck',op);
  }else Ch.mount('#ch-ck',null,{empty:{title:'No metric at checkpoints'}});
}

/* ---------------- dataset and lineage */
function lineageView(d,ctx){
  const x=d.exp,m=d.model,ds=d.dataset,best=d.best;
  const vs=d.versions;
  const node=(lab,ttl,sm,cls,extra)=>'<div class="xp-node '+(cls||'')+'"><div class="lab">'+lab+'</div><div class="ttl">'+ttl+'</div><div class="sm">'+sm+'</div>'+(extra||'')+'</div>';
  const deps=[].concat.apply([],vs.map(v=>v.deps.map(dp=>({v,dp}))));
  const flow='<div class="xp-flow">'+
    node('Dataset',E(ds.name),(ds.kind==='commit'?'Commit ':'Snapshot ')+'<span class="mono">'+E(ds.ver)+'</span><br>'+E(m.task),'')+
    node('Experiment',E(x.name),d.runs.length+' runs · '+E(x.arch)+'<br>'+E(x.metricLabel)+' '+(best?E(fm(x.metricKey,best.metric)):'—')+(best?' (best: '+E(best.name)+')':''),'cur')+
    node('Model versions produced',vs.length+' version'+(vs.length===1?'':'s'),vs.length?'':'No version registered from this experiment.','','<div class="xp-vlist">'+vs.map(v=>'<a href="#model-versions--'+v.id+'">'+I('versions',13)+E(m.name)+' '+E(v.version)+' '+UI.stage(v.stage)+'</a>').join('')+'</div>')+
    node('Deployments',deps.length?deps.length+' live':'Not deployed',deps.length?'':(m.offlineOnly?'No deployment exists for this model. It is evaluated offline only.':'No version from this experiment is serving traffic.'),'','<div class="xp-vlist">'+deps.map(({v,dp})=>'<a href="#deployments">'+UI.envTag(dp.env)+'<span class="muted" style="font-weight:500">'+E(v.version)+' · '+dp.traffic+'% traffic</span></a>').join('')+'</div>')+'</div>';
  return '<div class="grid">'+
    UI.panel({cls:'c12',title:'Lineage',sub:'From data to the version that serves traffic',body:flow})+
    UI.panel({cls:'c7',title:'Model versions from this experiment',flush:true,body:vs.length?'<div class="tbl-wrap"><table class="dt"><thead><tr><th>Version</th><th>Stage</th><th>Created</th><th class="r">'+E(x.metricLabel)+'</th><th>Deployed in</th></tr></thead><tbody>'+vs.map(v=>'<tr class="clickable" data-vlink="'+v.id+'"><td><a class="link" href="#model-versions--'+v.id+'">'+E(v.version)+'</a>'+(v.notes?'<span class="sub">'+E(v.notes)+'</span>':'')+'</td><td>'+UI.stage(v.stage)+'</td><td>'+U.dateY(v.createdAt)+'</td><td class="r num">'+(v.score.value!=null?E(fm(v.score.key,v.score.value)):'—')+'</td><td>'+(v.deps.length?v.deps.map(dp=>UI.envTag(dp.env)).join(' '):'<span class="faint">not deployed</span>')+'</td></tr>').join('')+'</tbody></table></div>':UI.empty({icon:'versions',title:'No model version registered',text:'Register the selected checkpoint of the best run as a version to track it here.'})})+
    UI.panel({cls:'c5',title:'Dataset',body:UI.kv([['Name',E(ds.name),1],[ds.kind==='commit'?'Commit':'Version',E(ds.ver),1],['Model task',E(m.task),1],['Framework',E(m.framework),1],['Workspace',E((DB.workspaces.find(w=>w.id===DB.model(m.id).ws)||{}).name||''),1],['Training pipelines',d.pipelines.length?d.pipelines.map(p=>'<a class="link" href="#pipelines--'+p.id+'">'+E(p.name)+'</a> <span class="muted">'+E(p.schedule)+'</span>').join('<br>'):'<span class="muted">None scheduled</span>',1]])})+'</div>';
}

/* ---------------- notes */
function notesView(d,ctx){
  const x=d.exp,sm=d.summary,key='meridian.xpnotes',store=M.lsGet(key,{}),txt=store[x.id]||'';
  const obs=[];
  if(d.best)obs.push('Best run is <b>'+E(d.best.name)+'</b> with '+E(x.metricLabel)+' '+E(fm(x.metricKey,d.best.metric))+(d.ref?', '+XK.ppText(d.best.metric-d.ref.value).replace('−','-')+' against '+E(d.ref.label)+'.':'.'));
  if(sm.spread!=null)obs.push('The completed runs span '+(sm.spread*100).toFixed(1)+' pp of '+E(x.metricLabel)+'. '+(sm.spread<.01?'That is small, so differences between settings are close to noise.':'Settings matter for this model.'));
  d.runs.filter(r=>r.status==='failed').forEach(r=>{const dg=XK.diagnose(r.error,{epoch:r.epochsDone});obs.push('<b>'+E(r.name)+'</b> failed: '+E(r.error)+'. '+E(dg.cause))});
  d.runs.filter(r=>r.status==='stopped').forEach(r=>obs.push('<b>'+E(r.name)+'</b> was stopped without a result.'));
  if(d.runs.some(r=>r.status==='running'))obs.push(d.runs.filter(r=>r.status==='running').length+' run(s) still training; results above are partial.');
  d.runs.filter(r=>r.note).forEach(r=>obs.push('<b>'+E(r.name)+'</b>: '+E(r.note)));
  return '<div class="grid">'+
    UI.panel({cls:'c7',title:'Description',sub:'Experiment brief',body:'<p style="font-size:14px;line-height:1.6">'+x.desc+'</p>'+UI.kv([['Primary metric',x.metricLabel+' ('+(x.higher?'higher is better':'lower is better')+')',1],['Owner',UI.person(x.owner),1],['Created',U.dateY(x.created)],['Evidence',x.measured?'Measured final results; curve shapes where marked illustrative':'Generated demo data']]).replace('<dl class="kv">','<dl class="kv mt12">')})+
    UI.panel({cls:'c5',title:'Observations',sub:'Written from the run data',body:obs.length?'<ul>'+obs.map(o=>'<li class="list-row" style="align-items:flex-start;font-size:13px;line-height:1.5">'+o+'</li>').join('')+'</ul>':UI.empty({title:'Nothing to note yet'})})+
    UI.panel({cls:'c12',title:'Your notes',sub:'Saved in this browser only. Demo state, not shared with teammates.',body:'<textarea class="inp xp-note" id="xp-note" placeholder="Hypotheses, follow-ups, decisions" aria-label="Experiment notes">'+E(txt)+'</textarea><div class="row between mt8"><span class="muted" style="font-size:12px" id="xp-note-st">'+(txt?'Saved locally':'Nothing saved yet')+'</span><button class="btn sm" data-clearnote>Clear note</button></div>'})+'</div>';
}
function notesMount(root,d,ctx){
  const ta=root.querySelector('#xp-note'),st=root.querySelector('#xp-note-st'),key='meridian.xpnotes';
  const save=U.debounce(()=>{const s=M.lsGet(key,{});s[d.exp.id]=ta.value;M.lsSet(key,s);st.textContent='Saved locally'},350);
  ta.addEventListener('input',()=>{st.textContent='Saving…';save()});
  UI.on(root,'click','[data-clearnote]',()=>{ta.value='';const s=M.lsGet(key,{});delete s[d.exp.id];M.lsSet(key,s);st.textContent='Cleared'});
}

/* ---------------- compare */
function cmpRuns(d,ctx){return selOf(ctx,d).map(id=>d.runs.find(r=>r.id===id)).filter(Boolean)}
function compareView(d,ctx){
  const runs=cmpRuns(d,ctx),x=d.exp;
  if(runs.length<2)return UI.empty({icon:'compare',title:'Choose runs to compare',text:'Tick two or more runs in the Overview table. Completed runs are ranked; running, failed and stopped runs are listed but excluded.',action:'<div class="row gap8 mt8"><button class="btn primary" data-cmpauto>Compare the top '+Math.min(3,d.runs.filter(r=>r.status==='completed'&&r.metric!=null).length)+' runs</button><button class="btn" data-tab="overview">Pick runs in Overview</button></div>'});
  const ins=XK.compareInsights(runs,x),rec=ins[0],rest=ins.slice(1),recRun=runs.find(r=>'Promote '+r.name===rec.title);
  const hi=x.higher;
  const col=(fn,better)=>{const v=runs.map(fn);const nums=v.filter(a=>a!=null&&a===a);if(nums.length<2||!better||nums.every(n=>n===nums[0]))return{v,best:null,worst:null};const b=better==='hi'?Math.max.apply(null,nums):Math.min.apply(null,nums),w=better==='hi'?Math.min.apply(null,nums):Math.max.apply(null,nums);return{v,best:b,worst:w===b?null:w}};
  const fx=n=>v=>v==null?'—':v.toFixed(n);
  const rowFn=(lab,fn,fmt,better,sub)=>{const c=col(fn,better);if(c.v.every(v=>v==null||v!==v))return '';return '<tr><td class="k" style="font-family:var(--font);font-size:13px;color:var(--text)">'+E(lab)+(sub?'<span class="sub">'+E(sub)+'</span>':'')+'</td>'+c.v.map(v=>'<td class="v '+(c.best!=null&&v===c.best?'xp-best':c.worst!=null&&v===c.worst?'xp-bad':'')+'">'+(v==null||v!==v?'<span class="faint">—</span>':E(fmt(v)))+'</td>').join('')+'</tr>'};
  const sec=t=>'<tr class="sec"><td colspan="'+(runs.length+1)+'">'+t+'</td></tr>';
  const th='<th>Metric</th>'+runs.map(r=>'<th><span class="xp-rt"><i class="xp-sw" style="background:'+r.color+'"></i>'+E(r.name)+'</span></th>').join('');
  const keys=hpKeys({runs}),diffKeys=keys.filter(k=>U.uniq(runs.map(r=>JSON.stringify(r.hp[k]))).length>1),sameKeys=keys.filter(k=>diffKeys.indexOf(k)<0);
  const done=runs.filter(r=>r.status==='completed'&&r.metric!=null);
  const bestM=done.length?(hi?Math.max:Math.min).apply(null,done.map(r=>r.metric)):null;
  let t='';
  t+=sec('Result')+rowFn(x.metricLabel,r=>r.metric,v=>fm(x.metricKey,v),hi?'hi':'lo','higher is better')+
    '<tr><td class="k" style="font-family:var(--font);font-size:13px;color:var(--text)">Gap to best run<span class="sub">percentage points</span></td>'+runs.map(r=>'<td class="v">'+(r.metric==null||bestM==null?'<span class="faint">—</span>':r===done.find(z=>z.metric===bestM)?'<b>best</b>':E(XK.ppText(r.metric-bestM).replace('−','-')))+'</td>').join('')+'</tr>'+
    rowFn('Validation accuracy',r=>r.valAcc,v=>U.pct(v,1),'hi','measured')+rowFn('Test loss',r=>r.testLoss,v=>v.toFixed(3),'lo','measured')+rowFn('Calibration error (ECE)',r=>r.ece,v=>v.toFixed(3),'lo','measured')+rowFn('Mean reward margin',r=>r.margin,v=>v.toFixed(2),'hi','measured')+
    rowFn('Final training loss',r=>r.finalTrain,v=>v.toFixed(3),'lo')+rowFn('Final validation loss',r=>r.finalVal,v=>v.toFixed(3),'lo')+rowFn('Generalisation gap',r=>r.gap,v=>v.toFixed(3),'lo','validation minus training loss');
  t+=sec('Efficiency')+rowFn('Duration',r=>r.durSec,XK.dur,'lo')+rowFn('Cost',r=>r.cost,v=>v>0?U.usd(v):'Free','lo')+rowFn('Cost per metric point',r=>r.cost>0&&r.metric!=null?r.cost/(r.metric*100):null,v=>U.usd(v)+' / pp','lo','cost divided by metric in points')+rowFn('GPU hours',r=>r.gpu?r.durSec/3600:null,v=>v.toFixed(2)+' h','lo');
  t+=sec('Run')+'<tr><td class="k" style="font-family:var(--font);font-size:13px;color:var(--text)">Status</td>'+runs.map(r=>'<td class="v">'+runStatus(r)+'</td>').join('')+'</tr>'+
    '<tr><td class="k" style="font-family:var(--font);font-size:13px;color:var(--text)">Device</td>'+runs.map(r=>'<td class="v">'+E(r.device)+'<span class="sub">'+(r.gpuUtil!=null?Math.round(r.gpuUtil)+'% GPU util · '+(r.gpuMemGB!=null?r.gpuMemGB+' GB':''):r.gpu?'GPU metrics not reported':'n/a (CPU)')+'</span></td>').join('')+'</tr>'+
    '<tr><td class="k" style="font-family:var(--font);font-size:13px;color:var(--text)">Progress</td>'+runs.map(r=>'<td class="v">'+r.epochsDone+' / '+r.epochs+' '+E(XK.xUnit(r).toLowerCase())+'s</td>').join('')+'</tr>';
  t+=sec('Hyperparameters that differ'+(diffKeys.length?'':' (none)'))+diffKeys.map(k=>'<tr><td class="k">'+E(k)+'</td>'+runs.map(r=>'<td class="v xp-diff">'+E(XK.hpFmt(k,r.hp[k]))+'</td>').join('')+'</tr>').join('')+
    (sameKeys.length?'<tr class="xp-same"><td class="k">Shared by all</td><td class="v" colspan="'+runs.length+'" style="font-size:12px">'+sameKeys.map(k=>E(k)+' '+E(XK.hpFmt(k,runs[0].hp[k]))).join(' · ')+'</td></tr>':'');
  const clr='<div class="xp-chiprow">'+runs.map(r=>'<span class="chip" style="cursor:default"><i class="sw" style="background:'+r.color+'"></i>'+E(r.name)+'</span>').join('')+'<button class="btn sm ghost" data-clearsel>Clear selection</button></div>';
  return '<div class="grid">'+
    UI.panel({cls:'c4',tone:'peach',title:'Recommendation',sub:'Rule-based, from the selected runs',body:'<div class="xp-best-name" style="margin-bottom:8px">'+E(rec.title)+'</div><p style="font-size:13px;line-height:1.55">'+E(rec.text)+'</p>'+
      (recRun?'<div class="stat-row mt12"><div class="s"><span>'+E(x.metricLabel)+'</span><b>'+E(fm(x.metricKey,recRun.metric))+'</b></div><div class="s"><span>Cost</span><b>'+(recRun.cost>0?U.usd(recRun.cost):'Free')+'</b></div><div class="s"><span>Duration</span><b>'+XK.dur(recRun.durSec)+'</b></div></div><div class="mt12">'+hpTags(recRun.hp,5)+'</div>':'')+
      '<div class="row gap8 mt16"><button class="btn sm" disabled data-tip="Promoting a run to the model registry needs backend integration and the ml-deployer role. Not available in this demo.">Promote to registry</button><button class="btn sm" data-copyrun="'+(recRun?recRun.id:'')+'">'+I('copy',13)+'Copy run id</button></div>',foot:'Computed from metric, cost and loss curves. Review before promoting.'})+
    UI.panel({cls:'c8',tone:'ink',title:'Model-selection insights',sub:rest.length+' findings',body:rest.length?rest.map(i=>'<div class="xp-ins"><span class="mk" style="background:'+({crit:'var(--terra-300)',warn:'var(--peach-deep)',ok:'var(--olive-300)',info:'var(--slate-300)'})[i.tone]+'"></span><div><b>'+E(i.title)+'</b><p>'+E(i.text)+'</p></div></div>').join(''):'<div class="muted">No further findings.</div>'})+
    '<div class="c12">'+clr+'</div>'+
    UI.panel({cls:'c7',title:'Side by side',sub:'Best value in each row is highlighted in peach; the worst in terracotta. Highlighted settings differ between runs',flush:true,body:'<div class="tbl-wrap"><table class="xp-cfg"><thead><tr>'+th+'</tr></thead><tbody>'+t+'</tbody></table></div>'})+
    '<div class="c5 col" style="gap:16px">'+
      UI.chartPanel({id:'ch-cl',h:240,title:'Training and validation loss',sub:'Solid is training, dashed is validation'+(runs.some(r=>r.curveKind==='illustrative')?' · illustrative shapes for measured runs':''),legend:UI.legendRow(runs.map(r=>({color:r.color,label:r.name}))),aria:'Loss comparison'})+
      UI.chartPanel({id:'ch-cm',h:240,title:'Validation performance',sub:x.metricLabel+' per '+XK.xUnit(runs[0]).toLowerCase(),aria:'Metric comparison'})+
      UI.chartPanel({id:'ch-cc',h:240,title:'Cost against result',sub:x.metricLabel+' against cost. Bubble area is training time',aria:'Cost vs metric'})+'</div></div>';
}
function compareMount(root,d,ctx){
  const runs=cmpRuns(d,ctx),x=d.exp;if(runs.length<2)return;
  const live=runs.filter(r=>r.curve&&r.curveKind!=='none'),ln2=x.measured?[{y:XK.LN2,label:'ln 2',color:C.terra}]:undefined;
  if(live.length){
    const n=Math.max.apply(null,live.map(r=>r.curve.x.length)),xs=U.range(n,i=>i+1),pad=a=>{a=Array.from(a);while(a.length<n)a.push(NaN);return a};
    const series=[];live.forEach(r=>{series.push({name:r.name+' train',color:r.color,data:pad(r.curve.train),width:r.isBest?2.4:1.8});series.push({name:r.name+' validation',color:r.color,data:pad(r.curve.val),dashed:true,width:r.isBest?2.4:1.8})});
    Ch.mount('#ch-cl',Ch.line({x:xs,series,yFmt:v=>v.toFixed(3),scale:true,zoom:n>80,markLines:ln2,legend:false,focus:'series'}));
    const op=XK.curveOption(runs,'metric',{yFmt:v=>x.metricKey==='pairAcc'?U.pct(v,0):v.toFixed(3),legend:false,dashed:r=>r.curveKind!=='demo'});
    Ch.mount('#ch-cm',op,op?{}:{empty:{title:'No metric curve'}});
  }else{Ch.mount('#ch-cl',null,{empty:{title:'No curves recorded',text:'The selected runs finished without a curve.'}});Ch.mount('#ch-cm',null,{empty:{title:'No curves recorded'}})}
  const pts=runs.filter(r=>r.metric!=null);
  if(pts.length){
    const mx=Math.max.apply(null,pts.map(r=>r.durSec))||1;
    Ch.mount('#ch-cc',Ch.scatter({series:pts.map(r=>({name:r.name,data:[[r.cost,r.metric,r.durSec]],color:r.color,sizeFn:v=>10+Math.sqrt(v[2]/mx)*22,opacity:.8})),xName:'Cost (USD)',xFmt:v=>v===0?'$0':'$'+(+v.toFixed(2)),legend:false,yFmt:v=>x.metricKey==='pairAcc'?U.pct(v,1):v.toFixed(Math.max.apply(null,pts.map(r=>r.metric))-Math.min.apply(null,pts.map(r=>r.metric))<.01?4:3),
      tooltipFmt:p=>'<b>'+E(p.seriesName)+'</b><br>'+E(x.metricLabel)+' '+fm(x.metricKey,p.value[1])+'<br>Cost '+(p.value[0]>0?U.usd(p.value[0]):'free')+'<br>Duration '+XK.dur(p.value[2])}));
  }else Ch.mount('#ch-cc',null,{empty:{title:'No finished runs'}});
}

/* ---------------- detail mount */
function detailMount(root,d,ctx){
  if(d.missing)return;
  const tab=ctx.state.tab||'overview',x=d.exp;
  ({overview:overviewMount,curves:curvesMount,hparams:hparamsMount,checkpoints:checkpointsMount,notes:notesMount,compare:compareMount,lineage:()=>{}})[tab](root,d,ctx);
  UI.on(root,'click','[data-tab]',(e,t)=>ctx.setState({tab:t.dataset.tab}));
  UI.on(root,'click','[data-gocompare]',(e,t)=>{if(t.getAttribute('aria-disabled')==='true'){UI.toast('Tick at least two runs first','crit');return}ctx.setState({tab:'compare'});window.scrollTo(0,0)});
  UI.on(root,'click','[data-cmpauto]',()=>{ctx.state.sel=ctx.state.sel||{};ctx.state.sel[x.id]=autoPick(d);ctx.rerender()});
  UI.on(root,'click','[data-clearsel]',()=>{ctx.state.sel[x.id]=[];ctx.setState({tab:'overview'})});
  UI.on(root,'click','[data-openrun]',(e,t)=>M.nav('training-runs',t.dataset.openrun));
  UI.on(root,'click','[data-copyrun]',(e,t)=>UI.copy(t.dataset.copyrun,'Run id copied'));
  UI.on(root,'click','[data-vlink]',(e,t)=>{if(!e.target.closest('a'))M.nav('model-versions',t.dataset.vlink)});
  UI.on(root,'click','[data-exportruns]',()=>UI.exportCsv('meridian-'+x.id+'-runs',d.runs,[{label:'Run',value:r=>r.name},{label:'Run id',value:r=>r.id},{label:'Status',value:r=>r.status},{label:x.metricLabel,value:r=>r.metric==null?'':r.metric},{label:'Duration (s)',value:r=>Math.round(r.durSec)},{label:'Cost (USD)',value:r=>r.cost.toFixed(3)},{label:'Device',value:r=>r.device},{label:'Environment',value:r=>r.env},{label:'Hyperparameters',value:r=>JSON.stringify(r.hp)},{label:'Measured',value:r=>r.measured?'yes':'no'}]));
}
})();
