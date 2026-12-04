/* Page: API & endpoints (Infrastructure). Catalogue of serving endpoints for the environment, plus a detail view at #api-endpoints--<M.param(endpointId)>.
   Data: M.Api.inferenceEndpoints and M.Api.inferenceEndpointDetail (q_api-endpoints.js). There is deliberately no "send request" button. */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C;
const TABS=[{id:'overview',label:'Overview'},{id:'contract',label:'Contract'},{id:'traffic',label:'Traffic and errors'},{id:'limits',label:'Rate limits and auth'},{id:'errors',label:'Recent errors'},{id:'alerts',label:'Alerts'}];
const CODE_COLOR={400:C.mauve300,429:C.slate300,500:C.terra,503:C.terra300,504:C.peachDeep};
const CODE_NAME={200:'OK',400:'Invalid request',429:'Rate limited',500:'Internal error',503:'Unavailable',504:'Deadline exceeded'};
const rpsFmt=v=>v==null||v!==v?'—':U.n(v,v<10?2:1);
const msParts=v=>{if(v!==v||v==null)return['—',''];if(v>=1000)return[(v/1000).toFixed(v>=10000?1:2),'s'];return[v>=100?String(Math.round(v)):v.toFixed(1),'ms']};
const bucketName=w=>w.bucket===1?'hour':w.bucket===24?'day':w.bucket+' hours';
const logUnit=(v,up)=>{const e=Math[up?'ceil':'floor'](Math.log10(v));return Math.pow(10,e)};

/* donut with a centred label drawn by a transparent inner pie (graphic text is left-aligned in this ECharts build) */
function donutX(o,cx,right){
  const d=Ch.donut(Object.assign({legend:true,radius:right?['42%','58%']:['52%','72%']},right?{legendPos:'right'}:{},o,{center:undefined}));
  const cy=right?'50%':'44%';
  if(right)d.legend.left='auto';d.legend.data=(o.items||[]).filter(i=>i.value>0).map(i=>i.name);d.series[0].center=[cx,cy];
  if(o.center)d.series.push({type:'pie',silent:true,center:[cx,cy],radius:['0%','30%'],tooltip:{show:false},data:[{value:1,name:'',itemStyle:{color:'transparent'},labelLine:{show:false},label:{show:true,position:'center',formatter:'{v|'+o.center.value+'}\n{t|'+o.center.title+'}',rich:{v:{fontSize:22,fontWeight:600,fontFamily:'Geist,Inter,sans-serif',color:C.ink,lineHeight:28},t:{fontSize:12,fontFamily:'Geist,Inter,sans-serif',color:C.axis,lineHeight:16}}}}]});
  return d;
}

M.page('api-endpoints',{
  paramLabel:p=>p,
  async load(ctx){
    const st=ctx.state;if(ctx.param!==st._p){st._p=ctx.param;st.tab='overview';st.errCode=400}
    return ctx.param?M.Api.inferenceEndpointDetail(ctx.f,ctx.param):M.Api.inferenceEndpoints(ctx.f);
  },
  view(d,ctx){return ctx.param?detailView(d,ctx):listView(d,ctx)},
  mount(root,d,ctx){return ctx.param?detailMount(root,d,ctx):listMount(root,d,ctx)}
});

