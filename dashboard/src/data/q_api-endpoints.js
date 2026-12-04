/* Queries for the API & endpoints page.
   Q.inferenceEndpoints(f)               catalogue rows for the environment (live metrics over the global range, status from the deployment)
   Q.inferenceEndpointDetail(f, param)   one endpoint: KPIs, series, SLO compliance, modelled status codes, contract example, logs, alerts */
(function(){const M=window.M,U=M.U,DB=M.DB,Q=M.Q,NH=DB.NH,H=U.H;
const arr=a=>Array.from(a);
const ENV_HOST={prod:'inference.meridian.example',staging:'staging.inference.meridian.example',dev:'dev.inference.meridian.example'};
const KIND_NAME={rest:'REST',llm:'LLM'};

function baseOf(ep,row){
  const m=DB.model(ep.model),dep=DB.deployments.find(d=>d.endpoint===ep.id)||{};
  return{id:ep.id,env:ep.env,slug:ep.slug,path:ep.path,method:ep.method,model:ep.model,modelName:m.name,modelKind:m.kind,color:m.color,framework:m.framework,
    version:dep.version||'—',kind:ep.kind,kindName:KIND_NAME[ep.kind]||ep.kind,auth:ep.auth,slo:ep.slo,rateLimit:ep.rateLimit,owner:m.owner,ownerTeam:ep.ownerTeam,inst:ep.def.inst,gpu:ep.def.inst.indexOf('gpu')===0,
    status:dep.status||'healthy',statusReason:dep.statusReason||'',replicas:ep.repl,
    req:row?row.req:0,rps:row?row.rps:0,peakRps:row?row.peakRps:0,p50:row?row.p50:NaN,p95:row?row.p95:NaN,p99:row?row.p99:NaN,errRate:row?row.errRate:0,toRate:row?row.toRate:0,
    p95Breach:row?row.sloP95Breach:false,errBreach:row?row.errRate>ep.slo.err:false};
}

Q.inferenceEndpoints=function(f){
  const sc=Q.scope(f),tr=Q.traffic(f);
  const rows=sc.endpoints.map(ep=>baseOf(ep,tr.byEndpoint.find(r=>r.id===ep.id)));
  const byStatus={healthy:0,degraded:0,other:0};rows.forEach(r=>{if(r.status==='healthy')byStatus.healthy++;else if(r.status==='degraded')byStatus.degraded++;else byStatus.other++});
  const auth={};rows.forEach(r=>auth[r.auth]=(auth[r.auth]||0)+1);
  return{f,win:{label:sc.win.label,hours:sc.win.hours},rows,totals:tr.totals,byStatus,auth,
    kinds:{rest:rows.filter(r=>r.kind==='rest').length,llm:rows.filter(r=>r.kind==='llm').length},
    breaches:rows.filter(r=>r.p95Breach||r.errBreach).length};
};

/* example values for a feature: means for numeric features, the most common category otherwise */
function exampleValue(f){
  if(f.type==='cat'){let k=0;f.probs.forEach((p,i)=>{if(p>f.probs[k])k=i});return f.cats[k]}
  const u=f.unit||'';return /txn|tickets|logins|days|months|tokens|h$|units/.test(u)||f.mean>=100?Math.round(f.mean):+f.mean.toFixed(2);
}
function buildContract(ep,m,def){
  const feats=DB.features[m.id]||[],ex={};feats.forEach(x=>ex[x.id]=exampleValue(x));
  const rid='req_'+U.hash(ep.id).toString(16).slice(0,8),ver=(DB.deployments.find(d=>d.endpoint===ep.id)||{}).version||'';
  let request,response;
  if(m.kind==='binary'){
    request={request_id:rid,features:ex};
    response={request_id:rid,model:m.id,version:ver,score:+(m.pi*.55).toFixed(4),label:'negative',threshold:.5,latency_ms:def.p50};
  }else if(m.kind==='multiclass'){
    const meta={};feats.filter(x=>x.type==='cat').forEach(x=>meta[x.id]=ex[x.id]);
    request={request_id:rid,image:{uri:'s3://line-images/L1/2026-12-04/frame-000412.jpg'},metadata:meta};
    const top=.93,rest=1-top,fr=m.freq.slice(1),fs=fr.reduce((a,b)=>a+b,0);
    response={request_id:rid,model:m.id,version:ver,predictions:m.classes.map((c,i)=>({class:c,probability:+(i===0?top:rest*fr[i-1]/fs).toFixed(3)})),top_class:m.classes[0],latency_ms:def.p50};
  }else if(m.kind==='regression'){
    request={request_id:rid,features:ex};
    const sd=m.target.sd*.3,mu=m.target.mean;
    response={request_id:rid,model:m.id,version:ver,prediction:+mu.toFixed(2),unit:m.target.unit||null,interval:{level:.9,lower:+(mu-1.64*sd).toFixed(2),upper:+(mu+1.64*sd).toFixed(2)},latency_ms:def.p50};
  }else{
    const ctx={};feats.forEach(x=>{if(x.id!=='prompt_tokens')ctx[x.id]=x.id==='attachment_present'?ex[x.id]==='yes':ex[x.id]});
    request={request_id:rid,messages:[{role:'system',content:'You draft replies for support agents. Be concise and polite.'},{role:'user',content:'My last invoice shows two charges for the same plan. Can you check?'}],context:ctx,max_new_tokens:512,temperature:.2,stream:false};
    response={id:'cmpl_'+U.hash(ep.id+'r').toString(16).slice(0,8),request_id:rid,model:m.id,version:ver,output:{text:'Thanks for flagging this. I can see two charges for the same plan and have raised a refund for the duplicate. It should reach your card in 3 to 5 working days.'},usage:{prompt_tokens:def.tin,completion_tokens:def.tout,total_tokens:def.tin+def.tout},finish_reason:'stop',latency_ms:def.p50};
  }
  const firstNum=feats.find(x=>x.type==='num'),deadline=ep.kind==='llm'?12000:Math.max(500,Math.round(ep.slo.p95*5/100)*100);
  const errors=[
    {code:400,name:'invalid_request',when:'A required field is missing or has the wrong type.',body:{error:{code:'invalid_request',message:m.kind==='llm'?'field "messages" must contain at least one user message':m.kind==='multiclass'?'field "image.uri" is required':firstNum?'feature "'+firstNum.id+'" must be a number':'invalid payload',request_id:rid}}},
    {code:401,name:'unauthenticated',when:'Credentials are missing, expired or not accepted.',body:{error:{code:'unauthenticated',message:'credentials rejected by the gateway',request_id:rid}}},
    {code:429,name:'rate_limited',when:'The caller exceeded '+ep.rateLimit+' requests per second.',body:{error:{code:'rate_limited',message:'rate limit of '+ep.rateLimit+' req/s exceeded',retry_after_ms:250,request_id:rid}}},
    {code:503,name:'unavailable',when:'No healthy replica accepted the request.',body:{error:{code:'unavailable',message:'no ready replicas for '+m.id,request_id:rid}}},
    {code:504,name:'deadline_exceeded',when:'Inference did not finish inside the gateway deadline.',body:{error:{code:'deadline_exceeded',message:'inference exceeded the '+deadline+' ms deadline',request_id:rid}}}];
  const schema=m.kind==='llm'?[{name:'messages',type:'array<{role, content}>',required:true,desc:'Conversation so far. The last message must have role "user".',example:'2 messages'},{name:'max_new_tokens',type:'integer',required:false,desc:'Upper bound on generated tokens. Default 512.',example:512},{name:'temperature',type:'number',required:false,desc:'Sampling temperature between 0 and 1. Default 0.2.',example:.2}]
    :m.kind==='multiclass'?[{name:'image.uri',type:'string',required:true,desc:'Object-store location of the frame. Image statistics such as brightness and sharpness are computed by the service.',example:'s3://line-images/…'}]:[];
  feats.forEach(x=>{if(m.kind==='multiclass'&&x.type==='num')return;if(m.kind==='llm'&&x.id==='prompt_tokens')return;
    schema.push({name:(m.kind==='binary'||m.kind==='regression'?'features.':m.kind==='llm'?'context.':'metadata.')+x.id,type:x.type==='cat'?'enum: '+x.cats.join(' | '):'number'+(x.unit?' ('+x.unit+')':''),required:m.kind!=='llm',
      desc:x.type==='cat'?'Categorical. Reference share of the most common value: '+Math.round(Math.max(...x.probs)*100)+'%.':'Reference mean '+x.mean+', sd '+x.sd+(x.unit?' '+x.unit:'')+'.',example:ex[x.id]})});
  const host='https://'+ENV_HOST[ep.env],url=host+ep.path;
  const authH=ep.auth==='mTLS'?'  --cert client.pem --key client.key \\\n':ep.auth==='API key'?'  -H "X-API-Key: $MERIDIAN_API_KEY" \\\n':'  -H "Authorization: Bearer $MERIDIAN_TOKEN" \\\n';
  const curl='curl -X POST '+url+' \\\n'+authH+'  -H "Content-Type: application/json" \\\n  -d \''+JSON.stringify(request)+'\'';
  return{request,response,errors,schema,url,host,curl,deadline,derivedNote:m.kind==='multiclass'?'Numeric image statistics (brightness, sharpness, exposure, blur) are computed by the service from the frame and are not part of the request.':m.kind==='llm'?'prompt_tokens is computed by the service from the messages.':''};
}

Q.inferenceEndpointDetail=function(f,param){
  const hit=M.byParam(DB.endpoints,param,'id');
  if(!hit)return{notFound:true,param};
  let ep=hit,moved=false;
  if(hit.env!==f.env){const alt=DB.endpoint(f.env+':'+hit.slug);if(alt){ep=alt;moved=true}else return{missingInEnv:true,param,slug:hit.slug,hitEnv:hit.env,env:f.env,siblings:DB.endpoints.filter(e=>e.slug===hit.slug).map(e=>({id:e.id,env:e.env}))}}
  const fe={env:ep.env,range:f.range,ws:'all'},m=DB.model(ep.model),def=ep.def,dep=DB.deployments.find(d=>d.endpoint===ep.id);
  const tr=Q.traffic(fe,{endpoints:[ep.id]}),row=tr.byEndpoint[0],w=tr.win,s=DB.series[ep.id],B=w.bucket;
  const T=tr.totals,P=tr.prevTotals;
  /* SLO compliance: share of hours inside each SLO, and error budget consumed */
  let hrs=0,hl=0,he=0;for(let h=w.i0;h<w.i1;h++){if(s.req[h]>0){hrs++;if(s.p95[h]<=ep.slo.p95)hl++;if(s.err[h]/s.req[h]*100<=ep.slo.err)he++}}
  const allowed=T.req*ep.slo.err/100,budgetUsed=allowed?T.err/allowed:0;
  /* peak request rate per bucket against the configured limit */
  const rpsMax=U.range(w.nb,b=>{let mx=0;for(let h=w.i0+b*B;h<w.i0+(b+1)*B;h++)if(s.req[h]>mx)mx=s.req[h];return mx/3600});
  /* modelled status codes: 5xx and timeouts are measured; 400 and 429 are estimated as fixed ratios of the 5xx count */
  const code=(req,err,to)=>{const m400=Math.round(err*.9),m429=Math.round(err*.3),c500=Math.round(err*.55),c503=err-c500;return{200:Math.max(0,req-err-to-m400-m429),400:m400,429:m429,500:c500,503:c503,504:to}};
  const codes=code(T.req,T.err,T.to),perBucket=U.range(w.nb,b=>code(tr.req[b],tr.err[b],tr.to[b]));
  const logs=DB.logs(ep.env).filter(l=>l.service===ep.slug&&(l.level==='ERROR'||l.level==='WARN')).slice(0,150).map(l=>({ts:l.ts,level:l.level,msg:l.msg,trace:l.trace}));
  const alerts=DB.alerts.filter(a=>a.endpoint===ep.id).map(a=>({id:a.id,sev:a.sev,type:a.type,title:a.title,status:a.status,ts:a.ts,owner:a.owner}));
  const base=baseOf(ep,row);
  return{f:fe,moved,fromEnv:hit.env,win:{label:w.label,hours:w.hours,bucket:B,nb:w.nb,labels:w.labels},ep:base,
    siblings:DB.endpoints.filter(e=>e.slug===ep.slug&&e.id!==ep.id).map(e=>({id:e.id,env:e.env})),
    dep:dep?{version:dep.version,strategy:dep.strategy,traffic:dep.traffic,since:dep.since,status:dep.status,reason:dep.statusReason,replicas:dep.replicas,instance:dep.instance,cpu:dep.cpu,mem:dep.mem,gpu:dep.gpu,history:dep.history.slice(0,3)}:null,
    totals:T,prev:P,row,
    series:{req:arr(tr.req),err:arr(tr.err),to:arr(tr.to),p50:arr(tr.p50),p90:arr(tr.p90),p95:arr(tr.p95),p99:arr(tr.p99),errRate:arr(tr.errRate),toRate:arr(tr.toRate),rpsMax,cpu:tr.resources.cpu,mem:tr.resources.mem,gpu:tr.resources.gpu},
    compliance:{hours:hrs,latency:hrs?hl/hrs*100:NaN,errors:hrs?he/hrs*100:NaN,budgetUsed,allowed,consumed:T.err},
    latDist:Q.latencyDistribution(fe,{endpoints:[ep.id]}),
    codes,codeSeries:{200:perBucket.map(c=>c[200]),400:perBucket.map(c=>c[400]),429:perBucket.map(c=>c[429]),500:perBucket.map(c=>c[500]),503:perBucket.map(c=>c[503]),504:perBucket.map(c=>c[504])},
    contract:buildContract(ep,m,def),logs,alerts,
    limits:{rate:ep.rateLimit,burst:ep.rateLimit*2,peak:row.peakRps,avg:row.rps,util:ep.rateLimit?row.peakRps/ep.rateLimit:0,host:ENV_HOST[ep.env]}};
};
})();
