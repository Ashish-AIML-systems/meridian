/* Page: Workspace settings (Management). Tabs: thresholds (live preview of what they flag), data source and API, notifications (local preferences),
   access (read-only), environments, about (#workspace-settings--about). The slug is not "settings" because that word is reserved.
   Data: M.Api.settingsOverview and M.Api.settingsImpact (q_workspace-settings.js). */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C;
const TABS=[{id:'thresholds',label:'Thresholds'},{id:'data',label:'Data source and API'},{id:'notifications',label:'Notifications'},{id:'access',label:'Access'},{id:'environments',label:'Environments'},{id:'about',label:'About the data'}];
const DEFAULTS={psiWarn:.1,psiCrit:.25,perfWarnPct:3,perfCritPct:6};
const SEV_COL={none:'#A3A692',moderate:'#FED7A5',severe:'#C99480'};
const PKEY='meridian.prefs.v1';
const pl=(n,w)=>n+' '+w+(n===1?'':'s');
const savedThr=()=>Object.assign({},DEFAULTS,((M.lsGet('meridian.settings.v1',{})||{}).thresholds)||{});
const curThr=()=>({psiWarn:M.settings.psiWarn,psiCrit:M.settings.psiCrit,perfWarnPct:M.settings.perfWarnPct,perfCritPct:M.settings.perfCritPct});
const isDirty=()=>{const a=curThr(),b=savedThr();return Object.keys(a).some(k=>Math.abs(a[k]-b[k])>1e-9)};
const PREF_DEFAULT={sev:{critical:{app:1,email:1,chat:1},warning:{app:1,email:1,chat:0},info:{app:1,email:0,chat:0}},quiet:{on:0,from:'22:00',to:'07:00'},digest:'daily',types:{}};
const prefs=()=>{const p=M.lsGet(PKEY,null)||{};return{sev:Object.assign({},PREF_DEFAULT.sev,p.sev||{}),quiet:Object.assign({},PREF_DEFAULT.quiet,p.quiet||{}),digest:p.digest||PREF_DEFAULT.digest,types:p.types||{}}};

M.page('workspace-settings',{
  paramLabel:p=>({thresholds:'Thresholds',data:'Data source and API',notifications:'Notifications',access:'Access',environments:'Environments',about:'About the data'})[p]||p,
  async load(ctx){
    const st=ctx.state;if(ctx.param!==st._p){st._p=ctx.param;st.tab=TABS.some(t=>t.id===ctx.param)?ctx.param:(st.tab||'thresholds')}
    const [ov,imp]=await Promise.all([M.Api.settingsOverview(ctx.f),M.Api.settingsImpact(ctx.f)]);
    return Object.assign({},ov,{impact:imp});
  },

  view(d,ctx){
    const st=ctx.state,tab=st.tab||'thresholds';
    const hd=UI.pageHeader({eyebrow:'Management',title:'Workspace settings',desc:'Thresholds, data source, notification preferences, access and environments for this workspace. Everything here is stored in your browser; there is no settings backend in the demo.'});
    const tabs=UI.tabs(TABS,tab,'wstab');
    return hd+tabs+({thresholds:thresholdsTab,data:dataTab,notifications:notifTab,access:accessTab,environments:envTab,about:aboutTab}[tab]||thresholdsTab)(d,ctx);
  },

  mount(root,d,ctx){
    const st=ctx.state,tab=st.tab||'thresholds';
    UI.on(root,'click','[data-wstab]',(e,t)=>{const id=t.dataset.wstab;try{history.replaceState(null,'','#workspace-settings'+(id==='thresholds'?'':'--'+id))}catch(x){}ctx.setState({tab:id})});
    ({thresholds:thresholdsMount,data:dataMount,notifications:notifMount,access:accessMount,environments:envMount,about:aboutMount}[tab]||thresholdsMount)(root,d,ctx);
  }
});

