/* Page: Logs (Infrastructure). Log explorer on a dark Midnight Charcoal panel: level chips, service filter, text search with highlight,
   a stacked volume histogram that cross-filters the table (click a bar or drag across bars), a drawer with the full record and neighbouring lines,
   a SIMULATED live tail, CSV export. Data: M.Api.logsExplore (q_logs.js). Route param #logs--<service> pre-filters a service. */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,H=U.H;
const LEVELS=['DEBUG','INFO','WARN','ERROR'];
const LV_COLOR={DEBUG:'#8A7A7E',INFO:'#7F9AAD',WARN:'#FED7A5',ERROR:'#C99480'};
const PAGE=400,TAIL_MS=1300;
const p2=n=>String(n).padStart(2,'0');
const hms=ts=>{const d=new Date(ts);return U.date(ts)+' '+p2(d.getUTCHours())+':'+p2(d.getUTCMinutes())+':'+p2(d.getUTCSeconds())};
const line=r=>new Date(r.ts).toISOString()+' '+r.level.padEnd(5)+' '+r.service+' '+r.msg+' trace='+r.trace+(r.sim?' [simulated]':'');
/* escape and highlight every case-insensitive occurrence of q */
function hl(text,q){
  text=String(text);if(!q)return U.esc(text);
  const lo=text.toLowerCase();let out='',i=0,j;
  while((j=lo.indexOf(q,i))>=0){out+=U.esc(text.slice(i,j))+'<mark>'+U.esc(text.slice(j,j+q.length))+'</mark>';i=j+q.length}
  return out+U.esc(text.slice(i));
}

