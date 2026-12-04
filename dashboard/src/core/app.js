/* Meridian: application shell. Loaded BEFORE pages (pages call M.page); boot is deferred until every script has run. Namespace additions on window.M:
     M.page(slug, def)        register a page. def = { title, desc, group, load(ctx), view(data,ctx), mount(root,data,ctx) }
     M.nav(slug, param)       navigate. Routes are '#slug' or '#slug--param' (letters, digits, hyphens only).
     M.store                  global filters {env, range, ws}; M.store.set(patch) re-renders the current page.
     M.Alerts                 local alert actions (acknowledge, resolve, assign) layered on the demo alerts.
     M.param(id) / M.byParam(list, p, key)   make ids URL-safe and look them up again.
   Page lifecycle: skeleton -> load() (async, via M.Api) -> view() string -> mount(). ctx = { f, param, state, data,
   rerender(), reload(), setState(patch), nav() }. ctx.state is per-page and survives re-renders and navigation. */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon;
const $=(s,r)=>(r||document).querySelector(s);

/* ---------------------------------------------------------------- persisted state */
const KEY='meridian.v1',SKEY='meridian.settings.v1',AKEY='meridian.alerts.v1',RKEY='meridian.read.v1';
const lsGet=(k,d)=>{try{const v=localStorage.getItem(k);return v?JSON.parse(v):d}catch(e){return d}};
const lsSet=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
M.lsGet=lsGet;M.lsSet=lsSet;
const saved=lsGet(KEY,{});
const state={env:saved.env||'prod',range:saved.range||'7d',ws:saved.ws||'all',collapsed:!!saved.collapsed};
if(!['dev','staging','prod'].includes(state.env))state.env='prod';if(!M.RANGES[state.range])state.range='7d';
const listeners=[];
M.store={state,get f(){return{env:state.env,range:state.range,ws:state.ws}},
  set(p,quiet){Object.assign(state,p);lsSet(KEY,state);if(!quiet)listeners.forEach(fn=>fn(p))},on(fn){listeners.push(fn)}};
Object.assign(M.settings,lsGet(SKEY,{}).thresholds||{});
M.saveSettings=()=>lsSet(SKEY,{thresholds:{psiWarn:M.settings.psiWarn,psiCrit:M.settings.psiCrit,perfWarnPct:M.settings.perfWarnPct,perfCritPct:M.settings.perfCritPct},api:{latency:M.apiConfig.latency}});
{const s=lsGet(SKEY,{});if(s.api&&s.api.latency)M.apiConfig.latency=s.api.latency}

/* ---------------------------------------------------------------- ids in URLs */
M.param=id=>String(id).replace(/[^a-zA-Z0-9-]+/g,'-').replace(/^-+|-+$/g,'');
M.byParam=(list,p,key)=>list.find(x=>M.param(key?x[key]:x.id)===p)||null;

/* ---------------------------------------------------------------- navigation model */
const NAV=[
  {group:'Overview',items:[['dashboard','Dashboard','dashboard'],['system-health','System Health','health']]},
  {group:'Model management',items:[['model-registry','Model Registry','registry'],['model-versions','Model Versions','versions'],['deployments','Deployments','deploy']]},
  {group:'Analytics',items:[['model-performance','Model Performance','performance'],['data-drift','Data Drift','drift'],['data-quality','Data Quality','quality'],['feature-analytics','Feature Analytics','features'],['prediction-analytics','Prediction Analytics','predictions']]},
  {group:'Experimentation',items:[['experiments','Experiments','experiments'],['training-runs','Training Runs','runs'],['model-comparison','Model Comparison','compare']]},
  {group:'Infrastructure',items:[['inference-monitoring','Inference Monitoring','server'],['api-endpoints','API & Endpoints','plug'],['pipelines','Pipelines','pipeline'],['logs','Logs','logs']]},
  {group:'Management',items:[['alerts-incidents','Alerts & Incidents','alerts'],['reports','Reports','reports'],['workspace-settings','Settings','settings']]}
];
M.NAV=NAV;
const META={};NAV.forEach(g=>g.items.forEach(i=>META[i[0]]={slug:i[0],label:i[1],icon:i[2],group:g.group}));
M.cleanups=[];M.onCleanup=fn=>{M.cleanups.push(fn)};   // register teardown (timers, listeners); runs before the next paint or navigation
const runCleanups=()=>{const c=M.cleanups.splice(0);c.forEach(f=>{try{f()}catch(e){console.error(e)}})};
M.pages={};M.hint={};   // M.hint: one-shot navigation hint, e.g. {feature:'tenure_months'}; the destination page reads and clears it
M.page=(slug,def)=>{M.pages[slug]=Object.assign({slug},META[slug]||{},def)};
M.nav=(slug,param)=>{const h=slug+(param?'--'+param:'');if(location.hash.slice(1)===h)renderRoute();else location.hash=h};
const parseHash=()=>{const h=location.hash.slice(1),i=h.indexOf('--'),slug=i<0?h:h.slice(0,i),param=i<0?null:h.slice(i+2);return{slug:META[slug]?slug:'dashboard',param}};
M.route=parseHash;

