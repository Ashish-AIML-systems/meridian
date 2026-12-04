/* Page: Alerts and incidents (Management). List with summary, filters, timeline and incident history; detail at #alerts-incidents--<alertId>
   is a master-detail view (alert list on the left, the selected alert with its related metric, runbook, actions and timeline on the right).
   Acknowledge, assign, resolve and reopen go through M.Alerts and persist in this browser only (demo state). Data: q_alerts-incidents.js. */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C;
const SEV_COLOR={critical:C.terra,warning:C.peachDeep,info:C.slate300};
const SEV_RANK={critical:0,warning:1,info:2};
const STATUS_OPTS=[{v:'all',label:'All statuses'},{v:'active',label:'Active (open and acknowledged)'},{v:'open',label:'Open'},{v:'acknowledged',label:'Acknowledged'},{v:'resolved',label:'Resolved'}];
const TABS=[{id:'alerts',label:'Alerts'},{id:'timeline',label:'Timeline'},{id:'history',label:'Incident history'}];
const dur=ms=>ms==null||ms!==ms?'—':U.dur(ms/1000);
const hrs=ms=>ms==null?NaN:ms/H;
const H=U.H;
const TL_KIND={crit:'crit',info:'',ok:'ok',warn:'warn'};

const envEff=(st,f)=>st.envSel&&st.envSel.for===f.env?st.envSel.v:f.env;
function filterList(d,st,env){
  return d.alerts.filter(a=>(env==='all'||a.env===env)&&(st.sev==='all'||!st.sev||a.sev===st.sev)&&(st.type==='all'||!st.type||a.type===st.type)
    &&(!st.status||st.status==='all'||(st.status==='active'?a.status!=='resolved':a.status===st.status))
    &&(!st.owner||st.owner==='all'||(st.owner==='none'?!a.owner:a.owner===st.owner)));
}

/* donut with a centred label drawn by a transparent inner pie (graphic text is left-aligned in this ECharts build) */
function donutX(o,cx,right){
  const d=Ch.donut(Object.assign({legend:true,radius:right?['42%','58%']:['52%','72%']},right?{legendPos:'right'}:{},o,{center:undefined}));
  const cy=right?'50%':'44%';
  if(right)d.legend.left='auto';d.legend.data=(o.items||[]).filter(i=>i.value>0).map(i=>i.name);d.series[0].center=[cx,cy];
  if(o.center)d.series.push({type:'pie',silent:true,center:[cx,cy],radius:['0%','30%'],tooltip:{show:false},data:[{value:1,name:'',itemStyle:{color:'transparent'},labelLine:{show:false},label:{show:true,position:'center',formatter:'{v|'+o.center.value+'}\n{t|'+o.center.title+'}',rich:{v:{fontSize:22,fontWeight:600,fontFamily:'Geist,Inter,sans-serif',color:C.ink,lineHeight:28},t:{fontSize:12,fontFamily:'Geist,Inter,sans-serif',color:C.axis,lineHeight:16}}}}]});
  return d;
}

M.page('alerts-incidents',{
  paramLabel:p=>p,
  async load(ctx){return ctx.param?M.Api.alertsDetail(ctx.f,ctx.param):M.Api.alertsOverview(ctx.f)},
  view(d,ctx){return ctx.param?detailView(d,ctx):listView(d,ctx)},
  mount(root,d,ctx){return ctx.param?detailMount(root,d,ctx):listMount(root,d,ctx)}
});

