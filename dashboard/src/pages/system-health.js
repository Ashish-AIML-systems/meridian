/* Page: System Health. A calm status-page view for the selected environment: overall score from five computed components,
   SLO compliance per endpoint, 90-day uptime strips, incident timeline (last 30 days), models needing attention and saturation. */
(function(){
const M=window.M,U=M.U,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,esc=U.esc;
/* every cell is wrapped in one block so the phone card layout (flex rows) keeps multi-line cells together */
const Table=(el,cfg)=>{cfg.columns=cfg.columns.map(c=>c.render?Object.assign({},c,{render:r=>'<div class="sh-tdc">'+c.render(r)+'</div>'}):c);return UI.table(el,cfg)};
const ENV_NAME={dev:'Development',staging:'Staging',prod:'Production'};
const STATUS_LABEL={healthy:'Operational',warning:'Degraded',critical:'Critical',none:'No data'};
const ST_KIND={healthy:'ok',warning:'warn',critical:'crit',none:'neutral'};
const EV_KIND={ok:'ok',warn:'warn',crit:'crit',info:'neutral'};
const RING_ON_SLATE={healthy:'#A3A692',warning:C.peach,critical:C.terra300,none:'#8A7A7E'};
const CELL={ok:'#A3A692',warn:C.peach,crit:C.terra300};
const stBadge=s=>UI.badge(ST_KIND[s]||'neutral',STATUS_LABEL[s]||s,s==='healthy'?'checkCircle':s==='warning'?'warn':s==='critical'?'critical':null);
const burnColor=b=>b>=100?C.terra:b>=75?C.peachDeep:C.olive;
const utilColor=v=>v>=90?C.terra:v>=75?C.peachDeep:C.slate;
const SEV_BAR={critical:C.terra,warning:C.peachDeep,info:C.slate};
const lost=d=>{
  const live=d.components.filter(c=>c.status!=='none'),ws=U.sum(live.map(c=>c.weight)),rows=live.map(c=>({name:c.name,pts:(100-c.score)*c.weight/ws,status:c.status})).filter(r=>r.pts>=.05).sort((a,b)=>b.pts-a.pts),tot=U.sum(rows.map(r=>r.pts));
  if(!rows.length)return '<div class="sh-lost"><div class="lbl">Where points are lost</div><div style="font-size:12.5px;color:rgba(234,240,244,.8)">Nothing: every component scores 100.</div></div>';
  const col={healthy:'#A3A692',warning:C.peach,critical:C.terra300};
  return '<div class="sh-lost"><div class="lbl">Where the missing '+tot.toFixed(1)+' points come from</div><div class="mbar">'+rows.map(r=>'<i style="width:'+(r.pts/tot*100)+'%;background:'+col[r.status]+'" data-tip="'+esc(r.name+': '+r.pts.toFixed(1)+' points')+'"></i>').join('')+'</div><ul>'+rows.slice(0,4).map(r=>'<li><span class="grow truncate">'+esc(r.name)+'</span><b class="num">−'+r.pts.toFixed(1)+'</b></li>').join('')+'</ul></div>';
};
const worstDays=d=>{
  const all=[];d.uptime.forEach(r=>r.cells.forEach(c=>{if(c.state==='warn'||c.state==='crit')all.push({r,c})}));
  all.sort((a,b)=>(b.c.state==='crit')-(a.c.state==='crit')||b.c.breach-a.c.breach||b.c.j-a.c.j);
  const tot=U.sum(d.uptime.map(r=>r.days)),good=U.sum(d.uptime.map(r=>r.good));
  return '<div class="sh-worst"><div class="row between"><span class="lbl">Worst days</span><span class="muted" style="font-size:12px">'+good+' of '+tot+' endpoint-days inside SLO ('+U.pc(tot?good/tot*100:NaN,1)+')</span></div>'+
    (all.length?all.slice(0,4).map(x=>'<div class="sh-worst-r"><i class="sh-d '+x.c.state+'" style="flex:none;width:10px;height:10px"></i><span class="grow truncate"><b>'+esc(x.r.slug)+'</b> · '+esc(x.c.dow+' '+x.c.label)+'</span><span class="muted">'+x.c.breach+' h outside SLO · p95 peak '+U.ms(x.c.peak)+' · errors '+U.pc(x.c.errRate,2)+'</span></div>').join(''):'<div class="sh-worst-r muted">No day breached an SLO in the last 90 days.</div>')+'</div>';
};
const mins=m=>m!==m?'—':m<90?Math.round(m)+' min':m<2880?(m/60).toFixed(1)+' h':(m/1440).toFixed(1)+' d';

M.page('system-health',{
  async load(ctx){return M.Api.healthOverview(ctx.f)},
  view(d,ctx){
    const f=ctx.f,envN=ENV_NAME[f.env],o=d.overall,comps=d.components;
    const head=UI.pageHeader({eyebrow:'Overview',title:'System health',desc:'Status of '+envN+' derived from request metrics, model health, pipelines and capacity. SLO figures cover '+d.win.label.toLowerCase()+'; uptime strips cover 90 days and incidents 30 days. Updated '+U.dtY(d.generatedAt)+'.',
      actions:'<button class="btn" data-export>'+I('download',14)+'Export summary</button><button class="btn" data-reload>'+I('refresh',14)+'Refresh</button>'});
    const hero=UI.panel({cls:'c4',tone:'slate',title:'Overall health',tip:'Weighted mean of the component scores: serving '+o.weights.serving+', models '+o.weights.models+', data '+o.weights.data+', training '+o.weights.training+', infrastructure '+o.weights.infra+'. Components without data are left out. Operational at 85 and above, degraded from 60, critical below.',sub:envN+' · '+d.win.label.toLowerCase(),
      body:'<div class="sh-hero">'+(o.score===o.score?UI.ring({value:o.score,max:100,size:132,stroke:12,color:RING_ON_SLATE[o.status],track:'rgba(255,255,255,.16)',label:Math.round(o.score),sub:'of 100'}):'<div class="sh-noring">n/a</div>')+
        '<div class="sh-hero-t"><div class="sh-state">'+esc(o.label)+'</div><p>'+esc(o.headline)+'.</p></div></div>'+
        '<ul class="sh-mini">'+comps.map(c=>'<li><span class="sh-dot '+(ST_KIND[c.status]||'neutral')+'"></span><span class="grow truncate">'+esc(c.name)+'</span><b class="num">'+(c.score===c.score?Math.round(c.score):'—')+'</b></li>').join('')+'</ul>'+lost(d)});
    const cards=comps.map((c,i)=>UI.panel({cls:(i<3?'c4':'c6')+' sh-card',title:c.name,actions:stBadge(c.status),
      body:(c.score===c.score?'<div class="row between" style="align-items:flex-end"><div class="sh-score"><b>'+Math.round(c.score)+'</b><span>/ 100</span></div><span class="muted" style="font-size:11.5px">weight '+c.weight+'%</span></div>'+UI.meter(c.score,c.status==='healthy'?C.olive:c.status==='warning'?C.peachDeep:C.terra):'')+
        '<div class="sh-headline">'+esc(c.headline)+'</div><ul class="sh-ev">'+c.evidence.map(e=>'<li><span class="st st-'+(EV_KIND[e.kind]||'neutral')+'"><span class="dot"></span></span><span>'+esc(e.text)+'</span></li>').join('')+'</ul>',
      foot:c.href?'<a class="link" href="'+c.href+'">'+esc(c.linkLabel)+'</a>':undefined}));
    /* attention */
    const att=d.attention.length?'<div class="sh-att">'+d.attention.slice(0,5).map((a,i)=>'<a class="sh-att-r" href="#model-registry--'+a.id+'"><span class="sh-rk">'+(i+1)+'</span><div class="grow"><div class="row gap8 wrap"><i class="sh-sw" style="background:'+a.color+'"></i><b>'+esc(a.name)+'</b>'+UI.healthBadge(a.status)+(a.serving?'<span class="mono muted" style="font-size:11.5px">'+esc(a.serving)+'</span>':'')+'</div><div class="why">'+a.reasons.slice(0,2).map(esc).join('<br>')+'</div></div></a>').join('')+'</div>'
      :(d.counts.healthy+d.counts.warning+d.counts.critical===0?'<div class="row gap8">'+I('inbox',20)+'<div><b>No deployed models</b><div class="muted" style="font-size:12.5px">Nothing is deployed in '+esc(envN)+' for this workspace, so there is no model health to rank.</div></div></div>':'<div class="row gap8">'+I('checkCircle',20)+'<div><b>No model needs attention</b><div class="muted" style="font-size:12.5px">Every deployed model is inside its quality, drift and alert thresholds in '+esc(envN)+'.</div></div></div>');
    const attPanel=UI.panel({cls:'c4',tone:d.attention.length?'peach':undefined,title:'Models needing attention',sub:d.attention.length?d.attention.length+' of '+(d.counts.healthy+d.counts.warning+d.counts.critical)+' deployed models, most urgent first':'Ranked by health status, quality drop and drift',body:att,foot:d.attention.length?'Health combines deployment status, quality versus the 14-day baseline, drift severity and open critical alerts.':undefined});
    /* SLO table container */
    const sloPanel=UI.panel({cls:'c8',flush:true,title:'SLO compliance by endpoint',sub:d.win.label+' · availability is 1 − error rate − timeout rate · budget used is (errors + timeouts) ÷ the error-rate SLO',body:'<div id="sh-slo" class="sh-tbl"></div>'});
    /* uptime */
    const up=d.uptime.length?d.uptime.map(r=>'<div class="sh-up"><div class="sh-up-l"><i class="sh-sw" style="background:'+r.color+'"></i><span class="truncate"><b>'+esc(r.slug)+'</b><span class="why">'+esc(r.modelName)+'</span></span></div>'+
      '<div class="sh-strip" role="img" aria-label="'+esc(r.slug+' daily status for the last 90 days: '+r.good+' of '+r.days+' days within SLO')+'">'+r.cells.map(c=>'<i class="sh-d '+c.state+'" data-tip="'+esc(cellTip(r,c))+'"></i>').join('')+'</div>'+
      '<div class="sh-up-r"><b class="num">'+(r.uptime===r.uptime?U.pc(r.uptime,2):'—')+'</b><span class="why">'+r.good+'/'+r.days+' days in SLO</span></div></div>').join(''):UI.empty({icon:'inbox',title:'No endpoints',text:'No endpoint exists in '+envN+' for this workspace.'});
    const uptimePanel=UI.panel({cls:'c8',tone:'ink',title:'Uptime, last 90 days',sub:'One cell per day. Hover a cell for that day’s request count, error rate and p95 against the SLO.',
      body:'<div class="sh-up-legend"><span><i style="background:'+CELL.ok+'"></i>Within SLO all day</span><span><i style="background:'+CELL.warn+'"></i>SLO breached 1 to 5 hours</span><span><i style="background:'+CELL.crit+'"></i>Breached 6+ hours or error rate over 2× SLO</span><span><i class="na"></i>No traffic</span></div>'+up+(d.uptime.length?'<div class="sh-axis"><span>90 days ago</span><span>Today</span></div>'+worstDays(d):'')});
    /* saturation */
    const S=d.sat,ring=(l,v,pk)=>'<div class="sh-sat">'+(v===v&&v!=null?UI.ring({value:v,max:100,size:86,stroke:9,color:utilColor(Math.max(v,pk||0)>=90?90:v),label:Math.round(v)+'%',sub:''}):'<div class="sh-noring sm"><span>no GPU</span></div>')+'<div class="sh-sat-l">'+l+'</div>'+(pk===pk&&pk!=null&&v===v?'<div class="why">peak hour '+Math.round(pk)+'%</div>':'')+'</div>';
    const satPanel=UI.panel({cls:'c4',title:'Resource saturation',sub:S.n?'Mean utilisation across '+S.n+' deployment'+(S.n>1?'s':'')+' · '+d.win.label.toLowerCase():'No deployments in '+envN,
      body:S.n?'<div class="sh-sats">'+ring('CPU',S.cpu.mean,S.cpu.peak)+ring('Memory',S.mem.mean,S.mem.peak)+ring('GPU',S.gpu.n?S.gpu.mean:NaN,S.gpu.peak)+'</div>'+
        '<div class="sh-hot"><div class="lbl">Least headroom</div>'+S.hot.map(h=>'<a class="sh-hot-r" href="#deployments--'+h.id+'"><i class="sh-sw" style="background:'+h.color+'"></i><span class="grow truncate">'+esc(h.slug)+'</span><span class="muted" style="font-size:12px">'+esc(h.peakKind==='gmem'?'GPU mem':h.peakKind==='mem'?'memory':h.peakKind.toUpperCase())+'</span><b class="num" style="color:'+(h.peak>=90?'var(--terra)':h.peak>=75?'#7A4E12':'inherit')+'">'+Math.round(h.peak)+'%</b></a>').join('')+'</div><div class="why" style="margin-top:8px">Peak hour is the 95th percentile of hourly utilisation. '+(S.gpu.n?'':'No GPU deployments here, so there is no GPU ring.')+'</div>':UI.empty({icon:'server',title:'No capacity data',text:'Nothing is deployed in '+envN+' for this workspace.'}),
      foot:S.n?'Replicas ready: '+S.ready+' of '+S.desired+' · <a class="link" href="#deployments">Deployments</a>':undefined});
    /* incidents */
    const inc=d.incidents,sev=inc.bySev;
    const incList=inc.list.slice(0,6).map(a=>'<a class="alert-li" href="#alerts-incidents--'+M.param(a.id)+'"><span class="st st-'+(a.sev==='critical'?'crit':a.sev==='warning'?'warn':'info')+'" style="margin-top:3px"><span class="dot"></span></span><div class="grow"><div class="t">'+esc(a.title)+'</div><div class="m">'+esc(a.source)+' · '+U.dt(a.ts)+' · '+(a.status==='resolved'?'resolved after '+mins((a.resolvedAt-a.ts)/6e4):esc(a.status))+'</div></div></a>').join('');
    const incTop='<div class="stat-row sh-incstats"><div class="s"><span>Incidents</span><b>'+inc.total+'</b></div><div class="s"><span>Critical</span><b style="color:'+(sev.critical?'var(--terra)':'inherit')+'">'+sev.critical+'</b></div><div class="s"><span>Warning</span><b>'+sev.warning+'</b></div><div class="s"><span>Open now</span><b style="color:'+(inc.open?'#7A4E12':'inherit')+'">'+inc.open+'</b></div><div class="s"><span>Mean time to acknowledge</span><b>'+mins(inc.mtta)+'</b></div><div class="s"><span>Mean time to resolve</span><b>'+mins(inc.mttr)+'</b></div></div>';
    const incPanel=inc.total?UI.panel({cls:'c12',title:'Incident timeline, last 30 days',sub:'From alerts in '+envN+' · bar runs from the alert to its resolution; open incidents run to now · click a bar to open it',
      body:incTop+'<div id="ch-inc" class="chart" style="height:'+Math.max(190,inc.rows.length*32+54)+'px;margin-top:8px"></div><div class="legend-row mt8"><span><i style="background:'+C.terra+'"></i>Critical</span><span><i style="background:'+C.peachDeep+'"></i>Warning</span><span><i style="background:'+C.slate+'"></i>Info</span></div>'+
        '<div class="hr"></div><div class="sh-inclist">'+incList+'</div>',foot:'<a class="link" href="#alerts-incidents">View all alerts and incident history</a>'}):
      UI.panel({cls:'c12',title:'Incident timeline, last 30 days',sub:'From alerts in '+envN,body:UI.empty({icon:'checkCircle',title:'No incidents in the last 30 days',text:'No alert was raised in '+envN+' for this workspace during the last 30 days.'})});
    return head+'<div class="grid">'+hero+'<div class="c8"><div class="grid tight">'+cards.join('')+'</div></div>'+sloPanel+attPanel+uptimePanel+satPanel+incPanel+'</div>';
  },
  mount(root,d,ctx){
    UI.on(root,'click','[data-reload]',()=>ctx.reload());
    UI.on(root,'click','[data-export]',()=>UI.exportJson('meridian-system-health-'+ctx.f.env+'-'+ctx.f.range,{environment:ctx.f.env,range:ctx.f.range,generatedAt:U.iso(d.generatedAt),overall:{score:d.overall.score,label:d.overall.label},
      components:d.components.map(c=>({name:c.name,score:c.score,status:c.status,weight:c.weight,evidence:c.evidence.map(e=>e.text)})),slo:d.slo.map(r=>({endpoint:r.id,availabilityPct:r.avail,p95Ms:r.p95,sloP95Ms:r.sloP95,errorRatePct:r.errRate,sloErrorRatePct:r.sloErr,budgetUsedPct:r.budgetUsed,status:r.status})),note:'Demo data'}));
    /* SLO table */
    Table(root.querySelector('#sh-slo'),{id:'sh-slo',pageSize:8,search:false,exportName:'meridian-slo-'+ctx.f.env+'-'+ctx.f.range,rows:d.slo,onRowClick:r=>M.nav('api-endpoints',M.param(r.id)),rowKey:r=>r.id,
      empty:{icon:'plug',title:'No endpoints',text:'No endpoint exists in '+ENV_NAME[ctx.f.env]+' for this workspace.'},columns:[
      {key:'slug',label:'Endpoint',sort:r=>r.slug,text:r=>r.slug,render:r=>'<span class="row gap8" style="display:flex;align-items:flex-start"><i class="sh-sw" style="background:'+r.color+';margin-top:4px"></i><span><a class="sh-link" href="#api-endpoints--'+M.param(r.id)+'"><b>'+esc(r.slug)+'</b></a><span class="sub mono" style="font-size:11px">'+esc(r.path)+'</span></span></span>'},
      {key:'avail',label:'Availability',align:'r',cls:'nw',sort:r=>r.avail,text:r=>r.avail===r.avail?r.avail.toFixed(3)+'%':'',render:r=>r.avail===r.avail?'<b class="num">'+r.avail.toFixed(2)+'%</b><span class="sub">'+U.compact(r.req)+' requests</span>':'<span class="faint">no traffic</span>'},
      {key:'p95',label:'p95 vs SLO',cls:'nw',sort:r=>r.p95Pct,text:r=>U.ms(r.p95),render:r=>r.p95===r.p95?'<b class="num" style="color:'+(r.p95>r.sloP95?'var(--terra-700)':'inherit')+'">'+U.ms(r.p95)+'</b> <span class="muted" style="font-size:11.5px">of '+U.ms(r.sloP95)+'</span><div class="sh-m">'+UI.meter(r.p95Pct,r.p95Pct>100?C.terra:r.p95Pct>80?C.peachDeep:C.olive)+'</div>'+(r.p95Now===r.p95Now&&r.p95Now>r.sloP95?'<span class="sub" style="color:var(--terra-700)">now '+U.ms(r.p95Now)+'</span>':''):'<span class="faint">—</span>'},
      {key:'err',label:'Error rate vs SLO',cls:'nw',sort:r=>r.errPct,text:r=>U.pc(r.errRate,3),render:r=>r.avail===r.avail?'<b class="num" style="color:'+(r.errRate>r.sloErr?'var(--terra-700)':'inherit')+'">'+U.pc(r.errRate,2)+'</b> <span class="muted" style="font-size:11.5px">of '+U.pc(r.sloErr,1)+'</span><div class="sh-m">'+UI.meter(r.errPct,r.errPct>100?C.terra:r.errPct>80?C.peachDeep:C.olive)+'</div><span class="sub">timeouts '+U.pc(r.toRate,2)+'</span>':'<span class="faint">—</span>'},
      {key:'burn',label:'Error-budget burn',cls:'nw',sort:r=>r.budgetUsed,text:r=>U.n(r.budgetUsed,0)+'%',render:r=>r.burn===r.burn?'<div class="row gap8"><b class="num">'+U.n(r.budgetUsed,0)+'%</b>'+(r.status==='crit'?UI.badge('crit','Over budget'):r.status==='warn'?UI.badge('warn',r.nowDegraded?'Degraded now':'Watch'):UI.badge('ok','Healthy'))+'</div><div class="sh-m">'+UI.meter(r.budgetUsed,burnColor(r.budgetUsed))+'</div><span class="sub">'+(r.burn).toFixed(2)+'× the allowed rate</span>':'<span class="faint">—</span>'}]});
    /* incidents gantt */
    const inc=d.incidents;
    if(inc.total){
      const rows=inc.rows,bars=inc.list.map(a=>({row:rows.indexOf(a.source),start:a.ts,end:Math.max(a.end,a.ts+20*6e4),color:SEV_BAR[a.sev]||C.slate,id:a.id,title:a.title,sev:a.sev,status:a.status,source:a.source,open:a.status!=='resolved'}));
      const opt=Ch.gantt({rows,bars,min:DB_NOW_MINUS_30(d),max:d.generatedAt,labelWidth:150,xFmt:v=>U.date(v),
        tipFmt:b=>'<b>'+esc(b.title)+'</b><br>'+esc(b.id)+' · '+esc(b.sev)+' · '+esc(b.status)+'<br>'+U.dt(b.start)+' → '+(b.open?'now':U.dt(b.end))});
      Ch.mount('#ch-inc',opt,{onClick:p=>{const b=bars[p.dataIndex];if(b)M.nav('alerts-incidents',M.param(b.id))}});
    }
  }
});
const DB_NOW_MINUS_30=d=>d.generatedAt-30*U.D;
function cellTip(r,c){
  if(c.state==='na')return c.dow+' '+c.label+': no traffic';
  return c.dow+' '+c.label+' · '+U.compact(c.req)+' requests · error rate '+U.pc(c.errRate,2)+' (SLO '+U.pc(r.sloErr,1)+') · p95 '+U.ms(c.p95)+' (SLO '+U.ms(r.sloP95)+'), peak hour '+U.ms(c.peak)+' · '+(c.breach?c.breach+' hour'+(c.breach>1?'s':'')+' outside SLO':'inside SLO all day');
}
})();
