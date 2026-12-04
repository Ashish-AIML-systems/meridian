/* Queries for the log explorer. DB.logs(env) holds 72 hours of deterministic log lines; the explorer filters them client-side.
   Q.logsExplore(f) returns the lines inside min(range, 72 h), service facets and the alerts of the environment (for drawer context). */
(function(){const M=window.M,U=M.U,DB=M.DB,Q=M.Q,H=U.H;
Q.logsExplore=function(f){
  const sc=Q.scope(f),RET=72,reqHours=M.RANGES[f.range].hours,hours=Math.min(RET,reqHours),from=DB.NOW-hours*H;
  const epBySlug={};DB.envEndpoints(f.env).forEach(e=>epBySlug[e.slug]=e);
  const inScope=new Set(sc.endpoints.map(e=>e.slug));
  const keep=s=>!epBySlug[s]||inScope.has(s);                     // platform services always stay; endpoint services follow the workspace filter
  const rec=DB.logs(f.env).filter(r=>r.ts>=from&&keep(r.service)).map((r,i)=>({id:'l'+i,ts:r.ts,level:r.level,service:r.service,msg:r.msg,trace:r.trace}));
  const svc={};rec.forEach(r=>{const s=svc[r.service]||(svc[r.service]={id:r.service,count:0,error:0,warn:0,endpoint:epBySlug[r.service]?epBySlug[r.service].id:null});s.count++;if(r.level==='ERROR')s.error++;else if(r.level==='WARN')s.warn++});
  const alerts=DB.alerts.filter(a=>a.env===f.env).map(a=>({id:a.id,title:a.title,sev:a.sev,status:a.status,ts:a.ts,end:a.resolvedAt||DB.NOW,slug:a.endpoint?a.endpoint.split(':')[1]:null,source:a.source}));
  return{f,env:f.env,win:{from,to:DB.NOW,hours,requestedHours:reqHours,retention:RET,limited:reqHours>RET,label:M.RANGES[f.range].label},
    records:rec,services:Object.keys(svc).map(k=>svc[k]).sort((a,b)=>b.count-a.count),alerts};
};
})();