/* ============================================================ list */
function listView(d,ctx){
  const f=ctx.f,n=d.rows.length;
  const hd=UI.pageHeader({eyebrow:'Infrastructure',title:'API and endpoints',desc:'Serving endpoints in '+DB.ENV_NAMES[f.env]+'. Traffic, latency and error figures cover '+d.win.label.toLowerCase()+'. Status reflects the last 6 hours against each endpoint’s SLO.',
    actions:'<a class="btn" href="#inference-monitoring">'+I('server',14)+'Inference monitoring</a><button class="btn" data-reload>'+I('refresh',14)+'Refresh</button>'});
  if(!n)return hd+UI.empty({icon:'plug',title:'No endpoints in this scope',text:'There are no serving endpoints for '+DB.ENV_NAMES[f.env]+' in the selected workspace. Try another environment or workspace.'});
  const T=d.totals;
  return hd+'<div class="grid">'+
    UI.kpi({cls:'c3 half',tone:'slate',label:'Endpoints',tip:'Serving endpoints deployed in this environment (workspace filter applied).',value:n,meta:d.kinds.rest+' REST · '+d.kinds.llm+' LLM',corner:'<span style="color:var(--peach)">'+I('plug',18)+'</span>'})+
    UI.kpi({cls:'c3 half',label:'Healthy',tip:'Endpoints whose last 6 hours stay inside both SLOs (p95 latency and error rate).',value:d.byStatus.healthy,unit:'/ '+n,meta:d.byStatus.degraded?'<span style="color:var(--terra-700);font-weight:600">'+d.byStatus.degraded+' degraded</span>':'None degraded'})+
    UI.kpi({cls:'c3 half',label:'Requests per second',tip:'Average across all endpoints over the range.',value:rpsFmt(T.rps),unit:'req/s',meta:U.compact(T.req)+' requests · '+d.win.label.toLowerCase()})+
    (()=>{const w=d.rows.slice().sort((a,b)=>b.p95/b.slo.p95-a.p95/a.slo.p95)[0],u=w.p95/w.slo.p95;return UI.kpi({cls:'c3 half',label:'Closest to its p95 SLO',tip:'Highest ratio of range-average p95 latency to the endpoint’s SLO. Above 100% means the range average breaches the SLO; short incidents can average out over long ranges.',value:'<span style="color:'+(u>1?'var(--terra)':'inherit')+'">'+Math.round(u*100)+'</span>',unit:'% of SLO',meta:U.esc(w.slug)+' · p95 '+U.ms(w.p95)+' of '+U.ms(w.slo.p95)})})()+
    UI.panel({cls:'c12',flush:true,title:'Endpoint catalogue',sub:'Click a row for the contract, SLO status, traffic and alerts of an endpoint',body:'<div id="ae-table"></div>'})+
    UI.chartPanel({cls:'c5',id:'ae-lat',h:240,title:'p95 latency against SLO',sub:'Log scale · bars are the range p95, markers are the SLO',tip:'Endpoint SLOs differ by more than two orders of magnitude, so the axis is logarithmic.',aria:'Bar chart of p95 latency per endpoint against SLO'})+
    UI.chartPanel({cls:'c4',id:'ae-err',h:240,title:'Error rate against SLO',sub:'Percent of requests that returned 5xx',aria:'Bar chart of error rate per endpoint against SLO'})+
    UI.chartPanel({cls:'c3',id:'ae-auth',h:240,title:'Authentication',sub:'Endpoints by scheme',aria:'Donut chart of authentication schemes'})+
  '</div>';
}
function listMount(root,d,ctx){
  UI.on(root,'click','[data-reload]',()=>ctx.reload());
  if(!d.rows.length)return;
  const f=ctx.f,R=d.rows;
  UI.table(document.getElementById('ae-table'),{id:'ae-table-'+f.env,pageSize:10,exportName:'meridian-endpoints-'+f.env+'-'+f.range,rows:R,initialSort:{key:'rps',dir:'desc'},search:{placeholder:'Filter by path, model or owner'},
    onRowClick:r=>M.nav('api-endpoints',M.param(r.id)),
    columns:[
      {key:'path',label:'Endpoint',render:r=>'<span class="tag">'+r.method+'</span> <span class="ae-path">'+U.esc(r.path)+'</span><span class="sub">'+U.esc(r.slug)+'</span>'},
      {key:'modelName',label:'Model',render:r=>'<span class="row gap8" style="display:inline-flex">'+UI.modelDot(r.model)+'<span><span class="name">'+U.esc(r.modelName)+'</span><span class="sub mono">v'+U.esc(r.version)+'</span></span></span>'},
      {key:'kindName',label:'Kind',render:r=>UI.badge(r.kind==='llm'?'neutral':'info',r.kindName)},
      {key:'auth',label:'Auth',render:r=>U.esc(r.auth)},
      {key:'slo',label:'SLO',sort:r=>r.slo.p95,text:r=>'p95 '+r.slo.p95+' ms, errors '+r.slo.err+'%',render:r=>'<span class="mono">p95 '+U.ms(r.slo.p95)+'</span><span class="sub">errors '+r.slo.err+'%</span>',cls:'nowrap'},
      {key:'rps',label:'req/s',align:'r',render:r=>rpsFmt(r.rps),mono:true,cls:'nowrap'},
      {key:'p95',label:'p95',align:'r',render:r=>'<span style="color:'+(r.p95Breach?'var(--terra-700)':'inherit')+';font-weight:'+(r.p95Breach?650:400)+'">'+U.ms(r.p95)+'</span>',mono:true,cls:'nowrap'},
      {key:'errRate',label:'Error %',align:'r',render:r=>'<span style="color:'+(r.errBreach?'var(--terra-700)':'inherit')+';font-weight:'+(r.errBreach?650:400)+'">'+U.pc(r.errRate,2)+'</span>',mono:true,cls:'nowrap'},
      {key:'status',label:'Status',text:r=>r.status,render:r=>UI.health(r.status)+(r.statusReason?'<span class="sub">'+U.esc(r.statusReason)+'</span>':''),cls:''},
      {key:'owner',label:'Owner',text:r=>DB.person(r.owner).name,sort:r=>DB.person(r.owner).name,render:r=>UI.person(r.owner),cls:'nowrap'}
    ]});
  const slugs=R.map(r=>r.slug);
  const lo=logUnit(Math.min(...R.map(r=>Math.min(r.p95>0?r.p95:1e9,r.slo.p95)))),hi=logUnit(Math.max(...R.map(r=>Math.max(r.p95||0,r.slo.p95))),true);
  const lo2=Ch.groupedBar({x:slugs,xInterval:0,xRotate:24,series:[{name:'p95 (range)',data:R.map(r=>r.p95),color:C.slate}],yFmt:U.ms,barMaxWidth:26});
  lo2.yAxis.type='log';lo2.yAxis.logBase=10;lo2.yAxis.scale=false;lo2.yAxis.splitNumber=undefined;lo2.yAxis.min=lo;lo2.yAxis.max=hi;
  lo2.series.push({name:'p95 SLO',type:'scatter',symbol:'rect',symbolSize:[26,4],data:R.map(r=>r.slo.p95),itemStyle:{color:C.terra},z:6,tooltip:{valueFormatter:U.ms}});
  lo2.series[0].itemStyle.color=C.slate;lo2.series[0].data=lo2.series[0].data.map((v,i)=>({value:v,itemStyle:{color:R[i].p95Breach?C.terra:C.slate}}));
  Ch.mount('#ae-lat',lo2);
  Ch.mount('#ae-err',Ch.groupedBar({x:slugs,xInterval:0,xRotate:24,series:[{name:'Error rate',data:R.map(r=>r.errRate),color:C.terra300},{name:'Error SLO',data:R.map(r=>r.slo.err),color:C.mauve300}],yFmt:v=>v.toFixed(2)+'%',barMaxWidth:18}));
  const auth=Object.keys(d.auth),colors=[C.slate,C.terra,C.olive,C.mauve],short=a=>a.indexOf('OAuth2')===0?'OAuth2':a;
  Ch.mount('#ae-auth',donutX({items:auth.map((a,i)=>({name:short(a),value:d.auth[a],color:colors[i%4]})),center:{value:String(R.length),title:'endpoints'}},'50%',false));
}

