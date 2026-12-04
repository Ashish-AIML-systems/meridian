/* Meridian: UI component library. Namespace: window.M.UI
   String builders return HTML (escape user data with U.esc). Behaviours (table, drawer, modal, toast) mount into the DOM.
   Colour semantics live in tokens.css: slate=primary/current, olive=healthy/quality, peach=highlight/selected/warn,
   terracotta=drift/error/anomaly, mauve=experiments/previous, ink=dark panels. */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI={},I=M.icon;
const esc=U.esc;
UI.esc=esc;UI.icon=I;

/* ---------------------------------------------------------------- small builders */
UI.tip=t=>'<i class="info" tabindex="0" data-tip="'+esc(t)+'" aria-label="'+esc(t)+'">i</i>';
UI.badge=(kind,text,icon)=>'<span class="badge b-'+kind+'">'+(icon?I(icon,12):'')+esc(text)+'</span>';
UI.status=(kind,text,pulse)=>'<span class="st st-'+kind+(pulse?' pulse':'')+'"><span class="dot"></span>'+esc(text)+'</span>';
const HEALTH={healthy:['ok','Healthy'],warning:['warn','Needs attention'],critical:['crit','Critical'],offline:['neutral','Offline only'],none:['neutral','Not deployed'],degraded:['warn','Degraded'],failed:['crit','Failed'],deploying:['info','Deploying']};
UI.health=(s,label)=>{const h=HEALTH[s]||['neutral',s];return UI.status(h[0],label||h[1])};
UI.healthBadge=(s,label)=>{const h=HEALTH[s]||['neutral',s];return UI.badge(h[0],label||h[1],h[0]==='ok'?'checkCircle':h[0]==='warn'?'warn':h[0]==='crit'?'critical':null)};
const SEV={critical:['crit','critical','Critical'],warning:['warn','warn','Warning'],info:['info','info','Info']};
UI.sev=s=>{const x=SEV[s]||SEV.info;return UI.badge(x[0],x[2],x[1])};
const STAGE={production:['info','Production'],staging:['warn','Staging'],development:['ok','Development'],candidate:['neutral','Candidate'],archived:['outline','Archived'],failed:['crit','Failed']};
UI.stage=s=>{const x=STAGE[s]||['neutral',s];return UI.badge(x[0],x[1])};
UI.envTag=e=>'<span class="row gap4" style="display:inline-flex"><span class="env-dot env-'+e+'"></span>'+esc(DB.ENV_NAMES[e]||e)+'</span>';
UI.alertStatus=s=>({open:UI.status('crit','Open',true),acknowledged:UI.status('warn','Acknowledged'),resolved:UI.status('ok','Resolved')})[s]||UI.status('neutral',s);
UI.avatar=(who,sz)=>{const p=DB.people.find(x=>x.id===who)||{name:who||'?',tone:'mauve'};return '<span class="avatar '+(sz==='sm'?'sm ':'')+(p.tone||'mauve')+'" title="'+esc(p.name)+'">'+esc(U.initials(p.name))+'</span>'};
UI.person=id=>{if(!id)return '<span class="faint">Unassigned</span>';const p=DB.person(id);return '<span class="row gap8" style="display:inline-flex">'+UI.avatar(id,'sm')+esc(p.name)+'</span>'};
UI.modelDot=id=>{const m=DB.model(id);return '<span class="sw-dot" style="display:inline-block;width:8px;height:8px;border-radius:2px;background:'+(m?m.color:'#999')+'"></span>'};
UI.modelName=id=>{const m=DB.model(id);return m?'<span class="row gap8" style="display:inline-flex">'+UI.modelDot(id)+'<span class="name">'+esc(m.name)+'</span></span>':esc(id)};
UI.meter=(v,color)=>'<div class="meter"><i style="width:'+U.clamp(v,0,100)+'%;'+(color?'background:'+color:'')+'"></i></div>';
UI.mbar=parts=>{const tot=parts.reduce((a,p)=>a+p.v,0)||1;return '<div class="mbar">'+parts.map(p=>'<i style="width:'+(p.v/tot*100)+'%;background:'+p.color+'" data-tip="'+esc(p.label+': '+p.text)+'"></i>').join('')+'</div>'};
UI.legendRow=items=>'<div class="legend-row">'+items.map(i=>'<span><i style="background:'+i.color+'"></i>'+esc(i.label)+'</span>').join('')+'</div>';
UI.kv=rows=>'<dl class="kv">'+rows.map(r=>'<dt>'+esc(r[0])+'</dt><dd>'+(r[2]?r[1]:esc(r[1]))+'</dd>').join('')+'</dl>';   // r[2]=true -> value is html
UI.code=(text,isJson)=>'<pre class="code">'+(isJson?U.json(text):esc(text))+'</pre>';
UI.pageHeader=o=>'<header class="ph"><div>'+(o.eyebrow?'<div class="eyebrow">'+esc(o.eyebrow)+'</div>':'')+'<h1>'+esc(o.title)+'</h1>'+(o.desc?'<p>'+esc(o.desc)+'</p>':'')+'</div>'+(o.actions?'<div class="acts">'+o.actions+'</div>':'')+'</header>';
UI.sectionTitle=(t,s)=>'<div class="section-title"><h2>'+esc(t)+'</h2>'+(s?'<span>'+esc(s)+'</span>':'')+'</div>';
UI.btn=(label,o)=>{o=o||{};return '<button class="btn '+(o.cls||'')+'"'+(o.attr?' '+o.attr:'')+(o.disabled?' disabled':'')+(o.tip?' data-tip="'+esc(o.tip)+'"':'')+'>'+(o.icon?I(o.icon,14):'')+esc(label)+'</button>'};