/* ============================================================ list */
function listView(d,ctx){
  const f=ctx.f,st=ctx.state,tab=st.tab||'alerts',env=envEff(st,f),S=d.byEnv[env],list=filterList(d,st,env);
  const envName=env==='all'?'all environments':DB.ENV_NAMES[env];
  const hd=UI.pageHeader({eyebrow:'Management',title:'Alerts and incidents',desc:'Open work, response times and history for '+envName+'. Response metrics cover warning and critical alerts created in the last '+d.statDays+' days (at least 30 days, so short ranges still have incidents to measure).',
    actions:'<button class="btn" data-reload>'+I('refresh',14)+'Refresh</button>'});
  const dl=(c,p)=>UI.delta({cur:c,prev:p,good:'down',prevText:dur(p*1000)});
  const kpis='<div class="grid">'+
    UI.kpi({cls:'c3 half',tone:'ink',label:'Open critical',tip:'Critical alerts that are open or acknowledged but not resolved.',value:'<span style="color:'+(S.openCritical?'#E7B7A3':'inherit')+'">'+S.openCritical+'</span>',corner:'<span style="color:var(--terra-300)">'+I('critical',18)+'</span>',meta:S.openCritical?'<button class="btn sm" data-quick="crit">Show them</button>':'Nothing critical is open'})+
    UI.kpi({cls:'c3 half',label:'Open warnings',tip:'Warning alerts that are open or acknowledged.',value:S.openWarning,meta:S.unassigned?S.unassigned+' active alert'+(S.unassigned===1?'':'s')+' without an owner':'Every active alert has an owner',extra:S.openWarning?'<div class="al-quick"><button class="btn sm" data-quick="warn">Show them</button></div>':''})+
    UI.kpi({cls:'c3 half',label:'Mean time to acknowledge',tip:'Mean of (acknowledged − created) over '+S.mtta.n+' warning and critical alerts created in the last '+d.statDays+' days. Delta compares with the previous period of the same length.',value:S.mtta.n?dur(S.mtta.v*1000):'—',delta:S.mtta.n&&S.mtta.prev===S.mtta.prev?dl(S.mtta.v,S.mtta.prev):'',meta:S.mtta.n+' alerts'})+
    UI.kpi({cls:'c3 half',label:'Mean time to resolve',tip:'Mean of (resolved − created) over '+S.mttr.n+' resolved warning and critical alerts created in the last '+d.statDays+' days.',value:S.mttr.n?dur(S.mttr.v*1000):'—',delta:S.mttr.n&&S.mttr.prev===S.mttr.prev?dl(S.mttr.v,S.mttr.prev):'',meta:S.mttr.n+' resolved'})+
    UI.chartPanel({cls:'c4',id:'al-type',h:230,title:'Alerts by type',sub:'Created in the last '+d.statDays+' days · '+S.window.n+' alert'+(S.window.n===1?'':'s'),aria:'Donut chart of alerts by type'})+
    UI.chartPanel({cls:'c8',id:'al-day',h:230,title:'Alerts per day',sub:'Stacked by severity · last '+(st.perDay||30)+' days · '+S.perDay[st.perDay||30].total+' alerts',actions:UI.seg([{v:30,label:'30 days'},{v:90,label:'90 days'}],st.perDay||30,'perday'),aria:'Stacked bar chart of alerts per day by severity'})+
  '</div>';
  const openN=d.alerts.filter(a=>(env==='all'||a.env===env)).length;
  const tabs=UI.tabs([{id:'alerts',label:'Alerts',count:list.length},{id:'timeline',label:'Timeline'},{id:'history',label:'Incident history',count:d.history.filter(a=>env==='all'||a.env===env).length}],tab,'altab');
  let body='';
  if(tab==='alerts'){
    const envOpts=[{v:'all',label:'All environments'}].concat(DB.ENVS.slice().reverse().map(e=>({v:e,label:DB.ENV_NAMES[e]+(e===f.env?' (current)':'')})));
    body=UI.filterBar(
      UI.select({id:'al-f-sev',label:'Severity',attr:'fsev',value:st.sev||'all',options:[{v:'all',label:'All severities'},{v:'critical',label:'Critical'},{v:'warning',label:'Warning'},{v:'info',label:'Info'}]})+
      UI.select({id:'al-f-type',label:'Type',attr:'ftype',value:st.type||'all',options:[{v:'all',label:'All types'}].concat(d.types.map(t=>({v:t.id,label:t.name})))})+
      UI.select({id:'al-f-status',label:'Status',attr:'fstatus',value:st.status||'all',options:STATUS_OPTS})+
      UI.select({id:'al-f-env',label:'Environment',attr:'fenv',value:env,options:envOpts})+
      UI.select({id:'al-f-owner',label:'Owner',attr:'fowner',value:st.owner||'all',options:[{v:'all',label:'Anyone'},{v:'none',label:'Unassigned'}].concat(d.owners.map(o=>({v:o.id,label:o.name})))})+
      '<span class="sp"></span><button class="btn" data-resetf>Reset filters</button>')+
      UI.panel({flush:true,title:'Alerts',sub:list.length+' of '+openN+' in '+envName+' · click a row for the detail, related metrics and actions',body:'<div id="al-table"></div>'});
  }else if(tab==='timeline'){
    body=UI.chartPanel({id:'al-gantt',h:Math.max(240,S.timeline.length*28+70),title:'Incident timeline',sub:'Each bar runs from creation to resolution (or now). The lighter part is the wait before acknowledgement.',tip:'Warning and critical alerts that were open at any point in the last '+d.statDays+' days.',aria:'Timeline of incidents'});
    if(!S.timeline.length)body=UI.panel({body:UI.empty({icon:'checkCircle',title:'No incidents in this window',text:'No warning or critical alerts were open in '+envName+' during the last '+d.statDays+' days.'})});
  }else{
    const H_=d.history.filter(a=>env==='all'||a.env===env);
    body='<div class="grid">'+UI.chartPanel({cls:'c12',id:'al-hist',h:230,title:'Time to acknowledge and resolve',sub:'Hours per resolved incident, oldest to newest',aria:'Grouped bar chart of time to acknowledge and resolve'})+
      UI.panel({cls:'c12',flush:true,title:'Resolved incidents',sub:H_.length+' warning and critical alerts resolved. Informational notices are not counted as incidents.',body:'<div id="al-htable"></div>'})+'</div>';
  }
  return hd+kpis+'<div style="margin-top:16px"></div>'+tabs+body;
}