/* ---------------------------------------------------------------- alert actions (demo: persisted in this browser only) */
M.Alerts={
  store:lsGet(AKEY,{}),
  apply(){Object.keys(this.store).forEach(id=>{const a=DB.alert(id),o=this.store[id];if(!a)return;if(o.status)a.status=o.status;if(o.owner!==undefined)a.owner=o.owner;if(o.ackAt)a.ackAt=o.ackAt;if(o.resolvedAt)a.resolvedAt=o.resolvedAt;if(o.timeline)a.timeline=a.timeline.filter(t=>!t.local).concat(o.timeline.map(t=>Object.assign({local:true},t))).sort((x,y)=>x.ts-y.ts);if(o.note)a.localNote=o.note})},
  _save(){lsSet(AKEY,this.store)},
  _entry(id){return this.store[id]||(this.store[id]={timeline:[]})},
  ack(id,who){const a=DB.alert(id);if(!a||a.status!=='open')return;const e=this._entry(id),ts=Date.now()>DB.NOW?Date.now():DB.NOW;e.status='acknowledged';e.ackAt=ts;if(!a.owner&&who){e.owner=who}e.timeline.push({ts,text:'Acknowledged by '+M.Alerts.who(),kind:'info'});this._save();this.apply();this.changed()},
  resolve(id,note){const a=DB.alert(id);if(!a||a.status==='resolved')return;const e=this._entry(id),ts=DB.NOW+1;e.status='resolved';e.resolvedAt=ts;if(!a.ackAt)e.ackAt=ts;e.timeline.push({ts,text:'Resolved by '+M.Alerts.who()+(note?': '+note:''),kind:'ok'});this._save();this.apply();this.changed()},
  reopen(id){const a=DB.alert(id);if(!a||a.status!=='resolved')return;const e=this._entry(id);e.status='open';e.resolvedAt=null;a.resolvedAt=null;e.timeline.push({ts:DB.NOW+2,text:'Reopened by '+M.Alerts.who(),kind:'warn'});this._save();this.apply();this.changed()},
  assign(id,owner){const e=this._entry(id);e.owner=owner||null;e.timeline.push({ts:DB.NOW+1,text:owner?'Assigned to '+DB.person(owner).name:'Unassigned',kind:'info'});this._save();this.apply();this.changed()},
  who:()=>DB.me.name,
  reset(){this.store={};lsSet(AKEY,{});location.reload()},
  changed(){updateBadges();renderRoute(true)}
};
M.Alerts.apply();
const readIds=new Set(lsGet(RKEY,[]));

