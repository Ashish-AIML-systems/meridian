/* Meridian: data adapter. THE ONLY place pages get data from.
   Every function on M.Q (queries.js and any q_*.js) is exposed as an async M.Api method.
   Demo mode: calls resolve after a short simulated latency and can be made to fail (Settings > Data source).
   Real backend: replace this file so each M.Api.<name>(params) does fetch('/api/<name>', {...}) and resolves with the
   same shape the corresponding M.Q function returns. Pages do not need to change.

   Contract for pages:  const data = await M.Api.kpis({env, range, ws});  (they receive plain JSON-like objects.) */
(function(){
const M=window.M,Api=M.Api={};
M.apiConfig={latency:[120,320],failNext:false,mode:'demo'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
Api.install=function(){
  Object.keys(M.Q).forEach(name=>{
    if(typeof M.Q[name]!=='function'||name.charAt(0)==='_')return;
    Api[name]=async function(...args){
      const c=M.apiConfig,ms=c.latency[0]+Math.random()*(c.latency[1]-c.latency[0]);
      if(!c.instant)await sleep(ms);
      if(c.failNext){c.failNext=false;const e=new Error('Upstream request failed: 503 Service Unavailable ('+name+')');e.code=503;throw e}
      return M.Q[name](...args);
    };
  });
};
/* synchronous access for code that must run inside render (search index, etc.): demo only */
Api.sync=M.Q;
})();