function listMount(root,d,ctx){
  const f=ctx.f,st=ctx.state,tab=st.tab||'alerts',env=envEff(st,f),S=d.byEnv[env];
  const reset=()=>{const t=UI._ts['al-table'];if(t)t.page=0};
  UI.on(root,'click','[data-reload]',()=>ctx.reload());
  UI.on(root,'click','[data-altab]',(e,t)=>ctx.setState({tab:t.dataset.altab}));
  UI.on(root,'click','[data-perday]',(e,t)=>ctx.setState({perDay:+t.dataset.perday}));
  UI.on(root,'click','[data-quick]',(e,t)=>{reset();ctx.setState({tab:'alerts',sev:t.dataset.quick==='crit'?'critical':'warning',status:'active',type:'all',owner:'all'})});
  UI.on(root,'change','[data-fsev]',(e,t)=>{reset();ctx.setState({sev:t.value})});
  UI.on(root,'change','[data-ftype]',(e,t)=>{reset();ctx.setState({type:t.value})});
  UI.on(root,'change','[data-fstatus]',(e,t)=>{reset();ctx.setState({status:t.value})});
  UI.on(root,'change','[data-fenv]',(e,t)=>{reset();ctx.setState({envSel:{for:f.env,v:t.value}})});
  UI.on(root,'change','[data-fowner]',(e,t)=>{reset();ctx.setState({owner:t.value})});
  UI.on(root,'click','[data-resetf]',()=>{reset();ctx.setState({sev:'all',type:'all',status:'all',owner:'all',envSel:null})});
  /* summary charts */
  const bt=S.byType;
  const dn=donutX({items:bt.map(t=>({name:t.name,value:t.count,color:t.color})),legendValue:i=>String(i.value),center:{value:String(S.window.n),title:'alerts'}},'26%',true);
  Ch.mount('#al-type',dn,bt.length?undefined:{empty:{title:'No alerts in this window',text:'Nothing was created in '+(env==='all'?'any environment':DB.ENV_NAMES[env])+' in the last '+d.statDays+' days.'}});
  const pd=S.perDay[st.perDay||30];
  Ch.mount('#al-day',Ch.stackedBar({x:pd.labels,series:['critical','warning','info'].map(s=>({name:s[0].toUpperCase()+s.slice(1),data:pd.sev[s],color:SEV_COLOR[s]})),yFmt:v=>String(v),barMaxWidth:18,splitNumber:3}),pd.total?undefined:{empty:{title:'No alerts in this period'}});
  if(tab==='alerts'){
    const rows=filterList(d,st,env);
    UI.table(document.getElementById('al-table'),{id:'al-table',pageSize:10,rows,rowKey:r=>r.id,initialSort:{key:'ts',dir:'desc'},exportName:'meridian-alerts-'+env,search:{placeholder:'Search title, id or source'},
      onRowClick:r=>M.nav('alerts-incidents',M.param(r.id)),empty:{icon:'checkCircle',title:'No alerts match these filters',text:'Change the filters above, or reset them to see every alert.'},
      columns:[
        {key:'sev',label:'Severity',sort:r=>SEV_RANK[r.sev],text:r=>r.sev,render:r=>UI.sev(r.sev)},
        {key:'title',label:'Alert',width:'28%',text:r=>r.id+' '+r.title,render:r=>'<span class="name">'+U.esc(r.title)+'</span><span class="sub mono">'+r.id+'</span>'},
        {key:'typeName',label:'Type',cls:'nowrap'},
        {key:'sourceName',label:'Source',text:r=>r.sourceKind+' '+r.sourceName,render:r=>U.esc(r.sourceName)+'<span class="sub">'+r.sourceKind+'</span>'},
        {key:'env',label:'Environment',text:r=>r.env,render:r=>UI.envTag(r.env),cls:'nowrap'},
        {key:'status',label:'Status',render:r=>UI.alertStatus(r.status),cls:'nowrap'},
        {key:'ownerName',label:'Owner',render:r=>UI.person(r.owner),text:r=>r.ownerName||'unassigned',cls:'nowrap'},
        {key:'age',label:'Age',align:'r',sort:r=>r.status==='resolved'?r.ttres:r.age,text:r=>r.status==='resolved'?'resolved in '+dur(r.ttres):dur(r.age)+' open',render:r=>r.status==='resolved'?'<span class="muted" data-tip="Time from creation to resolution">'+dur(r.ttres)+'</span>':'<span data-tip="Open for '+dur(r.age)+'">'+dur(r.age)+'</span>',cls:'nowrap'},
        {key:'ts',label:'Created',render:r=>U.dt(r.ts),cls:'nowrap',mono:true}
      ]});
  }else if(tab==='timeline'){
    const tl=S.timeline.slice().reverse(),bars=[];
    tl.forEach((t,i)=>{const col=SEV_COLOR[t.sev];
      if(t.ack&&t.ack>t.start){bars.push({row:i,start:t.start,end:t.ack,color:col,opacity:.4,alert:t,part:'Waiting for acknowledgement'});bars.push({row:i,start:t.ack,end:t.end,color:col,opacity:.95,alert:t,part:t.open?'In progress':'Being worked'})}
      else bars.push({row:i,start:t.start,end:t.end,color:col,opacity:t.ack?.95:.55,alert:t,part:t.open?(t.ack?'In progress':'Open, not acknowledged'):'Resolved immediately'})});
    if(tl.length)Ch.mount('#al-gantt',Ch.gantt({rows:tl.map(t=>t.id),bars,min:DB.NOW-d.statDays*U.D,max:DB.NOW+U.H*6,labelWidth:70,xFmt:v=>U.date(v),
      tipFmt:b=>'<b>'+b.alert.id+'</b> · '+U.esc(b.alert.title)+'<br>'+b.alert.sev+' · '+b.part+'<br>'+U.dt(b.start)+' → '+(b.alert.open&&b.end===b.alert.end?'now':U.dt(b.end))}),{onClick:p=>{const b=bars[p.dataIndex];if(b)M.nav('alerts-incidents',M.param(b.alert.id))}});
  }else{
    const H_=d.history.filter(a=>env==='all'||a.env===env).slice().sort((a,b)=>a.resolvedAt-b.resolvedAt);
    Ch.mount('#al-hist',Ch.groupedBar({x:H_.map(a=>a.id),xInterval:0,xRotate:35,series:[{name:'Time to acknowledge',data:H_.map(a=>a.ttack==null?NaN:hrs(a.ttack)),color:C.slate300},{name:'Time to resolve',data:H_.map(a=>hrs(a.ttres)),color:C.terra}],yFmt:v=>v.toFixed(v<10?1:0)+' h',barMaxWidth:16}),H_.length?undefined:{empty:{title:'No resolved incidents'}});
    UI.table(document.getElementById('al-htable'),{id:'al-htable',pageSize:10,rows:H_.slice().reverse(),rowKey:r=>r.id,initialSort:{key:'resolvedAt',dir:'desc'},exportName:'meridian-incident-history-'+env,onRowClick:r=>M.nav('alerts-incidents',M.param(r.id)),
      empty:{icon:'inbox',title:'No resolved incidents yet'},
      columns:[
        {key:'sev',label:'Severity',sort:r=>SEV_RANK[r.sev],text:r=>r.sev,render:r=>UI.sev(r.sev)},
        {key:'title',label:'Incident',text:r=>r.id+' '+r.title,render:r=>'<span class="name">'+U.esc(r.title)+'</span><span class="sub mono">'+r.id+' · '+U.esc(r.typeName)+'</span>'},
        {key:'env',label:'Environment',render:r=>UI.envTag(r.env)},
        {key:'ownerName',label:'Owner',render:r=>UI.person(r.owner),text:r=>r.ownerName||'unassigned'},
        {key:'ts',label:'Opened',render:r=>U.dt(r.ts),mono:true,cls:'nowrap'},
        {key:'ttack',label:'To acknowledge',align:'r',render:r=>dur(r.ttack),text:r=>r.ttack==null?'':Math.round(r.ttack/60000)+' min',mono:true,cls:'nowrap'},
        {key:'ttres',label:'To resolve',align:'r',render:r=>dur(r.ttres),text:r=>Math.round(r.ttres/60000)+' min',mono:true,cls:'nowrap'},
        {key:'resolvedAt',label:'Resolved',render:r=>U.dt(r.resolvedAt),mono:true,cls:'nowrap'}
      ]});
  }
}