/* ---------------------------------------------------------------- shell markup */
const root=document.getElementById('app');
function envMenuItems(){return DB.ENVS.slice().reverse().map(e=>'<button class="pop-item" role="menuitemradio" aria-checked="'+(state.env===e)+'" data-env="'+e+'"><span class="env-dot env-'+e+'"></span>'+DB.ENV_NAMES[e]+'<span class="sub">'+(e==='prod'?'live traffic':e==='staging'?'shadow':'sandbox')+'</span></button>').join('')}
function shell(){
  root.innerHTML=
  '<div class="app'+(state.collapsed?' collapsed':'')+'" id="appshell">'+
  '<aside class="sb" id="sb"><div class="sb-head"><a class="brand" href="#dashboard" aria-label="Meridian home">'+brandMark()+'<span class="bt"><b>Meridian</b><small>ML observability</small></span></a><button class="sb-collapse" id="collapse" aria-label="Collapse sidebar" data-tip="Collapse sidebar ( [ )">'+I('chevronsLeft',16)+'</button></div>'+
  '<div class="sb-ctx"><div class="menu-wrap"><button class="ws-btn" id="ws-btn" aria-haspopup="menu"><span class="ws-ico" id="ws-ico"></span><span class="t"><b id="ws-name"></b><span>Workspace</span></span><span class="ws-caret">'+I('chevronDown',14)+'</span></button><div class="pop hide" id="ws-pop" style="top:46px;left:0;min-width:240px" role="menu"></div></div>'+
  '<div class="env-seg" id="env-seg" role="group" aria-label="Environment">'+['dev','staging','prod'].map(e=>'<button data-env="'+e+'" aria-pressed="'+(state.env===e)+'" data-tip="'+DB.ENV_NAMES[e]+'">'+({dev:'Dev',staging:'Staging',prod:'Prod'})[e]+'</button>').join('')+'</div></div>'+
  '<nav class="sb-scroll" id="nav" aria-label="Primary"></nav>'+
  '<div class="sb-user"><span class="avatar">'+U.esc(U.initials(DB.me.name))+'</span><div class="t"><b>'+U.esc(DB.me.name)+'</b><span>'+U.esc(DB.me.role)+'</span></div></div></aside>'+
  '<div class="scrim" id="scrim"></div>'+
  '<div class="main"><header class="top"><button class="tb-btn icon menu-btn" id="menu-btn" aria-label="Open navigation">'+I('menu',16)+'</button><nav class="crumbs" id="crumbs" aria-label="Breadcrumb"></nav><div class="top-sp"></div>'+
  '<div class="search" id="search"><span class="ico">'+I('search',15)+'</span><input id="q" type="search" placeholder="Search models, endpoints, alerts…" autocomplete="off" aria-label="Global search"><kbd>/</kbd><div class="pop pop-search hide" id="q-pop" role="listbox"></div></div>'+
  '<div class="menu-wrap hide-xs"><button class="tb-btn" id="env-btn" aria-haspopup="menu"><span class="env-dot" id="env-dot"></span><span id="env-lbl"></span>'+I('chevronDown',13)+'</button><div class="pop pop-right hide" id="env-pop" role="menu">'+envMenuItems()+'</div></div>'+
  '<div class="menu-wrap"><button class="tb-btn" id="range-btn" aria-haspopup="menu">'+I('calendar',14)+'<span id="range-lbl" class="hide-sm"></span>'+I('chevronDown',13)+'</button><div class="pop pop-right hide" id="range-pop" role="menu"></div></div>'+
  '<div class="menu-wrap"><button class="tb-btn icon" id="bell-btn" aria-label="Notifications" aria-haspopup="menu">'+I('alerts',16)+'<span class="pip hide" id="bell-pip"></span></button><div class="pop pop-right hide" id="bell-pop" style="width:380px" role="menu"></div></div>'+
  '<div class="menu-wrap"><button class="tb-btn icon" id="user-btn" aria-label="User menu" aria-haspopup="menu" style="border:0;background:none"><span class="avatar">'+U.esc(U.initials(DB.me.name))+'</span></button><div class="pop pop-right hide" id="user-pop" style="width:250px" role="menu"></div></div></header>'+
  '<div class="demo-strip"><span class="dot" style="color:var(--peach);width:7px;height:7px"></span><span><b>Demo data.</b> A generated, deterministic sample dataset, not live production telemetry. Measured results exist only for the PreferenceLab reward model. <a href="#workspace-settings--about">About the data</a></span></div>'+
  '<main id="view" class="view" tabindex="-1" aria-live="polite"></main>'+
  '<footer class="foot" id="foot"></footer></div></div>';
}
function brandMark(){return '<svg class="brand-mark" width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><rect width="30" height="30" rx="8" fill="#20212B"/><path d="M6 21V10l4.5 6L15 9l4.5 7L24 10v11" fill="none" stroke="#FED7A5" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="15" cy="9" r="2" fill="#9E6752"/></svg>'}

