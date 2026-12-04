/* Page: Reports (Management). Catalogue on the left, the selected report on the right: scope (taken from the global filters), a compact preview
   (key points, one chart, tables) and exports (CSV, JSON, Markdown copy). Route param #reports--<report-id> selects a report.
   Scheduling is not functional: it needs a backend and the table below says so. Data: M.Api.reportsOverview (q_reports.js). */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C;
const nz=v=>v!==v||v==null;
const FMT={text:v=>v==null?'':String(v),int:v=>nz(v)?'—':U.n(v,0),compact:v=>nz(v)?'—':U.compact(v),usd:v=>nz(v)?'—':U.usd(v),ms:v=>nz(v)?'—':U.ms(v),f3:v=>nz(v)?'—':U.f(v,3),sgn3:v=>nz(v)?'—':U.signed(v,3),
  pct0:v=>nz(v)?'—':U.pc(v,0),pct1:v=>nz(v)?'—':U.pc(v,1),pct2:v=>nz(v)?'—':U.pc(v,2),sgnpct:v=>nz(v)?'—':U.signed(v,1)+'%',dt:v=>nz(v)?'—':U.dt(v)};
const DRIFT_BADGE={severe:['crit','Severe'],moderate:['warn','Moderate'],none:['ok','None']};
const SEV_COL={none:C.olive,moderate:C.peachDeep,severe:C.terra};
const RENDER={
  health:(r,c)=>UI.healthBadge(r[c.statusKey||'statusKey']),
  drift:r=>{const b=DRIFT_BADGE[r.severity]||['neutral',r.severity];return UI.badge(b[0],b[1])},
  verdict:(r,c)=>UI.badge(r[c.statusKey]==='ok'?'ok':'crit',r.verdict),
  sev:r=>UI.sev(r.sev),alertStatus:r=>UI.alertStatus(r.status),
  origin:r=>r.measured?UI.badge('ok','Measured'):UI.badge('neutral','Demo data')
};
const cell=(r,c)=>RENDER[c.render]?RENDER[c.render](r,c):(c.fmt&&c.fmt!=='text'?'<span class="mono">'+U.esc(FMT[c.fmt](r[c.key]))+'</span>':U.esc(FMT.text(r[c.key])));
const rawVal=(r,c)=>{const v=r[c.key];if(c.fmt==='dt')return nz(v)?'':new Date(v).toISOString();return v!==v?'':v};
const textVal=(r,c)=>(c.render==='origin'?(r.measured?'Measured':'Demo data'):c.render==='health'?r[c.key]:FMT[c.fmt||'text'](r[c.key]));

function markdown(rep){
  const s=rep.scope,out=['# '+rep.title,'','_'+s.envName+' · '+s.rangeLabel+' · '+s.wsName+' · generated from demo data, window ending '+U.dtY(DB.NOW)+'_','',...rep.headline.map(h=>'- '+h),''];
  rep.tables.forEach(t=>{
    out.push('## '+t.title,'','| '+t.columns.map(c=>c.label).join(' | ')+' |','| '+t.columns.map(c=>c.align==='r'?'---:':'---').join(' | ')+' |');
    t.rows.slice(0,15).forEach(r=>out.push('| '+t.columns.map(c=>String(textVal(r,c)).replace(/\|/g,'\\|')).join(' | ')+' |'));
    if(t.rows.length>15)out.push('','_'+(t.rows.length-15)+' more rows are in the CSV export._');out.push('');
  });
  return out.join('\n');
}
function jsonOf(rep){return{report:rep.id,title:rep.title,generated_at:new Date(DB.NOW).toISOString(),note:'Generated from the Meridian demo dataset.',scope:{environment:rep.scope.env,range:rep.scope.range,workspace:rep.scope.ws},key_points:rep.headline,
  tables:rep.tables.map(t=>({id:t.id,title:t.title,columns:t.columns.map(c=>({key:c.key,label:c.label})),rows:t.rows.map(r=>{const o={};t.columns.forEach(c=>o[c.key]=rawVal(r,c)===''?null:rawVal(r,c));return o})}))}}
const SCHEDULES=[['weekly-model-health','Mondays 08:00 UTC','ML platform team (example)','PDF and CSV'],['slo-compliance','Daily 07:00 UTC','On-call rotation (example)','CSV'],['cost-usage','First of each month, 09:00 UTC','Finance partners (example)','CSV'],['alert-digest','Fridays 16:00 UTC','Engineering leads (example)','Markdown']];

