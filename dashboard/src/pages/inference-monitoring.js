/* Page: Inference monitoring (Infrastructure). Operational view of serving: volume, latency percentiles, errors, cost and capacity.
   Endpoint chips filter every panel; clicking a bar in the ranking toggles an endpoint. Data: M.Api.inferenceOverview (q_inference-monitoring.js). */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C;
const msParts=v=>{if(v!==v||v==null)return['—',''];if(v>=1000)return[(v/1000).toFixed(v>=10000?1:2),'s'];return[v>=100?String(Math.round(v)):v.toFixed(1),'ms']};
const DOWS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const HRS=U.range(24,h=>String(h).padStart(2,'0'));
const bucketName=w=>w.bucket===1?'hour':w.bucket===24?'day':w.bucket+' hours';
const usdSmall=v=>v==null||v!==v?'—':v>=1?U.usd(v):v>=.01?'$'+v.toFixed(3):v>0?'$'+v.toFixed(Math.min(7,1-Math.floor(Math.log10(v)))):'$0';
const moneyAxis=v=>'$'+(v>=1000?(v/1000).toFixed(1)+'K':v>=10?Math.round(v):v.toFixed(v>=1?1:2));
const rpsFmt=v=>v==null||v!==v?'—':U.n(v,v<10?2:1);
const tail=(a,n)=>a.slice(-(n||24));

/* donut with a centred label drawn by a transparent inner pie (graphic text is left-aligned in this ECharts build) */
function donutX(o,cx,right){
  const d=Ch.donut(Object.assign({legend:true,radius:right?['42%','58%']:['52%','72%']},right?{legendPos:'right'}:{},o,{center:undefined}));
  const cy=right?'50%':'44%';
  if(right)d.legend.left='auto';d.legend.data=(o.items||[]).filter(i=>i.value>0).map(i=>i.name);d.series[0].center=[cx,cy];
  if(o.center)d.series.push({type:'pie',silent:true,center:[cx,cy],radius:['0%','30%'],tooltip:{show:false},data:[{value:1,name:'',itemStyle:{color:'transparent'},labelLine:{show:false},label:{show:true,position:'center',formatter:'{v|'+o.center.value+'}\n{t|'+o.center.title+'}',rich:{v:{fontSize:22,fontWeight:600,fontFamily:'Geist,Inter,sans-serif',color:C.ink,lineHeight:28},t:{fontSize:12,fontFamily:'Geist,Inter,sans-serif',color:C.axis,lineHeight:16}}}}]});
  return d;
}