/* controls: all emit data attributes so a page can delegate with UI.on(root,'click','[data-x]',fn) */
UI.tabs=(items,active,attr)=>'<div class="tabs" role="tablist">'+items.map(t=>'<button class="tab" role="tab" aria-selected="'+(t.id===active)+'" data-'+attr+'="'+esc(t.id)+'">'+esc(t.label)+(t.count!=null?'<span class="count">'+t.count+'</span>':'')+'</button>').join('')+'</div>';
UI.seg=(items,value,attr)=>'<div class="seg" role="group">'+items.map(i=>'<button aria-pressed="'+(String(i.v)===String(value))+'" data-'+attr+'="'+esc(i.v)+'"'+(i.tip?' data-tip="'+esc(i.tip)+'"':'')+'>'+esc(i.label)+'</button>').join('')+'</div>';
UI.chips=(items,active,attr)=>items.map(i=>'<button class="chip" aria-pressed="'+(Array.isArray(active)?active.indexOf(i.v)>=0:String(active)===String(i.v))+'" data-'+attr+'="'+esc(i.v)+'">'+(i.color?'<i class="sw" style="background:'+i.color+'"></i>':'')+esc(i.label)+'</button>').join('');
UI.select=o=>'<div class="field">'+(o.label?'<label for="'+o.id+'">'+esc(o.label)+'</label>':'')+'<select class="sel" id="'+o.id+'"'+(o.attr?' data-'+o.attr:'')+'>'+o.options.map(x=>'<option value="'+esc(x.v)+'"'+(String(x.v)===String(o.value)?' selected':'')+(x.disabled?' disabled':'')+'>'+esc(x.label)+'</option>').join('')+'</select></div>';
UI.input=o=>'<div class="field">'+(o.label?'<label for="'+o.id+'">'+esc(o.label)+'</label>':'')+'<input class="inp" id="'+o.id+'" type="'+(o.type||'text')+'" value="'+esc(o.value==null?'':o.value)+'" placeholder="'+esc(o.placeholder||'')+'"'+(o.attr?' data-'+o.attr:'')+(o.min!=null?' min="'+o.min+'"':'')+(o.max!=null?' max="'+o.max+'"':'')+(o.step!=null?' step="'+o.step+'"':'')+'></div>';
UI.filterBar=html=>'<div class="fb">'+html+'</div>';
UI.modelOptions=(models,withAll)=>(withAll?[{v:'all',label:'All models'}]:[]).concat(models.map(m=>({v:m.id,label:m.name})));

/* ---------------------------------------------------------------- panels */
UI.panel=o=>{o=o||{};return '<section class="panel '+(o.tone||'')+' '+(o.major?'major ':'')+(o.flush?'flush ':'')+(o.cls||'')+'"'+(o.id?' id="'+o.id+'"':'')+(o.style?' style="'+o.style+'"':'')+'>'+
  ((o.title||o.actions)?'<div class="p-head"><div><h3>'+(o.title?esc(o.title):'')+(o.tip?UI.tip(o.tip):'')+'</h3>'+(o.sub?'<div class="sub">'+(o.subHtml?o.sub:esc(o.sub))+'</div>':'')+'</div>'+(o.actions?'<div class="acts">'+o.actions+'</div>':'')+'</div>':'')+
  '<div class="p-body '+(o.bodyCls||'')+'">'+(o.body||'')+'</div>'+(o.foot?'<div class="p-foot">'+o.foot+'</div>':'')+'</section>'};