/* ============================================================ detail */
function detailView(d,ctx){
  const f=ctx.f,st=ctx.state;
  const back='<a class="btn ghost" href="#api-endpoints">'+I('chevronLeft',14)+'All endpoints</a>';
  if(d.notFound)return UI.pageHeader({eyebrow:'Infrastructure',title:'Endpoint not found',desc:'No endpoint matches “'+d.param+'”.',actions:back})+UI.empty({icon:'plug',title:'Unknown endpoint',text:'The link may be out of date. Open the catalogue to pick an endpoint.',action:'<a class="btn mt8" href="#api-endpoints">Open the catalogue</a>'});
  if(d.missingInEnv)return UI.pageHeader({eyebrow:'Infrastructure',title:d.slug,desc:'Not deployed in '+DB.ENV_NAMES[d.env]+'.',actions:back})+
    UI.empty({icon:'plug',title:d.slug+' does not exist in '+DB.ENV_NAMES[d.env],text:'It is deployed in '+d.siblings.map(s=>DB.ENV_NAMES[s.env]).join(' and ')+'. Switch the environment in the top bar to view it, or return to the catalogue.',action:'<a class="btn mt8" href="#api-endpoints">Back to the catalogue</a>'});
  const e=d.ep,T=d.totals,P=d.prev,tab=st.tab||'overview';
  const errCount=d.logs.length;
  const mk=(c,p,good,fmt)=>UI.delta({cur:c,prev:p,good:good||null,prevText:fmt?fmt(p):String(p)});
  const hd=UI.pageHeader({eyebrow:'Infrastructure · '+e.kindName+' endpoint',title:e.slug,desc:e.method+' '+e.path+' · '+e.modelName+' v'+e.version+' · '+DB.ENV_NAMES[e.env]+' · '+d.win.label.toLowerCase()+'.',
    actions:back+'<a class="btn" href="#inference-monitoring--'+U.esc(e.slug)+'">'+I('server',14)+'Monitoring</a><a class="btn" href="#logs--'+U.esc(e.slug)+'">'+I('logs',14)+'Logs</a><button class="btn" data-copyurl>'+I('copy',14)+'Copy URL</button><button class="btn primary" data-copycurl>'+I('copy',14)+'Copy curl</button>'});
  const strip='<div class="ae-strip"><span>'+UI.health(e.status)+'</span>'+(e.statusReason?'<span class="muted">'+U.esc(e.statusReason)+'</span>':'')+
    '<span><span class="k">Environment</span>'+UI.envTag(e.env)+'</span><span><span class="k">Model</span>'+UI.modelName(e.model)+' <span class="tag">v'+U.esc(e.version)+'</span></span><span><span class="k">Auth</span>'+U.esc(e.auth)+'</span>'+
    '<span><span class="k">SLO</span>p95 '+U.ms(e.slo.p95)+' · errors '+e.slo.err+'%</span><span><span class="k">Owner</span>'+UI.person(e.owner)+'</span>'+
    (d.siblings.length?'<span class="ae-sibs"><span class="k">Also in</span>'+d.siblings.map(s=>'<a class="chip" href="#api-endpoints--'+M.param(s.id)+'">'+U.esc(DB.ENV_NAMES[s.env])+'</a>').join('')+'</span>':'')+'</div>';
  const note=d.moved?'<div class="ae-note" style="margin-bottom:12px">'+I('info',15)+'<div>Showing the '+U.esc(DB.ENV_NAMES[e.env])+' deployment of this endpoint to match the environment selected in the top bar.</div></div>':'';
  const tabs=UI.tabs(TABS.map(t=>t.id==='errors'?Object.assign({count:errCount},t):t.id==='alerts'?Object.assign({count:d.alerts.length},t):t),tab,'aetab');
  let body='';
  if(tab==='overview')body=overviewTab(d,e,T,P,mk);
  else if(tab==='contract')body=contractTab(d,e,st);
  else if(tab==='traffic')body=trafficTab(d,e);
  else if(tab==='limits')body=limitsTab(d,e);
  else if(tab==='errors')body=errorsTab(d,e);
  else body=alertsTab(d,e);
  return hd+strip+note+tabs+body;
}