/* ============================================================ detail */
function kvRow(k,v,html){return[k,v,html]}
function detailView(d,ctx){
  const back='<a class="btn ghost" href="#alerts-incidents">'+I('chevronLeft',14)+'All alerts</a>';
  if(d.notFound)return UI.pageHeader({eyebrow:'Management',title:'Alert not found',desc:'No alert matches “'+d.param+'”.',actions:back})+UI.empty({icon:'alerts',title:'Unknown alert',text:'The link may be out of date. Open the alert list to pick another.',action:'<a class="btn mt8" href="#alerts-incidents">Open the alert list</a>'});
  const a=d.alert,f=ctx.f;
  const people='<option value="">Unassigned</option>'+d.people.map(p=>'<option value="'+p.id+'"'+(p.id===a.owner?' selected':'')+'>'+U.esc(p.name)+'</option>').join('');
  const side='<aside class="panel al-side" aria-label="Alerts in '+U.esc(DB.ENV_NAMES[a.env])+'"><div class="p-head"><div><h3>'+U.esc(DB.ENV_NAMES[a.env])+' alerts</h3><div class="sub">'+d.peers.length+' total · open first</div></div></div><div class="p-body"><div class="hlist">'+
    d.peers.map(p=>'<a class="hrow'+(p.id===a.id?' cur':'')+'" href="#alerts-incidents--'+M.param(p.id)+'" '+(p.id===a.id?'aria-current="true"':'')+'><span class="al-dot" style="background:'+SEV_COLOR[p.sev]+';margin-top:5px"></span><div class="grow"><div class="nm">'+U.esc(p.title)+'</div><div class="why">'+p.id+' · '+p.status+' · '+U.rel(p.ts)+'</div></div></a>').join('')+'</div></div></aside>';
  const actions=a.status==='resolved'
    ?'<div class="al-acts"><button class="btn" data-act="reopen">'+I('rewind',14)+'Reopen</button></div><p class="muted" style="font-size:12.5px;margin-top:10px">Resolved '+U.dt(a.resolvedAt)+' after '+dur(a.ttres)+'.</p>'
    :'<div class="al-acts">'+(a.status==='open'?'<button class="btn primary" data-act="ack">'+I('check',14)+'Acknowledge</button>':'')+'<button class="btn" data-act="resolve">'+I('checkCircle',14)+'Resolve</button></div>';
  const assign='<div class="al-acts mt12"><div class="field grow"><label for="al-owner">Owner</label><select class="sel" id="al-owner">'+people+'</select></div><button class="btn" data-act="assign">Assign owner</button></div>';
  const R=d.related;
  const info=[kvRow('Alert id','<span class="mono">'+a.id+'</span>',true),kvRow('Type',a.typeName),kvRow('Environment',UI.envTag(a.env),true),kvRow('Source',a.sourceKind+': '+a.sourceName),kvRow('Created',U.dtY(a.ts)),kvRow('Age',a.status==='resolved'?'Resolved in '+dur(a.ttres):dur(a.age)+' open')];
  const info2=[kvRow('Owner',UI.person(a.owner),true),kvRow('Acknowledged',a.ackAt?U.dt(a.ackAt)+' · after '+dur(a.ttack):'Not yet'),kvRow('Resolved',a.resolvedAt?U.dt(a.resolvedAt)+' · after '+dur(a.ttres):'Not yet'),
    a.model?kvRow('Model','<a class="link" href="#model-registry--'+a.model+'">'+U.esc(a.modelName)+'</a>',true):kvRow('Model','Not tied to a model'),
    a.endpoint?kvRow('Endpoint','<a class="link" href="#api-endpoints--'+M.param(a.endpoint)+'">'+U.esc(a.endpoint.split(':')[1])+'</a>',true):kvRow('Endpoint','None'),kvRow('Severity',UI.sev(a.sev),true)];
  const hd=UI.pageHeader({eyebrow:'Management · Alert '+a.id,title:a.title,desc:'',actions:back});
  const steps=(d.steps.length?'<ol class="al-steps">'+d.steps.map(s=>'<li>'+U.esc(s)+'</li>').join('')+'</ol>':'');
  const main='<div class="grid">'+
    UI.panel({cls:'c12',body:'<div class="al-badges">'+UI.sev(a.sev)+UI.alertStatus(a.status)+UI.badge('neutral',a.typeName)+UI.envTag(a.env)+'</div><p style="font-size:14px;margin:12px 0 14px;max-width:80ch">'+U.esc(a.desc)+'</p><div class="al-cols"><dl class="kv">'+info.map(r=>'<dt>'+U.esc(r[0])+'</dt><dd>'+(r[2]?r[1]:U.esc(r[1]))+'</dd>').join('')+'</dl><dl class="kv">'+info2.map(r=>'<dt>'+U.esc(r[0])+'</dt><dd>'+(r[2]?r[1]:U.esc(r[1]))+'</dd>').join('')+'</dl></div>'})+
    UI.panel({cls:'c5',title:'Actions',sub:'Respond to this alert',body:actions+assign+'<div class="al-note" style="margin-top:14px">'+I('info',15)+'<div><b>Demo state.</b> Acknowledge, assign, resolve and reopen are stored in this browser only and are not sent to any system. Reset them in Settings.</div></div>'})+
    UI.panel({cls:'c7',tone:'peach',title:'Runbook',sub:'What to check and where to go next',body:(d.runbook?'<p style="font-size:13.5px"><b>'+U.esc(d.runbook)+'</b></p>':'')+steps+(d.links.length?'<div class="row wrap gap8 mt12">'+d.links.map(l=>'<a class="btn sm" href="'+l.href+'">'+U.esc(l.label)+'</a>').join('')+'</div>':'')})+
    (R?UI.chartPanel({cls:'c12',id:'al-rel',h:290,title:'Related metric: '+R.title,sub:R.sub,aria:'Chart of the metric related to this alert'}):UI.panel({cls:'c12',title:'Related metric',body:UI.empty({icon:'info',title:'No metric is attached to this alert',text:'This is an informational '+a.typeName.toLowerCase()+' notice. See the incident timeline for what happened.'})}))+
    UI.panel({cls:'c12',title:'Incident timeline',sub:d.timeline.length+' event'+(d.timeline.length===1?'':'s')+' · times in UTC',body:'<div class="timeline">'+d.timeline.map(t=>'<div class="tl-item '+(TL_KIND[t.kind]||'')+'"><div>'+U.esc(t.text)+(t.local?'<span class="al-local">demo action</span>':'')+'</div><div class="t">'+U.dtY(t.ts)+'</div></div>').join('')+'</div>'})+
  '</div>';
  return hd+'<div class="al-split">'+side+'<div>'+main+'</div></div>';
}