UI.chartPanel=o=>UI.panel(Object.assign({},o,{id:undefined,bodyCls:'fill',body:(o.legend?'<div style="margin-bottom:6px">'+o.legend+'</div>':'')+'<div class="chart fill" id="'+o.id+'" style="min-height:'+(o.h||260)+'px" role="img" aria-label="'+esc(o.aria||o.title||'Chart')+'"></div>'}));

/* delta chip. mode: 'pct' relative change, 'pp' absolute difference of fractions in percentage points, 'abs' absolute difference with suffix.
   good: 'up' | 'down' | null (null = neutral colouring) */
UI.delta=o=>{
  const {cur,prev}=o;if(cur==null||prev==null||cur!==cur||prev!==prev)return '<span class="delta flat">n/a</span>';
  let diff,txt;const mode=o.mode||'pct',dp=o.dp==null?1:o.dp;
  if(mode==='pct'){if(!prev)return '<span class="delta flat">n/a</span>';diff=(cur-prev)/Math.abs(prev)*100;txt=Math.abs(diff).toFixed(dp)+'%'}
  else if(mode==='pp'){diff=(cur-prev)*100;txt=Math.abs(diff).toFixed(dp)+' pp'}
  else{diff=cur-prev;txt=Math.abs(diff).toFixed(dp)+(o.suffix||'')}
  const flat=Math.abs(diff)<(o.eps!=null?o.eps:(mode==='pct'?.5:mode==='pp'?.05:1e-9));
  const dir=flat?'flat':diff>0?'up':'down',good=flat||!o.good?'flat':(dir===o.good?'good':'bad');
  return '<span class="delta '+good+'" data-tip="Previous period: '+esc(o.prevText||String(prev))+'">'+(flat?'':I(dir==='up'?'arrowUp':'arrowDown',11))+(flat?'0.0':txt)+'</span>';
};
/* KPI card. o: {label,value(html or text),unit,delta(html),meta(html),spark(values),sparkColor,tone,tip,lg,cls,extra(html),corner(html)} */
UI.kpi=o=>'<section class="panel kpi '+(o.tone||'')+(o.lg?' lg':'')+' '+(o.cls||'')+'">'+(o.corner?'<div class="corner">'+o.corner+'</div>':'')+
  '<div class="lbl">'+esc(o.label)+(o.tip?UI.tip(o.tip):'')+'</div>'+
  '<div class="val">'+o.value+(o.unit?'<small>'+esc(o.unit)+'</small>':'')+'</div>'+
  ((o.delta||o.meta)?'<div class="meta">'+(o.delta||'')+(o.meta?'<span>'+o.meta+'</span>':'')+'</div>':'')+
  (o.spark?'<div class="spark">'+UI.spark(o.spark,{color:o.sparkColor,w:o.sparkW||150,h:o.sparkH||30})+'</div>':'')+(o.extra||'')+'</section>';