function overviewTab(d,e,T,P,mk){
  const C_=d.compliance,[p95V,p95U]=msParts(T.p95),okRate=T.req?(1-(T.err+T.to)/T.req)*100:NaN,bu=C_.budgetUsed*100;
  const ring=(v,col)=>UI.ring({value:isNaN(v)?0:v,max:100,size:70,stroke:7,color:col,track:'rgba(255,255,255,.14)',label:isNaN(v)?'—':(v>0&&v<1?'<1':Math.round(v))+'%'});
  return '<div class="grid">'+
    UI.kpi({cls:'c2 half',tone:'slate',label:'Requests',value:U.compact(T.req),delta:mk(T.req,P.req,null,U.compact),meta:d.win.label.toLowerCase()})+
    UI.kpi({cls:'c2 half',label:'Requests per second',tip:'Average over the range. Peak is the highest hourly average.',value:rpsFmt(T.rps),unit:'req/s',delta:mk(T.rps,P.rps,null,rpsFmt),meta:'peak '+rpsFmt(d.row.peakRps)})+
    UI.kpi({cls:'c2 half',label:'p95 latency',tip:'Range average of hourly p95 values, weighted by requests. SLO '+U.ms(e.slo.p95)+'.',value:'<span style="color:'+(T.p95>e.slo.p95?'var(--terra)':'inherit')+'">'+p95V+'</span>',unit:p95U,delta:mk(T.p95,P.p95,'down',U.ms),meta:'SLO '+U.ms(e.slo.p95)})+
    UI.kpi({cls:'c2 half',label:'Error rate',tip:'5xx responses over all requests. SLO '+e.slo.err+'%.',value:'<span style="color:'+(T.errRate>e.slo.err?'var(--terra)':'inherit')+'">'+U.pc(T.errRate,2).replace('%','')+'</span>',unit:'%',delta:mk(T.errRate,P.errRate,'down',v=>U.pc(v,2)),meta:'SLO '+e.slo.err+'%'})+
    UI.kpi({cls:'c2 half',label:'Success rate',tip:'Requests that were neither 5xx nor timeouts.',value:U.pc(okRate,2).replace('%',''),unit:'%',delta:mk(okRate,(1-(P.err+P.to)/(P.req||1))*100,'up',v=>U.pc(v,2)),meta:U.compact(T.err+T.to)+' failed'})+
    UI.kpi({cls:'c2 half',label:'Error budget used',tip:'5xx count divided by the number of errors the SLO allows for this traffic ('+U.compact(C_.allowed)+' in this range). Above 100% means the SLO is breached for the range.',value:'<span style="color:'+(bu>100?'var(--terra)':'inherit')+'">'+Math.round(bu)+'</span>',unit:'%',extra:'<div class="mt8">'+UI.meter(bu,bu>100?C.terra:bu>75?C.peachDeep:C.olive)+'</div>'})+
    UI.chartPanel({cls:'c8',id:'ae-lat',h:270,title:'Latency percentiles',sub:'p50, p95 and p99 per '+bucketName(d.win)+' · dashed line is the p95 SLO ('+U.ms(e.slo.p95)+')',aria:'Line chart of latency percentiles with SLO'})+
    UI.panel({cls:'c4',tone:'ink',title:'SLO status',sub:'Share of hours inside each objective · '+d.win.label.toLowerCase(),body:
      '<div class="ae-slo">'+ring(C_.latency,C_.latency>=99?C.olive300:C_.latency>=95?C.peach:C.terra300)+'<div class="t"><b>Latency SLO</b><span>p95 at or below '+U.ms(e.slo.p95)+' in '+(isNaN(C_.latency)?'—':C_.latency.toFixed(1)+'%')+' of '+C_.hours+' hours</span></div></div>'+
      '<div class="ae-slo">'+ring(C_.errors,C_.errors>=99?C.olive300:C_.errors>=95?C.peach:C.terra300)+'<div class="t"><b>Error SLO</b><span>Error rate at or below '+e.slo.err+'% in '+(isNaN(C_.errors)?'—':C_.errors.toFixed(1)+'%')+' of hours</span></div></div>'+
      '<div class="ae-slo">'+ring(Math.min(100,bu),bu>100?C.terra300:bu>75?C.peach:C.olive300)+'<div class="t"><b>Error budget</b><span>'+U.compact(C_.consumed)+' of '+U.compact(C_.allowed)+' allowed errors consumed</span></div></div>'})+
    UI.chartPanel({cls:'c5',id:'ae-hist',h:250,title:'Latency distribution',sub:'p50 '+U.ms(d.latDist.markers.p50)+' · p95 '+U.ms(d.latDist.markers.p95)+' · p99 '+U.ms(d.latDist.markers.p99),tip:'Log-normal model built from the endpoint’s p50 and p95. Share of requests per latency bin.',aria:'Histogram of request latency'})+
    UI.panel({cls:'c4',title:'Deployment',sub:d.dep?'Serving '+U.esc(e.modelName)+' '+U.esc(d.dep.version):'No deployment record',body:d.dep?UI.kv([['Status',UI.health(d.dep.status),true],['Strategy',d.dep.strategy],['Traffic',d.dep.traffic+'%'],['Replicas',d.dep.replicas.ready+' ready of '+d.dep.replicas.desired+' (max '+d.dep.replicas.max+')'],['Instance',d.dep.instance],['Since',U.dt(d.dep.since)],['CPU / memory',d.dep.cpu.toFixed(0)+'% / '+d.dep.mem.toFixed(0)+'%'],d.dep.gpu===d.dep.gpu?['GPU',d.dep.gpu.toFixed(0)+'%']:null].filter(Boolean)):UI.empty({title:'No deployment',text:'This endpoint has no deployment record.'}),foot:'<a class="link" href="#deployments">Open deployments</a>'})+
    UI.panel({cls:'c3',title:'Open alerts',sub:d.alerts.filter(a=>a.status!=='resolved').length+' open or acknowledged',body:
      (d.alerts.filter(a=>a.status!=='resolved').slice(0,4).map(a=>'<a class="alert-li" href="#alerts-incidents--'+M.param(a.id)+'"><span class="st st-'+(a.sev==='critical'?'crit':a.sev==='warning'?'warn':'info')+'" style="margin-top:3px"><span class="dot"></span></span><div class="grow"><div class="t">'+U.esc(a.title)+'</div><div class="m">'+a.id+' · '+U.rel(a.ts)+' · '+a.status+'</div></div></a>').join('')||UI.empty({icon:'checkCircle',title:'No open alerts',text:'Nothing needs attention on this endpoint.'})),
      foot:'<a class="link" href="#api-endpoints--'+M.param(e.id)+'" data-gotab="alerts">All '+d.alerts.length+' alerts</a>'})+
  '</div>';
}