function relatedOption(R){
  const fm={ms:U.ms,pct2:v=>v.toFixed(2)+'%',frac:v=>(v*100).toFixed(1)+'%',num:v=>U.n(v,0),psi:v=>v.toFixed(2),usd:v=>'$'+(v>=1000?(v/1000).toFixed(1)+'K':Math.round(v)),min:v=>v.toFixed(0)+' min'}[R.fmt]||(v=>String(v));
  const all=[].concat(...R.series.map(s=>s.data.filter(v=>v===v)),...(R.markLines||[]).map(m=>m.y)),mx=Math.max.apply(null,all);
  const alertLine={xAxis:R.alertMark.x,lineStyle:{color:C.ink,type:'solid',width:1.4},label:{show:true,formatter:R.alertMark.text,position:'insideEndTop',color:C.mauve,fontSize:11,backgroundColor:'rgba(253,251,247,.85)',padding:[1,3]}};
  let opt;
  if(R.bars){
    opt=Ch.bar({x:R.x,series:[{name:R.series[0].name,data:R.series[0].data,color:C.olive300}],pointColors:R.pointColors,yFmt:fm,legend:false,barMaxWidth:16,markLines:[]});
  }else{
    opt=Ch.line({x:R.x,series:R.series.map(s=>({name:s.name,data:s.data,color:s.color,width:s.width,area:s.area})),yFmt:fm,scale:R.kind==='perf',legend:R.series.length>1,
      yMax:(R.kind==='latency'||R.kind==='error'||R.kind==='drift')?mx*1.12:undefined,
      markLines:(R.markLines||[]).map(m=>({y:m.y,label:m.label,color:m.color})),markAreas:R.band?[{x0:R.band.x0,x1:R.band.x1,label:R.band.label,color:C.terra,alpha:.16}]:undefined});
  }
  const ml=opt.series[0].markLine||(opt.series[0].markLine={silent:true,symbol:'none',animation:false,data:[]});ml.data.push(alertLine);
  return opt;
}

