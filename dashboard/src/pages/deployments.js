/* Page: Deployments. Active deployments of the selected environment (replicas, traffic, CPU / memory / GPU, health), deployment activity,
   release and rollback history; detail view at #deployments--<deploymentId> with utilisation timelines, SLO compliance, rollout history and alerts.
   Deploy, promote and rollback are NOT wired: they are shown disabled with an explanation, plus a harmless "copy rollback command". */
(function(){
const M=window.M,U=M.U,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,esc=U.esc;
/* every cell is wrapped in one block so the phone card layout (flex rows) keeps multi-line cells together */
const Table=(el,cfg)=>{cfg.columns=cfg.columns.map(c=>c.render?Object.assign({},c,{render:r=>'<div class="dep-tdc">'+c.render(r)+'</div>'}):c);return UI.table(el,cfg)};
const ENV_NAME={dev:'Development',staging:'Staging',prod:'Production'};
const LOCK_TIP='Needs backend integration and the ml-deployer role. This demo cannot change a deployment.';
const locked=(label,icon,cls,tip)=>'<span class="dep-locked" data-tip="'+esc(tip||LOCK_TIP)+'" tabindex="0"><button class="btn '+(cls||'')+'" disabled>'+(icon?I(icon,14):'')+esc(label)+'</button></span>';
const utilColor=v=>v>=90?C.terra:v>=75?C.peachDeep:C.slate;
const STRATEGY={rolling:['info','Rolling'],'blue-green':['neutral','Blue-green'],canary:['warn','Canary']};
const strategyBadge=s=>{const x=STRATEGY[s]||['neutral',s];return UI.badge(x[0],x[1])};
const health=s=>UI.health(s==='healthy'?'healthy':'warning',s==='healthy'?'Healthy':'Degraded');
const meterCell=(v,label)=>v==null||v!==v?'<span class="faint">no GPU</span>':'<div class="dep-u"><b class="num">'+Math.round(v)+'%</b>'+UI.meter(v,utilColor(v))+'</div>';

M.page('deployments',{
  paramLabel:p=>{const d=M.DB.deployment(p);return d?M.DB.model(d.model).name+' · '+({dev:'Dev',staging:'Staging',prod:'Prod'})[d.env]:p},
  async load(ctx){return ctx.param?M.Api.deploymentsDetail(ctx.f,ctx.param):M.Api.deploymentsList(ctx.f)},
  view(d,ctx){return ctx.param?detailView(d,ctx):listView(d,ctx)},
  mount(root,d,ctx){return ctx.param?detailMount(root,d,ctx):listMount(root,d,ctx)}
});

/* ================================================================== LIST */
function listView(d,ctx){
  const f=ctx.f,envN=ENV_NAME[f.env],t=d.totals,st=ctx.state;
  const head=UI.pageHeader({eyebrow:'Model management',title:'Deployments',desc:t.n?t.n+' active deployment'+(t.n===1?'':'s')+' in '+envN+'. CPU, memory and GPU are means of the last six hours; traffic, latency and errors cover '+d.win.label.toLowerCase()+'.':'Deployment monitoring for '+envN+'.',
    actions:'<button class="btn" data-reload>'+I('refresh',14)+'Refresh</button>'+locked('New deployment','deploy','primary')});
  if(!t.n)return head+UI.empty({icon:'deploy',title:'No deployments in '+envN,text:'No model is deployed here for the selected workspace. Switch the environment or workspace in the sidebar.'});
  const degraded=d.rows.filter(r=>r.status!=='healthy'),sat=d.rows.filter(r=>Math.max(r.cpu,r.mem,r.gpu==null?0:r.gpu)>=85);
  const attention=degraded.length?degraded.map(r=>'<a class="dep-att" href="#deployments--'+r.id+'"><b>'+esc(r.modelName)+'</b> <span class="mono" style="font-size:12px">'+esc(r.version)+'</span><span class="why">'+esc(r.reason||'Degraded')+'</span></a>').join(''):
    '<div class="row gap8" style="margin-top:2px">'+I('checkCircle',20)+'<div><b>All deployments within SLO</b><div class="muted" style="font-size:12.5px">p95 and error rate are inside their targets over the last six hours.</div></div></div>';
  const gpuTxt=t.gpuN?U.n(t.gpu,0)+'% GPU across '+t.gpuN+' GPU deployment'+(t.gpuN>1?'s':''):'No GPU deployments in '+envN;
  return head+'<div class="grid">'+
    UI.kpi({cls:'c3',tone:'slate',lg:true,label:'Active deployments',tip:'Deployments with a serving version in '+envN+'.',value:String(t.n),meta:t.healthy+' healthy · '+t.degraded+' degraded'+(t.canary?' · '+t.canary+' canary':''),
      extra:'<div class="mt8">'+UI.mbar([{v:t.healthy,color:'#A3A692',label:'Healthy',text:t.healthy+' deployment'+(t.healthy===1?'':'s')},{v:t.degraded,color:C.peach,label:'Degraded',text:t.degraded+' deployment'+(t.degraded===1?'':'s')}].filter(x=>x.v>0))+'</div>'})+
    UI.kpi({cls:'c3',label:'Replicas ready',tip:'Ready replicas against desired replicas across all deployments. Autoscaling bounds are shown below.',value:'<div class="row gap12 dep-rg">'+UI.ring({value:t.ready,max:t.desired||1,size:72,stroke:8,color:t.ready===t.desired?C.olive:C.peachDeep,label:t.ready+'/'+t.desired,sub:''})+'<div style="font-size:12.5px;font-weight:400;letter-spacing:0;line-height:1.4" class="muted">'+(t.ready===t.desired?'All desired replicas ready':(t.desired-t.ready)+' replica'+(t.desired-t.ready>1?'s':'')+' not ready')+'</div></div>',meta:'Autoscaling bounds '+t.min+' to '+t.max+' replicas in total'})+
    UI.kpi({cls:'c3',label:'Mean utilisation · now',tip:'Mean over the last six hours across deployments. Amber at 75%, terracotta at 90%.',value:U.n(t.cpu,0)+'<small>% CPU</small>',meta:'Memory '+U.n(t.mem,0)+'%',
      extra:'<div class="mt4">'+UI.meter(t.cpu,utilColor(t.cpu))+'</div><div class="muted" style="font-size:11.5px;margin-top:6px">'+esc(gpuTxt)+(sat.length?' · '+sat.length+' above 85%':'')+'</div>'})+
    UI.panel({cls:'c3',tone:'peach',title:degraded.length?'Needs attention':'Rollout status',sub:degraded.length?degraded.length+' deployment'+(degraded.length>1?'s':'')+' outside SLO':envN,body:attention})+
  '</div>'+
  UI.panel({cls:'mt16',flush:true,title:'Active deployments',sub:'Click a row for replicas, utilisation, SLO compliance and rollout history',body:'<div id="dep-table" class="dep-tbl"></div>'})+
  '<div class="grid mt16">'+
    UI.chartPanel({cls:'c5',id:'ch-act',h:260,title:'Deployment activity',sub:'Weekly releases and rollbacks in '+envN+', last 90 days · '+t.deploys30+' deploys and '+t.rollbacks30+' rollback'+(t.rollbacks30===1?'':'s')+' in the last 30 days',aria:'Stacked bars of deployments and rollbacks per week',legend:UI.legendRow([{color:C.slate,label:'Deployments'},{color:C.terra,label:'Rollbacks'}])})+
    UI.panel({cls:'c7',tone:'ink',title:'Resource utilisation by deployment',sub:'Mean of the last six hours · bars turn amber at 75% and terracotta at 90%',body:'<div id="ch-util" class="chart" style="height:'+Math.max(230,d.rows.length*54+40)+'px"></div>'})+
    UI.panel({cls:'c12',flush:true,title:'Release and rollback history',sub:(st.log==='rollback'?'Rollbacks only':'All releases')+' in '+envN+', last 180 days',actions:UI.seg([{v:'all',label:'All releases'},{v:'rollback',label:'Rollbacks only'}],st.log||'all','log'),body:'<div id="dep-log"></div>'})+
  '</div>';
}
function listMount(root,d,ctx){
  const st=ctx.state,f=ctx.f,t=d.totals;
  UI.on(root,'click','[data-reload]',()=>ctx.reload());
  UI.on(root,'click','[data-log]',(e,t2)=>ctx.setState({log:t2.dataset.log}));
  if(!t.n)return;
  const open=r=>M.nav('deployments',r.id);
  Table(root.querySelector('#dep-table'),{id:'dep-table',pageSize:8,search:{placeholder:'Search deployments…'},exportName:'meridian-deployments-'+f.env,rows:d.rows,onRowClick:open,initialSort:{key:'status',dir:'desc'},columns:[
    {key:'modelName',label:'Model',sort:r=>r.modelName.toLowerCase(),text:r=>r.modelName,render:r=>'<span class="row gap8" style="display:flex;align-items:flex-start"><i class="dep-sw" style="background:'+r.color+'"></i><span><a class="name dep-link" href="#deployments--'+r.id+'">'+esc(r.modelName)+'</a><span class="sub">'+esc(r.instance)+'</span></span></span>'},
    {key:'version',label:'Version',cls:'nw',sort:r=>r.version,text:r=>r.version,render:r=>'<a class="mono dep-link" style="font-weight:620" href="#model-versions--'+r.versionId+'">'+esc(r.version)+'</a><span class="sub">'+esc(r.stage)+'</span>'},
    {key:'endpoint',label:'Endpoint · env',sort:r=>r.endpoint.path,text:r=>r.endpoint.path+' '+r.env,render:r=>'<span class="mono" style="font-size:11.5px">'+esc(r.endpoint.path)+'</span><span class="sub">'+esc(ENV_NAME[r.env])+' · '+esc(r.endpoint.slug)+'</span>'},
    {key:'strategy',label:'Strategy',text:r=>r.strategy,render:r=>strategyBadge(r.strategy)},
    {key:'replicas',label:'Replicas',align:'r',cls:'nw',sort:r=>r.replicas.ready/r.replicas.desired,text:r=>r.replicas.ready+'/'+r.replicas.desired,render:r=>'<b class="num">'+r.replicas.ready+'/'+r.replicas.desired+'</b><span class="sub">min '+r.replicas.min+' · max '+r.replicas.max+'</span>'},
    {key:'traffic',label:'Traffic',sort:r=>r.traffic,text:r=>r.traffic+'%',render:r=>'<div class="dep-u"><b class="num">'+r.traffic+'%</b>'+UI.meter(r.traffic,r.traffic<100?C.peachDeep:C.slate)+'</div>'+(r.traffic<100?'<span class="sub">canary share</span>':'')},
    {key:'cpu',label:'CPU',sort:r=>r.cpu,text:r=>Math.round(r.cpu)+'%',render:r=>meterCell(r.cpu)},
    {key:'mem',label:'Memory',sort:r=>r.mem,text:r=>Math.round(r.mem)+'%',render:r=>meterCell(r.mem)},
    {key:'gpu',label:'GPU',sort:r=>r.gpu,text:r=>r.gpu==null?'no GPU':Math.round(r.gpu)+'%',render:r=>meterCell(r.gpu)},
    {key:'status',label:'Health',sort:r=>r.status==='healthy'?0:1,text:r=>r.status,render:r=>health(r.status)+'<span class="sub truncate" style="max-width:150px" title="'+esc(r.reason||'')+'">'+esc(r.reason||'p95 '+U.ms(r.p95Now)+' · errors '+U.pc(r.errNow,2))+'</span>'},
    {key:'since',label:'Since',cls:'nw',sort:r=>r.since,text:r=>U.iso(r.since),render:r=>U.rel(r.since)+'<span class="sub">'+U.date(r.since)+'</span>'}]});
  /* activity */
  const a=d.activity;
  const hasAct=a.buckets.some(b=>b.deploy+b.rollback>0),actOpt=hasAct?Ch.bar({x:a.labels,stack:true,series:[{name:'Deployments',data:a.buckets.map(b=>b.deploy),color:C.slate},{name:'Rollbacks',data:a.buckets.map(b=>b.rollback),color:C.terra}],legend:false,yFmt:v=>String(v),splitNumber:3,barMaxWidth:30,yMax:Math.max(2,...a.buckets.map(b=>b.deploy+b.rollback))}):null;
  if(actOpt)actOpt.yAxis.minInterval=1;
  Ch.mount('#ch-act',actOpt,
    hasAct?{}:{empty:{title:'No deployment events',text:'Nothing was released in '+ENV_NAME[f.env]+' in the last 90 days.'}});
  /* utilisation (ink) */
  const names=d.rows.map(r=>r.modelName);
  const pc=(k)=>d.rows.map(r=>r[k]==null?null:+r[k].toFixed(1));
  const util=Ch.bar({dark:true,horizontal:true,x:names,series:[{name:'CPU',data:pc('cpu'),color:C.slate300},{name:'Memory',data:pc('mem'),color:C.olive300},{name:'GPU',data:pc('gpu'),color:C.peach}],yFmt:v=>v+'%',yMax:100,yMin:0,barMaxWidth:11,barGap:'18%'});
  util.xAxis.max=100;util.xAxis.interval=25;util.yAxis.axisLabel=Object.assign({},util.yAxis.axisLabel,{color:'#EDE6DA',fontSize:12,width:130,overflow:'truncate'});
  util.tooltip.valueFormatter=v=>v==null?'No GPU':v.toFixed(0)+'%';
  util.series.forEach(s=>{s.label={show:true,position:'right',color:'#EDE6DA',fontSize:10.5,formatter:p=>p.value==null?'':Math.round(p.value)+'%'}});
  util.series[0].markLine={silent:true,symbol:'none',animation:false,data:[{xAxis:75,lineStyle:{color:C.peach,type:'dashed',width:1},label:{show:false}},{xAxis:90,lineStyle:{color:C.terra300,type:'dashed',width:1},label:{show:false}}]};
  util.grid.right=30;
  Ch.mount('#ch-util',util);
  /* log */
  const ev=d.events.filter(e=>st.log!=='rollback'||e.type==='rollback');
  Table(root.querySelector('#dep-log'),{id:'dep-log',pageSize:6,search:false,exportName:'meridian-releases-'+f.env,rows:ev,rowKey:r=>r.dep+r.ts,onRowClick:r=>M.nav('deployments',r.dep),
    empty:{icon:'checkCircle',title:st.log==='rollback'?'No rollbacks in '+ENV_NAME[f.env]:'No releases in '+ENV_NAME[f.env],text:st.log==='rollback'?'Nothing was rolled back here in the last 180 days.':'No release was recorded in the last 180 days.'},
    columns:[{key:'ts',label:'When',sort:r=>r.ts,text:r=>U.iso(r.ts),render:r=>U.dt(r.ts)+'<span class="sub">'+U.rel(r.ts)+'</span>'},
      {key:'type',label:'Event',text:r=>r.type,render:r=>UI.badge(r.type==='rollback'?'crit':'info',r.type==='rollback'?'Rollback':'Deploy',r.type==='rollback'?'rewind':'deploy')},
      {key:'modelName',label:'Model',text:r=>r.modelName,render:r=>'<span class="row gap8" style="display:inline-flex"><i class="dep-sw" style="background:'+r.color+'"></i>'+esc(r.modelName)+'</span>'},
      {key:'to',label:'Version',text:r=>(r.from||'initial')+' → '+r.to,render:r=>'<span class="mono">'+(r.from?esc(r.from):'initial')+' → <b>'+esc(r.to)+'</b></span>'},
      {key:'by',label:'By',render:r=>esc(r.by)},{key:'reason',label:'Reason',render:r=>esc(r.reason)},{key:'status',label:'Result',render:r=>UI.status('ok',r.status[0].toUpperCase()+r.status.slice(1))}]});
}

/* ================================================================== DETAIL */
function backLink(){return '<a class="btn" href="#deployments">'+I('chevronLeft',14)+'Back to deployments</a>'}
function pctOf(n,d){return d?n/d*100:NaN}
function detailView(d,ctx){
  if(d.missing)return UI.pageHeader({eyebrow:'Model management',title:'Deployment not found',actions:backLink()})+UI.empty({icon:'deploy',title:'No deployment with ID “'+d.param+'”',text:'Open the deployment list and pick a deployment.'});
  const p=d.dep,m=d.model,e=d.endpoint,s=d.slo,envN=ENV_NAME[p.env];
  const rb=d.rollbackCmd;
  const note=d.envMismatch?'<div class="callout dep-note mt12" role="note">'+I('info',16)+'<div>This is a <b>'+esc(envN)+'</b> deployment. The environment selector is set to '+esc(ENV_NAME[d.selectedEnv])+'; this page always shows the environment of the deployment. <a class="link" href="#deployments">Back to the '+esc(ENV_NAME[d.selectedEnv])+' list</a></div></div>':'';
  const bounds=[];for(let i=1;i<=p.replicas.max;i++)bounds.push('<i class="dep-cell '+(i<=p.replicas.ready?'ready':i<=p.replicas.desired?'wait':i<=p.replicas.min?'min':'')+'" title="Replica slot '+i+'"></i>');
  const timeline=d.history.length?'<div class="timeline">'+d.history.map(h=>'<div class="tl-item '+(h.type==='rollback'?'crit':'ok')+'"><div class="row gap8 wrap">'+UI.badge(h.type==='rollback'?'crit':'info',h.type==='rollback'?'Rollback':'Deploy',h.type==='rollback'?'rewind':'deploy')+'<span class="mono" style="font-size:12.5px">'+(h.from?esc(h.from):'initial')+' → <b>'+esc(h.to)+'</b></span></div><div class="t">'+U.dtY(h.ts)+' · '+esc(h.by)+'</div><div style="font-size:12.5px;margin-top:2px">'+esc(h.reason)+'</div></div>').join('')+
    '<div class="tl-item neutral"><div class="muted" style="font-size:12.5px">History is kept for 180 days. Current version has served since '+U.dt(p.since)+'.</div></div></div>':UI.empty({icon:'deploy',title:'No release events',text:'No deploy or rollback was recorded for this deployment in the last 180 days.'});
  const alerts=d.alerts.length?d.alerts.map(a=>'<a class="alert-li" href="#alerts-incidents--'+M.param(a.id)+'"><span class="st st-'+(a.sev==='critical'?'crit':a.sev==='warning'?'warn':'info')+'" style="margin-top:3px"><span class="dot"></span></span><div class="grow"><div class="t">'+esc(a.title)+'</div><div class="m">'+esc(a.id)+' · '+U.rel(a.ts)+' · '+esc(a.status)+'</div></div></a>').join(''):UI.empty({icon:'checkCircle',title:'No alerts',text:'No alert has been raised for this deployment.'});
  const ring=(label,v,tipLabel)=>'<div class="dep-ring">'+(v==null||v!==v?'<div class="dep-ring-off"><span>no GPU</span></div>':UI.ring({value:v,max:100,size:88,stroke:9,color:utilColor(v),label:Math.round(v)+'%',sub:''}))+'<div class="dep-ring-l">'+label+'</div></div>';
  const sloStat=(l,v,c)=>'<div class="s"><span>'+l+'</span><b'+(c?' style="color:'+c+'"':'')+'>'+v+'</b></div>';
  const hasAny=s.hours>0;
  return UI.pageHeader({eyebrow:'Model management',title:m.name,desc:e.path+' · '+envN+' · '+p.instance+' · '+e.auth+' · '+d.win.label+' view',
      actions:backLink()+(rb?'<button class="btn" data-copyrb>'+I('copy',14)+'Copy rollback command</button>':locked('Copy rollback command','copy','','No earlier version has served this deployment, so there is nothing to roll back to.'))+locked('Roll back','rewind','danger')+locked('Deploy version','deploy','primary')})+
    '<div class="row gap8 wrap dep-badges">'+UI.envTag(p.env)+health(p.status)+strategyBadge(p.strategy)+'<span class="mono" style="font-size:12.5px;font-weight:620">'+esc(p.version)+'</span>'+UI.stage(p.stage)+'<span class="dep-sep"></span><span class="row gap8" style="display:inline-flex"><i class="dep-sw" style="background:'+m.color+'"></i><a class="link" href="#model-registry--'+m.id+'">'+esc(m.name)+'</a></span><span class="muted" style="font-size:12.5px">owned by '+esc(m.ownerName)+' · '+esc(m.team)+'</span></div>'+note+
  '<div class="grid mt16">'+
    UI.kpi({cls:'c3',tone:p.status==='healthy'?'slate':undefined,lg:true,label:'Status',tip:'Deployment health from the last six hours: p95 latency and error rate against the endpoint SLO.',value:p.status==='healthy'?'Healthy':'<span style="color:var(--terra-700)">Degraded</span>',meta:p.reason||'p95 '+U.ms(s.nowP95)+' and errors '+U.pc(s.nowErr,2)+' are inside SLO'})+
    UI.kpi({cls:'c3',label:'Serving version',tip:'The version receiving traffic right now.',value:'<span class="mono" style="font-size:24px">'+esc(p.version)+'</span>',meta:'Since '+U.dt(p.since)+' · '+U.rel(p.since),extra:d.prevVersion?'<div class="muted" style="font-size:12px;margin-top:6px">Previous: <a class="link mono" href="#model-versions--'+m.id+'-'+d.prevVersion.replace(/\./g,'-')+'">'+esc(d.prevVersion)+'</a></div>':'<div class="muted" style="font-size:12px;margin-top:6px">First version served here</div>'})+
    UI.kpi({cls:'c3',label:'Replicas',tip:'Ready replicas against desired replicas, with the autoscaling bounds.',value:'<div class="row gap12 dep-rg">'+UI.ring({value:p.replicas.ready,max:p.replicas.desired,size:72,stroke:8,color:p.replicas.ready===p.replicas.desired?C.olive:C.peachDeep,label:p.replicas.ready+'/'+p.replicas.desired,sub:''})+'<div class="muted" style="font-size:12.5px;font-weight:400;letter-spacing:0;line-height:1.4">ready of desired<br>bounds '+p.replicas.min+' to '+p.replicas.max+'</div></div>'})+
    UI.kpi({cls:'c3',label:'Traffic',tip:p.strategy==='canary'?'Share of requests routed to the new version while the canary is evaluated.':'Share of requests routed to this version.',value:p.traffic+'<small>%</small>',meta:esc(p.strategy)+(d.canary?' · '+d.canary.oldPct+'% stays on '+esc(d.canary.oldVersion||'the previous version'):' release'),
      extra:d.canary?'<div class="mt8">'+UI.mbar([{v:d.canary.newPct,color:C.peachDeep,label:d.canary.newVersion,text:d.canary.newPct+'%'},{v:d.canary.oldPct,color:C.mauve300,label:d.canary.oldVersion||'previous',text:d.canary.oldPct+'%'}])+'</div>':'<div class="mt8">'+UI.meter(p.traffic,C.slate)+'</div>'})+
    UI.chartPanel({cls:'c8',id:'ch-res',h:270,title:'Resource utilisation',sub:'Mean per '+(d.win.hours>=720?'day':d.win.hours>24?'4 hours':'hour')+' across replicas · '+d.win.label.toLowerCase()+' · dashed line is an 80% saturation guide, not an SLO',aria:'Resource utilisation over time'})+
    UI.panel({cls:'c4',title:'Utilisation now',sub:'Mean of the last six hours',body:'<div class="dep-rings">'+ring('CPU',p.cpu)+ring('Memory',p.mem)+(p.hasGpu?ring('GPU',p.gpu)+ring('GPU memory',p.gmem):'<div class="dep-ring"><div class="dep-ring-off"><span>no GPU</span></div><div class="dep-ring-l">GPU</div></div>')+'</div><div class="muted" style="font-size:12px;margin-top:10px">Instance type <span class="mono">'+esc(p.instance)+'</span>'+(p.hasGpu?'':' has no GPU, so GPU metrics do not apply.')+'</div>'})+
    UI.panel({cls:'c4',tone:'ink',title:'SLO compliance',sub:d.win.label+' · '+U.n(s.hours)+' hours with traffic',body:hasAny?
      '<div class="stat-row" style="grid-template-columns:1fr 1fr">'+sloStat('Availability',U.pc(s.avail,2),null)+sloStat('Hours within both SLOs',U.pc(pctOf(s.okBoth,s.hours),1),pctOf(s.okBoth,s.hours)<95?'#E7B7A3':null)+sloStat('Mean p95',U.ms(s.p95Avg)+' <span style="font-size:11px;opacity:.6;font-weight:400">of '+U.ms(s.p95)+'</span>',s.p95Avg>s.p95?'#E7B7A3':null)+sloStat('Error rate',U.pc(s.errRate,2)+' <span style="font-size:11px;opacity:.6;font-weight:400">of '+U.pc(s.err,1)+'</span>',s.errRate>s.err?'#E7B7A3':null)+'</div>'+
      '<div style="margin-top:16px"><div class="row between" style="font-size:12px"><span class="muted">Error budget used'+UI.tip('Errors plus timeouts divided by the error-rate SLO over the selected range. 100% means the whole allowance is gone.')+'</span><b>'+U.n(s.budgetUsed,0)+'%</b></div><div class="mt4">'+UI.meter(s.budgetUsed,s.budgetUsed>=100?C.terra300:s.budgetUsed>=75?C.peach:C.olive300)+'</div></div>'+
      '<div class="muted" style="font-size:12px;margin-top:12px;line-height:1.5">Peak hourly p95 '+U.ms(s.peakP95)+' · peak hourly error rate '+U.pc(s.peakErr,2)+'. Hours within p95 SLO '+U.pc(pctOf(s.okP,s.hours),1)+', within error SLO '+U.pc(pctOf(s.okE,s.hours),1)+'.</div>':UI.empty({icon:'inbox',title:'No traffic in this range',text:'The deployment served no requests in the selected window.'})})+
    UI.chartPanel({cls:'c4',id:'ch-p95',h:250,title:'p95 latency against SLO',sub:'Request-weighted p95 · SLO '+U.ms(s.p95),aria:'p95 latency against its SLO'})+
    UI.chartPanel({cls:'c4',id:'ch-err',h:250,title:'Errors and timeouts against SLO',sub:'Share of requests · error-rate SLO '+U.pc(s.err,1),aria:'Error rate against its SLO'})+
    UI.panel({cls:'c4',title:'Replicas and autoscaling',sub:'Autoscaler holds between '+p.replicas.min+' and '+p.replicas.max+' replicas',body:'<div class="dep-cells">'+bounds.join('')+'</div><div class="legend-row mt8"><span><i style="background:'+C.slate+'"></i>Ready ('+p.replicas.ready+')</span>'+(p.replicas.desired>p.replicas.ready?'<span><i style="background:'+C.peach+'"></i>Starting</span>':'')+'<span><i style="background:transparent;border:1px dashed '+C.mauve300+'"></i>Headroom to '+p.replicas.max+'</span></div>'+
      '<div class="mt16">'+UI.kv([['Desired',p.replicas.desired+' replicas'],['Minimum',p.replicas.min+' (never scale below)'],['Maximum',p.replicas.max+' (scale-out ceiling)'],['Instance','<span class="mono">'+esc(p.instance)+'</span>',1],['Endpoint','<span class="mono" style="font-size:12px">'+esc(e.method+' '+e.path)+'</span>',1],['Rate limit',U.n(e.rateLimit)+' req/s'],['Auth',e.auth]])+'</div>'})+
    UI.panel({cls:'c4',title:'Rollout and rollback history',sub:d.counts.rollbacks+' rollback'+(d.counts.rollbacks===1?'':'s')+' · '+d.counts.deploys30+' deploy'+(d.counts.deploys30===1?'':'s')+' in 30 days',body:timeline})+
    UI.panel({cls:'c4',title:'Related alerts',sub:'Raised for this endpoint or model in '+envN,body:alerts,foot:'<a class="link" href="#alerts-incidents">All alerts and incidents</a>'})+
  '</div>';
}
function detailMount(root,d,ctx){
  if(d.missing)return;
  const s=d.slo,S=d.series,p=d.dep,L=d.win.labels;
  UI.on(root,'click','[data-copyrb]',()=>UI.copy(d.rollbackCmd,'Rollback command copied. Run it with the ml-deployer role.'));
  const hasData=S.cpu.some(v=>v===v);
  const series=[{name:'CPU',data:S.cpu,color:C.slate,symbols:false},{name:'Memory',data:S.mem,color:C.olive,symbols:false}];
  if(p.hasGpu){series.push({name:'GPU',data:S.gpu,color:C.peachDeep,symbols:false},{name:'GPU memory',data:S.gmem,color:C.mauve,symbols:false,dashed:true})}
  const resOpt=hasData?Ch.line({x:L,series,yFmt:v=>Math.round(v)+'%',yMin:0,yMax:100,zoom:true,markLines:[{y:80,label:'80% guide',color:C.peachDeep,pos:'insideEndTop'}]}):null;
  if(resOpt)resOpt.yAxis.interval=25;
  Ch.mount('#ch-res',resOpt,hasData?{}:{empty:{title:'No utilisation data in this range'}});
  const hasP=S.p95.some(v=>v===v);
  Ch.mount('#ch-p95',hasP?Ch.line({x:L,series:[{name:'p95 latency',data:S.p95,color:C.slate,symbols:false,area:true}],legend:false,scale:true,yFmt:U.ms,markLines:[{y:s.p95,label:'SLO '+U.ms(s.p95),color:C.terra,pos:'insideEndTop'}]}):null,hasP?{}:{empty:{title:'No latency data in this range'}});
  Ch.mount('#ch-err',hasP?Ch.line({x:L,series:[{name:'Error rate (5xx)',data:S.errRate,color:C.terra,symbols:false},{name:'Timeout rate',data:S.toRate,color:C.peachDeep,symbols:false}],scale:false,yMin:0,yFmt:v=>v.toFixed(2)+'%',markLines:[{y:s.err,label:'SLO '+U.pc(s.err,1),color:C.mauve,pos:'insideEndTop'}]}):null,hasP?{}:{empty:{title:'No error data in this range'}});
}
})();