function contractTab(d,e,st){
  const c=d.contract,code=st.errCode||400,err=c.errors.find(x=>x.code===code)||c.errors[0];
  return '<div class="grid">'+
    UI.panel({cls:'c7 ae-ink',tone:'ink',title:'Request and response',sub:'Example payloads for the '+e.modelName+' model ('+e.modelKind+'). Values are illustrative; field names come from the model’s feature schema.',
      actions:'<button class="btn sm" data-copy="request">'+I('copy',12)+'Request</button><button class="btn sm" data-copy="response">'+I('copy',12)+'Response</button><button class="btn sm" data-copycurl>'+I('copy',12)+'curl</button>',
      body:'<div class="ae-url">'+e.method+' '+U.esc(c.url)+'</div>'+UI.code(c.request,true)+'<div class="ae-lab" style="margin-top:14px">Response · 200 OK</div>'+UI.code(c.response,true)+(c.derivedNote?'<p class="muted" style="font-size:12px;margin-top:10px">'+U.esc(c.derivedNote)+'</p>':'')})+
    '<div class="c5 col" style="gap:16px">'+
      UI.panel({title:'Request schema',sub:c.schema.length+' fields',flush:true,body:'<div id="ae-schema"></div>'})+
      UI.panel({cls:'ae-ink',tone:'ink',title:'Error responses',sub:'Returned by the gateway and the model server',actions:UI.seg(c.errors.map(x=>({v:x.code,label:String(x.code)})),code,'errcode'),
        body:'<p style="font-size:13px;margin-bottom:8px"><b>'+err.code+' '+U.esc(err.name)+'</b><span class="muted"> · '+U.esc(err.when)+'</span></p>'+UI.code(err.body,true)})+
    '</div>'+
    UI.panel({cls:'c12 ae-ink',tone:'ink',title:'curl',sub:'Copy-paste example. Substitute your own credentials; nothing is sent from this page.',actions:'<button class="btn sm" data-copycurl>'+I('copy',12)+'Copy curl</button>',body:UI.code(c.curl)})+
  '</div>';
}

