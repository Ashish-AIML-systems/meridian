/* Page: Model Registry. List view (summary strip + registry table) and a model detail view at #model-registry--<modelId>
   with tabs: Overview, Versions, Metrics, Artifacts, Lineage, Training configuration, Deployments, Related experiments. */
(function(){
const M=window.M,U=M.U,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,esc=U.esc;
const KIND_NAME={binary:'Binary classifier',multiclass:'Multiclass classifier',regression:'Regression',llm:'LLM',preference:'Preference model'};
const KIND_SHORT={binary:'Binary classifier',multiclass:'Multiclass',regression:'Regression',llm:'LLM',preference:'Preference model'};
const KIND_COLOR={binary:C.slate,multiclass:C.peachDeep,regression:C.olive,llm:C.mauve,preference:C.terra300};
const HEALTH_ORDER=['healthy','warning','critical','offline','none'];
const HEALTH_COLOR={healthy:C.olive,warning:C.peachDeep,critical:C.terra,offline:C.mauve300,none:'#C9C2B6'};
const HRANK={critical:0,warning:1,healthy:2,offline:3,none:4};
const HEALTH_NAME={healthy:'Healthy',warning:'Needs attention',critical:'Critical',offline:'Offline only',none:'Not deployed'};
/* every cell is wrapped in one block so the phone card layout (flex rows) keeps multi-line cells together */
const Table=(el,cfg)=>{cfg.columns=cfg.columns.map(c=>c.render?Object.assign({},c,{render:r=>'<div class="reg-tdc">'+c.render(r)+'</div>'}):c);return UI.table(el,cfg)};
const ENV_NAME={dev:'Development',staging:'Staging',prod:'Production'},ENV_COLOR={dev:C.olive,staging:C.peachDeep,prod:C.slate};
const FM={f3:v=>U.f(v,3),pct:v=>U.pct(v,1),num:v=>U.n(v,1),pc:v=>U.pc(v,1),sg:v=>U.signed(v,2)};
const fv=(d,v,unit)=>v==null||v!==v?'—':(FM[d.fmt]||FM.f3)(v)+(d.fmt==='num'&&unit?' '+unit:'');
const scoreText=(key,v)=>v==null||v!==v?'—':key==='pairAcc'?U.pct(v,1):U.f(v,3);
const sizeText=mb=>mb>=1024?(mb/1024).toFixed(1)+' GB':mb>=10?Math.round(mb)+' MB':mb>=.1?mb.toFixed(1)+' MB':Math.max(1,Math.round(mb*1024))+' KB';
const LOCK_TIP='Needs backend integration and the ml-registrar role. This demo cannot change the registry.';
const locked=(label,tip,icon)=>'<span class="reg-locked" data-tip="'+esc(tip)+'" tabindex="0"><button class="btn sm" disabled>'+(icon?I(icon,13):'')+esc(label)+'</button></span>';
const envTags=envs=>envs.length?'<span class="row gap8 wrap" style="display:inline-flex">'+envs.map(e=>UI.envTag(e)).join('')+'</span>':'<span class="faint">None</span>';
const deltaOf=(d,cur,prev,unit)=>{
  if(cur==null||prev==null||cur!==cur||prev!==prev)return '<span class="delta flat">n/a</span>';
  const good=d.higher===1?'up':d.higher===0?'down':null;
  return UI.delta({cur,prev,mode:d.delta,good,dp:d.delta==='pp'?1:d.fmt==='f3'?3:d.fmt==='num'?1:2,suffix:d.delta==='abs'?(d.fmt==='pc'?' pp':d.fmt==='num'&&unit?' '+unit:''):'',prevText:fv(d,prev,unit)});
};
const WHAT={
  binary:m=>'Scores each record with the probability of the positive class (0 to 1) and applies a fixed decision threshold, set at a '+U.pct(m.fpr,1)+' false positive rate. Positive class prevalence is about '+U.pct(m.pi,1)+'.',
  multiclass:m=>'Assigns each input to one of '+m.classes.length+' classes: '+m.classes.join(', ')+'. Class frequencies are imbalanced, so macro-averaged metrics are the headline.',
  regression:m=>'Predicts '+m.target.name+(m.target.unit?' ('+m.target.unit+')':'')+'. Typical value '+m.target.mean+(m.target.unit?' '+m.target.unit:'')+' with a standard deviation of '+m.target.sd+'; R² compares the error with that spread.',
  llm:()=>'Generates a draft reply for a support agent. Quality is scored nightly by a judge model on held-out tickets, alongside agent thumbs-up, hallucination and refusal rates.',
  preference:()=>'Gives a (prompt, response) pair one scalar reward. In a pair, the response with the higher reward is predicted as the preferred one; accuracy is the share of pairs where that matches the human label.'
};
const labelDelayText=m=>m.kind==='preference'?'Labels are the human preference pairs in the dataset':m.kind==='llm'?'Scored nightly by a judge model':m.labelDelayH>=48?'Ground truth arrives after about '+Math.round(m.labelDelayH/24)+' days':'Ground truth arrives after '+m.labelDelayH+' hours';
const hist=(sigma,n)=>{const k=24,lo=-4,hi=4,w=(hi-lo)/k,x=[],y=[];for(let i=0;i<k;i++){const a=lo+i*w,c=a+w;x.push((((a+c)/2)*sigma).toFixed(1));y.push(Math.round(n*(U.phi(c)-U.phi(a))))}return{x,y}};

M.page('model-registry',{
  paramLabel:p=>{const m=M.DB.model(p);return m?m.name:p},
  async load(ctx){return ctx.param?M.Api.registryDetail(ctx.f,ctx.param):M.Api.registryList(ctx.f)},
  view(d,ctx){return ctx.param?detailView(d,ctx):listView(d,ctx)},
  mount(root,d,ctx){return ctx.param?detailMount(root,d,ctx):listMount(root,d,ctx)}
});

/* ================================================================== LIST */
function listRows(d,st){return d.rows.filter(r=>(!st.kind||r.kind===st.kind)&&(!st.hs||r.health.status===st.hs))}
function listView(d,ctx){
  const st=ctx.state,f=ctx.f,envN=ENV_NAME[f.env];
  const kindParts=Object.keys(d.counts.kinds).map(k=>({v:d.counts.kinds[k],color:KIND_COLOR[k],label:KIND_NAME[k],text:d.counts.kinds[k]+' model'+(d.counts.kinds[k]>1?'s':'')}));
  const hParts=HEALTH_ORDER.filter(s=>d.counts.health[s]).map(s=>({v:d.counts.health[s],color:HEALTH_COLOR[s],label:HEALTH_NAME[s],text:d.counts.health[s]+' model'+(d.counts.health[s]>1?'s':'')}));
  const lg=(attr,key,color,label,n,active)=>'<button class="reg-lg" data-'+attr+'="'+key+'" aria-pressed="'+(active===key)+'"><i style="background:'+color+'"></i>'+esc(label)+' <b>'+n+'</b></button>';
  const rows=listRows(d,st);
  return UI.pageHeader({eyebrow:'Model management',title:'Model registry',desc:d.total+' registered model'+(d.total===1?'':'s')+' across '+d.workspaces+' workspace'+(d.workspaces===1?'':'s')+'. Version and deployment status are shown for '+envN+'; evaluation scores are offline holdout results.',
      actions:locked('Register model',LOCK_TIP,'layers')})+
    '<section class="panel reg-strip" aria-label="Registry summary">'+
      '<div class="reg-seg"><div class="lbl">Registered models</div><div class="big">'+d.total+'</div><div class="muted" style="font-size:12px">'+d.serving+' serving in '+esc(envN)+'</div></div>'+
      '<div class="reg-seg"><div class="lbl">By model type'+UI.tip('Click a type to filter the table.')+'</div>'+UI.mbar(kindParts)+'<div class="reg-lgs">'+Object.keys(d.counts.kinds).map(k=>lg('kind',k,KIND_COLOR[k],KIND_NAME[k],d.counts.kinds[k],st.kind)).join('')+'</div></div>'+
      '<div class="reg-seg"><div class="lbl">By health in '+esc(envN)+UI.tip('Health combines deployment status, quality versus the 14-day baseline, drift severity and open critical alerts.')+'</div>'+UI.mbar(hParts)+'<div class="reg-lgs">'+HEALTH_ORDER.filter(s=>d.counts.health[s]).map(s=>lg('hs',s,HEALTH_COLOR[s],HEALTH_NAME[s],d.counts.health[s],st.hs)).join('')+'</div></div>'+
    '</section>'+
    (st.kind||st.hs?'<div class="row gap8 mt12"><span class="muted" style="font-size:12.5px">Filtered:</span>'+(st.kind?'<span class="chip" aria-pressed="true">'+esc(KIND_NAME[st.kind])+'</span>':'')+(st.hs?'<span class="chip" aria-pressed="true">'+esc(HEALTH_NAME[st.hs])+'</span>':'')+'<button class="btn sm ghost" data-clear>Clear filters</button></div>':'')+
    UI.panel({cls:'mt16',flush:true,title:'Models',sub:rows.length+' of '+d.total+' shown · click a row to open the model',body:'<div id="reg-table" class="reg-tbl"></div>'});
}
function listMount(root,d,ctx){
  const st=ctx.state,f=ctx.f,rows=listRows(d,st);
  UI.on(root,'click','[data-kind]',(e,t)=>ctx.setState({kind:st.kind===t.dataset.kind?null:t.dataset.kind}));
  UI.on(root,'click','[data-hs]',(e,t)=>ctx.setState({hs:st.hs===t.dataset.hs?null:t.dataset.hs}));
  UI.on(root,'click','[data-clear]',()=>ctx.setState({kind:null,hs:null}));
  const open=r=>M.nav('model-registry',r.id);
  const cols=[
    {key:'name',label:'Model name',sort:r=>r.name.toLowerCase(),text:r=>r.name,render:r=>'<div class="row gap8"><span class="reg-sw" style="background:'+r.color+'"></span><div style="min-width:0"><a class="name reg-link" href="#model-registry--'+r.id+'">'+esc(r.name)+'</a><span class="sub truncate" style="max-width:150px" title="'+esc(r.task)+'">'+esc(r.task)+'</span></div></div>'},
    {key:'id',label:'Model ID',mono:true,cls:'nw',render:r=>esc(r.id)},
    {key:'framework',label:'Framework',render:r=>esc(r.framework)+'<span class="sub">'+esc(KIND_SHORT[r.kind])+'</span>',text:r=>r.framework+' '+KIND_NAME[r.kind]},
    {key:'version',label:'Version',cls:'nw',sort:r=>r.versionId,text:r=>r.version,render:r=>'<span class="mono" style="font-weight:600">'+esc(r.version)+'</span><span class="sub">'+(r.serving?'serving in '+esc(f.env):r.offlineOnly?'offline only':'not in '+esc(f.env))+'</span>'},
    {key:'team',label:'Owner',cls:'nw',sort:r=>r.team,text:r=>r.team,render:r=>'<span style="font-weight:550">'+esc(r.ownerName)+'</span><span class="sub truncate" style="max-width:120px">'+esc(r.team)+'</span>'},
    {key:'dataset',label:'Training dataset',text:r=>r.dataset+' '+r.datasetVer,render:r=>'<span style="overflow-wrap:anywhere">'+esc(r.dataset)+'</span><span class="sub mono">'+esc(r.datasetVer)+'</span>'},
    {key:'score',label:'Evaluation score',align:'r',cls:'nw',sort:r=>r.score,text:r=>r.scoreLabel+' '+scoreText(r.scoreKey,r.score),render:r=>'<span class="num" style="font-weight:620">'+scoreText(r.scoreKey,r.score)+'</span><span class="sub">'+esc(r.scoreLabel)+'</span>'+(r.measured?'<span class="sub"><span class="badge b-ink" style="height:16px;font-size:10.5px">Measured</span></span>':'<span class="sub faint">offline</span>')},
    {key:'health',label:'Deployment status',sort:r=>HRANK[r.health.status],text:r=>HEALTH_NAME[r.health.status],render:r=>UI.healthBadge(r.health.status)+'<span class="sub truncate" style="max-width:140px" title="'+esc(r.health.reasons.join('; '))+'">'+esc(r.health.reasons[0])+'</span>'},
    {key:'updatedAt',label:'Last updated',sort:r=>r.updatedAt,text:r=>U.dateY(r.updatedAt),render:r=>U.rel(r.updatedAt)+'<span class="sub">'+U.date(r.updatedAt)+'</span>'}
  ];
  Table(root.querySelector('#reg-table'),{id:'reg-table',columns:cols,rows,pageSize:8,search:{placeholder:'Search models…'},exportName:'meridian-model-registry-'+f.env,initialSort:{key:'health',dir:'asc'},onRowClick:open,
    empty:{icon:'registry',title:'No models match',text:'Clear the filters or change the workspace to see more models.'}});
}

/* ================================================================== DETAIL */
const TABS=[['overview','Overview'],['versions','Versions'],['metrics','Metrics'],['artifacts','Artifacts'],['lineage','Lineage'],['config','Training configuration'],['deployments','Deployments'],['experiments','Related experiments']];
const VER_TABS=['metrics','artifacts','lineage','config'];
function resolve(d,ctx){
  const st=ctx.state;if(st._for!==ctx.param){st._for=ctx.param;st.tab='overview';st.ver=null}
  const tab=TABS.some(t=>t[0]===st.tab)?st.tab:'overview',ver=d.versions.find(v=>v.id===st.ver)||d.versions.find(v=>v.id===d.defaultVersion)||d.versions[0];
  return{tab,ver};
}
function backLink(){return '<a class="btn" href="#model-registry">'+I('chevronLeft',14)+'Back to registry</a>'}
function detailView(d,ctx){
  if(d.missing)return UI.pageHeader({eyebrow:'Model management',title:'Model not found',actions:backLink()})+UI.empty({icon:'registry',title:'No model with ID “'+d.param+'”',text:'It may have been removed or belongs to another workspace. Open the registry to pick a model.'});
  const {tab,ver}=resolve(d,ctx),m=d.model,f=ctx.f;
  const tabs=TABS.map(t=>({id:t[0],label:t[1],count:t[0]==='versions'?d.versions.length:t[0]==='experiments'?d.experiments.length:undefined}));
  const body={overview:tabOverview,versions:tabVersions,metrics:tabMetrics,artifacts:tabArtifacts,lineage:tabLineage,config:tabConfig,deployments:tabDeployments,experiments:tabExperiments}[tab](d,ctx,ver);
  const envs=DB_ENVS.filter(e=>d.serving[e]);
  return UI.pageHeader({eyebrow:'Model management',title:m.name,desc:m.desc,actions:backLink()+'<button class="btn" data-copyid>'+I('copy',14)+'Copy model ID</button><button class="btn" data-exportcard>'+I('download',14)+'Export model card</button>'})+
    '<div class="reg-meta row gap8 wrap"><span class="reg-sw lg" style="background:'+m.color+'"></span><span class="mono" style="font-size:12.5px">'+esc(m.id)+'</span><span class="reg-sep"></span>'+
      UI.badge('neutral',KIND_NAME[m.kind])+UI.healthBadge(d.health.status)+(m.measured?UI.badge('ink','Measured results','check'):'')+'<span class="reg-sep"></span>'+
      (envs.length?'<span class="muted" style="font-size:12.5px">Serving in</span>'+envTags(envs):'<span class="muted" style="font-size:12.5px">'+(m.offlineOnly?'Offline only: not deployed in any environment':'Not deployed in any environment')+'</span>')+'</div>'+
    (!m.offlineOnly&&!d.live.deployed?'<div class="callout reg-note mt12" role="note">'+I('info',16)+'<div><b>Not deployed in '+esc(ENV_NAME[f.env])+'.</b> Live traffic, latency and quality are unavailable for this environment; evaluation shown below is offline. Switch the environment in the sidebar to see another deployment.</div></div>':'')+
    '<div class="mt16">'+UI.tabs(tabs,tab,'tab')+'</div>'+
    (VER_TABS.indexOf(tab)>=0?verBar(d,ver,tab):'')+body;
}
const DB_ENVS=['prod','staging','dev'];
function verBar(d,ver,tab){
  const opts=d.versions.map(v=>({v:v.id,label:v.version+' · '+v.stage+(v.id===d.defaultVersion?' (selected env)':'')}));
  return '<div class="fb">'+UI.select({id:'reg-ver-sel',label:'Version',options:opts,value:ver.id,attr:'ver'})+
    '<div class="field"><span class="lab">Stage</span><div style="height:30px;display:flex;align-items:center">'+UI.stage(ver.stage)+'</div></div>'+
    '<div class="field"><span class="lab">Created</span><div style="height:30px;display:flex;align-items:center">'+U.dateY(ver.createdAt)+'</div></div>'+
    '<div class="field"><span class="lab">Serving in</span><div style="height:30px;display:flex;align-items:center">'+envTags(ver.servingEnvs)+'</div></div>'+
    '<div class="sp"></div><a class="btn" href="#model-versions--'+ver.id+'">Open version page'+I('arrowRight',13)+'</a></div>';
}

/* ---------------------------------------------------------------- Overview */
function tabOverview(d,ctx,ver){
  const m=d.model,L=d.live,f=ctx.f,cur=d.versions.find(v=>v.id===d.defaultVersion)||d.versions[0];
  const pdef=d.metricDefs.find(x=>x.key===m.primary)||{fmt:'f3',delta:'pp',higher:1};
  const tileScore=UI.kpi({cls:'c3',tone:'slate',lg:true,label:'Offline '+m.primaryLabel,tip:'Evaluation on a fixed holdout set for version '+cur.version+'. Offline numbers can differ from live performance.',value:scoreText(m.primary,cur.score),
    delta:cur.prevScore!=null?UI.delta({cur:cur.score,prev:cur.prevScore,mode:'pp',good:'up',prevText:scoreText(m.primary,cur.prevScore)+' ('+cur.prevVersion+')'}):'',
    meta:'Version '+esc(cur.version)+(cur.prevVersion?' vs '+esc(cur.prevVersion):' · first version'),corner:m.measured?UI.badge('ink','Measured'):''});
  let t2,t3,t4;
  if(L.deployed){
    const gap=L.perf.value-cur.score;
    t2=UI.kpi({cls:'c3',tone:'peach',label:'Live '+L.perf.label+' · '+L.windowLabel.toLowerCase(),tip:'Daily live metric from labelled predictions aggregated over the selected range. Delta compares with the previous period.',value:scoreText(L.perf.key,L.perf.value),
      delta:UI.delta({cur:L.perf.value,prev:L.perf.prev,mode:'pp',good:'up',prevText:scoreText(L.perf.key,L.perf.prev)}),meta:L.perf.key===m.primary?'Offline '+scoreText(m.primary,cur.score)+' · gap '+U.signed(gap*100,1)+' pp':'Labels are delayed; latest days hold fewer rows'});
    t3=UI.kpi({cls:'c3',label:'Requests · '+L.windowLabel.toLowerCase(),value:U.compact(L.req),delta:UI.delta({cur:L.req,prev:L.prevReq,good:null,prevText:U.compact(L.prevReq)}),meta:U.n(L.rps,2)+' req/s average',spark:L.spark,sparkColor:m.color,sparkW:150,sparkH:28});
    const useP=L.p95/L.endpoint.slo.p95*100,useE=L.errRate/L.endpoint.slo.err*100;
    t4=UI.kpi({cls:'c3',label:'p95 latency · '+esc(f.env),tip:'Request-weighted p95 over the range, against the endpoint SLO.',value:U.ms(L.p95).replace(/ (ms|s)$/,''),unit:/ s$/.test(U.ms(L.p95))?'s':'ms',delta:UI.delta({cur:L.p95,prev:L.prevP95,good:'down',prevText:U.ms(L.prevP95)}),
      extra:'<div class="mt4">'+UI.meter(useP,useP>100?C.terra:useP>80?C.peachDeep:C.olive)+'<div class="muted" style="font-size:11.5px;margin-top:5px">SLO '+U.ms(L.endpoint.slo.p95)+' · errors '+U.pc(L.errRate,2)+' of '+U.pc(L.endpoint.slo.err,1)+' SLO</div></div>'});
  }else if(m.offlineOnly){
    const o=cur.offline;
    t2=UI.kpi({cls:'c3',label:'Validation accuracy',tip:'Accuracy on the validation split of HH-RLHF helpful-base.',value:scoreText('pairAcc',o.valAcc),meta:o.valAcc==null?'Not measured for this version':'Measured on the validation split',corner:UI.badge('ink','Measured')});
    t3=UI.kpi({cls:'c3',label:'Test loss',tip:'Bradley-Terry loss on the test pairs. ln 2 = 0.693 means the model learned nothing.',value:U.f(o.loss,3),meta:o.loss>=.69?'Equal to ln 2: no signal learned':'Below ln 2 = 0.693: the model learned',corner:UI.badge('ink','Measured')});
    t4=UI.kpi({cls:'c3',label:'Lift over “longer wins”',tip:'Baseline that always picks the longer response is '+U.pct(o.baselineLonger,1)+' accurate on the same test pairs.',value:U.signed((o.pairAcc-o.baselineLonger)*100,1),unit:'pp',
      delta:'<span class="delta '+(o.pairAcc>o.baselineLonger?'good':'bad')+'">'+(o.pairAcc>o.baselineLonger?'above':'below')+' baseline</span>',meta:'Baseline '+U.pct(o.baselineLonger,1)+' · chance 50.0%'});
  }else{
    const ph=(l,t)=>UI.kpi({cls:'c3',label:l,tip:t,value:'<span class="faint">—</span>',meta:'Not deployed in '+esc(ENV_NAME[f.env])});
    t2=ph('Live '+m.primaryLabel,'Needs a deployment in this environment.');t3=ph('Requests','Needs a deployment in this environment.');t4=ph('p95 latency','Needs a deployment in this environment.');
  }
  /* health */
  const h=d.health,hs=h.status;
  const stat=(l,v,c)=>'<div class="s"><span>'+l+'</span><b'+(c?' style="color:'+c+'"':'')+'>'+v+'</b></div>';
  const healthBody=(m.offlineOnly?UI.empty({icon:'lock',title:'No production telemetry',text:m.name+' is evaluated offline on '+m.dataset+' only. It is not deployed in any environment, so there is no traffic, latency, drift or live quality to monitor. Everything on this page for it is measured offline.'}):
    '<div class="row gap8">'+UI.healthBadge(hs)+'<span class="muted" style="font-size:12.5px">'+esc(ENV_NAME[f.env])+' · '+(L.deployed?'serving '+esc(L.dep.version):'not deployed')+'</span></div>'+
    '<ul class="reg-reasons mt12">'+h.reasons.map(r=>'<li><span class="st st-'+(hs==='critical'?'crit':hs==='warning'?'warn':hs==='healthy'?'ok':'neutral')+'"><span class="dot"></span></span><span>'+esc(r)+'</span></li>').join('')+'</ul>'+
    (L.deployed?'<div class="stat-row mt16" style="margin-bottom:6px">'+stat('Quality vs baseline',h.drop==null?'—':U.signed(-h.drop,1)+'%',h.drop>=M.settings.perfCritPct?C.terra:h.drop>=M.settings.perfWarnPct?'#7A4E12':null)+stat('Max feature PSI',h.maxPsi!=null?h.maxPsi.toFixed(2):'—',h.maxPsi>=M.settings.psiCrit?C.terra:h.maxPsi>=M.settings.psiWarn?'#7A4E12':null)+stat('Severe drift',h.severe||0,h.severe?C.terra:null)+stat('Moderate drift',h.moderate||0)+'</div><div class="reg-trend-h">Live '+esc(L.perf.label)+', daily, last 30 days · dashed line is the offline score</div><div id="ch-trend" style="height:130px"></div>':''));
  const hFoot=m.offlineOnly?'':'<a class="link" href="#model-performance--'+m.id+'">Model performance</a> · <a class="link" href="#data-drift--'+m.id+'">Data drift</a> · <a class="link" href="#alerts-incidents">Alerts</a>';
  const kv=UI.kv([['Model ID','<span class="mono">'+esc(m.id)+'</span>',1],['Type',KIND_NAME[m.kind]],['Framework',m.framework],['Workspace',d.workspace||'—'],['Training dataset',m.dataset+' · '+m.datasetVer],['Registered',U.dateY(d.registered)],['Latest version',d.versions[0].version+' · '+d.versions[0].stage],
    ['Tags','<span class="row gap4 wrap" style="display:inline-flex">'+m.tags.map(t=>'<span class="tag">'+esc(t)+'</span>').join('')+'</span>',1]]);
  const depRows=DB_ENVS.map(e=>{const dep=d.deployments.find(x=>x.env===e);
    return '<div class="reg-env">'+(dep?'<div class="row between">'+UI.envTag(e)+UI.health(dep.status)+'</div><div class="row gap8" style="margin-top:4px"><a class="link mono" style="font-size:15px" href="#deployments--'+dep.id+'">'+esc(dep.version)+'</a><span class="muted" style="font-size:12px">'+esc(dep.strategy)+' · '+dep.traffic+'% traffic · '+dep.replicas.ready+'/'+dep.replicas.desired+' replicas</span></div>':'<div class="row between">'+UI.envTag(e)+'<span class="faint">'+(m.offlineOnly?'Offline only':'Not deployed')+'</span></div>')+'</div>'}).join('');
  return '<div class="grid">'+tileScore+t2+t3+t4+
    UI.panel({cls:'c7',title:'Health assessment',sub:m.offlineOnly?'Not applicable for an offline-only model':hs==='none'?'Not applicable: no deployment in '+ENV_NAME[f.env]:'Why this model is '+(hs==='healthy'?'healthy':hs==='warning'?'flagged':'critical')+' in '+ENV_NAME[f.env],body:healthBody,foot:hFoot||undefined})+
    UI.panel({cls:'c5',title:'What it predicts',sub:m.task,body:'<p style="font-size:13px;line-height:1.55">'+esc(WHAT[m.kind](m))+'</p>'+
      '<div class="mt16">'+UI.kv([['Evaluation metric',m.primaryLabel+' (offline)'],['Ground truth',labelDelayText(m)],['Input features',m.featureCount?m.featureCount+' features':'Text pair, no tabular features'],['Evaluation set',m.nEval?U.n(m.nEval)+' rows per day (live), fixed holdout offline':cur.offline.n?U.n(cur.offline.n)+' test pairs':'—']])+'</div>'})+
    UI.panel({cls:'c5',title:'Metadata',body:kv})+
    UI.panel({cls:'c3',title:'Ownership',body:'<div class="row gap12"><span class="avatar" style="width:40px;height:40px;font-size:14px">'+esc(U.initials(m.ownerName))+'</span><div><b>'+esc(m.ownerName)+'</b><div class="muted" style="font-size:12.5px">'+esc(m.ownerRole)+'</div></div></div><hr class="hr"><div class="muted" style="font-size:12px">Team</div><div style="font-weight:600">'+esc(m.team)+'</div><div class="muted mt12" style="font-size:12px">Workspace</div><div style="font-weight:600">'+esc(d.workspace||'—')+'</div>'})+
    UI.panel({cls:'c4',title:'Environments',sub:'Serving version and deployment status',body:depRows,foot:m.offlineOnly?'No environment serves this model.':undefined})+
  '</div>';
}

/* ---------------------------------------------------------------- Versions */
function tabVersions(d){
  return UI.panel({flush:true,title:'Version history',sub:'Newest first · click a row for the version page',
    actions:'<span class="muted" style="font-size:12px">Promotion changes the serving stage</span>',body:'<div id="reg-vers" class="reg-tbl"></div>',
    foot:'Promote and rollback actions are disabled in this demo: they need backend integration and the <span class="mono">ml-registrar</span> role.'});
}
function versionsMount(root,d,ctx){
  const m=d.model;
  Table(root.querySelector('#reg-vers'),{id:'reg-vers-'+m.id,pageSize:8,search:false,exportName:'meridian-'+m.id+'-versions',onRowClick:r=>M.nav('model-versions',r.id),rows:d.versions,
    columns:[
      {key:'version',label:'Version',sort:r=>r.createdAt,text:r=>r.version,render:r=>'<a class="mono reg-link" style="font-weight:600" href="#model-versions--'+r.id+'">'+esc(r.version)+'</a>'+(r.notes?'<span class="sub truncate" style="max-width:300px" title="'+esc(r.notes)+'">'+esc(r.notes)+'</span>':'')},
      {key:'stage',label:'Stage',text:r=>r.stage,render:r=>UI.stage(r.stage)+(r.measured?' '+UI.badge('ink','Measured'):'')},
      {key:'score',label:m.primaryLabel,align:'r',sort:r=>r.score,text:r=>scoreText(r.scoreKey,r.score),render:r=>'<span class="num" style="font-weight:620">'+scoreText(r.scoreKey,r.score)+'</span>'},
      {key:'delta',label:'vs previous',sort:r=>r.prevScore==null?null:r.score-r.prevScore,text:r=>r.prevScore==null?'':((r.score-r.prevScore)*100).toFixed(2)+' pp',render:r=>r.prevScore==null?'<span class="faint">first</span>':UI.delta({cur:r.score,prev:r.prevScore,mode:'pp',good:'up',prevText:scoreText(r.scoreKey,r.prevScore)})},
      {key:'createdAt',label:'Created',cls:'nw',sort:r=>r.createdAt,text:r=>U.dateY(r.createdAt),render:r=>U.dateY(r.createdAt)},
      {key:'dataset',label:'Dataset version',sort:r=>r.dataset.full,text:r=>r.dataset.full,render:r=>esc(r.dataset.name)+'<span class="sub mono">'+esc(r.dataset.ver)+'</span>'},
      {key:'servingEnvs',label:'Serving in',sortable:false,text:r=>r.servingEnvs.join(' '),render:r=>envTags(r.servingEnvs)},
      {key:'act',label:'',sortable:false,export:false,render:r=>locked(r.stage==='production'?'Rollback':'Promote',LOCK_TIP,r.stage==='production'?'rewind':'arrowUp')}
    ],initialSort:{key:'version',dir:'desc'}});
}

/* ---------------------------------------------------------------- Metrics */
function metricTiles(d,ver){
  const m=d.model,unit=m.target?m.target.unit:'';
  return '<div class="stat-row reg-tiles">'+d.metricDefs.map(df=>{const v=ver.offline[df.key];return '<div class="s"><span>'+esc(df.label)+'</span><b>'+fv(df,v,unit)+'</b>'+(ver.prevOffline&&ver.prevOffline[df.key]!=null&&v!=null?'<div>'+deltaOf(df,v,ver.prevOffline[df.key],unit)+'</div>':'')+'</div>'}).join('')+'</div>';
}
function tabMetrics(d,ctx,ver){
  const m=d.model,o=ver.offline,unit=m.target?m.target.unit:'';
  const sub=(m.offlineOnly?'Measured on ':'Offline evaluation on ')+(o.n?U.n(o.n)+(m.kind==='preference'?' test pairs':' holdout rows'):'the holdout set')+' · version '+ver.version;
  const vcmp=cls=>UI.chartPanel({cls,id:'ch-vcmp',h:270,title:m.primaryLabel+' by version',sub:'Offline holdout score, oldest to newest · selected version highlighted',aria:'Primary metric by version'});
  const matrix=cls=>UI.panel({cls,flush:true,title:'Every metric across versions',sub:'Selected version is shaded',body:matrixTable(d,ver,unit)});
  let charts='';
  if(m.kind==='binary')charts=UI.chartPanel({cls:'c4',id:'ch-roc',h:290,title:'ROC curve',sub:'AUC '+U.f(o.auc,3)+' · marker is the operating point',aria:'ROC curve'})+UI.chartPanel({cls:'c4',id:'ch-pr',h:290,title:'Precision–recall curve',sub:'PR-AUC '+U.f(o.prauc,3)+' · prevalence '+U.pct(m.pi,1),aria:'Precision recall curve'})+UI.chartPanel({cls:'c4',id:'ch-cm',h:290,title:'Confusion matrix',sub:'Row-normalised share of actual class · counts inside',aria:'Confusion matrix'})+vcmp('c5')+matrix('c7');
  else if(m.kind==='multiclass')charts=UI.chartPanel({cls:'c6',id:'ch-cm',h:330,title:'Confusion matrix',sub:'Share of each actual class predicted as each class',aria:'Confusion matrix'})+UI.panel({cls:'c6',flush:true,title:'Per-class results',sub:'Precision, recall and F1 on the holdout set',body:'<div id="reg-perclass"></div>'})+vcmp('c5')+matrix('c7');
  else if(m.kind==='regression')charts=UI.chartPanel({cls:'c6',id:'ch-resid',h:290,title:'Expected residual distribution',sub:'Modelled as normal with σ = RMSE ('+U.n(o.rmse,1)+(unit?' '+unit:'')+'); not a plot of individual predictions',aria:'Residual histogram'})+vcmp('c6')+matrix('c12');
  else if(m.kind==='llm')charts=UI.chartPanel({cls:'c6',id:'ch-llm',h:290,title:'Quality and agent thumbs-up by version',sub:'Offline judge quality (0 to 1) and thumbs-up share (÷100)',aria:'LLM quality by version'})+vcmp('c6')+matrix('c12');
  else charts=UI.chartPanel({cls:'c6',id:'ch-pref',h:300,title:'Pairwise accuracy against baselines',sub:'Test accuracy, '+U.n(o.n)+' pairs · measured',aria:'Pairwise accuracy'})+UI.chartPanel({cls:'c6',id:'ch-curve',h:300,title:'Training and validation loss',sub:ver.curve?'Run '+ver.run.name+' · '+(ver.curve.provenance==='illustrative'?'curve shape is illustrative, final value is measured':ver.curve.provenance==='measured-final'?'flat at ln 2: nothing learned':'demo data'):'No run',aria:'Loss curves'})+matrix('c12')+UI.panel({cls:'c12',flush:true,title:'Measured runs',sub:'All training runs recorded for this model',body:'<div id="reg-runs"></div>'});
  return '<div class="grid">'+
    UI.panel({cls:'c12',title:'Evaluation summary',sub:sub,actions:m.measured?UI.badge('ink','Measured','check'):UI.badge('neutral','Demo data'),body:metricTiles(d,ver),foot:ver.prevVersion?'Change is against version '+esc(ver.prevVersion)+'. '+(m.kind==='regression'?'For RMSE, MAE and bias a lower magnitude is better; for R² higher is better.':m.kind==='llm'?'Lower is better for hallucination and refusal rates.':m.kind==='binary'?'Lower is better for the false positive rate.':''):'First version: no previous version to compare.'})+
    charts+'</div>';
}
function matrixTable(d,ver,unit){
  const vs=d.versions.slice(0,5);
  return '<div class="tbl-wrap"><table class="dt"><thead><tr><th>Metric</th>'+vs.map(v=>'<th class="r">'+esc(v.version)+'</th>').join('')+'</tr></thead><tbody>'+d.metricDefs.map(df=>'<tr><td>'+esc(df.label)+'</td>'+vs.map(v=>'<td class="r num" style="'+(v.id===ver.id?'background:var(--peach-100);font-weight:620':'')+'">'+fv(df,v.offline[df.key],unit)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function tidyConfusion(opt,labels,matrix){   /* give the axis titles of the stock confusion matrix their own space and show exact counts */
  opt.grid.top=56;opt.grid.left=24;const K=labels.length;
  opt.series[0].label.formatter=p=>{const i=p.dataIndex,r=Math.floor(i/K),c=i%K,tot=U.sum(matrix[r]);return U.n(matrix[r][c])+(K<=3?String.fromCharCode(10)+(matrix[r][c]/tot*100).toFixed(1)+'%':'')};
  opt.series[0].label.fontSize=K>3?11:12;
  Object.assign(opt.xAxis.axisLabel,{interval:0,hideOverlap:false,fontSize:11});
  Object.assign(opt.xAxis,{name:'Predicted class',nameLocation:'middle',nameGap:30,nameTextStyle:{color:C.axis,fontSize:11.5,padding:0}});
  Object.assign(opt.yAxis,{name:'Actual class',nameLocation:'middle',nameGap:74,nameRotate:90,nameTextStyle:{color:C.axis,fontSize:11.5,padding:0}});
  return opt;
}
function metricsMount(root,d,ctx,ver){
  const m=d.model,o=ver.offline,unit=m.target?m.target.unit:'';
  if(m.kind==='binary'){
    Ch.mount('#ch-roc',Ch.curve({series:[{name:'ROC',points:o.roc,color:C.slate,area:true}],diagonal:true,diagonalName:'Chance',xName:'False positive rate',yName:'True positive rate',marks:[{name:'Operating point',x:o.fpr,y:o.recall,color:C.peachDeep}],legend:false,xFmt:v=>v.toFixed(1),yFmt:v=>v.toFixed(1)}));
    Ch.mount('#ch-pr',Ch.curve({series:[{name:'Precision–recall',points:o.pr,color:C.olive,area:true}],xName:'Recall',yName:'Precision',marks:[{name:'Operating point',x:o.recall,y:o.precision,color:C.peachDeep}],legend:false,xFmt:v=>v.toFixed(1),yFmt:v=>v.toFixed(1),yMin:0}));
    const bm=[[o.tn,o.fp],[o.fn,o.tp]];Ch.mount('#ch-cm',tidyConfusion(Ch.confusion({labels:['Negative','Positive'],matrix:bm}),['Negative','Positive'],bm));
  }else if(m.kind==='multiclass'){
    Ch.mount('#ch-cm',tidyConfusion(Ch.confusion({labels:o.classes,matrix:o.matrix}),o.classes,o.matrix));
    Table(root.querySelector('#reg-perclass'),{id:'reg-perclass',search:false,pageSize:8,rows:o.perClass,rowKey:r=>r.cls,columns:[
      {key:'cls',label:'Class',render:r=>'<span class="name">'+esc(r.cls)+'</span>'},
      {key:'precision',label:'Precision',align:'r',render:r=>U.pct(r.precision,1)},{key:'recall',label:'Recall',align:'r',render:r=>U.pct(r.recall,1)},{key:'f1',label:'F1',align:'r',render:r=>'<b>'+U.f(r.f1,3)+'</b>'},
      {key:'support',label:'Support',align:'r',render:r=>U.n(r.support)}]});
  }else if(m.kind==='regression'){
    const h=hist(o.rmse,o.n);Ch.mount('#ch-resid',Ch.histogram({x:h.x,series:[{name:'Residuals',data:h.y,color:C.olive}],legend:false,xName:'Residual ('+(unit||'target units')+')',yFmt:U.compact,xInterval:3,markLines:[{x:'0.0',color:C.mauve}]}));
  }else if(m.kind==='llm'){
    const vs=d.versions.slice().reverse();
    Ch.mount('#ch-llm',Ch.bar({x:vs.map(v=>v.version),series:[{name:'Judge quality',data:vs.map(v=>v.offline.quality),color:C.slate},{name:'Thumbs-up (÷100)',data:vs.map(v=>v.offline.thumbsUp/100),color:C.peachDeep}],yFmt:v=>v.toFixed(2),yMin:0,yMax:1}));
  }else{
    const v1=d.versions.find(v=>v.version==='v1.0.0'),base=o.baselineLonger,items=[{name:'Chance',value:.5,color:C.mauve300},{name:'Longer response wins',value:base,color:C.olive}];
    d.versions.slice().reverse().forEach(v=>{if(v.offline.pairAcc!=null)items.push({name:'PreferenceLab '+v.version,value:v.offline.pairAcc,color:v.id===ver.id?C.slate:v.offline.pairAcc<.5?C.terra:C.slate300})});
    Ch.mount('#ch-pref',Ch.hbar({items,max:.8,valueFmt:v=>U.pct(v,1),labelWidth:150,barWidth:16,rightPad:48,tooltipFmt:i=>'<b>'+esc(i.name)+'</b><br>'+U.pct(i.value,2)}));
    const c=ver.curve;
    Ch.mount('#ch-curve',c?Ch.line({x:c.x.map(String),series:[{name:'Train loss',data:c.train,color:C.slate},{name:'Validation loss',data:c.val,color:C.terra}],yFmt:v=>v.toFixed(3),scale:true,xName:'Evaluation step',markLines:[{y:Math.LN2,label:'ln 2 = 0.693 (no learning)',color:C.mauve300,pos:'insideStartTop'}]}):null,c?{}:{empty:{title:'No run recorded'}});
    Table(root.querySelector('#reg-runs'),{id:'reg-runs',search:false,pageSize:8,rows:d.runs,columns:[
      {key:'name',label:'Run',render:r=>'<span class="name">'+esc(r.name)+'</span><span class="sub mono">'+esc(r.id)+'</span>'},
      {key:'exp',label:'Experiment',render:r=>'<a class="link" href="#experiments--'+r.exp+'">'+esc(r.exp)+'</a>'},
      {key:'status',label:'Status',render:r=>UI.status(r.status==='completed'?'ok':r.status==='running'?'info':'neutral',r.status[0].toUpperCase()+r.status.slice(1))},
      {key:'final',label:'Test accuracy',align:'r',sort:r=>r.final,render:r=>r.final==null?'<span class="faint">no result</span>':'<b class="num">'+U.pct(r.final,1)+'</b>'},
      {key:'note',label:'Outcome',sortable:false,render:r=>'<span style="font-size:12.5px">'+esc(r.note||'')+'</span>'}]});
  }
  if(m.kind!=='preference'){
    const vs=d.versions.slice().reverse(),pdef=d.metricDefs[0];
    Ch.mount('#ch-vcmp',Ch.bar({x:vs.map(v=>v.version),series:[{name:m.primaryLabel,data:vs.map(v=>v.score),color:C.mauve300}],pointColors:vs.map(v=>v.id===ver.id?C.slate:C.mauve300),legend:false,yFmt:v=>U.f(v,3),scale:true,barMaxWidth:44,yMin:Math.max(0,Math.min.apply(null,vs.map(v=>v.score))-.08)}));
  }
}

/* ---------------------------------------------------------------- Artifacts */
function tabArtifacts(d,ctx,ver){
  const m=d.model;
  const kv=UI.kv([['Artifact URI','<span class="mono" style="word-break:break-all">'+esc(ver.uri)+'</span>',1],['Format','.'+ver.format+(ver.format==='safetensors'?' (safe tensor serialisation)':' (binary booster/model file)')],['Size',sizeText(ver.sizeMB)],['SHA-256 prefix','<span class="mono">'+esc(ver.sha)+'</span>',1],['Framework',ver.framework],['Created',U.dtY(ver.createdAt)],['Stage',UI.stage(ver.stage),1]]);
  return '<div class="grid">'+
    UI.panel({cls:'c5',title:'Artifact',sub:m.name+' '+ver.version,body:kv,foot:'<div class="row gap8 wrap"><button class="btn sm" data-copyuri="'+esc(ver.uri)+'">'+I('copy',13)+'Copy URI</button><button class="btn sm" data-copysha="'+esc(ver.sha)+'">'+I('copy',13)+'Copy SHA</button><span class="reg-locked" data-tip="Downloads need a connected artifact store and the ml-registrar role." tabindex="0"><button class="btn sm" disabled>'+I('download',13)+'Download</button></span></div>'})+
    UI.panel({cls:'c7',flush:true,title:'Files in this artifact',sub:ver.files.length+' files · listing is generated demo metadata; URI, size and checksum come from the registry record',body:'<div id="reg-files"></div>'})+
    UI.panel({cls:'c12',tone:'ink',title:'Load snippet',sub:'How a service resolves this exact version',body:UI.code('mlctl model pull '+m.id+' --version '+ver.version+'\n# resolves to '+ver.uri+'\n# sha256 prefix '+ver.sha+' is verified on download',false)})+
  '</div>';
}
function artifactsMount(root,d,ctx,ver){
  Table(root.querySelector('#reg-files'),{id:'reg-files-'+ver.id,search:false,pageSize:10,rows:ver.files,rowKey:r=>r.name,columns:[
    {key:'name',label:'File',render:r=>'<span class="mono" style="font-weight:600">'+esc(r.name)+'</span>'},{key:'role',label:'Role',render:r=>esc(r.role)},{key:'sizeMB',label:'Size',align:'r',sort:r=>r.sizeMB,render:r=>sizeText(r.sizeMB)}]});
  UI.on(root,'click','[data-copyuri]',(e,t)=>UI.copy(t.dataset.copyuri,'Artifact URI copied'));
  UI.on(root,'click','[data-copysha]',(e,t)=>UI.copy(t.dataset.copysha,'Checksum copied'));
}

/* ---------------------------------------------------------------- Lineage (HTML/SVG) */
function lineageSvg(d,ver){
  const m=d.model,NW=192,NHt=76,GAP=30,X=[0,1,2,3,4].map(i=>i*(NW+GAP)),Y=[38,128,218],W=X[4]+NW,H=Y[2]+NHt+8;
  const clip=(s,n)=>{s=String(s);return s.length>n?s.slice(0,n-1)+'…':s};
  const node=(x,y,o)=>{
    const t='<g class="lin-n'+(o.dashed?' dashed':'')+(o.dark?' dark':'')+'" transform="translate('+x+','+y+')"><title>'+esc(o.tip||o.t)+'</title><rect class="bx" width="'+NW+'" height="'+NHt+'" rx="9"/><rect x="12" y="14" width="9" height="9" rx="2.5" fill="'+o.acc+'"/>'+
      '<text class="k" x="28" y="22">'+esc(o.k)+'</text><text class="t" x="12" y="45">'+esc(clip(o.t,25))+'</text><text class="s" x="12" y="63">'+esc(clip(o.s||'',31))+'</text></g>';
    return o.href?'<a href="'+o.href+'" class="lin-a" tabindex="0">'+t+'</a>':t;
  };
  const edge=(x1,y1,x2,y2,o)=>{o=o||{};const mx=(x1+x2)/2,path=Math.abs(y1-y2)<2&&Math.abs(x1-x2)>2?'M'+x1+','+y1+' L'+x2+','+y2:Math.abs(x1-x2)<2?'M'+x1+','+y1+' L'+x2+','+y2:'M'+x1+','+y1+' C'+mx+','+y1+' '+mx+','+y2+' '+x2+','+y2;
    return '<path d="'+path+'" class="lin-e'+(o.dashed?' dashed':'')+(o.faint?' faint':'')+'" marker-end="url(#lin-ar'+(o.faint?'f':'')+')"/>'};
  const ds=ver.dataset,mid=Y[1]+NHt/2;let s='<svg class="reg-lin" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Lineage diagram for '+esc(m.name)+' '+esc(ver.version)+'" preserveAspectRatio="xMinYMin meet"><defs><marker id="lin-ar" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="'+C.slate+'"/></marker><marker id="lin-arf" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="'+C.mauve300+'"/></marker></defs>';
  ['Data','Features','Training','Registry','Serving'].forEach((t,i)=>{s+='<text class="col" x="'+X[i]+'" y="16">'+t.toUpperCase()+'</text><line class="colrule" x1="'+X[i]+'" x2="'+(X[i]+NW)+'" y1="24" y2="24"/>'});
  /* edges first */
  s+=edge(X[0]+NW,mid,X[1],mid)+edge(X[1]+NW,mid,X[2],mid)+edge(X[2]+NW,mid,X[3],mid);
  if(ver.retrain)s+=edge(X[2]+NW/2,Y[2],X[2]+NW/2,Y[1]+NHt,{dashed:true,faint:true});
  if(ver.prevVersion)s+=edge(X[3]+NW/2,Y[2],X[3]+NW/2,Y[1]+NHt,{dashed:true,faint:true});
  const envY={prod:Y[0],staging:Y[1],dev:Y[2]};
  DB_ENVS.forEach(e=>{const dep=d.deployments.find(x=>x.env===e);if(!dep)return;const same=dep.version===ver.version;s+=edge(X[3]+NW,mid,X[4],envY[e]+NHt/2,{dashed:!same,faint:!same})});
  /* nodes */
  s+=node(X[0],Y[1],{k:'DATASET',t:ds.name,s:ds.ver,acc:C.olive,tip:'Training dataset '+ds.full,dashed:false});
  s+=ver.pipeline?node(X[1],Y[1],{k:'FEATURE PIPELINE',t:ver.pipeline.name,s:ver.pipeline.schedule+' · '+ver.pipeline.features+' features',acc:C.olive,href:'#pipelines--'+ver.pipeline.id,tip:ver.pipeline.name+' · '+ver.pipeline.schedule}):
    node(X[1],Y[1],{k:'PAIR PREPARATION',t:'Tokenise preference pairs',s:(ver.config&&ver.config.hyperparameters.pairs?U.n(ver.config.hyperparameters.pairs)+' pairs':'')+(ver.config&&ver.config.hyperparameters.max_len?' · max_len '+ver.config.hyperparameters.max_len:''),acc:C.olive,tip:'Pairs are prepared inside the training script; no shared feature pipeline.'});
  s+=node(X[2],Y[1],{k:'EXPERIMENT · RUN',t:ver.expName,s:ver.run?'Best run '+ver.run.name+' · '+scoreText(ver.run.metricKey,ver.run.final):'No completed run',acc:C.mauve,href:'#experiments--'+ver.exp,tip:'Experiment '+ver.expName});
  s+=node(X[3],Y[1],{k:'MODEL VERSION',t:m.name.length>20?ver.version+' · '+ver.stage:m.name,s:m.name.length>20?m.name:ver.version+' · '+ver.stage+' · '+scoreText(ver.scoreKey,ver.score),acc:C.peach,dark:true,href:'#model-versions--'+ver.id,tip:m.name+' '+ver.version});
  if(ver.retrain)s+=node(X[2],Y[2],{k:'RETRAIN PIPELINE',t:ver.retrain.name,s:ver.retrain.schedule,acc:C.mauve,dashed:true,href:'#pipelines--'+ver.retrain.id,tip:'Scheduled retraining that produces new candidate versions'});
  if(ver.prevVersion)s+=node(X[3],Y[2],{k:'PARENT VERSION',t:ver.prevVersion,s:'Previous version of this model',acc:C.mauve300,dashed:true,href:'#model-versions--'+d.model.id+'-'+ver.prevVersion.replace(/\./g,'-'),tip:'Previous version '+ver.prevVersion});
  DB_ENVS.forEach(e=>{const dep=d.deployments.find(x=>x.env===e),same=dep&&dep.version===ver.version,ec=ENV_COLOR[e];
    s+=dep?node(X[4],envY[e],{k:ENV_NAME[e].toUpperCase(),t:same?'Serving '+dep.version:'Serves '+dep.version,s:same?dep.strategy+' · '+dep.traffic+'% traffic':'not this version',acc:ec,dashed:!same,href:'#deployments--'+dep.id,tip:ENV_NAME[e]+' serves '+dep.version}):
      node(X[4],envY[e],{k:ENV_NAME[e].toUpperCase(),t:'Not deployed',s:m.offlineOnly?'Offline only':'No deployment',acc:ec,dashed:true,tip:'No deployment in '+ENV_NAME[e]})});
  return s+'</svg>';
}
function tabLineage(d,ctx,ver){
  const chain=d.versions.slice().reverse().map((v,i,a)=>'<a class="reg-chip'+(v.id===ver.id?' on':'')+'" href="#model-registry--'+d.model.id+'" data-pick="'+v.id+'">'+esc(v.version)+'</a>'+(i<a.length-1?'<span class="reg-arr">'+I('arrowRight',12)+'</span>':'')).join('');
  return '<div class="grid">'+UI.panel({cls:'c12',title:'Lineage of '+d.model.name+' '+ver.version,sub:'Dataset version → feature pipeline → experiment and best run → model version → deployments. Click a node to open it.',
      body:'<div class="reg-lin-wrap">'+lineageSvg(d,ver)+'</div>',foot:'<div class="legend-row"><span><i style="background:'+C.slate+'"></i>Path that produced this version</span><span><i style="background:'+C.mauve300+'"></i>Related but not this version</span><span style="color:var(--text-faint)">Dashed outline: other version, retrain trigger or no deployment</span></div>'})+
    UI.panel({cls:'c12',title:'Version chain',sub:'Oldest to newest. Select one to redraw the lineage.',body:'<div class="row wrap gap4">'+chain+'</div>'})+'</div>';
}

/* ---------------------------------------------------------------- Training configuration */
function tabConfig(d,ctx,ver){
  const cfg=ver.config,m=d.model;
  if(!cfg)return UI.empty({icon:'experiments',title:'No completed training run',text:'Version '+ver.version+' has no completed run in its experiment, so there are no hyperparameters to show.'});
  const r=cfg.run;
  return '<div class="grid">'+
    UI.panel({cls:'c7',title:'Hyperparameters of the best run',sub:ver.expName+' · '+r.name+(r.measured?' · measured':' · demo data'),
      actions:'<button class="btn sm" data-copycfg>'+I('copy',13)+'Copy JSON</button><button class="btn sm" data-expcfg>'+I('download',13)+'Export</button>',body:UI.code(cfg,true)+'<div class="muted mt8" style="font-size:12px">Best run is the completed run with the highest '+esc(cfg.result.metric)+' in the experiment.</div>'})+
    '<div class="c5 col" style="gap:16px">'+
      UI.panel({title:'Run summary',body:UI.kv([['Run','<a class="link" href="#training-runs--'+r.id+'">'+esc(r.name)+'</a>',1],['Run ID','<span class="mono">'+esc(r.id)+'</span>',1],['Result',scoreText(cfg.result.metric,cfg.result.value)+' · '+(DB_LABEL[cfg.result.metric]||cfg.result.metric)],['Device',r.device],['Seed',String(r.seed)],['LR schedule',r.lr_schedule],['Duration',U.dur(r.duration_sec)]])})+
      UI.chartPanel({id:'ch-cfgcurve',h:210,title:'Training and validation loss',sub:ver.curve?(ver.curve.provenance==='illustrative'?'Illustrative curve shape; final metric is measured':ver.curve.provenance==='measured-final'?'Flat at ln 2':'Demo data'):'No curve',aria:'Loss curves of the best run'})+
    '</div></div>';
}
const DB_LABEL={auc:'ROC-AUC',macroF1:'Macro F1',r2:'R²',quality:'Judge quality',pairAcc:'Pairwise accuracy'};
function configMount(root,d,ctx,ver){
  const c=ver.curve;
  Ch.mount('#ch-cfgcurve',c?Ch.line({x:c.x.map(String),series:[{name:'Train',data:c.train,color:C.slate},{name:'Validation',data:c.val,color:C.terra}],yFmt:v=>v.toFixed(3),scale:true,xName:'Epoch'}):null,c?{}:{empty:{title:'No curve recorded'}});
  UI.on(root,'click','[data-copycfg]',()=>UI.copy(JSON.stringify(ver.config,null,2),'Configuration copied'));
  UI.on(root,'click','[data-expcfg]',()=>UI.exportJson('meridian-'+d.model.id+'-'+ver.version+'-config',ver.config));
}

/* ---------------------------------------------------------------- Deployments */
function tabDeployments(d,ctx){
  const m=d.model;
  if(m.offlineOnly)return UI.panel({title:'Deployments',body:UI.empty({icon:'lock',title:'Not deployed anywhere',text:m.name+' is evaluated offline only. There are no deployments, rollbacks or production metrics for it. Results on the Metrics tab are measured offline.'})});
  const cards=DB_ENVS.map(e=>{const dep=d.deployments.find(x=>x.env===e);
    return '<div class="panel c4" style="padding:14px 16px"><div class="row between">'+UI.envTag(e)+(dep?UI.health(dep.status):'<span class="faint">Not deployed</span>')+'</div>'+(dep?
      '<div class="mt12"><a class="mono reg-link" style="font-size:20px;font-weight:620" href="#deployments--'+dep.id+'">'+esc(dep.version)+'</a></div><div class="muted" style="font-size:12.5px;margin-top:4px">'+esc(dep.strategy)+' · '+dep.traffic+'% traffic · '+dep.replicas.ready+'/'+dep.replicas.desired+' replicas ready</div><div class="muted" style="font-size:12px;margin-top:2px">Since '+U.dt(dep.since)+'</div>'+(dep.reason?'<div style="font-size:12px;margin-top:8px;color:var(--terra-700)">'+esc(dep.reason)+'</div>':''):
      '<div class="mt12 muted" style="font-size:13px">No deployment in '+esc(ENV_NAME[e])+'.</div>')+'</div>'}).join('');
  return '<div class="grid">'+cards+
    UI.chartPanel({cls:'c12',id:'ch-serve',h:200,title:'Serving version by environment',sub:'Last 180 days · terracotta marks a rollback to an older version',aria:'Serving timeline',legend:UI.legendRow([{color:C.slate,label:'Current'},{color:C.mauve300,label:'Previous version'},{color:C.terra,label:'Rollback'}])})+
    UI.panel({cls:'c12',flush:true,title:'Deployment and rollback history',sub:'All environments, newest first',body:'<div id="reg-hist"></div>'})+'</div>';
}
function deploymentsMount(root,d,ctx){
  const m=d.model;if(m.offlineOnly)return;
  const bars=d.bars,envRows=['Production','Staging','Development'].map((n,i)=>bars.some(b=>b.row===i)?n:n+' (none)');
  const opt=Ch.gantt({rows:envRows,bars,min:d.span.min,max:d.span.max,labelWidth:96,xFmt:v=>U.date(v),
    tipFmt:b=>'<b>'+esc(ENV_NAME[b.env])+' · '+esc(b.version)+'</b>'+(b.rollback?' <span style="color:#E7B7A3">rollback</span>':b.open?' (current)':'')+'<br>'+U.dt(b.start)+' → '+(b.open?'now':U.dt(b.end))+(b.reason?'<br>'+esc(b.reason):'')});
  withBarLabels(opt,bars);
  Ch.mount('#ch-serve',bars.length?opt:null,bars.length?{}:{empty:{title:'No serving history'}});
  Table(root.querySelector('#reg-hist'),{id:'reg-hist-'+m.id,search:false,pageSize:6,exportName:'meridian-'+m.id+'-deployments',rows:d.history,rowKey:r=>r.dep+r.ts,empty:{icon:'deploy',title:'No deployment events',text:'This model has not been deployed in the last 180 days.'},
    columns:[{key:'ts',label:'When',sort:r=>r.ts,text:r=>U.iso(r.ts),render:r=>U.dt(r.ts)+'<span class="sub">'+U.rel(r.ts)+'</span>'},{key:'env',label:'Environment',text:r=>r.env,render:r=>UI.envTag(r.env)},
      {key:'type',label:'Event',text:r=>r.type,render:r=>UI.badge(r.type==='rollback'?'crit':'info',r.type==='rollback'?'Rollback':'Deploy',r.type==='rollback'?'rewind':'deploy')},
      {key:'to',label:'Version',text:r=>(r.from||'—')+' → '+r.to,render:r=>'<span class="mono">'+(r.from?esc(r.from):'initial')+' → <b>'+esc(r.to)+'</b></span>'},
      {key:'by',label:'By',render:r=>esc(r.by)},{key:'reason',label:'Reason',render:r=>esc(r.reason)},{key:'status',label:'Result',render:r=>UI.status('ok',r.status[0].toUpperCase()+r.status.slice(1))}]});
}
/* shared: serving-bar colours plus in-bar version labels (the stock Ch.gantt draws plain rectangles) */
function withBarLabels(opt,bars){
  const col={current:C.slate,previous:C.mauve300,rollback:C.terra};
  opt.series[0].data=bars.map(b=>({value:[b.row,b.start,b.end],itemStyle:{color:col[b.kind],opacity:b.kind==='previous'?.85:.95}}));
  opt.series[0].renderItem=(params,api)=>{
    const b=bars[params.dataIndex],r=api.value(0),s=api.coord([api.value(1),r]),e=api.coord([api.value(2),r]),h=Math.min(22,api.size([0,1])[1]*.62),w=Math.max(3,e[0]-s[0]);
    const kids=[{type:'rect',shape:{x:s[0],y:s[1]-h/2,width:w,height:h,r:3},style:api.style({stroke:'#FDFBF7',lineWidth:1.5})}];
    if(w>46)kids.push({type:'text',style:{x:s[0]+w/2,y:s[1],text:b.version,textAlign:'center',textVerticalAlign:'middle',fill:'#FDFBF7',font:'600 11px Geist,Inter,system-ui,sans-serif'}});
    return{type:'group',children:kids};
  };
}

/* ---------------------------------------------------------------- Related experiments */
function tabExperiments(d){
  return UI.panel({flush:true,title:'Experiments for '+d.model.name,sub:'Click a row to open the experiment',body:'<div id="reg-exps"></div>'});
}
function experimentsMount(root,d){
  Table(root.querySelector('#reg-exps'),{id:'reg-exps-'+d.model.id,search:false,pageSize:8,exportName:'meridian-'+d.model.id+'-experiments',rows:d.experiments,onRowClick:r=>M.nav('experiments',r.id),empty:{icon:'experiments',title:'No experiments',text:'No experiment is linked to this model.'},columns:[
    {key:'name',label:'Experiment',sort:r=>r.name.toLowerCase(),text:r=>r.name,render:r=>'<a class="link" href="#experiments--'+r.id+'">'+esc(r.name)+'</a>'+(r.measured?' '+UI.badge('ink','Measured'):'')+'<span class="sub truncate" style="max-width:320px">'+esc(r.desc||'')+'</span>'},
    {key:'arch',label:'Architecture',render:r=>esc(r.arch)},{key:'dataset',label:'Dataset',render:r=>esc(r.dataset)},
    {key:'status',label:'Status',text:r=>r.status,render:r=>UI.status(r.status==='running'?'info':r.status==='failed'?'crit':'ok',r.status[0].toUpperCase()+r.status.slice(1),r.status==='running')},
    {key:'runs',label:'Runs',align:'r',render:r=>r.runs+(r.failed?'<span class="sub" style="color:var(--terra-700)">'+r.failed+' failed or stopped</span>':'')},
    {key:'best',label:'Best result',align:'r',sort:r=>r.best,text:r=>r.best==null?'':scoreText(r.metricKey,r.best),render:r=>r.best==null?'<span class="faint">none</span>':'<b class="num">'+scoreText(r.metricKey,r.best)+'</b><span class="sub">'+esc(r.metricLabel)+'</span>'},
    {key:'versions',label:'Produced',sortable:false,text:r=>r.versions.join(' '),render:r=>r.versions.length?r.versions.map(v=>'<span class="tag">'+esc(v)+'</span>').join(' '):'<span class="faint">no version</span>'},
    {key:'created',label:'Created',sort:r=>r.created,text:r=>U.dateY(r.created),render:r=>U.dateY(r.created)}]});
}

/* ---------------------------------------------------------------- detail mount router */
function detailMount(root,d,ctx){
  if(d.missing)return;
  const {tab,ver}=resolve(d,ctx),m=d.model;
  UI.on(root,'click','[data-tab]',(e,t)=>ctx.setState({tab:t.dataset.tab}));
  if(tab==='overview'&&d.live.deployed){const L=d.live,off=(d.versions.find(v=>v.id===d.defaultVersion)||d.versions[0]);
    Ch.mount('#ch-trend',Ch.line({x:L.daily.labels,series:[{name:'Live '+L.perf.label,data:L.daily.values,color:m.color,symbols:false,area:true}],legend:false,scale:true,yFmt:v=>scoreText(L.perf.key,v),splitNumber:2,
      markLines:L.perf.key===m.primary?[{y:off.score,label:'Offline '+scoreText(m.primary,off.score),color:C.mauve300,pos:'insideEndBottom'}]:undefined}))}
  UI.on(root,'change','[data-ver]',(e,t)=>ctx.setState({ver:t.value}));
  UI.on(root,'click','[data-pick]',(e,t)=>{e.preventDefault();ctx.setState({ver:t.dataset.pick})});
  UI.on(root,'click','[data-copyid]',()=>UI.copy(m.id,'Model ID copied'));
  UI.on(root,'click','[data-exportcard]',()=>UI.exportJson('meridian-model-card-'+m.id,{model:m,health:d.health,versions:d.versions.map(v=>({version:v.version,stage:v.stage,created:U.iso(v.createdAt),score:v.score,scoreKey:v.scoreKey,experiment:v.exp,artifact:v.uri,sha:v.sha})),deployments:d.deployments,note:'Demo data export'}));
  ({overview:()=>0,versions:versionsMount,metrics:metricsMount,artifacts:artifactsMount,lineage:()=>0,config:configMount,deployments:deploymentsMount,experiments:experimentsMount}[tab]||(()=>0))(root,d,ctx,ver);
}
})();
