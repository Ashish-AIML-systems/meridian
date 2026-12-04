/* Page: Dashboard (executive overview). This file is the reference for page structure:
   M.page(slug, { load(ctx) -> data via M.Api, view(data, ctx) -> HTML, mount(root, data, ctx) -> charts + events }). */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C;
const msParts=v=>{if(v!==v)return['—',''];if(v>=1000)return[(v/1000).toFixed(v>=10000?1:2),'s'];return[v>=100?String(Math.round(v)):v.toFixed(1),'ms']};
const KIND_COLOR={binary:C.slate,multiclass:C.peachDeep,regression:C.olive,llm:C.mauve,preference:C.terra300};
const KIND_NAME={binary:'Binary classifier',multiclass:'Multiclass',regression:'Regression',llm:'LLM',preference:'Preference model'};
const HEALTH_ORDER=['healthy','warning','critical','offline','none'];
const HEALTH_COLOR={healthy:C.olive,warning:C.peachDeep,critical:C.terra,offline:C.mauve300,none:'#C9C2B6'};
const HEALTH_NAME={healthy:'Healthy',warning:'Needs attention',critical:'Critical',offline:'Offline only',none:'Not deployed'};
const SEV_COLOR_DARK={none:'#A3A692',moderate:'#FED7A5',severe:'#C99480'};