function detailMount(root,d,ctx){
  if(d.notFound)return;
  const a=d.alert;
  const cur=root.querySelector('.al-side .cur');if(cur&&cur.scrollIntoView)try{cur.scrollIntoView({block:'nearest'})}catch(e){}
  if(d.related)Ch.mount('#al-rel',relatedOption(d.related));
  UI.on(root,'click','[data-act]',(e,t)=>{
    const act=t.dataset.act;
    if(act==='ack'){M.Alerts.ack(a.id);UI.toast(a.id+' acknowledged (demo state)','ok')}
    else if(act==='reopen'){M.Alerts.reopen(a.id);UI.toast(a.id+' reopened (demo state)')}
    else if(act==='assign'){const v=document.getElementById('al-owner').value;M.Alerts.assign(a.id,v||null);UI.toast(v?'Assigned to '+DB.person(v).name+' (demo state)':'Owner cleared (demo state)','ok')}
    else if(act==='resolve')UI.confirm({title:'Resolve '+a.id+'?',body:'This marks the alert as resolved in this browser only. Nothing is sent to an on-call or ticketing system.',confirmLabel:'Resolve alert',extra:'<div class="field"><label for="al-note">Resolution note (optional)</label><textarea class="inp" id="al-note" rows="3" placeholder="What fixed it?"></textarea></div>',
      onConfirm:m=>{const n=m.querySelector('#al-note');M.Alerts.resolve(a.id,n?n.value.trim():'');UI.toast(a.id+' resolved (demo state)','ok')}});
  });
}
})();