function trafficTab(d,e){
  const total=Object.keys(d.codes).reduce((a,k)=>a+d.codes[k],0)||1;
  return '<div class="grid">'+
    UI.chartPanel({cls:'c6',id:'ae-vol',h:250,title:'Request volume',sub:'Requests per '+bucketName(d.win)+' · drag the bar below to zoom',aria:'Area chart of request volume'})+
    UI.chartPanel({cls:'c6',id:'ae-errs',h:250,title:'Error and timeout rate',sub:'Percent of requests per '+bucketName(d.win)+' · dashed line is the error SLO ('+e.slo.err+'%)',aria:'Line chart of error rate with SLO'})+
    UI.panel({cls:'c5',title:'Responses by status code',sub:'Modelled split · '+d.win.label.toLowerCase(),tip:'The gateway metrics in the demo data count 5xx responses and timeouts. 500 and 503 split the 5xx count 55 : 45, timeouts are reported as 504, and 400 and 429 are estimated at 0.9 and 0.3 times the 5xx count. The real split needs per-status counters from the gateway.',
      body:'<div class="ae-codes">'+[200,400,429,500,503,504].map(k=>'<div class="ae-code-row"><span class="c">'+k+'</span><div><div class="n">'+CODE_NAME[k]+'</div>'+UI.meter(d.codes[k]/total*100,k===200?C.olive300:CODE_COLOR[k])+'</div><span class="v">'+U.compact(d.codes[k])+'<span class="muted" style="display:block;font-size:11px">'+(d.codes[k]/total*100).toFixed(d.codes[k]/total>.01?1:3)+'%</span></span></div>').join('')+'</div>',
      foot:'<span class="tag" style="margin-right:6px">Modelled</span>Status-code split is derived from error and timeout counts, not measured.'})+
    UI.chartPanel({cls:'c7',id:'ae-codes',h:290,title:'Non-200 responses over time',sub:'Modelled status codes per '+bucketName(d.win)+' · stacked',tip:'See the table for how the split is modelled.',aria:'Stacked bar chart of non-200 status codes over time'})+
  '</div>';
}