/* ============================================================ thresholds */
function ctl(o){
  return '<div class="ws-ctl"><div class="tp"><label for="ws-'+o.key+'">'+o.label+'</label><span class="eff" id="ws-eff-'+o.key+'"></span></div><div class="rg"><input type="range" id="ws-'+o.key+'" data-thr="'+o.key+'" data-rng min="'+o.min+'" max="'+o.max+'" step="'+o.step+'" value="'+M.settings[o.key]+'" aria-label="'+o.label+' slider">'+
    '<input class="inp" type="number" data-thr="'+o.key+'" min="'+o.min+'" max="'+o.max+'" step="'+o.step+'" value="'+M.settings[o.key]+'" aria-label="'+o.label+' value"></div><p>'+o.help+'</p></div>';
}
function impactHtml(imp){
  const S=M.settings,max=Math.max(.5,imp.maxPsi*1.08,S.psiCrit*1.25),f=imp.feat;
  return '<div class="row wrap gap16" style="gap:28px;margin-bottom:12px"><div class="ws-big"><b style="color:var(--terra-300)">'+f.severe+'</b><span>Severe</span></div><div class="ws-big"><b style="color:var(--peach)">'+f.moderate+'</b><span>Moderate</span></div><div class="ws-big"><b style="color:var(--olive-300)">'+f.none+'</b><span>Within thresholds</span></div><div class="ws-big grow" style="text-align:right"><b>'+f.total+'</b><span>Features monitored today</span></div></div>'+
    (imp.top.length?imp.top.map(r=>'<div class="ws-ir"><div class="n"><b>'+U.esc(r.feature)+'</b><span>'+U.esc(r.model)+'</span></div><div class="bar" role="img" aria-label="PSI '+r.psi.toFixed(2)+', '+r.sev+'"><i style="width:'+Math.min(100,r.psi/max*100)+'%;background:'+SEV_COL[r.sev]+'"></i><u style="left:'+S.psiWarn/max*100+'%" title="Warning"></u><u class="c" style="left:'+S.psiCrit/max*100+'%" title="Critical"></u></div><div class="v">'+r.psi.toFixed(2)+'</div></div>').join(''):UI.empty({title:'No drift data in this environment'}))+
    '<div class="muted" style="font-size:11.5px;margin-top:10px">Peach tick: warning threshold ('+S.psiWarn.toFixed(2)+'). Terracotta tick: critical threshold ('+S.psiCrit.toFixed(2)+').</div>';
}
function modelsHtml(imp){
  const lv={critical:['crit','Above critical'],warning:['warn','Above warning'],ok:['ok','Within thresholds'],na:['neutral','No data']};
  return imp.models.length?imp.models.map(m=>{const l=lv[m.level];return '<tr><td data-label="Model"><span class="row gap8" style="display:inline-flex">'+UI.modelDot(m.id)+'<span class="name">'+U.esc(m.name)+'</span></span></td><td data-label="Quality drop" class="r mono">'+(m.drop===m.drop?U.signed(-m.drop,1)+'%':'—')+'</td><td data-label="Against thresholds">'+UI.badge(l[0],l[1])+'</td><td data-label="Resulting health">'+UI.healthBadge(m.health)+'</td></tr>'}).join(''):'<tr><td colspan="4" class="dt-empty">No deployed models in this environment.</td></tr>';
}
function thresholdsTab(d){
  const imp=d.impact;
  return '<div class="grid">'+
    UI.panel({cls:'c5',title:'Alert and drift thresholds',sub:'Used by every page: health badges, drift severity, model status',actions:'<span id="ws-dirty"></span>',body:
      ctl({key:'psiWarn',label:'PSI warning',min:.02,max:.4,step:.01,help:'Population stability index at which a feature is flagged moderate. Common rule of thumb: 0.10.'})+
      ctl({key:'psiCrit',label:'PSI critical',min:.05,max:1,step:.01,help:'PSI at which drift is severe and a model is marked critical. Common rule of thumb: 0.25.'})+
      ctl({key:'perfWarnPct',label:'Quality drop warning (%)',min:.5,max:20,step:.5,help:'Relative drop of the primary live metric (last 3 days versus the 14 days before) that marks a model as needing attention.'})+
      ctl({key:'perfCritPct',label:'Quality drop critical (%)',min:1,max:40,step:.5,help:'Relative drop that marks a model as critical.'})+
      '<div class="row wrap gap8 mt12"><button class="btn primary" data-save>'+I('check',14)+'Save thresholds</button><button class="btn" data-revert>Revert unsaved</button><button class="btn ghost" data-defaults>Restore defaults</button></div>'+
      '<div class="ws-note" style="margin-top:14px">'+I('info',15)+'<div>Edits take effect across the app immediately for this session. <b>Save</b> keeps them in this browser after a reload; they are never sent anywhere.</div></div>'})+
    UI.panel({cls:'c7',tone:'ink',title:'What these thresholds flag today',sub:'Features by PSI severity in '+DB.ENV_NAMES[d.f.env]+' · latest day',body:'<div id="ws-impact">'+impactHtml(imp)+'</div>'})+
    UI.panel({cls:'c12',flush:true,title:'Models against the quality thresholds',sub:'Relative drop of the primary live metric, last 3 days versus the 14 days before',body:'<div class="tbl-wrap"><table class="dt stack"><thead><tr><th>Model</th><th class="r">Quality change</th><th>Against thresholds</th><th>Resulting health</th></tr></thead><tbody id="ws-models">'+modelsHtml(imp)+'</tbody></table></div>'})+
  '</div>';
}
function thresholdsMount(root,d,ctx){
  const stillHere=()=>M.route().slug==='workspace-settings'&&(ctx.state.tab||'thresholds')==='thresholds';
  const keys=['psiWarn','psiCrit','perfWarnPct','perfCritPct'];
  const eff=imp=>{const $=id=>document.getElementById('ws-eff-'+id);
    if($('psiWarn'))$('psiWarn').textContent=pl(imp.feat.severe+imp.feat.moderate,'feature')+' at or above';
    if($('psiCrit'))$('psiCrit').textContent=pl(imp.feat.severe,'feature')+' at or above';
    if($('perfWarnPct'))$('perfWarnPct').textContent=pl(imp.q.warning+imp.q.critical,'model')+' at or above';
    if($('perfCritPct'))$('perfCritPct').textContent=pl(imp.q.critical,'model')+' at or above'};
  const dirtyTag=()=>{const el=document.getElementById('ws-dirty');if(el)el.innerHTML=isDirty()?UI.badge('warn','Unsaved changes'):UI.badge('ok','Saved')};
  const paint=imp=>{const a=document.getElementById('ws-impact'),b=document.getElementById('ws-models');if(a)a.innerHTML=impactHtml(imp);if(b)b.innerHTML=modelsHtml(imp);eff(imp)};
  const sync=()=>keys.forEach(k=>root.querySelectorAll('[data-thr="'+k+'"]').forEach(x=>{if(document.activeElement!==x||x.type==='range')x.value=M.settings[k]}));
  let tm=null,seq=0;
  const refresh=()=>{clearTimeout(tm);tm=setTimeout(async()=>{const my=++seq;try{const imp=await M.Api.settingsImpact(ctx.f);if(my===seq&&stillHere())paint(imp)}catch(e){UI.toast('Could not refresh the preview: '+e.message,'crit')}},140)};
  const apply=(key,v)=>{const S=M.settings;
    if(key==='psiWarn')v=U.clamp(v,.02,Math.min(.4,S.psiCrit-.01));
    else if(key==='psiCrit')v=U.clamp(v,S.psiWarn+.01,1);
    else if(key==='perfWarnPct')v=U.clamp(v,.5,S.perfCritPct-.5);
    else v=U.clamp(v,S.perfWarnPct+.5,40);
    S[key]=+v.toFixed(2);sync();dirtyTag();refresh()};
  eff(d.impact);dirtyTag();
  UI.on(root,'input','[data-rng]',(e,t)=>apply(t.dataset.thr,parseFloat(t.value)));
  UI.on(root,'change','input.inp[data-thr]',(e,t)=>{const v=parseFloat(t.value);if(v===v)apply(t.dataset.thr,v);else sync()});
  UI.on(root,'click','[data-save]',()=>{M.saveSettings();dirtyTag();UI.toast('Thresholds saved in this browser','ok')});
  UI.on(root,'click','[data-revert]',()=>{Object.assign(M.settings,savedThr());sync();dirtyTag();refresh();UI.toast('Reverted to the saved thresholds')});
  UI.on(root,'click','[data-defaults]',()=>{Object.assign(M.settings,DEFAULTS);sync();dirtyTag();refresh();UI.toast('Defaults restored. Save to keep them.')});
}