M.page('inference-monitoring',{
  paramLabel:p=>p,
  async load(ctx){const st=ctx.state;if(ctx.param!==st._param){st._param=ctx.param;if(ctx.param)st.sel=[ctx.f.env+':'+ctx.param]}st.sel=(st.sel||[]).filter(id=>id.indexOf(ctx.f.env+':')===0);return M.Api.inferenceOverview(ctx.f,st.sel)},

  view(d,ctx){
    const f=ctx.f,st=ctx.state,w=d.win,T=d.totals,P=d.prev,hd=UI.pageHeader({eyebrow:'Infrastructure',title:'Inference monitoring',
      desc:'Serving health for '+DB.ENV_NAMES[f.env]+' · '+w.label.toLowerCase()+'. Latency percentiles are request-weighted averages of hourly values. Deltas compare with the previous period of equal length.',
      actions:'<button class="btn" data-export>'+I('download',14)+'Export summary</button><button class="btn" data-reload>'+I('refresh',14)+'Refresh</button>'});
    if(!d.endpoints.length)return hd+UI.empty({icon:'server',title:'No serving endpoints in this scope',text:'There are no deployed endpoints for '+DB.ENV_NAMES[f.env]+' in the selected workspace. Choose another environment or workspace.'});
    const sel=d.sel,one=d.eps.length===1?d.eps[0]:null,multi=sel.length>0;
    const dl=(c,p,good,fmt)=>UI.delta({cur:c,prev:p,good:good||null,prevText:fmt?fmt(p):String(p)});
    const kpi=(o)=>UI.kpi(Object.assign({cls:'c2 half'},o));
    const [avV,avU]=msParts(T.avg),[p50V,p50U]=msParts(T.p50),[p90V,p90U]=msParts(T.p90),[p95V,p95U]=msParts(T.p95),[p99V,p99U]=msParts(T.p99);
    const sloTxt=one?'SLO '+U.ms(one.slo.p95):'';
    const chips='<div class="fb"><div class="field grow"><span class="lab">Endpoints in '+U.esc(DB.ENV_NAMES[f.env])+' · '+(multi?sel.length+' selected':'all endpoints')+' · selection filters every panel, and clicking a bar in the ranking toggles an endpoint</span><div class="row wrap gap8" role="group" aria-label="Endpoint filter">'+
      UI.chips([{v:'all',label:'All endpoints'}],multi?'':'all','ep')+UI.chips(d.endpoints.map(e=>({v:e.id,label:e.slug,color:e.color})),sel,'ep')+'</div></div>'+'</div>';
    /* computed insight (peach card, last 12 hours regardless of the range) */
    const ins=d.insight;let banner='';
    if(ins){const breach=ins.tone==='breach';
      const txt=breach?'<b>'+U.esc(ins.slug)+' '+(ins.metric==='p95'?'p95 latency':'error rate')+' is '+ins.ratio.toFixed(1)+'× its SLO</b> over the last 12 hours ('+(ins.metric==='p95'?U.ms(ins.value)+' against '+U.ms(ins.slo):U.pc(ins.value,2)+' against '+ins.slo+'%')+').'
        :'<b>All '+(multi?'selected ':'')+'endpoints are within SLO</b> over the last 12 hours. Closest to its budget: '+U.esc(ins.slug)+' at '+Math.round(ins.ratio*100)+'% of its '+(ins.metric==='p95'?'p95 latency':'error rate')+' SLO.';
      banner=UI.panel({cls:'c12',tone:'peach',body:'<div class="row gap12 wrap"><span style="flex:none;display:grid;place-items:center;width:34px;height:34px;border-radius:9px;background:rgba(32,33,43,.1)">'+I(breach?'warn':'checkCircle',18)+'</span><div class="grow" style="min-width:220px"><div style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;font-weight:650;opacity:.7">Computed insight · last 12 hours</div><div style="font-size:14.5px;margin-top:2px">'+txt+'</div></div>'+
        (ins.id&&(!one||one.id!==ins.id)?'<button class="btn" data-ep="'+U.esc(ins.id)+'">Focus on '+U.esc(ins.slug)+'</button>':'')+'<a class="btn" href="#api-endpoints--'+M.param(ins.id)+'">Endpoint detail</a></div>'})}
    const llmRow=d.llm.has?(()=>{const c=d.llm.cur,p=d.llm.prev;return UI.sectionTitle('LLM token usage',U.n(d.llm.share*100,0)+'% of requests in this selection come from LLM endpoints')+'<div class="grid tight" style="margin-bottom:0">'+
      kpi({label:'Input tokens',tip:'Prompt tokens consumed by LLM endpoints in the selection.',value:U.compact(c.tokensIn),delta:dl(c.tokensIn,p.tokensIn,null,U.compact)})+
      kpi({label:'Output tokens',tip:'Generated tokens. Output tokens cost about 4 times as much as input tokens on this model.',value:U.compact(c.tokensOut),delta:dl(c.tokensOut,p.tokensOut,null,U.compact)})+
      kpi({label:'Tokens per request',tip:'Input plus output tokens divided by LLM requests only.',value:U.n(c.tokensPerReq,0),delta:dl(c.tokensPerReq,p.tokensPerReq,'down',v=>U.n(v,0))})+
      kpi({label:'LLM requests',value:U.compact(c.req),delta:dl(c.req,p.req,null,U.compact),meta:U.n(d.llm.share*100,0)+'% of total'})+
      kpi({label:'Token spend',tip:'Variable token cost of the LLM endpoints. Fixed GPU replica cost is counted in the cost panels below.',value:U.usd(c.varCost),delta:dl(c.varCost,p.varCost,'down',U.usd)})+
      kpi({label:'Cost per 1K tokens',value:usdSmall(c.costPer1k),delta:dl(c.costPer1k,p.costPer1k,'down',usdSmall),meta:'variable cost'})+'</div>'})():'';
    return hd+chips+'<div class="grid">'+banner+
      kpi({tone:'slate',label:'Total requests',tip:'All requests served by the selected endpoints in the range.',value:U.compact(T.req),delta:dl(T.req,P.req,null,U.compact),spark:tail(d.series.req),sparkColor:C.peach,sparkW:130,sparkH:26})+
      kpi({label:'Requests per second',tip:'Average over the range.',value:rpsFmt(T.rps),unit:'req/s',delta:dl(T.rps,P.rps,null,rpsFmt),meta:'average'})+
      kpi({label:'Peak req/s',tip:'Highest hourly average of the combined selection. The demo data has hourly resolution, so sub-hour bursts are not visible.',value:rpsFmt(T.combinedPeak),unit:'req/s',delta:dl(T.combinedPeak,P.combinedPeak,null,rpsFmt),meta:'hourly peak'})+
      kpi({label:'Throughput',tip:'Requests per minute, averaged over the range.',value:U.n(T.throughputPerMin,T.throughputPerMin<100?1:0),unit:'req/min',delta:dl(T.throughputPerMin,P.throughputPerMin,null,v=>U.n(v,1))})+
      kpi({label:'Error rate',tip:'5xx responses divided by all requests. Timeouts are counted separately.',value:U.pc(T.errRate,2).replace('%',''),unit:'%',delta:dl(T.errRate,P.errRate,'down',v=>U.pc(v,2)),spark:tail(d.series.errRate),sparkColor:C.terra,sparkW:130,sparkH:26})+
      kpi({label:'Timeout rate',tip:'Requests that hit the gateway deadline, divided by all requests.',value:U.pc(T.toRate,2).replace('%',''),unit:'%',delta:dl(T.toRate,P.toRate,'down',v=>U.pc(v,2)),meta:U.compact(T.to)+' requests'})+
      kpi({label:'Average latency',tip:'Mean latency modelled as 1.12 × p50, request-weighted.',value:avV,unit:avU,delta:dl(T.avg,P.avg,'down',U.ms),spark:tail(d.series.avg),sparkColor:C.slate,sparkW:130,sparkH:26})+
      kpi({label:'P50 latency',value:p50V,unit:p50U,delta:dl(T.p50,P.p50,'down',U.ms),meta:'median'})+
      kpi({label:'P90 latency',value:p90V,unit:p90U,delta:dl(T.p90,P.p90,'down',U.ms)})+
      kpi({label:'P95 latency',tip:'The 95th percentile is the usual SLO target.'+(one?' SLO for '+one.slug+': '+U.ms(one.slo.p95):''),value:p95V,unit:p95U,delta:dl(T.p95,P.p95,'down',U.ms),meta:sloTxt||'per-endpoint SLOs'})+
      kpi({label:'P99 latency',tip:'Tail latency. Averaged from hourly p99 values, so it understates single-request extremes.',value:p99V,unit:p99U,delta:dl(T.p99,P.p99,'down',U.ms)})+
      kpi({label:'Cost per request',tip:'Replica cost plus variable compute and tokens, divided by requests.',value:usdSmall(T.costPerReq).replace(/^\$/,'$'),delta:dl(T.costPerReq,P.costPerReq,'down',usdSmall),meta:U.usd(T.cost)+' total'})+
      '</div>'+llmRow+
      '<div class="grid" style="margin-top:16px">'+
      UI.chartPanel({cls:'c8',id:'im-vol',h:270,title:'Request volume',sub:'Requests per '+bucketName(w)+', stacked by endpoint · drag the bar below to zoom',aria:'Stacked area chart of request volume by endpoint'})+
      UI.chartPanel({cls:'c4',id:'im-rank',h:270,title:'Endpoint ranking',sub:st.rankBy==='slo'?'p95 as a share of each endpoint’s SLO':'p95 latency per endpoint · olive within SLO, terracotta breach',tip:'Always shows every endpoint in the environment. Click a bar to add or remove it from the selection. Ranking uses the selected range.',
        actions:UI.seg([{v:'p95',label:'p95'},{v:'slo',label:'% of SLO'}],st.rankBy||'p95','rankby'),aria:'Ranking of endpoints by p95 latency'})+
      UI.panel({cls:'c8',tone:'ink',bodyCls:'fill',title:'Latency percentiles',sub:'p50, p90, p95 and p99 over time'+(one?' · dashed line is the p95 SLO of '+one.slug:' · select one endpoint to overlay its SLO'),
        body:'<div class="chart fill" id="im-lat" style="min-height:290px" role="img" aria-label="Line chart of latency percentiles"></div>'})+
      UI.chartPanel({cls:'c4',id:'im-hist',h:290,title:'Latency distribution',sub:'p50 '+U.ms(d.latDist.markers.p50)+' · p95 '+U.ms(d.latDist.markers.p95)+' · p99 '+U.ms(d.latDist.markers.p99),tip:'Each endpoint is modelled as log-normal from its p50 and p95, then weighted by request count. Share of requests per latency bin.',aria:'Histogram of request latency'})+
      UI.chartPanel({cls:'c7',id:'im-err',h:250,title:'Error and timeout rate',sub:'Percent of requests per '+bucketName(w)+(one?' · dashed line is the '+one.slug+' SLO ('+one.slo.err+'%)':' · dashed line is the request-weighted SLO')+' · shaded bands are incidents',aria:'Line chart of error rate with SLO threshold and incidents'})+
      UI.chartPanel({cls:'c5',id:'im-thr',h:250,title:'Throughput by endpoint',sub:'Average versus peak requests per second (hourly)',aria:'Grouped bar chart of throughput by endpoint'})+
      UI.chartPanel({cls:'c8',id:'im-status',h:250,title:'Request status',sub:(st.statusMode==='fail'?'Failures only: 5xx and timeouts':'All requests: 2xx, 5xx and timeouts')+' per '+bucketName(w),tip:'2xx = requests that completed. 5xx = server errors. Timeouts = gateway deadline exceeded. Over 99% of requests succeed, so use Failures only to see the detail.',
        actions:UI.seg([{v:'all',label:'All requests'},{v:'fail',label:'Failures only'}],st.statusMode||'all','smode'),aria:'Stacked bar chart of request status'})+
      UI.chartPanel({cls:'c4',id:'im-donut',h:250,title:'Status share',sub:'Share of requests in the range',aria:'Donut chart of request status'})+
      UI.chartPanel({cls:'c6',id:'im-cost',h:250,title:'Cost trends',sub:'Spend per '+bucketName(w)+', stacked by endpoint (replicas plus variable compute and tokens)',aria:'Stacked area chart of cost by endpoint'})+
      UI.chartPanel({cls:'c6',id:'im-cpr',h:250,title:'Cost per request',sub:'USD per request, log scale · bold line is the selection average',tip:'LLM requests cost two to three orders of magnitude more than classical models, so the axis is logarithmic.',aria:'Line chart of cost per request'})+
      UI.chartPanel({cls:'c7',id:'im-res',h:250,title:'Resource utilisation',sub:'Mean CPU, memory'+(d.series.hasGpu?' and GPU':'')+' across the selected endpoints'+(d.series.hasGpu&&!d.eps.every(e=>e.gpu)?' · GPU covers GPU-backed endpoints only':'')+(d.series.hasGpu?'':' · no GPU-backed endpoint in this selection'),aria:'Line chart of CPU, memory and GPU utilisation'})+
      UI.chartPanel({cls:'c5',id:'im-box',h:250,title:'Latency spread per endpoint',sub:'Distribution of hourly p50 over the range (log scale) · box = middle 50%, whiskers within 1.5× IQR',tip:'Quartiles of the endpoint’s hourly median latency. Dots are unusually slow hours, usually incidents.',aria:'Box plot of hourly p50 latency per endpoint'})+
      UI.panel({cls:'c12',tone:'ink',bodyCls:'fill',title:'When traffic arrives',sub:'Mean requests per hour by day of week and hour of day (UTC) · last 28 days, independent of the range',tip:'Built from hourly request counts of the selected endpoints. Useful for choosing maintenance windows and sizing replicas.',
        body:'<div class="chart fill" id="im-heat" style="min-height:250px" role="img" aria-label="Heatmap of requests by day of week and hour"></div>'})+
      UI.panel({cls:'c12',flush:true,title:'Endpoint breakdown',sub:(multi?'Selected endpoints':'All endpoints')+' · '+w.label.toLowerCase()+' · click a row for the endpoint contract and detail',body:'<div id="im-table"></div>'})+
      '</div>';
  },

  mount(root,d,ctx){
    if(!d.endpoints.length){UI.on(root,'click','[data-reload]',()=>ctx.reload());return}
    const st=ctx.state,f=ctx.f,w=d.win,L=w.labels,S=d.series,one=d.eps.length===1?d.eps[0]:null,sel=d.sel;
    const ink=C.ink;
    const stillHere=()=>M.route().slug==='inference-monitoring'&&M.store.f.env===f.env&&M.store.f.range===f.range&&M.store.f.ws===f.ws;
    async function pick(id){
      let s=(st.sel||[]).slice();
      if(id==='all')s=[];else{const i=s.indexOf(id);if(i>=0)s.splice(i,1);else s.push(id)}
      st.sel=s;const nd=await M.Api.inferenceOverview(f,s);if(!stillHere())return;ctx.data=nd;ctx.rerender();
    }
    /* volume */
    Ch.mount('#im-vol',Ch.stackedArea({x:L,series:d.per.map(p=>({name:p.slug,data:p.req,color:p.color})),yFmt:v=>U.compact(v),zoom:true}),d.per.length?undefined:{empty:{title:'No requests in this range'}});
    /* ranking: always all endpoints; unselected ones are faded when a selection exists */
    const rk=d.rankRows.slice();const byRatio=st.rankBy==='slo';
    rk.sort((a,b)=>byRatio?b.util-a.util:b.p95-a.p95);
    const faded=(r)=>sel.length&&sel.indexOf(r.id)<0;
    const items=rk.map(r=>({name:r.slug,value:byRatio?r.util*100:r.p95,color:r.p95Breach?(faded(r)?C.terra300:C.terra):(faded(r)?C.olive300:C.olive),r}));
    Ch.mount('#im-rank',Ch.hbar({items,valueFmt:(v,i)=>byRatio?Math.round(v)+'%':U.ms(v),labelWidth:96,barWidth:14,rightPad:64,max:byRatio?Math.max(130,...items.map(i=>i.value*1.12)):undefined,
      tooltipFmt:i=>'<b>'+U.esc(i.r.slug)+'</b><br>p95 '+U.ms(i.r.p95)+' · SLO '+U.ms(i.r.slo.p95)+' ('+Math.round(i.r.util*100)+'%)<br>'+(i.r.p95Breach?'Breaches the p95 SLO':'Within the p95 SLO')+'<br>Error rate '+U.pc(i.r.errRate,2)+' · SLO '+i.r.slo.err+'%<br><i>Click to '+(sel.indexOf(i.r.id)>=0?'remove from':'add to')+' selection</i>'}),
      {onClick:p=>{const it=items[p.dataIndex];if(it)pick(it.r.id)}});
    /* latency percentiles (ink) */
    const lat=[{name:'p50',data:S.p50,color:C.slate300},{name:'p90',data:S.p90,color:C.olive300},{name:'p95',data:S.p95,color:C.peach,width:2.4},{name:'p99',data:S.p99,color:C.terra300}];
    const incLat=d.incidents.filter(i=>i.kind==='latency'||i.kind==='errors');
    const lMax=Math.max(...S.p99.filter(v=>v===v),one?one.slo.p95*1.1:0);
    Ch.mount('#im-lat',Ch.line({dark:true,yMax:isFinite(lMax)&&lMax>0?lMax*1.05:undefined,x:L,series:lat,yFmt:U.ms,zoom:true,markLines:one?[{y:one.slo.p95,label:'p95 SLO '+U.ms(one.slo.p95),color:C.peach,textColor:'#EDE6DA'}]:undefined,
      markAreas:incLat.map(i=>({x0:L[i.b0],x1:L[i.b1],label:i.alert||'',color:C.terra,alpha:.22}))}),S.p95.some(v=>v===v)?undefined:{empty:{title:'No latency samples in this range'}});
    /* latency histogram */
    const D=d.latDist;
    Ch.mount('#im-hist',Ch.histogram({x:D.labels,series:[{name:'Requests',data:D.sum,color:C.slate}],yFmt:v=>v.toFixed(1)+'%',legend:false,xInterval:0,xFmt:(v,i)=>i%6===0?v:'',
      markLines:[{x:D.labels[D.markers.p50Idx],color:C.olive},{x:D.labels[D.markers.p95Idx],color:C.peachDeep},{x:D.labels[D.markers.p99Idx],color:C.terra}]}));
    /* errors with SLO threshold and incident bands */
    const wslo=(()=>{let n=0,s=0;d.rows.forEach(r=>{n+=r.req;s+=r.req*r.slo.err});return n?s/n:null})();
    const sloLine=one?one.slo.err:wslo;
    const eMax=Math.max(0.05,...S.errRate.filter(v=>v===v),...S.toRate.filter(v=>v===v),sloLine||0)*1.18;
    Ch.mount('#im-err',Ch.line({yMax:eMax,x:L,series:[{name:'Error rate (5xx)',data:S.errRate,color:C.terra,area:true,areaTop:.2},{name:'Timeout rate',data:S.toRate,color:C.peachDeep}],yFmt:v=>v.toFixed(2)+'%',scale:false,
      markLines:sloLine!=null?[{y:sloLine,label:(one?'SLO ':'Weighted SLO ')+sloLine.toFixed(2)+'%',color:C.mauve}]:undefined,
      markAreas:d.incidents.filter(i=>i.kind==='errors').map(i=>({x0:L[i.b0],x1:L[i.b1],label:i.alert||i.slug,color:C.peach,alpha:.45}))}));
    /* throughput */
    const tr=d.rows;
    Ch.mount('#im-thr',Ch.groupedBar({x:tr.map(r=>r.slug),series:[{name:'Average',data:tr.map(r=>r.rps),color:C.slate},{name:'Peak (hourly)',data:tr.map(r=>r.peakRps),color:C.terra300}],yFmt:v=>rpsFmt(v)+' /s',barMaxWidth:26,xInterval:0,xRotate:24}),tr.length?undefined:{empty:{title:'No endpoints selected'}});
    /* status */
    const fail=st.statusMode==='fail';
    Ch.mount('#im-status',Ch.stackedBar({x:L,series:(fail?[]:[{name:'2xx success',data:S.ok,color:C.olive300}]).concat([{name:'5xx errors',data:S.err,color:C.terra},{name:'Timeouts',data:S.to,color:C.peachDeep}]),yFmt:v=>U.compact(v),barMaxWidth:22}));
    const okShare=d.totals.req?(d.totals.okReq/d.totals.req*100):0;
    Ch.mount('#im-donut',donutX({items:[{name:'2xx success',value:d.totals.okReq,color:C.olive300},{name:'5xx errors',value:d.totals.err,color:C.terra},{name:'Timeouts',value:d.totals.to,color:C.peachDeep}],valueFmt:v=>U.compact(v),legendValue:i=>U.pc(i.value/(d.totals.req||1)*100,2),center:{value:okShare.toFixed(2)+'%',title:'success'}},'27%',true));
    /* cost */
    Ch.mount('#im-cost',Ch.stackedArea({x:L,series:d.per.map(p=>({name:p.slug,data:p.cost,color:p.color})),yFmt:moneyAxis,zoom:true}));
    const logUsd=v=>v==null||v!==v?'—':v>=1?'$'+v.toFixed(2):'$'+v.toFixed(Math.min(7,Math.max(2,1-Math.floor(Math.log10(v)))));
    const cprOpt=Ch.line({x:L,series:[{name:'Selection',data:S.cpr,color:C.ink,width:3,z:5}].concat(d.per.length>1?d.per.map(p=>({name:p.slug,data:p.cpr,color:p.color,width:1.6})):[]),yFmt:logUsd});
    cprOpt.yAxis.type='log';cprOpt.yAxis.scale=false;cprOpt.yAxis.splitNumber=undefined;cprOpt.yAxis.logBase=10;cprOpt.yAxis.min=undefined;
    Ch.mount('#im-cpr',cprOpt);
    /* resources */
    const rs=[{name:'CPU',data:S.cpu,color:C.slate},{name:'Memory',data:S.mem,color:C.olive}];if(S.hasGpu)rs.push({name:'GPU',data:S.gpu,color:C.terra},{name:'GPU memory',data:S.gmem,color:C.terra300,dashed:true});
    Ch.mount('#im-res',Ch.line({x:L,series:rs,yFmt:v=>v.toFixed(0)+'%',yMax:100,yMin:0}));
    /* box plot */
    const bx=d.box;
    const bopt=Ch.box({categories:bx.map(b=>b.slug),xInterval:0,xRotate:24,boxes:bx.map(b=>[b.min,b.q1,b.med,b.q3,b.max]),colors:bx.map(b=>b.color),yFmt:U.ms,outliers:[].concat(...bx.map((b,i)=>b.out.map(v=>[i,v])))});
    bopt.yAxis.type='log';bopt.yAxis.scale=false;bopt.yAxis.splitNumber=undefined;bopt.yAxis.logBase=10;if(bx.length){const lo=Math.min(...bx.map(b=>Math.min(b.min,...b.out))),hi=Math.max(...bx.map(b=>Math.max(b.max,...b.out)));bopt.yAxis.min=lo/1.5;bopt.yAxis.max=hi*1.5}
    Ch.mount('#im-box',bopt,bx.length?undefined:{empty:{title:'No latency samples'}});
    /* heatmap (dark) */
    Ch.mount('#im-heat',Ch.heatmap({dark:true,x:HRS,y:DOWS,data:d.heat.data,min:0,max:d.heat.max,colors:C.ramps.ink,fmt:v=>U.compact(v),xFmt:v=>v+':00',cell:2.5,top:6,bottom:6,yLabelWidth:48,
      tipFmt:p=>'<b>'+DOWS[p[1]]+' '+HRS[p[0]]+':00 UTC</b><br>'+U.n(p[2])+' requests per hour on average'}),d.heat.max>0?undefined:{empty:{title:'No traffic history'}});
    /* table */
    UI.table(document.getElementById('im-table'),{id:'im-table-'+f.env,pageSize:10,exportName:'meridian-inference-endpoints-'+f.env+'-'+f.range,rows:d.rows,initialSort:{key:'req',dir:'desc'},
      search:{placeholder:'Filter endpoints'},
      onRowClick:r=>M.nav('api-endpoints',M.param(r.id)),
      columns:[
        {key:'slug',label:'Endpoint',render:r=>'<span class="row gap8" style="display:inline-flex"><span style="width:8px;height:8px;border-radius:2px;background:'+r.color+';flex:none"></span><span><span class="name">'+U.esc(r.slug)+(r.kind==='llm'?' <span class="tag">LLM</span>':'')+'</span><span class="sub mono">'+U.esc(r.path)+'</span></span></span>'},
        {key:'req',label:'Requests',align:'r',render:r=>U.compact(r.req),mono:true,cls:'nowrap'},
        {key:'rps',label:'req/s',align:'r',render:r=>rpsFmt(r.rps),mono:true,cls:'nowrap'},
        {key:'peakRps',label:'Peak req/s',align:'r',render:r=>rpsFmt(r.peakRps),mono:true,cls:'nowrap'},
        {key:'p50',label:'p50',align:'r',render:r=>U.ms(r.p50),mono:true,cls:'nowrap'},
        {key:'p95',label:'p95',align:'r',render:r=>U.ms(r.p95),mono:true,cls:'nowrap'},
        {key:'p99',label:'p99',align:'r',render:r=>U.ms(r.p99),mono:true,cls:'nowrap'},
        {key:'errRate',label:'Error %',align:'r',render:r=>U.pc(r.errRate,2),mono:true,cls:'nowrap'},
        {key:'toRate',label:'Timeout %',align:'r',render:r=>U.pc(r.toRate,2),mono:true,cls:'nowrap'},
        {key:'cost',label:'Cost',align:'r',render:r=>U.usd(r.cost),mono:true,cls:'nowrap'},
        {key:'costPerReq',label:'Per request',align:'r',render:r=>usdSmall(r.costPerReq),mono:true,cls:'nowrap'},
        {key:'util',label:'SLO',sort:r=>Math.max(r.util,r.errRate/r.slo.err),text:r=>(r.p95Breach?'p95 breach':'')+(r.errBreach?' error breach':''),render:r=>r.p95Breach?UI.badge('crit','p95 above SLO'):r.errBreach?UI.badge('warn','Errors above SLO'):UI.badge('ok','Within SLO')}
      ]});
    /* events */
    UI.on(root,'click','[data-ep]',(e,t)=>{e.preventDefault();pick(t.dataset.ep)});
    UI.on(root,'click','[data-rankby]',(e,t)=>ctx.setState({rankBy:t.dataset.rankby}));
    UI.on(root,'click','[data-smode]',(e,t)=>ctx.setState({statusMode:t.dataset.smode}));
    UI.on(root,'click','[data-reload]',()=>ctx.reload());
    UI.on(root,'click','[data-export]',()=>{
      const T=d.totals,P=d.prev;
      const rows=[['Total requests',T.req,P.req],['Requests per second (avg)',T.rps,P.rps],['Peak requests per second (hourly)',T.combinedPeak,P.combinedPeak],['Throughput (req/min)',T.throughputPerMin,P.throughputPerMin],['Average latency (ms)',T.avg,P.avg],['p50 (ms)',T.p50,P.p50],['p90 (ms)',T.p90,P.p90],['p95 (ms)',T.p95,P.p95],['p99 (ms)',T.p99,P.p99],['Error rate (%)',T.errRate,P.errRate],['Timeout rate (%)',T.toRate,P.toRate],['Cost per request (USD)',T.costPerReq,P.costPerReq]];
      UI.exportCsv('meridian-inference-summary-'+f.env+'-'+f.range+(sel.length?'-selection':''),rows,[{label:'Metric',value:r=>r[0]},{label:'Current',value:r=>r[1]},{label:'Previous period',value:r=>r[2]}]);
    });
  }
});
})();