/* sparkline: values may contain NaN (gap) */
UI.spark=(vals,o)=>{
  o=o||{};const w=o.w||120,h=o.h||28,col=o.color||'#2D4354',pts=[];const v=Array.from(vals);const nums=v.filter(x=>x===x&&x!=null);
  if(nums.length<2)return '<svg class="sparkline" width="'+w+'" height="'+h+'" aria-hidden="true"></svg>';
  let lo=Math.min.apply(null,nums),hi=Math.max.apply(null,nums);if(o.min!=null)lo=Math.min(lo,o.min);if(hi===lo){hi=lo+1}
  const X=i=>2+i*(w-4)/(v.length-1),Y=x=>h-3-(x-lo)/(hi-lo)*(h-7);
  v.forEach((x,i)=>{if(x===x&&x!=null)pts.push([X(i),Y(x)])});
  const line=pts.map(p=>p[0].toFixed(1)+','+p[1].toFixed(1)).join(' '),last=pts[pts.length-1];
  return '<svg class="sparkline" width="'+w+'" height="'+h+'" aria-hidden="true">'+(o.fill===false?'':'<path d="M'+pts[0][0].toFixed(1)+','+(h-1)+' L'+line.replace(/ /g,' L')+' L'+last[0].toFixed(1)+','+(h-1)+'Z" fill="'+col+'" opacity=".12"/>')+
    '<polyline points="'+line+'" fill="none" stroke="'+col+'" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"/><circle cx="'+last[0].toFixed(1)+'" cy="'+last[1].toFixed(1)+'" r="2.4" fill="'+col+'"/></svg>';
};
/* radial progress. o:{value,max,size,stroke,color,track,label,sub} */
UI.ring=o=>{
  const size=o.size||96,sw=o.stroke||9,r=(size-sw)/2,c=2*Math.PI*r,p=U.clamp((o.value||0)/(o.max||100),0,1);
  return '<div class="ring" style="width:'+size+'px;height:'+size+'px"><svg width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'" aria-hidden="true"><circle cx="'+size/2+'" cy="'+size/2+'" r="'+r+'" fill="none" stroke="'+(o.track||'rgba(32,33,43,.10)')+'" stroke-width="'+sw+'"/><circle cx="'+size/2+'" cy="'+size/2+'" r="'+r+'" fill="none" stroke="'+(o.color||'#2D4354')+'" stroke-width="'+sw+'" stroke-linecap="round" stroke-dasharray="'+(c*p).toFixed(1)+' '+c.toFixed(1)+'" transform="rotate(-90 '+size/2+' '+size/2+')"/></svg><div class="ring-c"><b>'+(o.label==null?Math.round(p*100):o.label)+'</b>'+(o.sub?'<span>'+esc(o.sub)+'</span>':'')+'</div></div>';
};

/* empty / error / loading */
UI.empty=o=>'<div class="empty '+(o.err?'err':'')+'"><div class="ico-wrap">'+I(o.icon||'inbox',18)+'</div><b>'+esc(o.title||'Nothing to show')+'</b>'+(o.text?'<p>'+esc(o.text)+'</p>':'')+(o.action||'')+'</div>';
UI.errorState=o=>UI.empty({err:true,icon:'warn',title:o.title||'Could not load this view',text:o.text||'The data service did not respond.',action:o.retry===false?'':'<button class="btn" data-retry>'+I('refresh',14)+'Retry</button>'});
UI.skel=(h,w)=>'<div class="skel" style="height:'+(h||14)+'px;width:'+(w||'100%')+'"></div>';
UI.skeletonPage=()=>'<div class="view-skel"><div class="ph"><div style="flex:1">'+UI.skel(10,90)+'<div style="height:10px"></div>'+UI.skel(26,280)+'<div style="height:8px"></div>'+UI.skel(12,'60%')+'</div></div>'+
  '<div class="grid">'+[3,3,3,3].map(c=>'<div class="panel c'+c+'" style="padding:16px">'+UI.skel(10,'50%')+'<div style="height:12px"></div>'+UI.skel(28,'70%')+'<div style="height:12px"></div>'+UI.skel(28,'100%')+'</div>').join('')+
  [8,4,6,6].map(c=>'<div class="panel c'+c+'" style="padding:16px">'+UI.skel(12,'30%')+'<div style="height:14px"></div>'+UI.skel(200,'100%')+'</div>').join('')+'</div></div>';

/* ---------------------------------------------------------------- events */
UI.on=(root,evt,sel,fn)=>root.addEventListener(evt,e=>{const t=e.target.closest(sel);if(t&&root.contains(t))fn(e,t)});

/* ---------------------------------------------------------------- tooltips */
UI.initTips=function(){
  const tt=document.createElement('div');tt.className='tt';tt.setAttribute('role','tooltip');document.body.appendChild(tt);let cur=null;
  const show=el=>{const t=el.getAttribute('data-tip');if(!t)return;cur=el;tt.textContent=t;tt.style.left='0px';tt.style.top='0px';tt.classList.add('on');const r=el.getBoundingClientRect(),w=tt.offsetWidth,h=tt.offsetHeight;
    let x=r.left+r.width/2-w/2,y=r.top-h-8;if(y<8)y=r.bottom+8;x=U.clamp(x,8,window.innerWidth-w-8);tt.style.left=x+'px';tt.style.top=y+'px'};
  const hide=()=>{cur=null;tt.classList.remove('on')};
  document.addEventListener('mouseover',e=>{const el=e.target.closest&&e.target.closest('[data-tip]');if(el&&el!==cur)show(el);else if(!el&&cur)hide()});
  document.addEventListener('focusin',e=>{const el=e.target.closest&&e.target.closest('[data-tip]');if(el)show(el)});
  document.addEventListener('focusout',hide);document.addEventListener('scroll',hide,true);document.addEventListener('click',e=>{if(!e.target.closest('[data-tip]'))hide()});
};