/* ============================================================ data source and API */
function dataTab(d,ctx){
  const L=M.apiConfig.latency,names=Object.keys(M.Api).filter(k=>k!=='install'&&k!=='sync');
  const ls=d.local.alertOverrides,keys=[['meridian.v1','Selected environment, range and workspace'],['meridian.settings.v1','Saved thresholds and the simulated API latency'],['meridian.alerts.v1','Acknowledge, assign, resolve and reopen actions on alerts ('+ls+' alert'+(ls===1?'':'s')+')'],['meridian.read.v1','Notifications marked as read'],['meridian.prefs.v1','Notification preferences']];
  return '<div class="grid">'+
    UI.panel({cls:'c7',title:'Data source',sub:'How the pages get their data',body:UI.kv([['Mode','Demo adapter (M.apiConfig.mode = "'+M.apiConfig.mode+'")'],['Data',DB.models.length+' models, '+DB.endpoints.length+' endpoints, 180 days of hourly serving history, generated in the browser'],['Endpoints exposed',names.length+' query methods on M.Api'],['Transport','None: every call resolves from memory after a simulated delay'],['Backend','Not connected']])+
      '<div class="ws-note" style="margin-top:14px">'+I('info',15)+'<div>Pages call <span class="mono">M.Api.&lt;name&gt;(filters)</span> and never read the dataset directly. To connect a real service, replace <span class="mono">src/adapters/api.js</span> so each method fetches JSON of the same shape. The steps are on the <a class="link" href="#workspace-settings--about">About tab</a>.</div></div>'})+
    UI.panel({cls:'c5',title:'Simulated latency',sub:'Delay added to every demo API call',body:
      '<div class="ws-ctl"><div class="tp"><label for="ws-lmin">Minimum</label><span class="eff" id="ws-lmin-v">'+L[0]+' ms</span></div><div class="rg"><input type="range" id="ws-lmin" data-lat="0" min="0" max="1500" step="20" value="'+L[0]+'"></div></div>'+
      '<div class="ws-ctl"><div class="tp"><label for="ws-lmax">Maximum</label><span class="eff" id="ws-lmax-v">'+L[1]+' ms</span></div><div class="rg"><input type="range" id="ws-lmax" data-lat="1" min="0" max="3000" step="20" value="'+L[1]+'"></div><p>Each call waits a random time between the two values. Use a higher range to see skeleton loading states.</p></div>'})+
    UI.panel({cls:'c6',title:'Error handling',sub:'Check how pages behave when the data service fails',body:'<p style="font-size:13px;margin-bottom:12px">The button sets the flag <span class="mono">M.apiConfig.failNext</span> and reloads this page. The next request fails with a 503, this page shows its error state, and <b>Retry</b> recovers.</p><button class="btn" data-fail>'+I('warn',14)+'Simulate API failure on next load</button>'})+
    UI.panel({cls:'c6',title:'Local demo state',sub:'What this browser remembers',body:'<div class="tbl-wrap"><table class="dt stack"><thead><tr><th>Storage key</th><th>Holds</th></tr></thead><tbody>'+keys.map(k=>'<tr><td data-label="Key" class="mono">'+k[0]+'</td><td data-label="Holds">'+U.esc(k[1])+'</td></tr>').join('')+'</tbody></table></div><div class="row wrap gap8 mt12"><button class="btn danger" data-reset '+(ls?'':'disabled')+'>'+I('rewind',14)+'Reset local alert actions</button><span class="muted" style="font-size:12px">'+(ls?ls+' alert'+(ls===1?' has':'s have')+' local changes.':'No alert has local changes.')+'</span></div>'})+
    UI.panel({cls:'c12',title:'Query methods',sub:'Everything the pages can ask for, each returning plain JSON',body:'<div class="ws-api">'+names.map(n=>'<span class="tag">'+U.esc(n)+'</span>').join('')+'</div>'})+
  '</div>';
}
function dataMount(root,d,ctx){
  const saveApi=()=>{const cur=curThr();Object.assign(M.settings,savedThr());M.saveSettings();Object.assign(M.settings,cur)};   // persists latency without persisting unsaved threshold edits
  UI.on(root,'input','[data-lat]',(e,t)=>{const i=+t.dataset.lat,v=+t.value,L=M.apiConfig.latency.slice();L[i]=v;if(L[0]>L[1]){if(i===0)L[1]=v;else L[0]=v}M.apiConfig.latency=L;
    document.getElementById('ws-lmin').value=L[0];document.getElementById('ws-lmax').value=L[1];document.getElementById('ws-lmin-v').textContent=L[0]+' ms';document.getElementById('ws-lmax-v').textContent=L[1]+' ms'});
  UI.on(root,'change','[data-lat]',()=>{saveApi();UI.toast('Latency range saved: '+M.apiConfig.latency[0]+' to '+M.apiConfig.latency[1]+' ms','ok')});
  UI.on(root,'click','[data-fail]',()=>{M.apiConfig.failNext=true;ctx.reload()});
  UI.on(root,'click','[data-reset]',()=>UI.confirm({title:'Reset local alert actions?',body:'This clears every acknowledge, assign, resolve and reopen action stored in this browser and reloads the app. The alerts themselves are not affected.',confirmLabel:'Reset and reload',tone:'danger',onConfirm:()=>M.Alerts.reset()}));
}

