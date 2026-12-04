/* Page: Model Versions. List of every version across models with a serving-timeline Gantt, candidate review and a compare action;
   version detail at #model-versions--<versionId> with offline metrics, live-versus-offline comparison, parameters, lineage and serving periods. */
(function(){
const M=window.M,U=M.U,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,esc=U.esc;
/* every cell is wrapped in one block so the phone card layout (flex rows) keeps multi-line cells together */
const Table=(el,cfg)=>{cfg.columns=cfg.columns.map(c=>c.render?Object.assign({},c,{render:r=>'<div class="ver-tdc">'+c.render(r)+'</div>'}):c);return UI.table(el,cfg)};
const ENV_NAME={dev:'Development',staging:'Staging',prod:'Production'},ENV_SHORT={dev:'Dev',staging:'Staging',prod:'Prod'};
const FM={f3:v=>U.f(v,3),pct:v=>U.pct(v,1),num:v=>U.n(v,1),pc:v=>U.pc(v,1),sg:v=>U.signed(v,2)};
const fv=(d,v,unit)=>v==null||v!==v?'—':(FM[d.fmt]||FM.f3)(v)+(d.fmt==='num'&&unit?' '+unit:'');
const scoreText=(key,v)=>v==null||v!==v?'—':key==='pairAcc'?U.pct(v,1):U.f(v,3);
const sizeText=mb=>mb>=1024?(mb/1024).toFixed(1)+' GB':mb>=10?Math.round(mb)+' MB':mb.toFixed(1)+' MB';
const adp=v=>Math.abs(v)<1?3:Math.abs(v)<10?2:1;
const LOCK_TIP='Needs backend integration and the ml-registrar role. This demo cannot change a version stage.';
const locked=(label,tip,icon,cls)=>'<span class="ver-locked" data-tip="'+esc(tip)+'" tabindex="0"><button class="btn '+(cls||'')+'" disabled>'+(icon?I(icon,14):'')+esc(label)+'</button></span>';
const envPill=e=>'<span class="ver-env"><i class="env-dot env-'+e+'"></i>'+ENV_SHORT[e]+'</span>';
const envPills=a=>a.length?'<span class="row gap8" style="display:inline-flex">'+a.map(envPill).join('')+'</span>':'<span class="faint">None</span>';
const STAGE_GROUPS=[{v:'all',label:'All'},{v:'production',label:'Production'},{v:'review',label:'Staging and candidates'},{v:'archived',label:'Archived'}];
const inGroup=(g,stage)=>g==='all'||(g==='review'?['staging','candidate','development'].indexOf(stage)>=0:stage===g);
const deltaFor=(def,cur,prev,unit)=>{
  if(cur==null||prev==null||cur!==cur||prev!==prev)return '<span class="delta flat">n/a</span>';
  return UI.delta({cur,prev,mode:def.delta,good:def.higher===1?'up':def.higher===0?'down':null,dp:def.delta==='pp'?1:def.fmt==='f3'?3:def.fmt==='num'?1:2,suffix:def.delta==='abs'?(def.fmt==='pc'?' pp':def.fmt==='num'&&unit?' '+unit:''):'',prevText:fv(def,prev,unit)});
};

M.page('model-versions',{
  paramLabel:p=>{const v=M.DB.version(p);return v?M.DB.model(v.model).name+' '+v.version:p},
  async load(ctx){return ctx.param?M.Api.versionsDetail(ctx.f,ctx.param):M.Api.versionsList(ctx.f)},
  view(d,ctx){return ctx.param?detailView(d,ctx):listView(d,ctx)},
  mount(root,d,ctx){return ctx.param?detailMount(root,d,ctx):listMount(root,d,ctx)}
});

/* ================================================================== LIST */
function rowsFor(d,st){return d.rows.filter(r=>(!st.model||st.model==='all'||r.model===st.model)&&inGroup(st.group||'all',r.stage))}
function ganttModel(d,st){
  if(st.gm&&d.models.some(m=>m.id===st.gm))return st.gm;
  const withData=d.models.find(m=>d.serving[m.id]&&d.serving[m.id].bars.some(b=>b.env===d.env));
  return (withData||d.models.find(m=>!m.offlineOnly)||d.models[0]||{}).id;
}
function listView(d,ctx){
  const st=ctx.state,k=d.kpis,envN=ENV_NAME[d.env],gm=ganttModel(d,st),rows=rowsFor(d,st),n=st.sel?st.sel.size:0;
  if(!d.models.length)return UI.pageHeader({eyebrow:'Model management',title:'Model versions'})+UI.empty({icon:'versions',title:'No models in this workspace',text:'Pick another workspace in the sidebar.'});
  const stageParts=[['production','Production',C.slate],['staging','Staging',C.peachDeep],['development','Development',C.olive],['candidate','Candidate',C.mauve300],['archived','Archived',C.mauve]].filter(s=>d.stages[s[0]]).map(s=>({v:d.stages[s[0]],color:s[2],label:s[1],text:d.stages[s[0]]+' version'+(d.stages[s[0]]>1?'s':'')}));
  const cand=d.candidates.slice(0,5).map(c=>'<div class="ver-cand"><div class="row between"><span class="row gap8"><i class="ver-sw" style="background:'+c.color+'"></i><a class="link" href="#model-registry--'+c.model+'">'+esc(c.modelName)+'</a></span>'+UI.stage(c.stage)+'</div>'+
    '<div class="row gap8 wrap" style="margin-top:4px"><a class="mono" style="font-weight:620;color:var(--ink);text-decoration:none" href="#model-versions--'+c.candId+'">'+esc(c.cand)+'</a>'+(c.prodScore!=null?'<span class="muted" style="font-size:12px">vs '+esc(c.prod)+' in production</span>'+UI.delta({cur:c.score,prev:c.prodScore,mode:'pp',good:'up',prevText:scoreText(c.key,c.prodScore)}):'<span class="muted" style="font-size:12px">no production version; '+esc(c.label)+' '+scoreText(c.key,c.score)+(c.measured?' (measured)':'')+'</span>')+'</div>'+
    (c.health==='critical'||c.health==='warning'?'<div class="ver-why">Current model health in '+esc(envN)+': '+(c.health==='critical'?'critical':'needs attention')+'. '+esc(c.reason)+'</div>':'')+'</div>').join('');
  const ledger=d.ledger.slice(0,6).map(l=>'<a class="ver-led" href="#deployments--'+l.dep+'"><span class="row between"><b>'+esc(l.modelName)+'</b><span class="mono" style="font-size:12px">'+esc(l.from||'')+' → '+esc(l.to)+'</span></span><span class="why">'+U.dt(l.ts)+' · '+esc(ENV_NAME[l.env])+'</span><span class="why">'+esc(l.reason)+'</span></a>').join('');
  return UI.pageHeader({eyebrow:'Model management',title:'Model versions',desc:k.total+' version'+(k.total===1?'':'s')+' of '+k.models+' model'+(k.models===1?'':'s')+'. Stage and serving state are current; scores are offline holdout results. Rollbacks and serving periods cover the last 180 days.',
      actions:'<span class="muted" style="font-size:12.5px" id="ver-cmp-note">'+(n<2?'Select 2 to 4 versions to compare':n+' selected')+'</span><button class="btn primary" data-compare '+(n<2?'disabled':'')+'>'+I('compare',14)+'<span id="ver-cmp-lbl">Compare'+(n?' ('+n+')':'')+'</span></button>'})+
  '<div class="grid">'+
    UI.kpi({cls:'c3',tone:'slate',lg:true,label:'Versions registered',tip:'Every version of every model in scope, in any stage.',value:String(k.total),meta:k.models+' model'+(k.models===1?'':'s')+' · '+k.archived+' archived',extra:'<div class="mt8">'+UI.mbar(stageParts)+'</div>'})+
    UI.kpi({cls:'c3',label:'Serving in '+envN,tip:'Versions that are the current serving version in this environment.',value:String(k.servingNow),meta:'of '+k.models+' model'+(k.models===1?'':'s'),extra:'<div class="mt8">'+UI.meter(k.models?k.servingNow/k.models*100:0,C.slate)+'</div>'})+
    UI.kpi({cls:'c3',label:'Awaiting promotion',tip:'Versions in staging, development or candidate stage that are newer than production.',value:String(d.candidates.length),meta:d.candidates.length?d.candidates.map(c=>c.modelName.split(' ')[0]+' '+c.cand).slice(0,3).join(' · '):'No open candidates'})+
    UI.kpi({cls:'c3',label:'Rollbacks · 180 days',tip:'Deployments where an older version replaced a newer one, in any environment.',value:'<span style="color:'+(k.rollbacks?'var(--terra)':'inherit')+'">'+k.rollbacks+'</span>',meta:k.rollbacks30+' in the last 30 days',corner:'<span style="color:var(--terra-300)">'+I('rewind',18)+'</span>'})+
    '<div class="c8 col" style="gap:16px">'+
      UI.chartPanel({id:'ch-serve',h:230,title:'Serving timeline',sub:'Which version served in each environment, last 180 days · terracotta marks a rollback to an older version',
        actions:UI.select({id:'ver-gm',options:d.models.map(m=>({v:m.id,label:m.name})),value:gm,attr:'gm'}),legend:UI.legendRow([{color:C.slate,label:'Current version'},{color:C.mauve300,label:'Previous version'},{color:C.terra,label:'Rollback'}]),aria:'Serving timeline of the selected model'})+
      UI.panel({tone:'ink',title:'Rollback ledger',sub:k.rollbacks+' in 180 days · newest first · click to open the deployment',body:ledger?'<div class="ver-leds">'+ledger+'</div>':'<div class="muted">No rollbacks recorded for this selection.</div>'})+
    '</div>'+
    UI.panel({cls:'c4',tone:'peach',title:'Candidates against production',sub:'Offline score difference to the version serving production',body:cand||'<div class="muted">No version is waiting for promotion.</div>',foot:cand?'Offline gains are not live gains. Review on shadow traffic and live quality before promoting.'+(d.candidates.length>5?' Showing 5 of '+d.candidates.length+'.':''):undefined})+
  '</div>'+
  UI.panel({cls:'mt16',flush:true,title:'All versions',sub:rows.length+' of '+d.rows.length+' shown · select up to four, then compare · click a row for the version page',
    actions:UI.select({id:'ver-fm',options:[{v:'all',label:'All models'}].concat(d.models.map(m=>({v:m.id,label:m.name}))),value:st.model||'all',attr:'fm'})+UI.seg(STAGE_GROUPS,st.group||'all','grp'),body:'<div id="ver-table" class="ver-tbl"></div>'});
}
function listMount(root,d,ctx){
  const st=ctx.state;if(!d.models.length)return;
  if(!st.sel)st.sel=new Set();
  const ids=new Set(d.rows.map(r=>r.id));st.sel.forEach(x=>{if(!ids.has(x))st.sel.delete(x)});
  UI.on(root,'change','[data-gm]',(e,t)=>ctx.setState({gm:t.value}));
  UI.on(root,'change','[data-fm]',(e,t)=>ctx.setState({model:t.value}));
  UI.on(root,'click','[data-grp]',(e,t)=>ctx.setState({group:t.dataset.grp}));
  const syncBtn=()=>{const n=st.sel.size,b=root.querySelector('[data-compare]'),l=root.querySelector('#ver-cmp-lbl'),note=root.querySelector('#ver-cmp-note');
    if(b)b.disabled=n<2;if(l)l.textContent='Compare'+(n?' ('+n+')':'');
    if(note){const sel=d.rows.filter(r=>st.sel.has(r.id)),mixed=U.uniq(sel.map(r=>r.model)).length>1;note.textContent=n<2?'Select 2 to 4 versions to compare':mixed?n+' selected · different models are compared on different metrics':n+' selected'}};
  UI.on(root,'click','[data-compare]',()=>{if(st.sel.size<2)return;M.hint={versions:Array.from(st.sel)};M.nav('model-comparison')});
  /* serving gantt */
  const gm=ganttModel(d,st),sv=d.serving[gm]||{bars:[]},bars=sv.bars;
  const rowNames=['Production','Staging','Development'].map((n,i)=>bars.some(b=>b.row===i)?n:n+' (none)');
  const opt=Ch.gantt({rows:rowNames,bars,min:d.span.min,max:d.span.max,labelWidth:132,xFmt:v=>U.date(v),
    tipFmt:b=>'<b>'+esc(ENV_NAME[b.env])+' · '+esc(b.version)+'</b>'+(b.rollback?' <span style="color:#E7B7A3">rollback to an older version</span>':b.open?' (current)':'')+'<br>'+U.dt(b.start)+' → '+(b.open?'now':U.dt(b.end))+(b.fromVersion?'<br>replaced '+esc(b.fromVersion):'')+(b.reason?'<br>'+esc(b.reason):'')});
  barLabels(opt,bars);
  Ch.mount('#ch-serve',bars.length?opt:null,bars.length?{}:{empty:{title:sv.offlineOnly?'Offline only: never deployed':'No serving history',text:sv.offlineOnly?'This model has no deployment in any environment.':'This model has not been deployed in the last 180 days.'}});
  /* table */
  const rows=rowsFor(d,st),open=r=>M.nav('model-versions',r.id);
  const cols=[
    {key:'modelName',label:'Model',sort:r=>r.modelName.toLowerCase(),text:r=>r.modelName,render:r=>'<span class="row gap8" style="display:flex;align-items:flex-start"><i class="ver-sw" style="background:'+r.color+';margin-top:4px"></i><a class="name ver-link" href="#model-registry--'+r.model+'">'+esc(r.modelName)+'</a></span>'},
    {key:'version',label:'Version',cls:'nw',sort:r=>r.createdAt,text:r=>r.version,render:r=>'<a class="mono ver-link" style="font-weight:620" href="#model-versions--'+r.id+'">'+esc(r.version)+'</a>'+(r.measured?'<span class="sub"><span class="badge b-ink" style="height:16px;font-size:10.5px">Measured</span></span>':'')},
    {key:'stage',label:'Stage',text:r=>r.stage,render:r=>UI.stage(r.stage)},
    {key:'score',label:'Offline score',align:'r',cls:'nw',sort:r=>r.score,text:r=>r.scoreLabel+' '+scoreText(r.scoreKey,r.score),render:r=>'<span class="num" style="font-weight:620">'+scoreText(r.scoreKey,r.score)+'</span><span class="sub">'+esc(r.scoreLabel)+'</span>'},
    {key:'delta',label:'vs previous',sort:r=>r.prevScore==null?null:(r.score-r.prevScore)*(r.higher?1:-1),text:r=>r.prevScore==null?'':((r.score-r.prevScore)*100).toFixed(2)+' pp',
      render:r=>r.prevScore==null?'<span class="faint">first version</span>':UI.delta({cur:r.score,prev:r.prevScore,mode:'pp',good:r.higher?'up':'down',prevText:scoreText(r.scoreKey,r.prevScore)+' ('+r.prevVersion+')'})+(r.alt&&r.alt.prev!=null?'<span class="sub">'+esc(r.alt.label)+' '+U.n(r.alt.value,adp(r.alt.value))+' '+UI.delta({cur:r.alt.value,prev:r.alt.prev,mode:'abs',good:r.alt.higher?'up':'down',dp:adp(r.alt.value),prevText:U.n(r.alt.prev,adp(r.alt.prev))})+'</span>':'')},
    {key:'createdAt',label:'Created',cls:'nw',sort:r=>r.createdAt,text:r=>U.dateY(r.createdAt),render:r=>U.dateY(r.createdAt)},
    {key:'dataset',label:'Dataset version',sort:r=>r.dataset.full,text:r=>r.dataset.full,render:r=>'<span class="truncate" style="display:block;max-width:120px" title="'+esc(r.dataset.full)+'">'+esc(r.dataset.name)+'</span><span class="sub mono">'+esc(r.dataset.ver)+'</span>'},
    {key:'expName',label:'Experiment',text:r=>r.expName,render:r=>'<a class="link truncate" style="display:block;max-width:130px" title="'+esc(r.expName)+'" href="#experiments--'+r.exp+'">'+esc(r.expName)+'</a>'},
    {key:'sizeMB',label:'Artifact',align:'r',cls:'nw',sort:r=>r.sizeMB,text:r=>sizeText(r.sizeMB),render:r=>sizeText(r.sizeMB)},
    {key:'servingEnvs',label:'Serving in',sort:r=>r.servingEnvs.length,text:r=>r.servingEnvs.join(' '),render:r=>envPills(r.servingEnvs)}
  ];
  Table(root.querySelector('#ver-table'),{id:'ver-table',columns:cols,rows,pageSize:8,selectable:true,selected:st.sel,search:{placeholder:'Search versions…'},exportName:'meridian-model-versions-'+d.env,initialSort:{key:'createdAt',dir:'desc'},onRowClick:open,
    onSelect:(sel,set)=>{const order=st.order||[],cur=Array.from(set);if(cur.length>4){const extra=cur.find(x=>order.indexOf(x)<0)||cur[cur.length-1];set.delete(extra);UI.toast('You can compare up to four versions at a time','crit')}st.order=Array.from(set);syncBtn()},
    empty:{icon:'versions',title:'No versions match',text:'Change the model or stage filter.'}});
  syncBtn();
}
/* serving-bar colours plus in-bar version labels (stock Ch.gantt draws plain rectangles) */
function barLabels(opt,bars){
  const col={current:C.slate,previous:C.mauve300,rollback:C.terra};
  opt.series[0].data=bars.map(b=>({value:[b.row,b.start,b.end],itemStyle:{color:col[b.kind],opacity:b.kind==='previous'?.85:.96}}));
  opt.series[0].renderItem=(params,api)=>{
    const b=bars[params.dataIndex],r=api.value(0),s=api.coord([api.value(1),r]),e=api.coord([api.value(2),r]),h=Math.min(24,api.size([0,1])[1]*.62),w=Math.max(3,e[0]-s[0]);
    const kids=[{type:'rect',shape:{x:s[0],y:s[1]-h/2,width:w,height:h,r:3},style:api.style({stroke:'#FDFBF7',lineWidth:1.5})}];
    if(w>44)kids.push({type:'text',style:{x:s[0]+w/2,y:s[1],text:b.version,textAlign:'center',textVerticalAlign:'middle',fill:'#FDFBF7',font:'600 11px Geist,Inter,system-ui,sans-serif'}});
    return{type:'group',children:kids};
  };
}

/* ================================================================== DETAIL */
function backLink(){return '<a class="btn" href="#model-versions">'+I('chevronLeft',14)+'Back to versions</a>'}
function detailView(d,ctx){
  if(d.missing)return UI.pageHeader({eyebrow:'Model management',title:'Version not found',actions:backLink()})+UI.empty({icon:'versions',title:'No version with ID “'+d.param+'”',text:'Open the version list and pick a version.'});
  const v=d.v,m=d.model,f=ctx.f,def=d.metricDefs.find(x=>x.key===m.primary)||d.metricDefs[0],unit=m.target?m.target.unit:'';
  const chain=d.siblings.slice().reverse().map((s,i,a)=>'<a class="ver-chip'+(s.id===v.id?' on':'')+'" href="#model-versions--'+s.id+'">'+esc(s.version)+'</a>'+(i<a.length-1?'<span class="ver-arr">'+I('arrowRight',12)+'</span>':'')).join('');
  const tiles='<div class="stat-row ver-tiles">'+d.metricDefs.map(df=>'<div class="s"><span>'+esc(df.label)+'</span><b>'+fv(df,d.offline[df.key],unit)+'</b>'+(d.prevOffline&&d.prevOffline[df.key]!=null&&d.offline[df.key]!=null?'<div>'+deltaFor(df,d.offline[df.key],d.prevOffline[df.key],unit)+'</div>':'')+'</div>').join('')+'</div>';
  /* live vs offline */
  let liveBody;
  if(m.offlineOnly)liveBody=UI.empty({icon:'lock',title:'No production telemetry',text:m.name+' is offline only: it has no deployment, so there is no live metric to compare with. The offline results above are measured.'});
  else if(!d.live.length)liveBody=UI.empty({icon:'clock',title:'This version has not served traffic',text:'Version '+v.version+' ('+v.stage+') has not been the serving version in any environment, so there is no live data. Offline results above are the only evidence.'});
  else{
    const head='<tr><th>Metric</th><th class="r">Offline</th>'+d.live.map(l=>'<th class="r">'+esc(ENV_SHORT[l.env])+' live</th>').join('')+'</tr>';
    const body=d.metricDefs.map(df=>'<tr><td>'+esc(df.label)+'</td><td class="r num">'+fv(df,d.offline[df.key],unit)+'</td>'+d.live.map(l=>'<td class="r num">'+fv(df,l.values[df.key],unit)+'<div>'+deltaFor(df,l.values[df.key],d.offline[df.key],unit)+'</div></td>').join('')+'</tr>').join('');
    liveBody='<div class="tbl-wrap"><table class="dt ver-lv"><thead>'+head+'</thead><tbody>'+body+'</tbody></table></div><div class="ver-note">Live values aggregate '+d.live.map(l=>U.n(l.days)+' day'+(l.days>1?'s':'')+' in '+esc(ENV_NAME[l.env])+' ('+U.compact(l.n)+' labelled rows)').join(' and ')+' while this version served. The small chip is live minus offline.</div>';
  }
  const periods=d.periods.length?'<div class="timeline">'+d.periods.map(p=>'<div class="tl-item '+(p.rollback?'crit':p.open?'ok':'neutral')+'"><div class="row gap8 wrap"><b>'+esc(ENV_NAME[p.env])+'</b>'+(p.open?UI.badge('ok','Serving now'):'')+(p.rollback?UI.badge('crit','Rollback',"rewind"):'')+'</div><div class="t">'+(p.estimatedStart?'Since '+U.dateY(p.from)+' (earliest data)':U.dt(p.from))+' → '+(p.open?'now':U.dt(p.to))+' · '+(p.days>=1?Math.round(p.days)+' d':Math.round(p.days*24)+' h')+'</div>'+(p.reason&&p.reason!=='Planned release'?'<div class="t">'+esc(p.reason)+'</div>':'')+'</div>').join('')+'</div>':UI.empty({icon:'deploy',title:'Never deployed',text:'This version has no serving period in any environment.'});
  const hp=d.run?d.run.hp:null;
  return UI.pageHeader({eyebrow:'Model management',title:m.name+' '+v.version,desc:v.notes||('Version '+v.version+' of '+m.name+', created '+U.dateY(v.createdAt)+'.'),
      actions:backLink()+(d.prev?'<button class="btn" data-cmpprev>'+I('compare',14)+'Compare with '+esc(d.prev.version)+'</button>':'')+'<button class="btn" data-copyuri="'+esc(v.uri)+'">'+I('copy',14)+'Copy artifact URI</button>'+locked(v.stage==='production'?'Roll back':'Promote',LOCK_TIP,v.stage==='production'?'rewind':'arrowUp','primary')})+
    '<div class="row gap8 wrap ver-badges">'+UI.stage(v.stage)+'<span class="row gap8" style="display:inline-flex"><i class="ver-sw" style="background:'+m.color+'"></i><a class="link" href="#model-registry--'+m.id+'">'+esc(m.name)+'</a></span>'+(m.measured?UI.badge('ink','Measured results','check'):'')+'<span class="ver-sep"></span><span class="muted" style="font-size:12.5px">Serving in</span>'+envPills(d.servingEnvs)+'<span class="ver-sep"></span><span class="muted" style="font-size:12.5px">Versions</span><span class="row" style="gap:2px;flex-wrap:wrap">'+chain+'</span></div>'+
  '<div class="grid mt16">'+
    UI.kpi({cls:'c3',tone:'slate',lg:true,label:'Offline '+m.primaryLabel,tip:'Evaluation on a fixed holdout set. '+(m.offlineOnly?'These numbers were measured.':'Demo data.'),value:scoreText(d.scoreKey,d.score),delta:d.prevScore!=null?UI.delta({cur:d.score,prev:d.prevScore,mode:'pp',good:'up',prevText:scoreText(d.scoreKey,d.prevScore)+' ('+d.prev.version+')'}):'',meta:d.prev?'vs '+esc(d.prev.version):'First version of this model',corner:m.measured?UI.badge('ink','Measured'):''})+
    UI.kpi({cls:'c3',label:'Live '+m.primaryLabel,tip:'Aggregate of daily live metrics on the days this exact version served.',value:d.live.length&&d.chart?scoreText(d.chart.key,d.live.find(l=>l.env===d.chart.env).values[d.chart.key]):'<span class="faint">—</span>',
      delta:d.live.length&&d.chart?deltaFor({fmt:'f3',delta:'pp',higher:1},d.live.find(l=>l.env===d.chart.env).values[d.chart.key],d.chart.offline):'',meta:m.offlineOnly?'Offline only: no live data':d.live.length?'in '+esc(ENV_NAME[d.chart.env])+' · gap to offline':'Never served traffic'})+
    UI.kpi({cls:'c3',tone:'peach',label:'Stage',tip:'Registry stage. Promotion needs the ml-registrar role.',value:'<span style="font-size:24px">'+esc(v.stage[0].toUpperCase()+v.stage.slice(1))+'</span>',meta:d.servingEnvs.length?'Serving in '+d.servingEnvs.map(e=>ENV_NAME[e]).join(', '):'Not serving anywhere right now'})+
    UI.kpi({cls:'c3',label:'Created',tip:'Registration time of this version.',value:'<span style="font-size:24px">'+U.dateY(v.createdAt)+'</span>',meta:U.rel(v.createdAt)+' · '+sizeText(v.sizeMB)+' artifact'})+
    UI.panel({cls:'c12',title:'Offline evaluation',sub:(m.offlineOnly?'Measured on ':'Holdout evaluation, ')+(d.offline.n?U.n(d.offline.n)+(m.kind==='preference'?' test pairs':' rows'):'')+' · change is against '+(d.prev?esc(d.prev.version):'no earlier version'),body:tiles,actions:m.measured?UI.badge('ink','Measured','check'):UI.badge('neutral','Demo data')})+
    (d.chart?UI.chartPanel({cls:'c7',id:'ch-live',h:270,title:'Live '+d.chart.label+' against the offline score',sub:'Daily live value in '+ENV_NAME[d.chart.env]+' on days this version served · dashed line is offline '+scoreText(d.chart.key,d.chart.offline)+(d.chart.requested?'':' · '+ENV_NAME[f.env]+' never served it, showing '+ENV_NAME[d.chart.env]),aria:'Live versus offline metric'}):'')+
    UI.panel({cls:d.chart?'c5':'c12',title:'Live compared with offline',sub:m.offlineOnly?'Not applicable':'Same metric definitions on both sides',body:liveBody})+
    UI.panel({cls:'c4',title:'Parameters',sub:d.run?'Best run '+d.run.name+(d.run.measured?' · measured':' · demo data'):'No completed training run',body:d.run?UI.kv([['Run','<a class="link" href="#training-runs--'+d.run.id+'">'+esc(d.run.name)+'</a>',1],['Result',scoreText(d.run.metricKey,d.run.final)]].concat(Object.keys(hp).map(k=>[k,String(hp[k])])).concat([['Device',d.run.device]]).concat(hp.seed!=null?[]:[['Seed',String(d.run.seed)]])):UI.empty({icon:'experiments',title:'No parameters',text:'The experiment has no completed run.'}),foot:d.run?'<a class="link" href="#model-registry--'+m.id+'">Full configuration in the registry</a>':undefined})+
    UI.panel({cls:'c4',title:'Lineage',sub:'Where this version came from',body:UI.kv([['Dataset',d.dataset.name+' <span class="mono" style="font-size:12px">'+esc(d.dataset.ver)+'</span>',1],
      ['Feature pipeline',d.pipeline?'<a class="link" href="#pipelines--'+d.pipeline.id+'">'+esc(d.pipeline.name)+'</a>':'Prepared inside the training script',1],['Experiment','<a class="link" href="#experiments--'+v.exp+'">'+esc(v.expName)+'</a>',1],
      ['Parent version',d.prev?'<a class="link mono" href="#model-versions--'+d.prev.id+'">'+esc(d.prev.version)+'</a>':'None',1],['Next version',d.next?'<a class="link mono" href="#model-versions--'+d.next.id+'">'+esc(d.next.version)+'</a>':'None (latest)',1],
      ['Framework',v.framework],['Artifact','<span class="mono" style="font-size:11.5px;word-break:break-all">'+esc(v.uri)+'</span>',1]]),foot:'<a class="link" href="#model-registry--'+m.id+'">Open lineage diagram</a>'})+
    UI.panel({cls:'c4',title:'Serving periods',sub:'Where and when this version was the serving version',body:periods})+
  '</div>';
}
function detailMount(root,d,ctx){
  if(d.missing)return;
  const m=d.model,v=d.v;
  UI.on(root,'click','[data-copyuri]',(e,t)=>UI.copy(t.dataset.copyuri,'Artifact URI copied'));
  UI.on(root,'click','[data-cmpprev]',()=>{M.hint={versions:[v.id,d.prev.id]};M.nav('model-comparison')});
  if(d.chart){const c=d.chart;
    Ch.mount('#ch-live',Ch.line({x:c.labels,series:[{name:'Live '+c.label,data:c.values,color:C.slate,symbols:true,symbolSize:5,width:2.2}],legend:false,scale:true,yFmt:x=>scoreText(c.key,x),
      markLines:[{y:c.offline,label:'Offline '+scoreText(c.key,c.offline),color:C.terra,pos:'insideEndTop'}],connectNulls:false}));
  }
}
})();