M.page('logs',{
  paramLabel:p=>p,
  async load(ctx){return M.Api.logsExplore(ctx.f)},

  view(d,ctx){
    const f=ctx.f,w=d.win;
    const hd=UI.pageHeader({eyebrow:'Infrastructure',title:'Logs',desc:'Structured log lines from '+DB.ENV_NAMES[f.env]+' services and endpoints. Filter by level and service, search the message, and click or drag across the volume chart to narrow the time window.',
      actions:'<button class="btn" data-reload>'+I('refresh',14)+'Refresh</button>'});
    if(!d.records.length)return hd+UI.empty({icon:'logs',title:'No log lines',text:'No services produced logs in '+DB.ENV_NAMES[f.env]+' for the selected workspace and time range.'});
    const note=w.limited?'<div class="lg-note">'+I('info',15)+'<div>The demo log store keeps <b>72 hours</b> of lines, so the <b>'+U.esc(w.label.toLowerCase())+'</b> range shows the last 72 hours. Metrics and charts on other pages cover the full range.</div></div>'
      :w.hours<w.retention?'<div class="lg-note">'+I('info',15)+'<div>Showing the last '+w.hours+' hours of the 72 hours kept by the demo log store.</div></div>':'';
    return hd+note+UI.panel({cls:'lg-x',id:'lg-root',tone:'ink',title:'Log explorer',sub:DB.ENV_NAMES[f.env]+' · '+U.n(d.records.length)+' lines in the last '+w.hours+' hours · '+d.services.length+' services',
      body:
      '<div class="lg-bar"><div class="row wrap gap8" id="lg-levels" role="group" aria-label="Log level"></div>'+
        '<div class="menu-wrap"><button class="btn" data-svcmenu aria-haspopup="true" id="lg-svcbtn"></button><div class="pop hide" id="lg-svcpop" style="top:34px;left:0;min-width:260px"></div></div>'+
        '<input class="inp grow" id="lg-q" type="search" placeholder="Search message, service, trace id" aria-label="Search log lines" autocomplete="off">'+
        '<button class="btn" data-clear>Clear filters</button></div>'+
      '<div class="lg-bar"><div class="grow row wrap gap8" id="lg-win"></div>'+
        '<span id="lg-livetag"></span>'+
        '<label class="switch" data-tip="Appends clearly labelled simulated lines. Nothing is read from a real log stream."><input type="checkbox" data-live aria-label="Live tail"><span>Live tail</span></label>'+
        '<button class="btn" data-pause disabled>'+I('pause',13)+'Pause</button>'+
        '<button class="btn" data-export>'+I('download',13)+'Export CSV</button><button class="btn" data-copylines>'+I('copy',13)+'Copy lines</button></div>'+
      '<div class="lg-chart"><div class="hint">Lines per '+(w.hours<=24?'30 minutes':'hour')+', stacked by level · click a bar or drag across bars to filter the table to that time window</div><div id="lg-vol" style="height:150px" role="img" aria-label="Stacked bar chart of log volume by level over time"></div></div>'+
      '<div class="lg-wrap" id="lg-wrap"><table class="lg-t"><thead><tr><th>Time (UTC)</th><th>Level</th><th class="svc">Service</th><th>Message</th><th class="tr">Trace</th></tr></thead><tbody id="lg-body"></tbody></table></div>'+
      '<div class="lg-more" id="lg-foot"></div>'});
  },

  mount(root,d,ctx){
    if(!d.records.length){UI.on(root,'click','[data-reload]',()=>ctx.reload());return}
    const st=ctx.state,f=ctx.f,w=d.win,rec=d.records,env=d.env;
    const $=id=>document.getElementById(id);
    if(st._timer){clearInterval(st._timer);st._timer=null}
    rec.forEach(r=>{r._h=(r.msg+' '+r.service+' '+r.trace+' '+r.level).toLowerCase()});
    /* filter state (survives navigation); the window never does because it depends on the range */
    if(ctx.param!==st._param){st._param=ctx.param;st.svc=ctx.param&&d.services.some(s=>s.id===ctx.param)?[ctx.param]:(ctx.param?[]:st.svc||[])}
    st.svc=(st.svc||[]).filter(s=>d.services.some(x=>x.id===s));st.lv=(st.lv&&st.lv.length?st.lv:LEVELS.slice());st.q=st.q||'';st.win=null;st.limit=PAGE;
    let sim=[],live=false,paused=false,k=0;
    const lvSet=()=>new Set(st.lv),svcSet=()=>new Set(st.svc),qq=()=>st.q.trim().toLowerCase();
    const pass=(r,skip)=>{skip=skip||{};
      if(!skip.level&&st.lv.indexOf(r.level)<0)return false;
      if(st.svc.length&&st.svc.indexOf(r.service)<0)return false;
      if(!skip.time&&st.win&&(r.ts<st.win.from||r.ts>=st.win.to))return false;
      const q=qq();if(q&&(r._h||(r._h=(r.msg+' '+r.service+' '+r.trace+' '+r.level).toLowerCase())).indexOf(q)<0)return false;
      return true};
    const stream=()=>sim.concat(rec);
    const matching=()=>stream().filter(r=>pass(r));
    $('lg-q').value=st.q;

    /* ---- volume chart ---- */
    const from=w.from,bms=w.hours<=24?30*60e3:H,nbk=Math.ceil(w.hours*H/bms);
    const labels=U.range(nbk,i=>{const t=from+i*bms,dd=new Date(t);return U.date(t)+' '+p2(dd.getUTCHours())+':'+p2(dd.getUTCMinutes())});
    const buckets=()=>{const b=LEVELS.map(()=>new Array(nbk).fill(0));rec.forEach(r=>{if(!pass(r,{time:true}))return;const i=Math.min(nbk-1,Math.floor((r.ts-from)/bms));if(i>=0)b[LEVELS.indexOf(r.level)][i]++});return b};
    const inWin=i=>!st.win||(from+(i+1)*bms>st.win.from&&from+i*bms<st.win.to);
    const seriesData=b=>b.map(arr=>arr.map((v,i)=>({value:v,itemStyle:{opacity:inWin(i)?1:.28}})));
    const b0=buckets(),sd0=seriesData(b0);
    const opt=Ch.stackedBar({dark:true,x:labels,series:LEVELS.map(l=>({name:l,data:b0[LEVELS.indexOf(l)],color:LV_COLOR[l]})),yFmt:v=>String(v),barMaxWidth:20,splitNumber:3});
    opt.series.forEach((s,i)=>{s.data=sd0[i]});
    opt.grid.top=30;opt.grid.bottom=2;opt.yAxis.minInterval=1;
    opt.toolbox={show:false};opt.brush={toolbox:[],xAxisIndex:0,brushType:'lineX',brushMode:'single',transformable:false,brushStyle:{color:'rgba(254,215,165,.16)',borderColor:'#FED7A5',borderWidth:1},throttleType:'debounce',throttleDelay:120,removeOnClick:true};
    opt.tooltip.axisPointer={type:'shadow',shadowStyle:{color:'rgba(255,255,255,.06)'}};
    const inst=Ch.mount('#lg-vol',opt);
    const setWin=(i0,i1)=>{const a=from+i0*bms,z=from+(i1+1)*bms;st.win=st.win&&st.win.from===a&&st.win.to===z?null:{from:a,to:z};st.limit=PAGE;paintAll()};
    if(inst){
      inst.dispatchAction({type:'takeGlobalCursor',key:'brush',brushOption:{brushType:'lineX',brushMode:'single'}});
      inst.on('brushEnd',p=>{const a=p.areas&&p.areas[0];inst.dispatchAction({type:'brush',areas:[]});if(!a||!a.coordRange)return;
        let x0=Math.min(a.coordRange[0],a.coordRange[1]),x1=Math.max(a.coordRange[0],a.coordRange[1]);
        const i0=U.clamp(Math.floor(x0+.5),0,nbk-1),i1=U.clamp(Math.floor(x1+.5),0,nbk-1);st.win={from:from+i0*bms,to:from+(i1+1)*bms};st.limit=PAGE;paintAll()});
      inst.on('click',p=>{if(p.componentType==='series'&&p.dataIndex!=null)setWin(p.dataIndex,p.dataIndex)});
    }

    /* ---- painters ---- */
    function paintLevels(){
      const cnt={};LEVELS.forEach(l=>cnt[l]=0);stream().forEach(r=>{if(pass(r,{level:true}))cnt[r.level]++});
      $('lg-levels').innerHTML=LEVELS.map(l=>'<button class="chip" aria-pressed="'+(st.lv.indexOf(l)>=0)+'" data-lv="'+l+'"><i class="sw" style="background:'+LV_COLOR[l]+'"></i>'+l+'<span class="n">'+U.n(cnt[l])+'</span></button>').join('');
      $('lg-svcbtn').innerHTML=I('filter',13)+'Services · '+(st.svc.length?st.svc.length+' of '+d.services.length:'all')+I('chevronDown',12);
      $('lg-svcpop').innerHTML='<div class="lg-pop-head"><span>Service</span><span><button data-svcall>All</button></span></div>'+d.services.map(s=>'<label class="lg-opt"><input type="checkbox" data-svc="'+U.esc(s.id)+'"'+(st.svc.indexOf(s.id)>=0?' checked':'')+'>'+U.esc(s.id)+'<span class="n">'+(s.error?'<span style="color:#F0C9BA">'+s.error+' err</span> · ':'')+s.count+'</span></label>').join('');
    }
    function paintWin(){
      const win=st.win;
      $('lg-win').innerHTML=win?'<span class="chip" aria-pressed="true" style="cursor:default">'+I('clock',12)+U.dt(win.from)+' → '+U.dt(win.to)+' UTC</span><button class="btn sm" data-clearwin>Clear time filter</button>'
        :'<span class="muted row gap8" style="font-size:12.5px;display:inline-flex">'+I('clock',13)+'Window: '+U.dt(w.from)+' → '+U.dt(w.to)+' UTC ('+w.hours+' h)</span>';
      $('lg-livetag').innerHTML=live?'<span class="lg-live"><span class="dot"></span>'+(paused?'Paused':'Live')+' · simulated lines</span>':'';
    }
    function paintChart(){
      if(!inst)return;const b=buckets(),sd=seriesData(b);
      inst.setOption({series:sd.map(data=>({data}))});
    }
    function paintList(){
      const list=matching(),q=qq(),shown=list.slice(0,st.limit);
      $('lg-body').innerHTML=shown.length?shown.map(r=>'<tr class="'+(r.sim?'sim':'')+'" data-id="'+r.id+'" tabindex="0" role="button" aria-label="Open log line from '+U.esc(r.service)+'"><td class="tm">'+hms(r.ts)+'</td><td><span class="lg-lv lv-'+r.level+'">'+r.level+'</span></td><td class="svc">'+hl(r.service,q)+'</td><td class="msg">'+hl(r.msg,q)+(r.sim?'<span class="lg-sim">SIMULATED</span>':'')+'</td><td class="tr">'+hl(r.trace,q)+'</td></tr>').join('')
        :'<tr><td colspan="5" class="lg-empty">'+UI.empty({icon:'search',title:'No lines match these filters',text:'Loosen the level or service filters, clear the search or reset the time window.',action:'<button class="btn mt8" data-clear>Clear filters</button>'})+'</td></tr>';
      $('lg-foot').innerHTML='<span>'+(list.length?'Showing '+U.n(shown.length)+' of '+U.n(list.length)+' matching lines'+(sim.length?' · '+sim.length+' simulated':''):'0 matching lines')+' · at most '+PAGE+' rows are drawn at a time</span>'+
        '<span class="row gap8">'+(sim.length?'<button class="btn sm" data-clearsim>Clear simulated lines</button>':'')+(list.length>shown.length?'<button class="btn sm" data-more>Show '+Math.min(PAGE,list.length-shown.length)+' more</button>':'')+'</span>';
    }
    function paintAll(){paintLevels();paintWin();paintChart();paintList()}
    paintAll();

    /* ---- events ---- */
    UI.on(root,'click','[data-lv]',(e,t)=>{const l=t.dataset.lv,i=st.lv.indexOf(l);if(i>=0)st.lv.splice(i,1);else st.lv.push(l);if(!st.lv.length)st.lv=LEVELS.slice();st.limit=PAGE;paintAll()});
    UI.on(root,'click','[data-svcmenu]',()=>$('lg-svcpop').classList.toggle('hide'));
    UI.on(root,'change','[data-svc]',(e,t)=>{const s=t.dataset.svc,i=st.svc.indexOf(s);if(t.checked&&i<0)st.svc.push(s);else if(!t.checked&&i>=0)st.svc.splice(i,1);st.limit=PAGE;const open=!$('lg-svcpop').classList.contains('hide');paintAll();if(open)$('lg-svcpop').classList.remove('hide')});
    UI.on(root,'click','[data-svcall]',()=>{st.svc=[];paintAll();$('lg-svcpop').classList.remove('hide')});
    let tq=null;
    UI.on(root,'input','#lg-q',(e,t)=>{clearTimeout(tq);tq=setTimeout(()=>{st.q=t.value;st.limit=PAGE;paintLevels();paintChart();paintList()},120)});
    UI.on(root,'click','[data-clear]',()=>{st.lv=LEVELS.slice();st.svc=[];st.q='';st.win=null;st.limit=PAGE;$('lg-q').value='';if(ctx.param){history.replaceState&&history.replaceState(null,'','#logs')}paintAll()});
    UI.on(root,'click','[data-clearwin]',()=>{st.win=null;st.limit=PAGE;paintAll()});
    UI.on(root,'click','[data-more]',()=>{st.limit+=PAGE;paintList()});
    UI.on(root,'click','[data-reload]',()=>ctx.reload());
    UI.on(root,'click','[data-export]',()=>{const list=matching();UI.exportCsv('meridian-logs-'+env+'-'+w.hours+'h'+(st.svc.length?'-'+st.svc.join('+'):''),list,[{label:'time_utc',value:r=>new Date(r.ts).toISOString()},{label:'level',value:r=>r.level},{label:'service',value:r=>r.service},{label:'message',value:r=>r.msg},{label:'trace_id',value:r=>r.trace},{label:'simulated',value:r=>r.sim?'yes':'no'}])});
    UI.on(root,'click','[data-copylines]',()=>{const list=matching().slice(0,PAGE);UI.copy(list.map(line).join('\n'),list.length+' log lines copied')});
    UI.on(root,'click','[data-clearsim]',()=>{sim=[];paintAll()});
    UI.on(root,'click','tr[data-id]',(e,t)=>openDrawer(t.dataset.id));
    UI.on(root,'keydown','tr[data-id]',(e,t)=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openDrawer(t.dataset.id)}});

    /* ---- live tail (simulated) ---- */
    function genLine(){
      const r=U.rng('tail-'+env+'-'+(++k)),pool=rec.filter(x=>pass(x,{time:true,level:true})&&(!st.svc.length||st.svc.indexOf(x.service)>=0)),src=(pool.length?pool:rec)[Math.floor(r()*(pool.length?pool.length:rec.length))];
      const msg=src.msg.replace(/(?<![A-Za-z0-9.])\d+(?:\.\d+)?/g,m=>{const v=parseFloat(m)*(.75+r()*.5);return m.indexOf('.')>=0?v.toFixed(2):String(Math.max(1,Math.round(v)))});
      return{id:'s'+k,sim:true,ts:w.to+k*TAIL_MS,level:src.level,service:src.service,msg,trace:'s'+U.hash(src.service+k).toString(16).slice(0,9)};
    }
    function stopTimer(){if(st._timer){clearInterval(st._timer);st._timer=null}}
    function tick(){if(!document.getElementById('lg-root')){stopTimer();return}if(paused)return;const nl=genLine();nl._h=(nl.msg+' '+nl.service+' '+nl.trace+' '+nl.level).toLowerCase();sim.unshift(nl);if(sim.length>300)sim.length=300;paintLevels();paintList()}
    UI.on(root,'change','[data-live]',(e,t)=>{live=t.checked;paused=false;const pb=root.querySelector('[data-pause]');pb.disabled=!live;pb.innerHTML=I('pause',13)+'Pause';if(live){stopTimer();st._timer=setInterval(tick,TAIL_MS);tick()}else stopTimer();paintWin()});
    UI.on(root,'click','[data-pause]',(e,t)=>{paused=!paused;t.innerHTML=(paused?I('play',13)+'Resume':I('pause',13)+'Pause');paintWin()});

    /* ---- record drawer ---- */
    function openDrawer(id){
      const all=stream(),idx=all.findIndex(r=>r.id===id);if(idx<0)return;const r=all[idx];
      const ep=d.services.find(s=>s.id===r.service),rel=d.alerts.filter(a=>a.slug===r.service&&r.ts>=a.ts-2*H&&r.ts<=a.end+H);
      const ctxLines=(only)=>{const src=only?all.filter(x=>x.service===r.service):all,i=src.findIndex(x=>x.id===id);return src.slice(Math.max(0,i-6),i+7).reverse()};
      const ctxHtml=only=>'<div class="lg-ctx">'+ctxLines(only).map(x=>'<div class="'+(x.id===id?'cur':'')+'"><span>'+hms(x.ts).slice(-8)+'</span><span class="lg-lv lv-'+x.level+'" style="min-width:0">'+x.level+'</span><span class="s">'+U.esc(x.service)+'</span><span class="m">'+U.esc(x.msg)+'</span></div>').join('')+'</div>';
      const json={time:new Date(r.ts).toISOString(),level:r.level,service:r.service,message:r.msg,trace_id:r.trace,environment:env,simulated:!!r.sim};
      const body=UI.kv([['Time (UTC)',new Date(r.ts).toISOString()],['Level',UI.badge(r.level==='ERROR'?'crit':r.level==='WARN'?'warn':r.level==='INFO'?'info':'neutral',r.level),true],['Service',r.service],['Environment',UI.envTag(env),true],['Trace id',r.trace]].concat(r.sim?[['Origin','Simulated by the live tail, not a real log line']]:[]))+
        '<div class="hr"></div><div class="section-title" style="margin:0 0 8px"><h2>Message</h2></div>'+UI.code(r.msg)+
        '<div class="row between" style="margin:18px 0 8px"><div class="section-title" style="margin:0"><h2>Neighbouring lines</h2></div>'+UI.seg([{v:'all',label:'All services'},{v:'svc',label:'This service'}],'all','ctxmode')+'</div><div id="lg-ctxbox">'+ctxHtml(false)+'</div>'+
        (rel.length?'<div class="section-title" style="margin:18px 0 8px"><h2>Related alerts</h2></div>'+rel.map(a=>'<a class="alert-li" href="#alerts-incidents--'+M.param(a.id)+'"><span class="st st-'+(a.sev==='critical'?'crit':a.sev==='warning'?'warn':'info')+'" style="margin-top:3px"><span class="dot"></span></span><div class="grow"><div class="t">'+U.esc(a.title)+'</div><div class="m">'+a.id+' · '+a.status+' · opened '+U.dt(a.ts)+'</div></div></a>').join(''):'')+
        '<div class="section-title" style="margin:18px 0 8px"><h2>Record</h2></div>'+UI.code(json,true);
      UI.drawer({title:r.service+' · '+r.level,sub:hms(r.ts)+' UTC · trace '+r.trace,wide:true,body,
        foot:'<button class="btn" data-dcopy="line">'+I('copy',13)+'Copy line</button><button class="btn" data-dcopy="json">'+I('copy',13)+'Copy JSON</button><button class="btn" data-dsvc>Only '+U.esc(r.service)+'</button><button class="btn" data-dtrace>Search trace</button>'+(ep&&ep.endpoint?'<a class="btn primary" href="#api-endpoints--'+M.param(ep.endpoint)+'">Open endpoint</a>':''),
        onMount:(b,dr)=>{
          dr.addEventListener('click',e=>{
            const seg=e.target.closest('[data-ctxmode]');if(seg){dr.querySelectorAll('[data-ctxmode]').forEach(x=>x.setAttribute('aria-pressed',x===seg));dr.querySelector('#lg-ctxbox').innerHTML=ctxHtml(seg.dataset.ctxmode==='svc');return}
            const cp=e.target.closest('[data-dcopy]');if(cp){UI.copy(cp.dataset.dcopy==='json'?JSON.stringify(json,null,2):line(r),'Copied');return}
            if(e.target.closest('[data-dsvc]')){st.svc=[r.service];st.limit=PAGE;UI.closeOverlay();paintAll();return}
            if(e.target.closest('[data-dtrace]')){st.q=r.trace;$('lg-q').value=r.trace;st.limit=PAGE;UI.closeOverlay();paintAll();return}
          });
        }});
    }
  }
});
})();