/* ============================================================ notifications */
function notifTab(d){
  const p=prefs(),sevs=[['critical','Critical'],['warning','Warning'],['info','Info']],ch=[['app','In-app bell'],['email','Email'],['chat','Chat message']];
  const chk=(path,on)=>'<input type="checkbox" class="cb" data-np="'+path+'" '+(on?'checked':'')+' aria-label="'+path+'">';
  return '<div class="ws-note warn" style="margin-bottom:16px">'+I('info',15)+'<div><b>Local preferences only.</b> These choices are saved in this browser. No notification is delivered by email or chat because the demo has no messaging backend, and the in-app bell always lists every open alert.</div></div><div class="grid">'+
    UI.panel({cls:'c7',title:'Alert severity and channel',sub:'Where you would like to hear about each severity',body:'<div class="tbl-wrap"><table class="dt ws-prefs"><thead><tr><th>Severity</th>'+ch.map(c=>'<th class="c">'+c[1]+'</th>').join('')+'</tr></thead><tbody>'+
      sevs.map(s=>'<tr><td>'+UI.sev(s[0])+'</td>'+ch.map(c=>'<td class="c">'+chk(s[0]+'.'+c[0],p.sev[s[0]][c[0]])+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'})+
    UI.panel({cls:'c5',title:'Digest and quiet hours',body:UI.select({id:'ws-digest',label:'Email digest',value:p.digest,attr:'digest',options:[{v:'off',label:'Off'},{v:'daily',label:'Daily at 08:00 UTC'},{v:'weekly',label:'Weekly on Monday'}]})+
      '<div class="ws-ctl" style="border:0"><label class="switch"><input type="checkbox" data-quiet="on" '+(p.quiet.on?'checked':'')+'><span>Mute non-critical alerts during quiet hours</span></label><div class="row gap8 mt8"><div class="field"><label for="ws-qf">From (UTC)</label><input class="inp" style="width:116px" type="time" id="ws-qf" data-quiet="from" value="'+p.quiet.from+'"></div><div class="field"><label for="ws-qt">To (UTC)</label><input class="inp" style="width:116px" type="time" id="ws-qt" data-quiet="to" value="'+p.quiet.to+'"></div></div></div>'})+
    UI.panel({cls:'c12',title:'Alert types',sub:'Subscribe to the kinds of alert you care about',body:'<div class="ws-rowgrid">'+Object.keys(DB.alertTypes).map(k=>'<label class="switch" style="padding:7px 0"><input type="checkbox" data-type="'+k+'" '+(p.types[k]===0?'':'checked')+'><span>'+U.esc(DB.alertTypes[k])+'</span></label>').join('')+'</div>'})+
  '</div>';
}
function notifMount(root){
  const save=(fn)=>{const p=prefs();fn(p);M.lsSet(PKEY,p);UI.toast('Preference saved in this browser','ok')};
  UI.on(root,'change','[data-np]',(e,t)=>{const [s,c]=t.dataset.np.split('.');save(p=>{p.sev[s]=Object.assign({},p.sev[s]);p.sev[s][c]=t.checked?1:0})});
  UI.on(root,'change','[data-digest]',(e,t)=>save(p=>{p.digest=t.value}));
  UI.on(root,'change','[data-quiet]',(e,t)=>save(p=>{p.quiet=Object.assign({},p.quiet);p.quiet[t.dataset.quiet]=t.type==='checkbox'?(t.checked?1:0):t.value}));
  UI.on(root,'change','[data-type]',(e,t)=>save(p=>{p.types=Object.assign({},p.types);p.types[t.dataset.type]=t.checked?1:0}));
}

/* ============================================================ access */
function accessTab(d){
  const yes='<span class="yes" style="display:inline-flex" aria-label="Allowed">'+I('check',16)+'</span>',no='<span class="no" aria-label="Not allowed">—</span>';
  return '<div class="ws-note" style="margin-bottom:16px">'+I('lock',15)+'<div><b>Read-only.</b> No identity provider is connected. The signed-in user is a demo user, so roles cannot be changed here and no permission is enforced. Deploy, promote and rollback buttons stay disabled in the app because they would need the ml-deployer role and a backend.</div></div><div class="grid">'+
    UI.panel({cls:'c12',flush:true,title:'Roles and permissions',sub:d.roles.length+' roles',body:'<div class="tbl-wrap"><table class="dt ws-perm"><thead><tr><th>Permission</th>'+d.roles.map(r=>'<th class="c" data-tip="'+U.esc(r.desc)+'">'+U.esc(r.name)+'</th>').join('')+'</tr></thead><tbody>'+
      d.perms.map(p=>'<tr><td>'+U.esc(p[0])+'</td>'+p[1].map(v=>'<td class="c">'+(v?yes:no)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'})+
    UI.panel({cls:'c12',flush:true,title:'Members',sub:'Derived from the demo people directory',body:'<div id="ws-members"></div>'})+'</div>';
}
function accessMount(root,d){
  const rn=id=>(d.roles.find(r=>r.id===id)||{name:id}).name;
  UI.table(document.getElementById('ws-members'),{id:'ws-members-t',pageSize:10,rows:d.members,search:false,columns:[
    {key:'name',label:'Member',render:r=>'<span class="row gap8" style="display:inline-flex"><span class="avatar sm '+(r.self?'':'mauve')+'">'+U.esc(U.initials(r.name))+'</span>'+U.esc(r.name)+'</span>'+(r.self?' <span class="tag">You</span>':'')},{key:'title',label:'Title'},{key:'team',label:'Team'},{key:'role',label:'Role',render:r=>UI.badge(r.role==='ml-deployer'||r.role==='admin'?'info':'neutral',rn(r.role))}]});
}

/* ============================================================ environments */
function envTab(d,ctx){
  const f=ctx.f;
  return '<div class="grid">'+d.envs.map(e=>UI.panel({cls:'c4',title:e.name,sub:e.id===f.env?'Current environment':'Selectable in the top bar',style:e.id===f.env?'border-color:var(--slate);box-shadow:0 0 0 1px var(--slate) inset':'',body:
      '<div class="stat-row" style="margin-bottom:14px"><div class="s"><span>Endpoints</span><b>'+e.endpoints+'</b></div><div class="s"><span>Models</span><b>'+e.models+'</b></div><div class="s"><span>Replicas</span><b>'+e.replicas+'</b></div><div class="s"><span>Open alerts</span><b>'+e.openAlerts+'</b></div></div>'+
      UI.kv([['Requests, last 24 h',U.compact(e.req24)],['Daily budget',U.usd(e.budget)],['GPU endpoints',e.gpuEndpoints?e.gpuEndpoints+' ('+e.gpuTypes.map(g=>g.type+' × '+g.replicas).join(', ')+')':'None'],['Training',e.trainingGpus]])})).join('')+
    UI.panel({cls:'c12',flush:true,title:'Capacity by endpoint',sub:'Instance type, replicas and gateway rate limit per environment · GPU telemetry exists only for GPU-backed endpoints',body:'<div id="ws-env-table"></div>'})+'</div>';
}
function envMount(root,d){
  const rows=[];d.envs.forEach(e=>e.instances.forEach(i=>rows.push(Object.assign({env:e.id,envName:e.name},i))));
  UI.table(document.getElementById('ws-env-table'),{id:'ws-env-t',pageSize:12,rows,rowKey:r=>r.env+r.slug,exportName:'meridian-environments',initialSort:{key:'envName',dir:'asc'},search:{placeholder:'Filter endpoints'},columns:[
    {key:'envName',label:'Environment',sort:r=>({prod:0,staging:1,dev:2})[r.env],text:r=>r.envName,render:r=>UI.envTag(r.env)},{key:'slug',label:'Endpoint',render:r=>'<span class="mono">'+U.esc(r.slug)+'</span>'},{key:'model',label:'Model',render:r=>'<span class="row gap8" style="display:inline-flex"><span style="width:8px;height:8px;border-radius:2px;background:'+r.color+'"></span>'+U.esc(r.model)+'</span>'},
    {key:'inst',label:'Instance',render:r=>'<span class="mono">'+U.esc(r.inst)+'</span> '+(r.gpu?UI.badge('info','GPU'):UI.badge('neutral','CPU'))},{key:'replicas',label:'Replicas',align:'r',mono:true},{key:'rateLimit',label:'Rate limit',align:'r',render:r=>r.rateLimit+' req/s',mono:true},{key:'auth',label:'Auth'}]});
}

/* ============================================================ about */
const SWAP_CODE=`// src/adapters/api.js  (replace the demo wrapper)
(function(){
  const M = window.M, Api = M.Api = {};
  M.apiConfig = { mode: 'http', baseUrl: '/api', latency: [0, 0], failNext: false };
  Api.install = function(){
    Object.keys(M.Q).forEach(name => {            // keep the same method names the pages already call
      if (typeof M.Q[name] !== 'function' || name.charAt(0) === '_') return;
      Api[name] = async (...args) => {
        const res = await fetch(M.apiConfig.baseUrl + '/' + name, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + getToken() },
          body: JSON.stringify(args)               // [filters, ...params]
        });
        if (!res.ok) { const e = new Error(res.status + ' ' + res.statusText + ' (' + name + ')'); e.code = res.status; throw e; }
        return res.json();                         // same shape as the M.Q function returns
      };
    });
  };
})();

// Alert actions: replace the bodies in M.Alerts (ack, assign, resolve, reopen) with
//   await fetch('/api/alerts/' + id + '/ack', { method: 'POST' })
// and refresh the page with M.Alerts.changed().`;

function aboutTab(d){
  const a=d.about,m=a.measured,v2=m.v2,v1=m.v1,c=a.counts;
  const run=id=>m.runs.find(r=>r.id===id)||{};
  const main=run('run-pl-v2-main'),names=Object.keys(M.Api).filter(k=>k!=='install'&&k!=='sync');
  const mrows=m.runs.map(r=>'<tr><td data-label="Run"><span class="name">'+U.esc(r.name)+'</span></td><td data-label="Status">'+UI.status(r.status==='completed'?'ok':'neutral',r.status)+'</td><td data-label="Test accuracy" class="r mono">'+(r.final!=null?U.pct(r.final,1):'—')+'</td><td data-label="Pairs" class="r mono">'+(r.pairs?U.n(r.pairs):'—')+'</td><td data-label="Duration" class="r mono">'+(r.durSec?U.dur(r.durSec):'—')+'</td><td data-label="Note" style="max-width:340px">'+U.esc(r.note||'')+'</td></tr>').join('');
  return '<div class="grid">'+
    UI.panel({cls:'c6',title:'Measured results',sub:'PreferenceLab reward model, evaluated offline',actions:UI.badge('ok','Measured'),body:
      '<p style="font-size:13px;margin-bottom:12px">The only real numbers in this app come from the PreferenceLab project: a DeBERTa-v3-base reward model trained with a Bradley-Terry loss and evaluated offline on '+U.esc(m.dataset)+'. It has never been deployed, so it has no production metrics anywhere in Meridian.</p>'+
      UI.kv([['Final model (v2, main_10k)','Test pairwise accuracy '+U.pct(v2.pairAcc,2)+' on '+U.n(v2.n)+' pairs'],['Validation accuracy',U.pct(v2.valAcc,1)],['Test loss',U.f(v2.loss,3)],['Calibration error (ECE)',U.f(v2.ece,3)],['Mean score margin',U.f(v2.margin,2)],['Longer-answer baseline',U.pct(v2.baselineLonger,1)],['Training time',(main.durSec?U.dur(main.durSec):'—')+' on a free Colab T4 (8.2 GB peak GPU memory)'],['First attempt (v1)',U.pct(v1.pairAcc,1)+' test accuracy, loss '+U.f(v1.loss,4)+' (= ln 2, nothing learned)']])})+
    UI.panel({cls:'c6',title:'Generated demo data',sub:'Everything else',body:'<p style="font-size:13px;margin-bottom:12px">All other models, endpoints, traffic, drift, alerts, logs, pipelines and experiments are generated by a seeded pseudo-random generator, so every visit shows the same dataset and every number agrees across pages. The data window ends '+U.dtY(a.to)+'.</p>'+
      UI.kv([['Models and versions',c.models+' models, '+c.versions+' versions'],['Serving history',c.endpoints+' endpoints × '+c.days+' days × 24 hours × 16 signals = '+U.compact(c.hourlyPoints)+' values'],['Features monitored',c.features+' across '+(c.models-1)+' models'],['Pipelines',c.pipelines+' pipelines, '+U.n(c.executions)+' executions'],['Experiments',c.experiments+' experiments, '+c.runs+' runs'],['Alerts and incidents',c.alerts+' alerts, '+c.events+' scripted incidents'],['Logs',U.n(c.logsProd)+' lines in production, 72 hours'],['Randomness','Mulberry-style PRNG seeded from a string hash. No Math.random in the data layer.']])})+
    UI.panel({cls:'c12',flush:true,title:'Measured runs',sub:'Final numbers are from the README and Colab output. Training curves drawn elsewhere for these runs are illustrative.',body:'<div class="tbl-wrap"><table class="dt stack"><thead><tr><th>Run</th><th>Status</th><th class="r">Test accuracy</th><th class="r">Pairs</th><th class="r">Duration</th><th>Note</th></tr></thead><tbody>'+mrows+'</tbody></table></div>'})+
    UI.panel({cls:'c7 ws-ink',tone:'ink',title:'Swapping in a real backend',sub:'Only the adapter changes; pages and query names stay the same',body:UI.code(SWAP_CODE)})+
    UI.panel({cls:'c5',title:'Migration steps',body:'<ol class="ws-steps"><li>Implement one endpoint per method listed below. Each takes the same arguments as the query function and returns the same JSON.</li><li>Replace <span class="mono">src/adapters/api.js</span> as shown. Keep <span class="mono">M.apiConfig</span>, because Settings and the error state use it.</li><li>Remove <span class="mono">seed.js</span>, <span class="mono">seed_ml.js</span>, <span class="mono">queries.js</span> and the <span class="mono">q_*.js</span> files from <span class="mono">build.js</span> once the server answers every method.</li><li>Move alert actions, saved thresholds and notification preferences from localStorage to server endpoints.</li><li>Keep timestamps as UTC epoch milliseconds and rates as percent numbers, as in the dictionary below.</li></ol><div class="ws-api" style="margin-top:12px">'+names.map(n=>'<span class="tag">'+U.esc(n)+'</span>').join('')+'</div>'})+
    UI.panel({cls:'c12',flush:true,title:'Data dictionary',sub:'Conventions used by every page',body:'<div id="ws-dict"></div>'})+
  '</div>';
}
function aboutMount(root,d){
  UI.table(document.getElementById('ws-dict'),{id:'ws-dict-t',pageSize:20,search:{placeholder:'Search the dictionary'},rows:[
    ['Timestamps','Epoch milliseconds in UTC. Every date in the UI is shown in UTC.','1764849600000 shows as 4 Dec 2026, 12:00 UTC'],['Rates in percent','Error rate, timeout rate, CPU, memory, missing values and similar are numbers from 0 to 100.','0.46 means 0.46%'],['ML quality metrics','Accuracy, precision, recall, F1, AUC, R² and judge quality are fractions from 0 to 1.','0.896 is shown as 0.896 or 89.6%'],
    ['Time buckets','24 hours = 24 hourly points, 7 days = 42 four-hour points, 30 and 90 days = daily points. Deltas compare with the previous period of the same length.','Last 7 days against the 7 days before'],['Latency percentiles','Bucket percentiles are request-weighted means of hourly values, an approximation. Average latency is modelled as 1.12 × p50.','A weekly p95 here is not a true weekly p95'],
    ['Latency distribution','A log-normal curve fitted to each endpoint’s p50 and p95, weighted by requests. Not a measured histogram.','Dashboard and Inference monitoring'],['Environments','Production carries full traffic. Staging is about 4% of it, development about 0.6%. Development has two endpoints and staging five.','prod:support-chat, staging:support-chat'],
    ['Endpoint ids and URLs','Endpoint ids contain a colon. In URLs they are made URL-safe with M.param and looked up with M.byParam.','prod:support-chat becomes #api-endpoints--prod-support-chat'],['Drift','Population stability index of today’s distribution against the reference window. Defaults: 0.10 moderate, 0.25 severe, editable under Thresholds.','PSI 0.34 is severe at the default'],
    ['Model health','Deployment status, live quality versus its 14-day baseline, drift severity and open critical alerts, combined. The worst signal wins.','Healthy, Needs attention, Critical'],['Alerts','Open, acknowledged or resolved. Actions taken in the UI are local to your browser and layered over the generated alerts.','ALR-1064 acknowledged by you'],
    ['Logs','72 hours of generated log lines per environment. The live tail appends simulated lines marked SIMULATED.','Log explorer'],['Colours','Slate is primary or production, olive healthy or reference, peach selection or warning, terracotta drift, errors or anomalies, mauve experiments or previous, charcoal text and dark panels.','Same meaning on every page'],
    ['Measured and demo','Only the PreferenceLab reward model carries measured values. Everything else is generated. Measured items are tagged Measured; the reward model has no production telemetry.','Offline accuracy 66.2% on 2,339 pairs']
  ].map((r,i)=>({id:i,term:r[0],rule:r[1],example:r[2]})),columns:[{key:'term',label:'Term',render:r=>'<span class="name">'+U.esc(r.term)+'</span>',cls:'nowrap'},{key:'rule',label:'Convention'},{key:'example',label:'Example',render:r=>'<span class="muted">'+U.esc(r.example)+'</span>'}]});
}
})();
