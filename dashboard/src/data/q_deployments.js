/* Meridian: queries for the Deployments page. Derived from M.DB (deployments, endpoints, hourly series, timeline, alerts) so numbers
   agree with the dashboard, registry and system-health pages. "Now" values are the mean of the last six hours (DB.deployments);
   range values come from Q.traffic for the selected window. */
(function(){const M=window.M,U=M.U,DB=M.DB,Q=M.Q,NH=DB.NH;
const vid=(m,v)=>m+'-'+String(v).replace(/\./g,'-');
const events=ids=>{const out=[];DB.deployments.filter(d=>ids.has(d.model)).forEach(d=>d.history.forEach(h=>out.push({ts:h.ts,type:h.type,env:d.env,model:d.model,modelName:DB.model(d.model).name,color:DB.model(d.model).color,from:h.from,to:h.to,by:h.by,reason:h.reason,status:h.status,dep:d.id})));return out.sort((a,b)=>b.ts-a.ts)};

Q.deploymentsList=function(f){
  const sc=Q.scope(f),tr=Q.traffic(f),ids=new Set(sc.models.map(m=>m.id));
  const rows=sc.deployments.map(d=>{
    const ep=DB.endpoint(d.endpoint),m=DB.model(d.model),v=DB.version(d.versionId),be=tr.byEndpoint.find(e=>e.id===ep.id)||{},h=Q.modelHealth(f,d.model),hasGpu=d.instance.indexOf('gpu')===0;
    return{id:d.id,model:d.model,modelName:m.name,color:m.color,kind:m.kind,version:d.version,versionId:d.versionId,stage:v?v.stage:'',env:d.env,
      endpoint:{id:ep.id,path:ep.path,slug:ep.slug,auth:ep.auth,rateLimit:ep.rateLimit},strategy:d.strategy,replicas:d.replicas,traffic:d.traffic,instance:d.instance,hasGpu,
      cpu:d.cpu,mem:d.mem,gpu:hasGpu?d.gpu:null,gmem:hasGpu?d.gmem:null,status:d.status,reason:d.statusReason,since:d.since,slo:ep.slo,p95Now:d.p95,errNow:d.errRate,
      req:be.req,rps:be.rps,p95:be.p95,errRate:be.errRate,toRate:be.toRate,modelHealth:{status:h.status,reason:h.reasons[0]},
      prevVersion:d.history.length?d.history[0].from:null,lastEvent:d.history.length?d.history[0].ts:null};
  });
  const ev=events(ids).filter(e=>e.env===f.env),t30=DB.NOW-30*U.D,gpu=rows.filter(r=>r.hasGpu);
  const mean=a=>{const v=a.filter(x=>x===x&&x!=null);return v.length?U.mean(v):NaN};
  return{win:sc.win,env:f.env,rows,
    totals:{n:rows.length,healthy:rows.filter(r=>r.status==='healthy').length,degraded:rows.filter(r=>r.status!=='healthy').length,ready:U.sum(rows.map(r=>r.replicas.ready)),desired:U.sum(rows.map(r=>r.replicas.desired)),
      min:U.sum(rows.map(r=>r.replicas.min)),max:U.sum(rows.map(r=>r.replicas.max)),cpu:mean(rows.map(r=>r.cpu)),mem:mean(rows.map(r=>r.mem)),gpu:mean(gpu.map(r=>r.gpu)),gpuN:gpu.length,canary:rows.filter(r=>r.strategy==='canary').length,
      rollbacks30:ev.filter(e=>e.type==='rollback'&&e.ts>=t30).length,deploys30:ev.filter(e=>e.type==='deploy'&&e.ts>=t30).length,rollbacks:ev.filter(e=>e.type==='rollback').length},
    activity:Q.deploymentActivity(f,90),events:ev};
};

Q.deploymentsDetail=function(f,depId){
  const d=DB.deployment(depId);if(!d)return{missing:true,param:depId};
  const f2={env:d.env,range:f.range,ws:'all'},ep=DB.endpoint(d.endpoint),m=DB.model(d.model),v=DB.version(d.versionId),tr=Q.traffic(f2,{endpoints:[ep.id]}),T=tr.totals,PT=tr.prevTotals,w=tr.win,s=DB.series[ep.id];
  let hrs=0,okP=0,okE=0,okBoth=0,peakP95=0,peakErr=0;
  for(let h=w.i0;h<w.i1;h++){const r=s.req[h];if(!(r>0))continue;hrs++;const pOk=s.p95[h]<=ep.slo.p95,eRate=s.err[h]/r*100,eOk=eRate<=ep.slo.err;if(pOk)okP++;if(eOk)okE++;if(pOk&&eOk)okBoth++;if(s.p95[h]>peakP95)peakP95=s.p95[h];if(eRate>peakErr)peakErr=eRate}
  const hasGpu=d.instance.indexOf('gpu')===0,hist=d.history.slice();
  const tl=(DB.timeline[d.env]||{})[d.model]||[],served=tl.map((seg,i)=>{const from=seg.from!=null?seg.from:ep.startTs,to=seg.to,pv=i>0?DB.version(vid(d.model,tl[i-1].version)):null,tv=DB.version(vid(d.model,seg.version));
    return{version:seg.version,stage:tv?tv.stage:'',from,to,open:to==null,days:((to==null?DB.NOW:to)-from)/U.D,rollback:!!(pv&&tv&&pv.createdAt>tv.createdAt),firstSeen:seg.from==null}}).reverse();
  const alerts=DB.alerts.filter(a=>a.endpoint===ep.id||(a.model===d.model&&a.env===d.env)).sort((a,b)=>(a.status==='resolved')-(b.status==='resolved')||b.ts-a.ts).slice(0,8).map(a=>({id:a.id,sev:a.sev,type:a.type,title:a.title,status:a.status,ts:a.ts,source:a.source}));
  const prev=hist.length?hist[0].from:null,t30=DB.NOW-30*U.D;
  const bad=T.errRate+T.toRate;
  return{missing:false,
    dep:{id:d.id,env:d.env,model:d.model,version:d.version,versionId:d.versionId,stage:v?v.stage:'',strategy:d.strategy,traffic:d.traffic,status:d.status,reason:d.statusReason,since:d.since,instance:d.instance,replicas:d.replicas,hasGpu,
      cpu:d.cpu,mem:d.mem,gpu:hasGpu?d.gpu:null,gmem:hasGpu?d.gmem:null},
    model:{id:m.id,name:m.name,color:m.color,kind:m.kind,team:m.team,ownerName:DB.person(m.owner).name},
    endpoint:{id:ep.id,path:ep.path,slug:ep.slug,method:ep.method,auth:ep.auth,rateLimit:ep.rateLimit,slo:ep.slo,shape:ep.shape},
    envMismatch:f.env!==d.env,selectedEnv:f.env,win:{label:w.label,labels:tr.labels,hours:w.hours},
    series:{cpu:Array.from(tr.resources.cpu),mem:Array.from(tr.resources.mem),gpu:Array.from(tr.resources.gpu),gmem:Array.from(tr.resources.gmem),p95:Array.from(tr.p95),p50:Array.from(tr.p50),errRate:Array.from(tr.errRate),toRate:Array.from(tr.toRate),req:Array.from(tr.req)},
    slo:{p95:ep.slo.p95,err:ep.slo.err,p95Avg:T.p95,p95Prev:PT.p95,peakP95,peakErr,errRate:T.errRate,errPrev:PT.errRate,toRate:T.toRate,avail:100-bad,hours:hrs,okP,okE,okBoth,
      budgetUsed:ep.slo.err?bad/ep.slo.err*100:NaN,req:T.req,prevReq:PT.req,rps:T.rps,nowP95:d.p95,nowErr:d.errRate},
    history:hist,served,alerts,prevVersion:prev,canary:d.strategy==='canary'?{newPct:d.traffic,oldPct:100-d.traffic,newVersion:d.version,oldVersion:prev}:null,
    counts:{deploys30:hist.filter(h=>h.type==='deploy'&&h.ts>=t30).length,rollbacks:hist.filter(h=>h.type==='rollback').length},
    rollbackCmd:prev?'mlctl deployment rollback '+d.id+' --to '+prev:null};
};
})();