/* ---------------------------------------------------------------- toast, drawer, modal */
UI.toast=function(msg,kind){
  let root=document.getElementById('toasts');if(!root){root=document.createElement('div');root.id='toasts';root.className='toasts';root.setAttribute('aria-live','polite');document.body.appendChild(root)}
  const t=document.createElement('div');t.className='toast '+(kind||'');t.innerHTML='<span class="dot" style="width:7px;height:7px;border-radius:50%;background:currentColor"></span><span>'+esc(msg)+'</span>';root.appendChild(t);
  setTimeout(()=>{t.style.opacity='0';t.style.transition='opacity .25s';setTimeout(()=>t.remove(),260)},3400);
};
let _overlay=null;
UI.closeOverlay=function(){if(_overlay){const o=_overlay;_overlay=null;o.els.forEach(e=>e.remove());document.removeEventListener('keydown',o.key);if(o.onClose)o.onClose();if(o.prevFocus&&o.prevFocus.focus)try{o.prevFocus.focus()}catch(e){}}};
function openOverlay(els,onClose){UI.closeOverlay();const key=e=>{if(e.key==='Escape')UI.closeOverlay()};document.addEventListener('keydown',key);_overlay={els,key,onClose,prevFocus:document.activeElement};}
UI.drawer=function(o){
  const back=document.createElement('div');back.className='drawer-back';
  const d=document.createElement('aside');d.className='drawer'+(o.wide?' wide':'');d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.setAttribute('aria-label',o.title||'Details');d.tabIndex=-1;
  d.innerHTML='<div class="drawer-head"><div class="grow"><h2>'+esc(o.title||'')+'</h2>'+(o.sub?'<div class="sub">'+(o.subHtml?o.sub:esc(o.sub))+'</div>':'')+'</div><button class="btn icon ghost" data-close aria-label="Close">'+I('x',16)+'</button></div><div class="drawer-body">'+(o.body||'')+'</div>'+(o.foot?'<div class="drawer-foot">'+o.foot+'</div>':'');
  document.body.appendChild(back);document.body.appendChild(d);openOverlay([back,d],o.onClose);
  back.addEventListener('click',UI.closeOverlay);d.querySelector('[data-close]').addEventListener('click',UI.closeOverlay);d.focus();
  if(o.onMount)o.onMount(d.querySelector('.drawer-body'),d);return d;
};
UI.confirm=function(o){
  const back=document.createElement('div');back.className='drawer-back';
  const m=document.createElement('div');m.className='modal';m.setAttribute('role','alertdialog');m.setAttribute('aria-modal','true');
  m.innerHTML='<div class="mb"><h3>'+esc(o.title)+'</h3><div class="muted">'+(o.html?o.body:esc(o.body||''))+'</div>'+(o.extra||'')+'</div><div class="mf"><button class="btn" data-no>'+esc(o.cancelLabel||'Cancel')+'</button><button class="btn '+(o.tone==='danger'?'danger solid':'primary')+'" data-yes>'+esc(o.confirmLabel||'Confirm')+'</button></div>';
  document.body.appendChild(back);document.body.appendChild(m);openOverlay([back,m],o.onClose);
  back.addEventListener('click',UI.closeOverlay);m.querySelector('[data-no]').addEventListener('click',UI.closeOverlay);
  m.querySelector('[data-yes]').addEventListener('click',()=>{const root=m;UI.closeOverlay();if(o.onConfirm)o.onConfirm(root)});m.querySelector('[data-yes]').focus();
};