function limitsTab(d,e){
  const L=d.limits,u=L.util*100;
  const authKv=e.auth==='mTLS'?[['Scheme','Mutual TLS'],['Credential','Client certificate and key'],['Issuer','Meridian internal CA'],['Validity','90 days, rotated by the platform team'],['Identity','SPIFFE ID of the calling service']]
    :e.auth==='API key'?[['Scheme','API key'],['Header','X-API-Key'],['Rotation','Every 90 days'],['Scope',e.slug+':invoke'],['Storage','Server-side secret, never in client code']]
    :[['Scheme','OAuth 2.0 client credentials'],['Token endpoint','https://auth.meridian.example/oauth/token'],['Scope','inference:invoke:'+e.slug],['Token lifetime','1 hour'],['Header','Authorization: Bearer <token>']];
  return '<div class="grid">'+
    UI.panel({cls:'c4',title:'Rate limit',sub:'Applied per client at the gateway',body:UI.kv([['Sustained limit',L.rate+' req/s'],['Burst allowance',L.burst+' req/s for 1 second'],['Observed peak',rpsFmt(L.peak)+' req/s (hourly)'],['Observed average',rpsFmt(L.avg)+' req/s'],['Headroom',(100-u>0?Math.round(100-u)+'% below the limit':'Over the limit')]])+
      '<div class="mt12">'+UI.meter(u,u>100?C.terra:u>70?C.peachDeep:C.olive)+'<div class="muted" style="font-size:11.5px;margin-top:5px">Peak is '+Math.round(u)+'% of the sustained limit</div></div>'+
      '<p class="muted" style="font-size:12px;margin-top:12px">On a 429 response wait for the <span class="mono">retry_after_ms</span> value, then retry with jitter.</p>'})+
    UI.chartPanel({cls:'c8',id:'ae-rate',h:250,title:'Peak request rate against the limit',sub:'Highest hourly request rate per '+bucketName(d.win)+' · dashed line is the sustained limit',aria:'Line chart of peak request rate against the rate limit'})+
    UI.panel({cls:'c6',title:'Authentication',sub:e.auth,body:UI.kv(authKv)+'<p class="muted" style="font-size:12px;margin-top:12px">Illustrative configuration. Credentials, scopes and certificates are managed by the API gateway; changing them requires a backend and the <span class="mono">ml-admin</span> role.</p>'})+
    UI.panel({cls:'c6',title:'Access and quotas',sub:'Read-only',body:UI.kv([['Endpoint owner',UI.person(e.owner),true],['Owning team',e.ownerTeam],['Network','Private; reachable from the cluster and the VPN'],['Concurrency',e.replicas+' replicas on '+e.inst],['Retries','Clients may retry idempotent requests up to 3 times']])+
      '<div class="ae-note" style="margin-top:12px">'+I('lock',15)+'<div>Rate limits and authentication cannot be edited from this demo. In a real deployment these controls would call the gateway API.</div></div>'})+
  '</div>';
}

function errorsTab(d,e){
  return '<div class="grid">'+UI.panel({cls:'c12',flush:true,title:'Recent errors and warnings',sub:'Log lines from '+e.slug+' in the last 72 hours (the retention window of the demo log store)',
    actions:'<a class="btn sm" href="#logs--'+U.esc(e.slug)+'">Open in log explorer</a>',body:'<div id="ae-errs-table"></div>'})+'</div>';
}
function alertsTab(d,e){
  return '<div class="grid">'+UI.panel({cls:'c12',flush:true,title:'Alerts for this endpoint',sub:d.alerts.length+' alert'+(d.alerts.length===1?'':'s')+' in '+DB.ENV_NAMES[e.env],actions:'<a class="btn sm" href="#alerts-incidents">All incidents</a>',body:'<div id="ae-alerts-table"></div>'})+'</div>';
}