M.page('dashboard',{
  async load(ctx){return M.Api.dashboard(ctx.f,{metric:'accuracy'})},

  view(d,ctx){
    const f=ctx.f,w=d.scope.win,st=ctx.state,k=d;
    const [lat,latU]=msParts(k.latency.avg);
    const budgetUse=k.cost.budget?k.cost.perDay/k.cost.budget:0;
    const errSlo=.5;
    const kindParts=Object.keys(k.models.byKind).map(kd=>({v:k.models.byKind[kd].length,color:KIND_COLOR[kd],label:KIND_NAME[kd],text:k.models.byKind[kd].length+' model'+(k.models.byKind[kd].length>1?'s':'')}));
    const healthCounts={};d.health.forEach(h=>healthCounts[h.status]=(healthCounts[h.status]||0)+1);
    const list=d.summary.filter(m=>!st.hf||HEALTH_NAME[m.health.status]===st.hf).sort((a,b)=>HEALTH_ORDER.indexOf(b.health.status)<HEALTH_ORDER.indexOf(a.health.status)?1:-1);
    const healthyN=healthCounts.healthy||0,tracked=d.health.filter(h=>h.status!=='offline'&&h.status!=='none').length;
    return UI.pageHeader({eyebrow:'Overview',title:'Operations dashboard',desc:k.models.registered+' models in '+DB.ENV_NAMES[f.env]+' · '+w.label.toLowerCase()+', ending '+U.dtY(DB.NOW)+'. Deltas compare with the previous period of equal length.',
        actions:'<button class="btn" data-export>'+I('download',14)+'Export KPIs</button><button class="btn" data-reload>'+I('refresh',14)+'Refresh</button>'})+
    '<div class="grid">'+
      UI.kpi({cls:'c5',tone:'slate',lg:true,label:'Total inference requests',tip:'Requests served by all endpoints in this environment during the selected range.',value:U.compact(k.requests.value),
        delta:UI.delta({cur:k.requests.value,prev:k.requests.prev,good:null,prevText:U.compact(k.requests.prev)}),meta:U.n(k.requests.rps,1)+' req/s average · '+U.compact(k.traffic.totals.peakRps,0)+' req/s combined endpoint peak',spark:k.requests.spark,sparkColor:C.peach,sparkW:300,sparkH:46})+
      UI.kpi({cls:'c3',tone:'peach',label:'Average model accuracy',tip:'Mean accuracy of the '+k.accuracy.models+' classification models in scope, computed from labelled predictions in the selected range.',value:U.pct(k.accuracy.value,1),
        delta:UI.delta({cur:k.accuracy.value,prev:k.accuracy.prev,mode:'pp',good:'up',prevText:U.pct(k.accuracy.prev,1)}),meta:k.accuracy.models+' classification models',spark:k.accuracy.spark,sparkColor:C.ink,sparkW:190,sparkH:34})+
      UI.kpi({cls:'c4',label:'Average inference latency',tip:'Mean latency across all endpoints, request-weighted. Modelled as 1.12 × p50. Percentiles are request-weighted averages of hourly values.',value:lat,unit:latU,
        delta:UI.delta({cur:k.latency.avg,prev:k.latency.prevAvg,good:'down',prevText:U.ms(k.latency.prevAvg)}),
        extra:'<div class="stat-row mt8"><div class="s"><span>p50</span><b>'+U.ms(k.latency.p50)+'</b></div><div class="s"><span>p95</span><b>'+U.ms(k.latency.p95)+'</b></div><div class="s"><span>p99</span><b>'+U.ms(k.latency.p99)+'</b></div></div>'})+
      UI.kpi({cls:'c2 half',label:'Registered models',tip:'Models in the registry for the selected workspace, in any stage.',value:k.models.registered,extra:'<div class="mt8">'+UI.mbar(kindParts)+'</div><div class="muted" style="font-size:11.5px;margin-top:6px">'+Object.keys(k.models.byKind).length+' model types</div>'})+
      UI.kpi({cls:'c2 half',label:'Models deployed',tip:'Models with a live deployment in '+DB.ENV_NAMES[f.env]+' compared with all registered models.',value:'<div style="margin-top:2px">'+UI.ring({value:k.deployed.now,max:k.models.registered,size:68,stroke:8,color:C.slate,label:k.deployed.now+'/'+k.models.registered,sub:''})+'</div>',meta:k.deployed.prev===k.deployed.now?'No change vs previous period':(k.deployed.now-k.deployed.prev>0?'+':'')+(k.deployed.now-k.deployed.prev)+' vs previous'})+
      UI.kpi({cls:'c3',label:'Production error rate',tip:'Failed requests (5xx) divided by all requests. Timeouts are counted separately.',value:U.pc(k.errors.value,2).replace('%',''),unit:'%',
        delta:UI.delta({cur:k.errors.value,prev:k.errors.prev,good:'down',prevText:U.pc(k.errors.prev,2)}),meta:U.pc(k.errors.timeouts,2)+' timeouts',
        extra:'<div class="mt8">'+UI.meter(k.errors.value/1*100,k.errors.value>errSlo?C.terra:C.olive)+'<div class="muted" style="font-size:11.5px;margin-top:5px">Scale 0 to 1% · typical SLO 0.5%</div></div>'})+
      UI.kpi({cls:'c2',tone:'ink',label:'Active drift alerts',tip:'Open or acknowledged data-drift alerts in this environment.',value:'<span style="color:'+(k.drift.active?'#E7B7A3':'inherit')+'">'+k.drift.active+'</span>',corner:'<span style="color:var(--terra-300)">'+I('drift',18)+'</span>',
        meta:k.drift.severeFeatures+' feature'+(k.drift.severeFeatures===1?'':'s')+' past PSI '+M.settings.psiCrit.toFixed(2)})+
      UI.kpi({cls:'c3',label:'Infrastructure and inference cost',tip:'Inference compute, LLM tokens, training and pipeline jobs, storage and egress for the selected range.',value:U.usd(k.cost.value),
        delta:UI.delta({cur:k.cost.value,prev:k.cost.prev,good:'down',prevText:U.usd(k.cost.prev)}),meta:U.usd(k.cost.perDay)+' per day',
        extra:'<div class="mt8">'+UI.meter(budgetUse*100,budgetUse>.9?C.terra:budgetUse>.75?C.peachDeep:C.olive)+'<div class="muted" style="font-size:11.5px;margin-top:5px">'+Math.round(budgetUse*100)+'% of the '+U.usd(k.cost.budget)+' daily budget</div></div>'})+

      UI.chartPanel({cls:'c8',id:'ch-perf',h:290,title:'Model performance over time',sub:st.metric==='primary'?'Primary evaluation metric per model, daily':'Accuracy of classification models, daily, from labelled predictions',
        tip:'Accuracy needs ground-truth labels. Fraud labels arrive after about 48 hours, so the latest days contain fewer labelled rows.',
        actions:UI.seg([{v:'accuracy',label:'Accuracy'},{v:'primary',label:'Primary metric'}],st.metric||'accuracy','metric'),aria:'Line chart of model performance over time'})+
      UI.panel({cls:'c4',bodyCls:'fill',title:'Model health breakdown',sub:tracked?healthyN+' of '+tracked+' deployed models healthy':'No deployed models',tip:'Health combines deployment status, quality versus its 14-day baseline, drift severity and open critical alerts.',
        body:'<div class="row gap12" style="align-items:flex-start"><div id="ch-health" style="width:150px;height:150px;flex:none"></div><div class="grow"><div class="legend-row" style="flex-direction:column;gap:5px">'+HEALTH_ORDER.filter(s=>healthCounts[s]).map(s=>'<span><i style="background:'+HEALTH_COLOR[s]+'"></i>'+HEALTH_NAME[s]+' <b style="color:var(--text)">'+healthCounts[s]+'</b></span>').join('')+'</div>'+(st.hf?'<button class="btn sm mt8" data-clearhf>Clear filter: '+U.esc(st.hf)+'</button>':'<div class="muted mt8" style="font-size:11.5px">Click a segment to filter the list</div>')+'</div></div>'+
          '<div class="hlist fill mt12" style="min-height:96px">'+(list.length?list.map(m=>'<div class="hrow" data-model="'+m.id+'" tabindex="0" role="link"><span style="width:8px;height:8px;border-radius:2px;background:'+m.color+';flex:none"></span><div class="grow"><div class="nm">'+U.esc(m.name)+'</div><div class="why truncate">'+U.esc(m.health.reasons[0])+'</div></div>'+UI.healthBadge(m.health.status)+'</div>').join(''):'<div class="muted">No models match.</div>')+'</div>'})+

      UI.chartPanel({cls:'c5',id:'ch-req',h:250,title:'Inference request volume',sub:'Requests per '+(w.bucket===1?'hour':w.bucket===24?'day':w.bucket+' hours')+', stacked by model · drag the bar below to zoom',aria:'Stacked area chart of request volume by model'})+
      UI.chartPanel({cls:'c3',id:'ch-lat',h:250,title:'Latency distribution',sub:'p50 '+U.ms(d.latDist.markers.p50)+' · p95 '+U.ms(d.latDist.markers.p95)+' · p99 '+U.ms(d.latDist.markers.p99)+' (dashed lines)',tip:'Built from each endpoint’s p50 and p95 as a log-normal mixture, weighted by request count.',aria:'Histogram of request latency'})+
      UI.panel({cls:'c4',title:'Deployment activity',sub:'Last 30 days · '+d.activity.total+' deployment event'+(d.activity.total===1?'':'s'),
        body:'<div id="ch-act" style="height:132px"></div><div class="hlist mt8">'+(d.activity.events.slice(0,3).map(e=>'<div class="hrow" data-dep="'+e.model+'" tabindex="0" role="link" style="cursor:pointer"><span class="badge b-'+(e.type==='rollback'?'crit':'info')+'">'+(e.type==='rollback'?'Rollback':'Deploy')+'</span><div class="grow"><div class="nm">'+U.esc(DB.model(e.model).name)+' '+U.esc(e.to||'')+'</div><div class="why">'+U.dt(e.ts)+' · '+U.esc(DB.ENV_NAMES[e.env])+'</div></div></div>').join('')||'<div class="muted">No deployments in this period.</div>')+'</div>'})+

      UI.chartPanel({cls:'c5',id:'ch-cost',h:240,title:'Infrastructure cost trends',sub:'Spend per '+(w.bucket===1?'hour':w.bucket===4?'4 hours':'day')+' by model, plus training and storage',aria:'Stacked area chart of cost'})+
      UI.panel({cls:'c4',tone:'ink',bodyCls:'fill',title:'Data drift summary',sub:'Highest PSI per feature today · thresholds '+M.settings.psiWarn.toFixed(2)+' / '+M.settings.psiCrit.toFixed(2),
        body:'<div id="ch-drift" class="fill" style="min-height:216px"></div><div class="legend-row" style="margin-top:6px"><span><i style="background:'+SEV_COLOR_DARK.none+'"></i>None</span><span><i style="background:'+SEV_COLOR_DARK.moderate+'"></i>Moderate</span><span><i style="background:'+SEV_COLOR_DARK.severe+'"></i>Severe</span></div>',
        actions:'<a class="btn sm" href="#data-drift">Open</a>'})+
      UI.panel({cls:'c3',title:'Recent incidents and alerts',sub:d.openAlertCount+' open or acknowledged',
        body:(d.openAlerts.length?d.openAlerts.map(a=>'<a class="alert-li" href="#alerts-incidents--'+M.param(a.id)+'"><span class="st st-'+(a.sev==='critical'?'crit':a.sev==='warning'?'warn':'info')+'" style="margin-top:3px"><span class="dot"></span></span><div class="grow"><div class="t">'+U.esc(a.title)+'</div><div class="m">'+U.esc(a.source)+' · '+U.rel(a.ts)+' · '+a.status+'</div></div></a>').join(''):UI.empty({icon:'checkCircle',title:'No open alerts',text:'Nothing needs attention in '+DB.ENV_NAMES[f.env]+'.'})),
        foot:'<a class="link" href="#alerts-incidents">View all alerts and incident history</a>'})+
    '</div>';
  },

  mount(root,d,ctx){
    const st=ctx.state,w=d.scope.win;
    /* performance */
    const P=(st.metric==='primary'?d.perfPrimary:d.perf);
    Ch.mount('#ch-perf',Ch.line({x:P.labels,series:P.series.map(s=>({name:s.name,data:s.data,color:s.color,symbols:false})),yFmt:v=>U.pct(v,1),scale:true,zoom:true,focus:'series'}),
      P.series.length?{onClick:p=>{const s=P.series.find(x=>x.name===p.seriesName);if(s)M.nav('model-performance',s.id)}}:{empty:{title:'No labelled predictions in this range'}});
    /* health donut */
    const hc={};d.health.forEach(h=>hc[h.status]=(hc[h.status]||0)+1);
    Ch.mount('#ch-health',Ch.donut({legend:false,items:HEALTH_ORDER.filter(s=>hc[s]).map(s=>({name:HEALTH_NAME[s],value:hc[s],color:HEALTH_COLOR[s]})),radius:['62%','86%'],center:{value:String(d.health.length),title:'models'}}),
      {onClick:p=>ctx.setState({hf:st.hf===p.name?null:p.name})});
    /* requests: stacked area by model */
    const eps=d.traffic.byEndpoint.slice().sort((a,b)=>b.req-a.req);
    Ch.mount('#ch-req',Ch.stackedArea({x:d.traffic.labels,series:eps.map(e=>({name:DB.model(e.model).name,data:Array.from(e.series.req),color:DB.model(e.model).color})),yFmt:U.compact,zoom:true}));
    /* latency distribution */
    const L=d.latDist;
    Ch.mount('#ch-lat',Ch.histogram({x:L.labels,series:[{name:'Requests',data:L.sum,color:C.slate}],yFmt:v=>v.toFixed(1)+'%',legend:false,xInterval:0,xFmt:(v,i)=>i%6===0?v:'',
      markLines:[{x:L.labels[L.markers.p50Idx],color:C.olive},{x:L.labels[L.markers.p95Idx],color:C.peachDeep},{x:L.labels[L.markers.p99Idx],color:C.terra}]}));
    /* deployment activity */
    Ch.mount('#ch-act',Ch.bar({x:d.activity.labels,stack:true,legend:true,series:[{name:'Deployments',data:d.activity.buckets.map(b=>b.deploy),color:C.slate},{name:'Rollbacks',data:d.activity.buckets.map(b=>b.rollback),color:C.terra}],yFmt:v=>String(v),splitNumber:2,barMaxWidth:22}));
    /* cost */
    const cs=d.costDetail.series;
    Ch.mount('#ch-cost',Ch.stackedArea({x:d.costDetail.labels,series:cs.map(s=>({name:s.name,data:s.data,color:s.color})),yFmt:v=>'$'+(v>=1000?(v/1000).toFixed(1)+'K':Math.round(v)),zoom:true,
      markLines:w.bucket===24?[{y:d.cost.budget,label:'Daily budget '+U.usd(d.cost.budget),color:C.mauve}]:undefined}));
    /* drift ranking (ink panel) */
    const td=d.topDrift;
    Ch.mount('#ch-drift',td.length?Ch.hbar({dark:true,items:td.map(r=>({name:r.feature,value:r.psi,color:SEV_COLOR_DARK[r.sev],model:r.modelName,sev:r.sev})),valueFmt:v=>v.toFixed(2),labelWidth:112,barWidth:11,
      tooltipFmt:i=>'<b>'+U.esc(i.name)+'</b><br>'+U.esc(i.model)+'<br>PSI '+i.value.toFixed(3)+' · '+i.sev}):null,
      td.length?{onClick:p=>{const r=td[p.dataIndex];if(r){M.hint={feature:r.feature};M.nav('data-drift',r.model)}}}:{empty:{title:'No drift data for this environment'}});
    /* events */
    UI.on(root,'click','[data-metric]',(e,t)=>ctx.setState({metric:t.dataset.metric}));
    UI.on(root,'click','[data-model]',(e,t)=>M.nav('model-registry',t.dataset.model));
    UI.on(root,'click','[data-dep]',(e,t)=>M.nav('deployments'));
    UI.on(root,'click','[data-clearhf]',()=>ctx.setState({hf:null}));
    UI.on(root,'click','[data-reload]',()=>ctx.reload());
    UI.on(root,'keydown','[data-model]',(e,t)=>{if(e.key==='Enter')M.nav('model-registry',t.dataset.model)});
    UI.on(root,'click','[data-export]',()=>{
      const rows=[['Total inference requests',d.requests.value,d.requests.prev],['Average model accuracy',d.accuracy.value,d.accuracy.prev],['Average latency (ms)',d.latency.avg,d.latency.prevAvg],['Error rate (%)',d.errors.value,d.errors.prev],['Cost (USD)',d.cost.value,d.cost.prev],['Registered models',d.models.registered,''],['Models deployed',d.deployed.now,d.deployed.prev],['Active drift alerts',d.drift.active,'']];
      UI.exportCsv('meridian-dashboard-kpis-'+ctx.f.env+'-'+ctx.f.range,rows,[{label:'Metric',value:r=>r[0]},{label:'Current',value:r=>r[1]},{label:'Previous period',value:r=>r[2]}]);
    });
  }
});
})();