/* ---------------------------------------------------------------- export / copy */
UI.copy=async function(text,msg){
  try{await navigator.clipboard.writeText(text);UI.toast(msg||'Copied to clipboard','ok');return true}catch(e){}
  try{const ta=document.createElement('textarea');ta.value=text;ta.style.cssText='position:fixed;opacity:0';document.body.appendChild(ta);ta.select();const ok=document.execCommand('copy');ta.remove();UI.toast(ok?(msg||'Copied to clipboard'):'Copy is blocked in this view',ok?'ok':'crit');return ok}catch(e){UI.toast('Copy is blocked in this view','crit');return false}
};
UI.saveFile=async function(filename,text){
  try{const dl=window.claude&&window.claude.use?await window.claude.use('downloads'):null;
    if(dl){await dl.save({filename,data:text});UI.toast('Saved '+filename,'ok');return true}}catch(e){if(e&&e.code==='declined')return false}
  return UI.copy(text,'Downloads are unavailable here. Copied '+filename+' contents to the clipboard.');
};
UI.exportCsv=(filename,rows,cols)=>UI.saveFile(filename.endsWith('.csv')?filename:filename+'.csv',U.csv(rows,cols));
UI.exportJson=(filename,obj)=>UI.saveFile(filename.endsWith('.json')?filename:filename+'.json',JSON.stringify(obj,null,2));