function detailMount(root,d,ctx){
  const st=ctx.state;
  UI.on(root,'click','[data-aetab]',(e,t)=>ctx.setState({tab:t.dataset.aetab}));
  UI.on(root,'click','[data-gotab]',(e,t)=>{e.preventDefault();ctx.setState({tab:t.dataset.gotab})});
  if(d.notFound||d.missingInEnv)return;
  const e=d.ep,tab=st.tab||'overview',L=d.win.labels,S=d.series,c=d.contract;
  if(d.moved&&typeof history!=='undefined'&&history.replaceState)try{history.replaceState(null,'','#api-endpoints--'+M.param(e.id))}catch(x){}
  UI.on(root,'click','[data-copycurl]',()=>UI.copy(c.curl,'curl command copied'));
  UI.on(root,'click','[data-copyurl]',()=>UI.copy(c.url,'Endpoint URL copied'));
  UI.on(root,'click','[data-copy]',(ev,t)=>UI.copy(JSON.stringify(t.dataset.copy==='request'?c.request:c.response,null,2),t.dataset.copy==='request'?'Request example copied':'Response example copied'));
  UI.on(root,'click','[data-errcode]',(ev,t)=>ctx.setState({errCode:+t.dataset.errcode}));
  const sloLat=[{y:e.slo.p95,label:'p95 SLO '+U.ms(e.slo.p95),color:C.terra}];
  if(tab==='overview'){
    const mx=Math.max(...S.p99.filter(v=>v===v),e.slo.p95*1.1);
    Ch.mount('#ae-lat',Ch.line({x:L,yMax:mx*1.05,series:[{name:'p50',data:S.p50,color:C.olive},{name:'p95',data:S.p95,color:C.slate,width:2.4},{name:'p99',data:S.p99,color:C.terra300}],yFmt:U.ms,markLines:sloLat,zoom:true}));
    const D=d.latDist;
    Ch.mount('#ae-hist',Ch.histogram({x:D.labels,series:[{name:'Requests',data:D.sum,color:C.slate}],yFmt:v=>v.toFixed(1)+'%',legend:false,xInterval:0,xFmt:(v,i)=>i%6===0?v:'',
      markLines:[{x:D.labels[D.markers.p50Idx],color:C.olive},{x:D.labels[D.markers.p95Idx],color:C.peachDeep},{x:D.labels[D.markers.p99Idx],color:C.terra}]}));
  }else if(tab==='contract'){
    UI.table(document.getElementById('ae-schema'),{id:'ae-schema-'+e.id,pageSize:8,search:false,columns:[
      {key:'name',label:'Field',render:r=>'<span class="mono">'+U.esc(r.name)+'</span>'+(r.required?'<span class="sub">required</span>':'<span class="sub">optional</span>'),sortable:false},
      {key:'type',label:'Type',render:r=>'<span style="font-size:12px">'+U.esc(r.type)+'</span><span class="sub">'+U.esc(r.desc)+'</span>',sortable:false}],rows:c.schema,rowKey:r=>r.name});
  }else if(tab==='traffic'){
    Ch.mount('#ae-vol',Ch.area({x:L,series:[{name:'Requests',data:S.req,color:C.slate}],yFmt:v=>U.compact(v),legend:false,zoom:true}));
    const em=Math.max(0.05,...S.errRate.filter(v=>v===v),...S.toRate.filter(v=>v===v),e.slo.err)*1.18;
    Ch.mount('#ae-errs',Ch.line({x:L,yMax:em,series:[{name:'Error rate (5xx)',data:S.errRate,color:C.terra,area:true,areaTop:.2},{name:'Timeout rate',data:S.toRate,color:C.peachDeep}],yFmt:v=>v.toFixed(2)+'%',markLines:[{y:e.slo.err,label:'SLO '+e.slo.err+'%',color:C.mauve}]}));
    Ch.mount('#ae-codes',Ch.stackedBar({x:L,series:[400,429,500,503,504].map(k=>({name:k+' '+CODE_NAME[k],data:d.codeSeries[k],color:CODE_COLOR[k]})),yFmt:v=>U.compact(v),barMaxWidth:22}));
  }else if(tab==='limits'){
    Ch.mount('#ae-rate',Ch.line({x:L,yMax:Math.max(d.limits.rate*1.12,...S.rpsMax)*1.05,series:[{name:'Peak request rate',data:S.rpsMax,color:C.slate,area:true}],yFmt:v=>rpsFmt(v)+' /s',legend:false,markLines:[{y:d.limits.rate,label:'Limit '+d.limits.rate+' req/s',color:C.terra}]}));
  }else if(tab==='errors'){
    UI.table(document.getElementById('ae-errs-table'),{id:'ae-errtbl-'+e.id,pageSize:12,exportName:'meridian-'+e.slug+'-errors',rows:d.logs,rowKey:r=>r.ts+r.trace,initialSort:{key:'ts',dir:'desc'},
      empty:{icon:'checkCircle',title:'No errors or warnings',text:'No WARN or ERROR lines for this endpoint in the last 72 hours.'},
      columns:[{key:'ts',label:'Time (UTC)',render:r=>U.dt(r.ts),mono:true,cls:'nowrap'},{key:'level',label:'Level',render:r=>UI.badge(r.level==='ERROR'?'crit':'warn',r.level)},{key:'msg',label:'Message',render:r=>'<span class="mono" style="font-size:12px">'+U.esc(r.msg)+'</span>'},{key:'trace',label:'Trace',mono:true,render:r=>U.esc(r.trace)}]});
  }else{
    UI.table(document.getElementById('ae-alerts-table'),{id:'ae-altbl-'+e.id,pageSize:10,rows:d.alerts,initialSort:{key:'ts',dir:'desc'},onRowClick:r=>M.nav('alerts-incidents',M.param(r.id)),
      empty:{icon:'checkCircle',title:'No alerts for this endpoint',text:'Nothing has fired for '+e.slug+'.'},
      columns:[{key:'sev',label:'Severity',sort:r=>({critical:0,warning:1,info:2})[r.sev],render:r=>UI.sev(r.sev)},{key:'title',label:'Alert',render:r=>'<span class="name">'+U.esc(r.title)+'</span><span class="sub mono">'+r.id+' · '+U.esc(DB.alertTypes[r.type]||r.type)+'</span>'},
        {key:'status',label:'Status',render:r=>UI.alertStatus(r.status)},{key:'owner',label:'Owner',text:r=>r.owner||'',render:r=>UI.person(r.owner)},{key:'ts',label:'Opened',render:r=>U.dt(r.ts),mono:true,cls:'nowrap'}]});
  }
}
})();
