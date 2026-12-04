/* Queries for the Inference monitoring page. Everything derives from DB.series (hourly, per endpoint) and Q.traffic.
   Q.inferenceOverview(f, selectedEndpointIds) returns plain arrays so a real backend can return the same JSON. */
(function(){const M=window.M,U=M.U,DB=M.DB,Q=M.Q,NH=DB.NH,H=U.H;
const arr=a=>Array.from(a);
const bsum=Q._b.bsum,bwm=Q._b.bwm;

/* Tukey box statistics of a list of values: whiskers reach the last point within 1.5 IQR, the rest are outliers */
function boxStats(v){
  const s=U.sorted(v);if(s.length<2)return null;
  const q1=U.quantile(s,.25),med=U.quantile(s,.5),q3=U.quantile(s,.75),iqr=q3-q1,lo=q1-1.5*iqr,hi=q3+1.5*iqr,inside=s.filter(x=>x>=lo&&x<=hi);
  return{min:inside[0],q1,med,q3,max:inside[inside.length-1],out:s.filter(x=>x<lo||x>hi),n:s.length};
}
/* request-weighted mean of an hourly series over [h0,h1) */
function wmean(arrv,w,h0,h1){let s=0,n=0;for(let h=h0;h<h1;h++){const v=arrv[h],x=w[h];if(v===v&&x>0){s+=v*x;n+=x}}return n?s/n:NaN}

Q.inferenceOverview=function(f,sel){
  const sc=Q.scope(f),w=sc.win,all=Q.traffic(f);
  const ids=(sel||[]).filter(id=>sc.endpoints.some(e=>e.id===id));
  const tr=ids.length?Q.traffic(f,{endpoints:ids}):all,eps=tr.endpoints,B=w.bucket,nb=w.nb;
  const ep=e=>({id:e.id,slug:e.slug,model:e.model,modelName:DB.model(e.model).name,color:DB.model(e.model).color,kind:e.kind,path:e.path,gpu:e.def.inst.indexOf('gpu')===0,inst:e.def.inst,slo:e.slo,repl:e.repl});
  const meta={};sc.endpoints.forEach(e=>meta[e.id]=ep(e));
  const rowOf=r=>Object.assign({},meta[r.id],{req:r.req,rps:r.rps,peakRps:r.peakRps,p50:r.p50,p90:r.p90,p95:r.p95,p99:r.p99,errRate:r.errRate,toRate:r.toRate,cost:r.cost,costPerReq:r.req?r.cost/r.req:NaN,
    p95Breach:r.sloP95Breach,errBreach:r.errRate>r.slo.err,util:r.slo.p95?r.p95/r.slo.p95:NaN,tokensIn:r.tokensIn,tokensOut:r.tokensOut,spark:arr(r.series.p95)});
  const rankRows=all.byEndpoint.map(rowOf),selRows=tr.byEndpoint.map(rowOf);

  /* combined peak requests per second (hourly resolution) for this window and the previous one */
  const peakOf=(h0,h1)=>{let m=0;for(let h=h0;h<h1;h++){let s=0;eps.forEach(e=>s+=DB.series[e.id].req[h]);if(s>m)m=s}return m/3600};
  const T=tr.totals,PT=tr.prevTotals;
  T.combinedPeak=peakOf(w.i0,w.i1);PT.combinedPeak=peakOf(w.prev.i0,w.prev.i1);

  /* LLM token usage (selection only) */
  const llmIds=eps.filter(e=>e.kind==='llm').map(e=>e.id);
  const llmOf=(rows,h0,h1)=>{let ti=0,to=0,rq=0,vc=0;rows.forEach(r=>{if(llmIds.indexOf(r.id)>=0){ti+=r.tokensIn;to+=r.tokensOut;rq+=r.req}});llmIds.forEach(id=>{for(let h=h0;h<h1;h++)vc+=DB.series[id].cvar[h]});
    return{tokensIn:ti,tokensOut:to,req:rq,tokensPerReq:rq?(ti+to)/rq:NaN,varCost:vc,costPer1k:(ti+to)?vc/(ti+to)*1000:NaN}};
  const llm={has:llmIds.length>0,cur:llmOf(tr.byEndpoint,w.i0,w.i1),prev:llmOf(tr.prev.byEndpoint,w.prev.i0,w.prev.i1),share:T.req?llmOf(tr.byEndpoint,w.i0,w.i1).req/T.req:0};

  /* per-endpoint series for stacked charts */
  const per=eps.map(e=>{const s=DB.series[e.id],req=bsum(s.req,w.i0,B,nb),err=bsum(s.err,w.i0,B,nb),to=bsum(s.to,w.i0,B,nb),cf=bsum(s.cfix,w.i0,B,nb),cv=bsum(s.cvar,w.i0,B,nb);
    const cost=arr(cf).map((v,i)=>v+cv[i]);return Object.assign({},meta[e.id],{req:arr(req),err:arr(err),to:arr(to),cost,cpr:cost.map((c,i)=>req[i]>0?c/req[i]:NaN)})});

  /* status breakdown (success = neither 5xx nor timeout) */
  const ok=arr(tr.req).map((v,i)=>v-tr.err[i]-tr.to[i]);

  /* box plot: hourly p50 per endpoint across the window */
  const box=eps.map(e=>{const s=DB.series[e.id],v=[];for(let h=w.i0;h<w.i1;h++)if(s.req[h]>0&&s.p50[h]===s.p50[h])v.push(s.p50[h]);const b=boxStats(v);return b?Object.assign({id:e.id,slug:e.slug,color:meta[e.id].color},b):null}).filter(Boolean);

  /* day of week x hour of day: mean requests per hour over the last 28 days (independent of the selected range) */
  const sum=Array.from({length:7},()=>new Float64Array(24)),cnt=Array.from({length:7},()=>new Float64Array(24));
  for(let h=NH-672;h<NH;h++){const d=new Date(DB.tsH(h)),dw=(d.getUTCDay()+6)%7,hr=d.getUTCHours();let s=0;eps.forEach(e=>s+=DB.series[e.id].req[h]);sum[dw][hr]+=s;cnt[dw][hr]++}
  const heat=[];let hmax=0;for(let dw=0;dw<7;dw++)for(let hr=0;hr<24;hr++){const v=cnt[dw][hr]?sum[dw][hr]/cnt[dw][hr]:0;if(v>hmax)hmax=v;heat.push([hr,dw,Math.round(v)])}

  /* incidents overlapping the window (from the scripted events and their alerts) mapped to bucket indices */
  const pick=eps.map(e=>e.id),incidents=[];
  DB.events.forEach(e=>{if(pick.indexOf(e.endpoint)<0)return;const a=DB.hIdx(e.from),z=DB.hIdx(e.to);if(z<w.i0||a>=w.i1)return;
    const al=DB.alerts.find(x=>x.endpoint===e.endpoint&&x.ts>=e.from-3*H&&x.ts<=e.to+12*H);
    const b0=U.clamp(Math.floor((a-w.i0)/B),0,nb-1),b1=U.clamp(Math.floor((z-w.i0)/B),0,nb-1);
    incidents.push({id:e.id,endpoint:e.endpoint,slug:meta[e.endpoint]?meta[e.endpoint].slug:e.endpoint,b0,b1,kind:(e.fx.err||e.fx.to)?'errors':e.fx.lat?'latency':'traffic',alert:al?al.id:null,from:e.from,to:e.to,fx:e.fx})});

  /* computed insight: worst p95-to-SLO ratio over the last 12 hours, falling back to the closest endpoint */
  const cand=eps.map(e=>{const s=DB.series[e.id],p95=wmean(s.p95,s.req,NH-12,NH);let r=0,q=0;for(let h=NH-12;h<NH;h++){r+=s.req[h];q+=s.err[h]+s.to[h]}
    return{id:e.id,slug:e.slug,p95,slo:e.slo.p95,ratio:p95/e.slo.p95,err:r?q/r*100:0,errSlo:e.slo.err,errRatio:r?(q/r*100)/e.slo.err:0}}).filter(c=>c.ratio===c.ratio);
  let insight=null;
  if(cand.length){const worst=cand.slice().sort((a,b)=>Math.max(b.ratio,b.errRatio)-Math.max(a.ratio,a.errRatio))[0];
    const lat=worst.ratio>=worst.errRatio;
    if(Math.max(worst.ratio,worst.errRatio)>1)insight={tone:'breach',id:worst.id,slug:worst.slug,metric:lat?'p95':'errors',ratio:lat?worst.ratio:worst.errRatio,value:lat?worst.p95:worst.err,slo:lat?worst.slo:worst.errSlo};
    else insight={tone:'ok',id:worst.id,slug:worst.slug,metric:lat?'p95':'errors',ratio:Math.max(worst.ratio,worst.errRatio),value:lat?worst.p95:worst.err,slo:lat?worst.slo:worst.errSlo}}

  return{f,sel:ids,
    win:{label:w.label,hours:w.hours,bucket:B,nb,labels:w.labels,t:w.t},
    endpoints:sc.endpoints.map(ep),eps:eps.map(e=>meta[e.id]),
    totals:T,prev:PT,llm,rankRows,rows:selRows,per,box,heat:{data:heat,max:hmax},incidents,insight,
    series:{req:arr(tr.req),err:arr(tr.err),to:arr(tr.to),ok,p50:arr(tr.p50),p90:arr(tr.p90),p95:arr(tr.p95),p99:arr(tr.p99),avg:arr(tr.avg),errRate:arr(tr.errRate),toRate:arr(tr.toRate),rps:arr(tr.rps),cost:arr(tr.cost),
      cpr:arr(tr.cost).map((c,i)=>tr.req[i]>0?c/tr.req[i]:NaN),cpu:tr.resources.cpu,mem:tr.resources.mem,gpu:tr.resources.gpu,gmem:tr.resources.gmem,hasGpu:tr.resources.hasGpu},
    latDist:Q.latencyDistribution(f,{endpoints:ids})};
};
})();