/* ---------------------------------------------------------------- chrome updates */
function buildNav(slug){
  const open=DB.alerts.filter(a=>a.env===state.env&&a.status!=='resolved'&&a.sev==='critical').length;
  $('#nav').innerHTML=NAV.map(g=>'<div class="nav-label">'+U.esc(g.group)+'</div>'+g.items.map(i=>'<a class="nav-item" href="#'+i[0]+'" '+(i[0]===slug?'aria-current="page"':'')+' data-tip="'+U.esc(i[1])+'" data-nav>'+I(i[2],17)+'<span class="lbl">'+U.esc(i[1])+'</span>'+(i[0]==='alerts-incidents'&&open?'<span class="nav-badge">'+open+'</span>':'')+'</a>').join('')).join('');
  if(!state.collapsed&&window.innerWidth>1024)$$('[data-nav]').forEach(a=>a.removeAttribute('data-tip'));
}
const $$=(s,r)=>Array.from((r||document).querySelectorAll(s));
function updateBadges(){
  buildNav(parseHash().slug);
  const unread=DB.alerts.filter(a=>a.env===state.env&&a.status!=='resolved'&&a.sev!=='info'&&!readIds.has(a.id)).length,pip=$('#bell-pip');
  pip.textContent=unread;pip.classList.toggle('hide',!unread);
}
function updateFilters(){
  const ws=state.ws==='all'?null:DB.workspaces.find(w=>w.id===state.ws);
  $('#ws-ico').textContent=ws?ws.initials:'All';$('#ws-name').textContent=ws?ws.name:'All workspaces';
  $$('#env-seg [data-env]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.env===state.env));
  $('#env-lbl').textContent=DB.ENV_NAMES[state.env];$('#env-dot').className='env-dot env-'+state.env;
  $$('#env-pop [data-env]').forEach(b=>b.setAttribute('aria-checked',b.dataset.env===state.env));
  $('#range-lbl').textContent=M.RANGES[state.range].label;
  $('#range-pop').innerHTML=Object.keys(M.RANGES).map(k=>'<button class="pop-item" role="menuitemradio" aria-checked="'+(state.range===k)+'" data-range="'+k+'">'+M.RANGES[k].label+'<span class="sub">'+(k==='24h'?'hourly':k==='7d'?'4-hour':'daily')+'</span></button>').join('')+'<div class="pop-empty" style="border-top:1px solid var(--line);font-size:12px">Ends '+U.dtY(DB.NOW)+'</div>';
  $('#ws-pop').innerHTML='<h4>Workspace</h4><button class="pop-item" role="menuitemradio" aria-checked="'+(state.ws==='all')+'" data-ws="all">All workspaces</button>'+DB.workspaces.map(w=>'<button class="pop-item" role="menuitemradio" aria-checked="'+(state.ws===w.id)+'" data-ws="'+w.id+'"><span class="ws-ico" style="width:20px;height:20px;font-size:9px">'+w.initials+'</span>'+U.esc(w.name)+'</button>').join('');
}
function crumbs(def,param){
  let last='';if(param){const lab=def.paramLabel?def.paramLabel(param):param;last='<span class="sep">/</span><span class="cur">'+U.esc(lab)+'</span>'}
  $('#crumbs').innerHTML='<a href="#dashboard" class="hide-sm">Meridian</a><span class="sep hide-sm">/</span><span class="hide-sm">'+U.esc(def.group||'')+'</span><span class="sep hide-sm">/</span>'+(param?'<a href="#'+def.slug+'">'+U.esc(def.label||def.title||def.slug)+'</a>'+last:'<span class="cur">'+U.esc(def.label||def.title||def.slug)+'</span>');
}
function foot(){$('#foot').innerHTML='Meridian · demo build · Data window ends '+U.dtY(DB.NOW)+' · Latency percentiles are request-weighted averages of hourly values · '+U.esc(DB.ENV_NAMES[state.env])+' environment';}

/* ---------------------------------------------------------------- page lifecycle */
const pageState={};let token=0;
function ctxFor(def,param){
  const ctx={f:M.store.f,param,state:pageState[def.slug]||(pageState[def.slug]={}),data:null,
    rerender(){paint(def,ctx)},reload(){renderRoute()},nav:M.nav,
    setState(p,quiet){Object.assign(ctx.state,p);if(!quiet)ctx.rerender()}};
  return ctx;
}
let current=null;
function paint(def,ctx){
  const view=$('#view');runCleanups();Ch.disposeAll();UI.closeOverlay();
  const sy=window.scrollY;
  try{
    /* every paint gets a fresh wrapper so delegated listeners bound in mount() are discarded with it */
    view.innerHTML='<div class="pg">'+def.view(ctx.data,ctx)+'</div>';
    if(def.mount)def.mount(view.firstElementChild,ctx.data,ctx);
  }catch(err){
    console.error('[meridian] page error in '+def.slug,err);
    view.innerHTML=UI.pageHeader({eyebrow:def.group,title:def.label||def.slug})+UI.errorState({title:'This view hit an error',text:String(err&&err.message||err),retry:true});
    const b=$('[data-retry]',view);if(b)b.onclick=()=>renderRoute();
  }
  if(ctx._keepScroll){window.scrollTo(0,sy)}
}
async function renderRoute(keepScroll){
  const my=++token,{slug,param}=parseHash(),def=M.pages[slug]||{slug,label:META[slug].label,group:META[slug].group,view:()=>UI.pageHeader({eyebrow:META[slug].group,title:META[slug].label,desc:'This module is not loaded.'})};
  const view=$('#view'),ctx=ctxFor(def,param);current={def,ctx};
  runCleanups();Ch.disposeAll();UI.closeOverlay();
  buildNav(slug);crumbs(def,param);foot();document.title=(def.label||slug)+' · Meridian ML Observability';
  $('#appshell').classList.remove('nav-open');
  if(!keepScroll)window.scrollTo(0,0);
  if(keepScroll&&def.data){ctx.data=def.data;}
  view.innerHTML=UI.skeletonPage();
  try{ctx.data=def.load?await def.load(ctx):{}}catch(err){
    if(my!==token)return;console.error(err);
    view.innerHTML=UI.pageHeader({eyebrow:def.group,title:def.label||slug})+UI.errorState({title:'Could not load '+(def.label||slug),text:(err&&err.message)||'The data service did not respond.'});
    const b=$('[data-retry]',view);if(b)b.onclick=()=>renderRoute();return;
  }
  if(my!==token)return;ctx._keepScroll=keepScroll;paint(def,ctx);if(!keepScroll)view.focus({preventScroll:true});
}

/* ---------------------------------------------------------------- menus */
function closeMenus(except){$$('.menu-wrap .pop, #ws-pop').forEach(p=>{if(p!==except)p.classList.add('hide')})}
function toggleMenu(pop,build){const open=pop.classList.contains('hide');closeMenus();if(open){if(build)build();pop.classList.remove('hide')}}
function bellHtml(){
  const list=DB.alerts.filter(a=>a.env===state.env&&a.status!=='resolved').slice(0,6);
  return '<div class="row between" style="padding:10px 12px;border-bottom:1px solid var(--line)"><b>Notifications</b><button class="btn sm ghost" data-readall>Mark all read</button></div>'+
    (list.length?list.map(a=>'<a class="pop-item" href="#alerts-incidents--'+M.param(a.id)+'" style="align-items:flex-start;white-space:normal" data-notif="'+a.id+'"><span class="st st-'+(a.sev==='critical'?'crit':a.sev==='warning'?'warn':'info')+'" style="margin-top:3px"><span class="dot"></span></span><span class="grow"><b style="font-weight:'+(readIds.has(a.id)?500:650)+'">'+U.esc(a.title)+'</b><br><span class="muted" style="font-size:12px">'+U.esc(a.source)+' · '+U.rel(a.ts)+' · '+a.status+'</span></span></a>').join(''):'<div class="pop-empty">No open alerts in '+DB.ENV_NAMES[state.env]+'.</div>')+
    '<a class="pop-item" href="#alerts-incidents" style="justify-content:center;border-top:1px solid var(--line);font-weight:600">View all alerts</a>';
}
function userHtml(){return '<div style="padding:12px;border-bottom:1px solid var(--line)"><div class="row gap8"><span class="avatar">'+U.esc(U.initials(DB.me.name))+'</span><div><b>'+U.esc(DB.me.name)+'</b><div class="muted" style="font-size:12px">'+U.esc(DB.me.role)+' · '+U.esc(DB.me.team)+'</div></div></div></div><a class="pop-item" href="#workspace-settings">'+I('settings',15)+'Workspace settings</a><a class="pop-item" href="#workspace-settings--about">'+I('info',15)+'About the demo data</a><button class="pop-item" data-shortcuts>'+I('zap',15)+'Keyboard shortcuts</button><div class="pop-empty" style="border-top:1px solid var(--line);font-size:12px">Signed in as a demo user. No authentication backend is connected.</div>'}

/* ---------------------------------------------------------------- global search */
let sIndex=null;
function buildIndex(){
  const items=[];
  NAV.forEach(g=>g.items.forEach(i=>items.push({k:'Pages',t:i[1],s:g.group,href:'#'+i[0],icon:i[2]})));
  DB.models.forEach(m=>items.push({k:'Models',t:m.name,s:m.id+' · '+m.framework,href:'#model-registry--'+m.id,icon:'registry',kw:m.task+' '+m.team}));
  DB.versions.forEach(v=>items.push({k:'Versions',t:v.model+' '+v.version,s:v.stage,href:'#model-versions--'+v.id,icon:'versions'}));
  DB.endpoints.filter(e=>e.env==='prod').forEach(e=>items.push({k:'Endpoints',t:e.path,s:e.slug+' · '+e.model,href:'#api-endpoints--'+M.param(e.id),icon:'plug'}));
  DB.experiments.forEach(x=>items.push({k:'Experiments',t:x.name,s:x.id+' · '+x.arch,href:'#experiments--'+x.id,icon:'experiments'}));
  DB.alerts.forEach(a=>items.push({k:'Alerts',t:a.title,s:a.id+' · '+a.source+' · '+a.env,href:'#alerts-incidents--'+M.param(a.id),icon:'alerts'}));
  DB.pipelines.forEach(p=>items.push({k:'Pipelines',t:p.name,s:p.schedule,href:'#pipelines--'+p.id,icon:'pipeline'}));
  return items;
}
function runSearch(q){
  const pop=$('#q-pop');q=q.trim().toLowerCase();if(!q){pop.classList.add('hide');return}
  sIndex=sIndex||buildIndex();
  const hits=sIndex.map(i=>{const hay=(i.t+' '+i.s+' '+(i.kw||'')).toLowerCase();let sc=0;if(hay.indexOf(q)<0){const parts=q.split(/\s+/);if(!parts.every(p=>hay.indexOf(p)>=0))return null;sc=1}else sc=i.t.toLowerCase().indexOf(q)===0?3:i.t.toLowerCase().indexOf(q)>=0?2:1;return{i,sc}}).filter(Boolean).sort((a,b)=>b.sc-a.sc).slice(0,24);
  const groups={};hits.forEach(h=>(groups[h.i.k]=groups[h.i.k]||[]).push(h.i));
  pop.innerHTML=hits.length?Object.keys(groups).map(k=>'<h4>'+k+'</h4>'+groups[k].slice(0,5).map(i=>'<a class="pop-item" role="option" href="'+i.href+'" data-hit>'+I(i.icon,15)+'<span class="truncate">'+U.esc(i.t)+'</span><span class="sub truncate" style="max-width:150px">'+U.esc(i.s)+'</span></a>').join('')).join(''):'<div class="pop-empty">No results for “'+U.esc(q)+'”.</div>';
  pop.classList.remove('hide');
}

/* ---------------------------------------------------------------- events */
function bind(){
  document.addEventListener('click',e=>{
    const t=e.target;
    if(!t.closest('.menu-wrap')&&!t.closest('#search')&&!t.closest('.sb-ctx')){closeMenus();$('#q-pop').classList.add('hide')}
    const env=t.closest('[data-env]');if(env&&(env.closest('#env-seg')||env.closest('#env-pop'))){closeMenus();setFilter({env:env.dataset.env});return}
    const rg=t.closest('[data-range]');if(rg&&rg.closest('#range-pop')){closeMenus();setFilter({range:rg.dataset.range});return}
    const ws=t.closest('[data-ws]');if(ws){closeMenus();setFilter({ws:ws.dataset.ws});return}
    if(t.closest('[data-hit]')){$('#q').value='';$('#q-pop').classList.add('hide')}
    if(t.closest('[data-notif]')){readIds.add(t.closest('[data-notif]').dataset.notif);lsSet(RKEY,Array.from(readIds));closeMenus();updateBadges()}
    if(t.closest('[data-readall]')){DB.alerts.forEach(a=>readIds.add(a.id));lsSet(RKEY,Array.from(readIds));updateBadges();$('#bell-pop').innerHTML=bellHtml()}
    if(t.closest('[data-shortcuts]')){closeMenus();UI.drawer({title:'Keyboard shortcuts',body:UI.kv([['/','Focus global search'],['Esc','Close menus, drawers and dialogs'],['[','Collapse or expand the sidebar']])})}
    if(t.closest('[data-nav]')||t.closest('.brand'))$('#appshell').classList.remove('nav-open');
  });
  $('#ws-btn').onclick=()=>toggleMenu($('#ws-pop'));
  $('#env-btn').onclick=()=>toggleMenu($('#env-pop'));
  $('#range-btn').onclick=()=>toggleMenu($('#range-pop'));
  $('#bell-btn').onclick=()=>toggleMenu($('#bell-pop'),()=>{$('#bell-pop').innerHTML=bellHtml()});
  $('#user-btn').onclick=()=>toggleMenu($('#user-pop'),()=>{$('#user-pop').innerHTML=userHtml()});
  $('#collapse').onclick=toggleCollapse;
  $('#menu-btn').onclick=()=>$('#appshell').classList.add('nav-open');$('#scrim').onclick=()=>$('#appshell').classList.remove('nav-open');
  const q=$('#q');q.addEventListener('input',()=>runSearch(q.value));q.addEventListener('focus',()=>{if(q.value)runSearch(q.value)});
  q.addEventListener('keydown',e=>{
    const items=$$('#q-pop [data-hit]'),cur=items.findIndex(x=>x.classList.contains('active'));
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();if(!items.length)return;const n=(cur+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;items.forEach(x=>x.classList.remove('active'));items[n].classList.add('active');items[n].scrollIntoView({block:'nearest'})}
    else if(e.key==='Enter'){const t=items[cur>=0?cur:0];if(t){location.hash=t.getAttribute('href').slice(1);q.value='';$('#q-pop').classList.add('hide');q.blur()}}
    else if(e.key==='Escape'){q.value='';$('#q-pop').classList.add('hide');q.blur()}
  });
  document.addEventListener('keydown',e=>{
    const tg=e.target.tagName;if(tg==='INPUT'||tg==='TEXTAREA'||tg==='SELECT')return;
    if(e.key==='/'){e.preventDefault();q.focus()}else if(e.key==='['){toggleCollapse()}else if(e.key==='Escape'){closeMenus()}
  });
  window.addEventListener('hashchange',()=>renderRoute());
  let rz;window.addEventListener('resize',()=>{clearTimeout(rz);rz=setTimeout(()=>Ch.resizeAll(),120)});
}
function toggleCollapse(){state.collapsed=!state.collapsed;M.store.set({collapsed:state.collapsed},true);$('#appshell').classList.toggle('collapsed',state.collapsed);buildNav(parseHash().slug);$('#collapse').innerHTML=I(state.collapsed?'chevronsRight':'chevronsLeft',16);setTimeout(()=>Ch.resizeAll(),220)}
function setFilter(p){
  const changed=Object.keys(p).some(k=>state[k]!==p[k]);if(!changed)return;
  M.store.set(p,true);updateFilters();updateBadges();
  const {slug}=parseHash();
  /* a detail route belongs to one environment: fall back to the list when it no longer applies */
  renderRoute();
  UI.toast(p.env?'Environment: '+DB.ENV_NAMES[p.env]:p.range?'Range: '+M.RANGES[p.range].label:'Workspace: '+(p.ws==='all'?'All workspaces':DB.workspaces.find(w=>w.id===p.ws).name));
}

/* ---------------------------------------------------------------- boot */
M.boot=function(){
  M.Api.install();
  shell();UI.initTips();updateFilters();updateBadges();bind();$('#collapse').innerHTML=I(state.collapsed?'chevronsRight':'chevronsLeft',16);
  renderRoute();
};
const safeBoot=()=>{try{M.boot()}catch(e){console.error(e);document.getElementById('app').innerHTML='<div style="padding:32px;font-family:system-ui">Meridian failed to start: '+U.esc(e.message)+'</div>'}};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',safeBoot);else setTimeout(safeBoot,0);
})();