/* ---------------------------------------------------------------- data table (sort, search, paginate, select, export) */
UI._ts={};
UI.table=function(container,cfg){
  const id=cfg.id||('t'+Math.random().toString(36).slice(2,6)),st=UI._ts[id]||(UI._ts[id]={sort:cfg.initialSort||null,page:0,q:''});
  if(!st.sort&&cfg.initialSort)st.sort=cfg.initialSort;
  let rows=cfg.rows||[];const sel=cfg.selected||new Set();const pageSize=cfg.pageSize||10,cols=cfg.columns;
  const key=cfg.rowKey||(r=>r.id);
  function view(){
    let list=rows;
    if(st.q){const q=st.q.toLowerCase();list=list.filter(r=>(cfg.search&&cfg.search.keys?cfg.search.keys.map(k=>typeof k==='function'?k(r):r[k]):cols.map(c=>c.text?c.text(r):(typeof c.sort==='function'?c.sort(r):r[c.key]))).some(v=>String(v==null?'':v).toLowerCase().indexOf(q)>=0))}
    if(st.sort){const c=cols.find(x=>x.key===st.sort.key);if(c){const f=typeof c.sort==='function'?c.sort:(r=>r[c.key]);list=list.slice().sort((a,b)=>{const A=f(a),B=f(b);const an=A==null||A!==A,bn=B==null||B!==B;if(an&&bn)return 0;if(an)return 1;if(bn)return -1;return (A<B?-1:A>B?1:0)*(st.sort.dir==='desc'?-1:1)})}}
    return list;
  }
  function render(){
    const list=view(),pages=Math.max(1,Math.ceil(list.length/pageSize));st.page=U.clamp(st.page,0,pages-1);const slice=list.slice(st.page*pageSize,(st.page+1)*pageSize);
    const head=cols.map(c=>'<th class="'+(c.align==='r'?'r ':'')+(c.sortable===false?'':'sortable ')+(st.sort&&st.sort.key===c.key?'sorted':'')+'" data-col="'+c.key+'"'+(c.width?' style="width:'+c.width+'"':'')+'>'+esc(c.label)+(c.sortable===false?'':'<span class="arr">'+(st.sort&&st.sort.key===c.key?(st.sort.dir==='desc'?'▼':'▲'):'↕')+'</span>')+'</th>').join('');
    const body=slice.length?slice.map(r=>'<tr class="'+(cfg.onRowClick?'clickable ':'')+(sel.has(key(r))?'sel ':'')+(cfg.rowClass?cfg.rowClass(r):'')+'" data-key="'+esc(key(r))+'"'+(cfg.onRowClick?' tabindex="0"':'')+'>'+(cfg.selectable?'<td data-label="" style="width:34px"><input type="checkbox" class="cb" data-sel="'+esc(key(r))+'" '+(sel.has(key(r))?'checked':'')+' aria-label="Select row"></td>':'')+cols.map(c=>'<td data-label="'+esc(c.label)+'" class="'+(c.align==='r'?'r ':'')+(c.mono?'mono ':'')+(c.cls||'')+'"><div class="cv">'+(c.render?c.render(r):esc(r[c.key]))+'</div></td>').join('')+'</tr>').join(''):'<tr><td colspan="'+(cols.length+(cfg.selectable?1:0))+'" class="dt-empty">'+(cfg.empty?UI.empty(cfg.empty):'No rows match the current filters.')+'</td></tr>';
    const tools=(cfg.search!==false||cfg.toolbar||cfg.exportName)?'<div class="dt-tools"><div class="row gap8 wrap">'+(cfg.search!==false?'<input class="inp" type="search" placeholder="'+esc((cfg.search&&cfg.search.placeholder)||'Filter table')+'" value="'+esc(st.q)+'" data-q aria-label="Filter table">':'')+(cfg.toolbar||'')+'</div><div class="row gap8"><span class="muted" style="font-size:12px">'+list.length+' of '+rows.length+'</span>'+(cfg.exportName?'<button class="btn sm" data-export>'+I('download',13)+'Export CSV</button>':'')+'</div></div>':'';
    container.innerHTML=tools+'<div class="tbl-wrap"><table class="dt '+(cfg.stack===false?'':'stack')+'"><thead><tr>'+(cfg.selectable?'<th style="width:34px"></th>':'')+head+'</tr></thead><tbody>'+body+'</tbody></table></div>'+(list.length>pageSize?'<div class="pager"><span>Showing '+(st.page*pageSize+1)+'–'+Math.min(list.length,(st.page+1)*pageSize)+' of '+list.length+'</span><div class="btns"><button class="btn sm icon" data-pg="first" aria-label="First page"'+(st.page===0?' disabled':'')+'>'+I('chevronsLeft',13)+'</button><button class="btn sm icon" data-pg="prev" aria-label="Previous page"'+(st.page===0?' disabled':'')+'>'+I('chevronLeft',13)+'</button><span style="padding:0 8px">Page '+(st.page+1)+' / '+pages+'</span><button class="btn sm icon" data-pg="next" aria-label="Next page"'+(st.page>=pages-1?' disabled':'')+'>'+I('chevronRight',13)+'</button><button class="btn sm icon" data-pg="last" aria-label="Last page"'+(st.page>=pages-1?' disabled':'')+'>'+I('chevronsRight',13)+'</button></div></div>':'');
    const q=container.querySelector('[data-q]');if(q&&st._focus){q.focus();q.setSelectionRange(q.value.length,q.value.length);st._focus=false}
  }
  if(!container._tblBound){
    container._tblBound=true;
    container.addEventListener('click',e=>{const c=container._cfg,s=container._st;
      const th=e.target.closest('th[data-col]');if(th&&th.classList.contains('sortable')){const k=th.dataset.col;s.sort=s.sort&&s.sort.key===k?{key:k,dir:s.sort.dir==='asc'?'desc':'asc'}:{key:k,dir:'asc'};container._render();return}
      const pg=e.target.closest('[data-pg]');if(pg){const list=container._view(),pages=Math.max(1,Math.ceil(list.length/(c.pageSize||10)));const a=pg.dataset.pg;s.page=a==='first'?0:a==='last'?pages-1:a==='next'?s.page+1:s.page-1;container._render();return}
      if(e.target.closest('[data-export]')){const list=container._view();UI.exportCsv(c.exportName,list,c.columns.filter(x=>x.export!==false).map(x=>({label:x.label,value:r=>x.text?x.text(r):(typeof x.sort==='function'?x.sort(r):r[x.key])})));return}
      const cb=e.target.closest('[data-sel]');if(cb){const k=cb.dataset.sel,set=container._sel;cb.checked?set.add(k):set.delete(k);if(c.onSelect)c.onSelect(container._rows().filter(r=>set.has((c.rowKey||(r=>r.id))(r))),set);container._render();return}
      const tr=e.target.closest('tr[data-key]');if(tr&&c.onRowClick&&!e.target.closest('a,button,input,select')){const r=container._rows().find(r=>String((c.rowKey||(r=>r.id))(r))===tr.dataset.key);if(r)c.onRowClick(r)}
    });
    container.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('tr.clickable')){const c=container._cfg,r=container._rows().find(r=>String((c.rowKey||(r=>r.id))(r))===e.target.dataset.key);if(r)c.onRowClick(r)}});
    container.addEventListener('input',e=>{if(e.target.matches('[data-q]')){container._st.q=e.target.value;container._st.page=0;container._st._focus=true;container._render()}});
  }
  container._cfg=cfg;container._st=st;container._sel=sel;container._rows=()=>rows;container._view=view;container._render=render;
  render();
  return{setRows(r){rows=r;render()},render,rows:()=>rows,view,selected:sel,state:st};
};

UI.skeletonChart=h=>'<div class="skel" style="height:'+(h||220)+'px"></div>';
})();