/* donut with a centred label drawn by a transparent inner pie (graphic text is left-aligned in this ECharts build) */
function donutX(o,cx,right){
  const d=Ch.donut(Object.assign({legend:true,radius:right?['42%','58%']:['52%','72%']},right?{legendPos:'right'}:{},o,{center:undefined}));
  const cy=right?'50%':'44%';
  if(right)d.legend.left='auto';d.legend.data=(o.items||[]).filter(i=>i.value>0).map(i=>i.name);d.series[0].center=[cx,cy];
  if(o.center)d.series.push({type:'pie',silent:true,center:[cx,cy],radius:['0%','30%'],tooltip:{show:false},data:[{value:1,name:'',itemStyle:{color:'transparent'},labelLine:{show:false},label:{show:true,position:'center',formatter:'{v|'+o.center.value+'}\n{t|'+o.center.title+'}',rich:{v:{fontSize:22,fontWeight:600,fontFamily:'Geist,Inter,sans-serif',color:C.ink,lineHeight:28},t:{fontSize:12,fontFamily:'Geist,Inter,sans-serif',color:C.axis,lineHeight:16}}}}]});
  return d;
}

M.page('reports',{
  paramLabel:p=>({'weekly-model-health':'Weekly model health','drift-summary':'Drift summary','cost-usage':'Cost and usage','slo-compliance':'SLO compliance','experiment-summary':'Experiment summary','alert-digest':'Alert digest'})[p]||p,
  async load(ctx){return M.Api.reportsOverview(ctx.f,ctx.param||'weekly-model-health')},

  view(d,ctx){
    const rep=d.report,s=rep.scope,tip='Scope comes from the filters in the top bar; change them there and the report is rebuilt.';
    const rail='<nav class="panel rp-rail" aria-label="Report catalogue"><div class="p-head"><div><h3>Report catalogue</h3><div class="sub">'+d.catalog.length+' reports · demo data</div></div></div><div class="p-body" style="padding:8px 0 0">'+
      d.catalog.map(c=>'<a class="rp-item" href="#reports--'+c.id+'" '+(c.id===rep.id?'aria-current="page"':'')+'><span class="ic">'+I(c.icon,16)+'</span><span><b>'+U.esc(c.title)+'</b><span class="d">'+U.esc(c.desc)+'</span><span class="s">'+U.esc(c.summary)+'</span></span></a>').join('')+'</div></nav>';
    const head=UI.panel({cls:'c12',title:rep.title,sub:rep.desc,tip,actions:'<button class="btn" data-csv>'+I('download',14)+'CSV</button><button class="btn" data-json>'+I('download',14)+'JSON</button><button class="btn primary" data-md>'+I('copy',14)+'Copy summary as Markdown</button>',
      body:'<div class="rp-scope"><span><span class="k">Environment</span>'+UI.envTag(s.env)+'</span><span><span class="k">Range</span>'+U.esc(s.rangeLabel)+'</span><span><span class="k">Workspace</span>'+U.esc(s.wsName)+'</span><span class="muted">Data window ends '+U.dtY(DB.NOW)+'</span></div>'+
        '<div class="rp-note">'+I('info',15)+'<div>Exports contain exactly the numbers shown below. They are generated in your browser from the demo dataset and are not sent anywhere.</div></div>'});
    const pts=UI.panel({cls:'c5',tone:'peach',title:'Key points',sub:'Computed from the data below',body:'<ul class="rp-pts">'+rep.headline.map(h=>'<li>'+U.esc(h)+'</li>').join('')+'</ul>'});
    const chart=UI.chartPanel({cls:'c7',id:'rp-chart',h:260,title:rep.chart.title,sub:rep.chart.sub,aria:rep.chart.title});
    const tables=rep.tables.map((t,i)=>UI.panel({cls:'c12',flush:true,title:t.title,sub:t.rows.length+' row'+(t.rows.length===1?'':'s'),body:'<div id="rp-t'+i+'"></div>'})).join('');
    const sched=UI.panel({cls:'c12',title:'Scheduled reports',sub:'Scheduling needs a backend, so nothing below is active',actions:'<button class="btn" disabled data-tip="Scheduling and delivery need a backend job runner and a mail or chat integration, which this demo does not have.">'+I('calendar',14)+'New schedule</button>',
      body:'<div class="rp-note" style="margin-bottom:12px">'+I('info',15)+'<div><b>Examples only.</b> These rows show how schedules would look. No report is generated on a timer, and no email or message is ever sent from this demo. Export on demand with the buttons above.</div></div><div class="tbl-wrap"><table class="dt stack"><thead><tr><th>Report</th><th>Cadence</th><th>Recipients</th><th>Format</th><th>State</th><th class="r">Enabled</th></tr></thead><tbody>'+
        SCHEDULES.map(r=>'<tr><td data-label="Report"><span class="name">'+U.esc(d.catalog.find(c=>c.id===r[0]).title)+'</span></td><td data-label="Cadence">'+U.esc(r[1])+'</td><td data-label="Recipients">'+U.esc(r[2])+'</td><td data-label="Format">'+U.esc(r[3])+'</td><td data-label="State">'+UI.badge('neutral','Needs a backend')+'</td><td data-label="Enabled" class="r"><label class="switch"><input type="checkbox" disabled aria-label="Schedule disabled in the demo"></label></td></tr>').join('')+'</tbody></table></div>'});
    return UI.pageHeader({eyebrow:'Management',title:'Reports',desc:'Pick a report, check the preview, then export it as CSV, JSON or a Markdown summary. Every report follows the environment, range and workspace selected in the top bar.'})+
      '<div class="rp-split">'+rail+'<div class="grid">'+head+pts+chart+tables+sched+'</div></div>';
  },

  mount(root,d,ctx){
    const rep=d.report,ch=rep.chart;
    rep.tables.forEach((t,i)=>{
      UI.table(document.getElementById('rp-t'+i),{id:'rp-'+rep.id+'-'+t.id,pageSize:t.rows.length>12?10:12,rows:t.rows.map((r,k)=>Object.assign({_k:k},r)),rowKey:r=>r._k,search:t.rows.length>8?{placeholder:'Filter rows'}:false,
        exportName:'meridian-'+rep.id+'-'+t.id+'-'+rep.scope.env+'-'+rep.scope.range,empty:{icon:'inbox',title:'No rows for this scope',text:'Nothing matches the environment, range and workspace selected in the top bar.'},
        columns:t.columns.map(c=>({key:c.key,label:c.label,align:c.align,width:c.width,cls:c.cls||(c.fmt&&c.fmt!=='text'?'nowrap':''),render:r=>cell(r,c),text:r=>textVal(r,c),sort:r=>{const v=r[c.key];return typeof v==='string'?v.toLowerCase():v}}))});
    });
    /* chart */
    let opt=null,empty=null;
    if(ch.type==='line'){
      const yf={frac:v=>(v*100).toFixed(1)+'%'}[ch.fmt]||(v=>String(v));
      opt=ch.series.length?Ch.line({x:ch.labels,series:ch.series.map(s=>Object.assign({symbols:false},s)),yFmt:yf,scale:true,zoom:false,focus:'series'}):null;if(opt)opt.legend.type='plain';if(!opt)empty={title:'No live metrics for this scope',text:'No deployed model with labelled predictions in this environment.'};
    }else if(ch.type==='hbar'){
      opt=ch.items.length?Ch.hbar({items:ch.items.map(i=>({name:i.name,value:i.value,color:SEV_COL[i.sev],model:i.model,sev:i.sev})),valueFmt:v=>v.toFixed(2),labelWidth:130,barWidth:12,tooltipFmt:i=>'<b>'+U.esc(i.name)+'</b><br>'+U.esc(i.model)+'<br>PSI '+i.value.toFixed(3)+' · '+i.sev}):null;if(!opt)empty={title:'No drift data for this environment'};
    }else if(ch.type==='donut'){
      opt=donutX({items:ch.items,valueFmt:v=>U.usd(v),legendValue:i=>U.usd(i.value),center:{value:'$'+U.compact(ch.items.reduce((a,i)=>a+i.value,0)),title:'total'}},'27%',true);
    }else if(ch.type==='groupedBar'){
      opt=ch.labels.length?Ch.groupedBar({x:ch.labels,xInterval:0,xRotate:22,series:ch.series,yFmt:v=>v.toFixed(0)+'%',yMin:ch.yMin,yMax:ch.yMax,barMaxWidth:24}):null;if(!opt)empty={title:'No endpoints in scope'};
    }else if(ch.type==='stackedBarH'){
      opt=ch.labels.length?Ch.bar({horizontal:true,stack:true,x:ch.labels,series:ch.series,yFmt:v=>String(v),barMaxWidth:16,splitNumber:3}):null;if(!opt)empty={title:'No runs in this range',text:'No training runs started in the selected range. Try a longer range.'};
      if(opt)opt.yAxis.axisLabel.width=170,opt.yAxis.axisLabel.overflow='truncate';
    }else if(ch.type==='stackedBar'){
      opt=Ch.stackedBar({x:ch.labels,series:ch.series,yFmt:v=>String(v),barMaxWidth:18,splitNumber:3});
      if(!ch.series.some(s=>s.data.some(v=>v>0))){opt=null;empty={title:'No alerts in this range'}}
    }
    Ch.mount('#rp-chart',opt,empty?{empty}:undefined);
    /* exports */
    const primary=rep.tables[0],base='meridian-'+rep.id+'-'+rep.scope.env+'-'+rep.scope.range;
    UI.on(root,'click','[data-csv]',()=>UI.exportCsv(base,primary.rows,primary.columns.map(c=>({label:c.label,value:r=>rawVal(r,c)}))));
    UI.on(root,'click','[data-json]',()=>UI.exportJson(base,jsonOf(rep)));
    UI.on(root,'click','[data-md]',()=>UI.copy(markdown(rep),'Markdown summary copied'));
  }
});
})();
