/* Meridian: queries for the Pipelines page (pipelines, training jobs, resources).
   Pipelines exist in Production only in this dataset (pipeline.env === 'prod'). Resource telemetry comes from the endpoint series
   (Q.traffic). GPU series exist only for endpoints on GPU instances; every GPU figure carries a hasGpu flag. */
(function(){
const M=window.M,U=M.U,DB=M.DB,Q=M.Q,XK=M.XK,H=U.H,NH=DB.NH;
const KIND_LABEL={data:'Data',monitoring:'Monitoring',training:'Training',batch:'Batch',evaluation:'Evaluation'};
const nextRun=p=>{const step=p.everyH*H,anchor=Date.UTC(2026,11,4,0,0)+p.offsetH*H;const n=Math.floor((DB.NOW-anchor)/step)+1;return anchor+n*step};
const pst=s=>s==='success'?'completed':s;
function nearestAlert(p,e){
  const end=e.start+e.durSec*1000;let best=null,bd=Infinity;
  DB.alerts.forEach(a=>{if(a.sourceKind!=='pipeline'||a.source!==p.id)return;const d=Math.abs(a.ts-end);if(d<bd){bd=d;best=a}});
  return best&&bd<=72*H?{id:best.id,title:best.title,status:best.status,sev:best.sev}:null;
}
function execRow(p,e){
  const failed=e.status==='failed',dg=failed?XK.diagnose(e.error,{}):null;
  return{id:e.id,pipeline:p.id,pipelineName:p.name,kind:p.kind,start:e.start,durSec:e.durSec,end:e.start+e.durSec*1000,status:e.status,error:e.error,trigger:e.trigger,cost:e.cost,gpuHours:e.gpuHours,cpuCores:e.cpuCores,memGB:e.memGB,
    diag:dg?{kind:dg.kind,title:dg.title,cause:dg.cause,steps:dg.steps}:null,alert:failed?nearestAlert(p,e):null};
}
const meanOf=a=>a.length?U.mean(a):null;

Q.pipelinesOverview=function(f){
  const sc=Q.scope(f),w=sc.win,ts0=DB.NOW-w.hours*H,ids=new Set(sc.models.map(m=>m.id)),prod=f.env==='prod';
  const pipes=prod?DB.pipelines.filter(p=>!p.model||ids.has(p.model)):[];
  const tlHours=Math.min(w.hours,168),tl0=DB.NOW-tlHours*H;
  const rows=pipes.map(p=>{
    const all=DB.executions.filter(e=>e.pipeline===p.id),inR=all.filter(e=>e.start>=ts0),prevR=all.filter(e=>e.start>=ts0-w.hours*H&&e.start<ts0);
    const fin=inR.filter(e=>e.status!=='running'),ok=fin.filter(e=>e.status==='success').length,finP=prevR.filter(e=>e.status!=='running'),okP=finP.filter(e=>e.status==='success').length;
    const last=all[0],lastOk=all.find(e=>e.status==='success');
    const m=p.model?DB.model(p.model):null;
    return{id:p.id,name:p.name,kind:p.kind,kindLabel:KIND_LABEL[p.kind]||p.kind,schedule:p.schedule,owner:p.owner,model:p.model||null,modelName:m?m.name:null,modelColor:m?m.color:null,gpu:!!p.gpu,gpuType:p.gpuType||null,cpu:p.cpu,mem:p.mem,avgMinPlan:p.avgMin,
      runs:inR.length,success:ok,failed:fin.length-ok,running:inR.filter(e=>e.status==='running').length,rate:fin.length?ok/fin.length:null,ratePrev:finP.length?okP/finP.length:null,
      avgDurSec:meanOf(fin.map(e=>e.durSec)),cost:U.sum(inR.map(e=>e.cost)),costPrev:U.sum(prevR.map(e=>e.cost)),gpuH:U.sum(inR.map(e=>e.gpuHours)),
      last:last?{id:last.id,start:last.start,status:last.status,durSec:last.durSec}:null,lastOkAt:lastOk?lastOk.start:null,next:nextRun(p),cadenceH:p.everyH,
      ribbon:all.slice(0,30).reverse().map(e=>({s:e.status,t:e.start}))};
  });
  const exInR=DB.executions.filter(e=>e.start>=ts0&&pipes.some(p=>p.id===e.pipeline));
  const fin=exInR.filter(e=>e.status!=='running'),ok=fin.filter(e=>e.status==='success').length;
  const exPrev=DB.executions.filter(e=>e.start>=ts0-w.hours*H&&e.start<ts0&&pipes.some(p=>p.id===e.pipeline)).filter(e=>e.status!=='running');
  const okPrev=exPrev.filter(e=>e.status==='success').length;
  const status={success:0,failed:0,running:0};exInR.forEach(e=>status[e.status]=(status[e.status]||0)+1);
  /* execution timeline */
  const tlRows=pipes.map(p=>p.name);
  const bars=[];DB.executions.forEach(e=>{const pi=pipes.findIndex(p=>p.id===e.pipeline);if(pi<0)return;const end=e.start+Math.max(e.durSec,60)*1000;if(end<tl0)return;bars.push({row:pi,start:Math.max(e.start,tl0),end:Math.min(end,DB.NOW),status:e.status,id:e.id,pipeline:pipes[pi].name,durSec:e.durSec,error:e.error,startReal:e.start})});
  /* failed executions */
  const failedRows=DB.executions.filter(e=>e.status==='failed'&&e.start>=ts0).map(e=>({e,p:pipes.find(p=>p.id===e.pipeline)})).filter(x=>x.p).map(x=>execRow(x.p,x.e)).sort((a,b)=>b.start-a.start);
  /* duration series per pipeline (ascending), minutes */
  const durByPipe={};pipes.forEach(p=>{durByPipe[p.id]=DB.executions.filter(e=>e.pipeline===p.id&&e.start>=ts0&&e.status!=='running').sort((a,b)=>a.start-b.start).map(e=>({t:e.start,min:e.durSec/60,status:e.status}))});
  const attention=failedRows.length?failedRows[0]:null;
  const fails=rows.filter(r=>r.failed>0).sort((a,b)=>b.failed-a.failed);
  return{env:f.env,prod,rows,win:{label:w.label,hours:w.hours,ts0},tl:{rows:tlRows,bars,min:tl0,max:DB.NOW+H,hours:tlHours},status,failedRows,durByPipe,attention,
    kpi:{pipelines:rows.length,runs:exInR.length,rate:fin.length?ok/fin.length:null,ratePrev:exPrev.length?okPrev/exPrev.length:null,avgDurSec:meanOf(fin.map(e=>e.durSec)),failed:fin.length-ok,failedPrev:exPrev.length-okPrev,cost:U.sum(exInR.map(e=>e.cost)),costPrev:U.sum(DB.executions.filter(e=>e.start>=ts0-w.hours*H&&e.start<ts0&&pipes.some(p=>p.id===e.pipeline)).map(e=>e.cost)),gpuH:U.sum(exInR.map(e=>e.gpuHours)),running:status.running},fails};
};

Q.pipelinesDetail=function(f,id){
  const p=DB.pipeline(id);if(!p)return{missing:true,id};
  const w=Q.window(f.range),ts0=DB.NOW-w.hours*H;
  if(f.env!==p.env)return{missing:false,notInEnv:true,pipeline:{id:p.id,name:p.name,env:p.env}};
  const all=DB.executions.filter(e=>e.pipeline===id),inR=all.filter(e=>e.start>=ts0),fin=inR.filter(e=>e.status!=='running'),ok=fin.filter(e=>e.status==='success');
  const durs=U.sorted(fin.map(e=>e.durSec)),m=p.model?DB.model(p.model):null;
  const rows=inR.map(e=>execRow(p,e)),alerts=DB.alerts.filter(a=>a.sourceKind==='pipeline'&&a.source===id).map(a=>({id:a.id,title:a.title,sev:a.sev,status:a.status,ts:a.ts}));
  const last=all[0];
  return{missing:false,notInEnv:false,pipeline:{id:p.id,name:p.name,kind:p.kind,kindLabel:KIND_LABEL[p.kind]||p.kind,schedule:p.schedule,owner:p.owner,cpu:p.cpu,mem:p.mem,gpu:!!p.gpu,gpuType:p.gpuType||null,model:p.model||null,modelName:m?m.name:null,avgMinPlan:p.avgMin,everyH:p.everyH,env:p.env},
    rows,alerts,next:nextRun(p),last:last?execRow(p,last):null,
    stats:{runs:inR.length,rate:fin.length?ok.length/fin.length:null,failed:fin.length-ok.length,avgDurSec:meanOf(fin.map(e=>e.durSec)),p95DurSec:durs.length?U.quantile(durs,.95):null,medianDurSec:durs.length?U.quantile(durs,.5):null,cost:U.sum(inR.map(e=>e.cost)),gpuH:U.sum(inR.map(e=>e.gpuHours))},
    series:inR.filter(e=>e.status!=='running').sort((a,b)=>a.start-b.start).map(e=>({t:e.start,min:e.durSec/60,status:e.status,id:e.id})),
    ribbon:all.slice(0,40).reverse().map(e=>({s:e.status,t:e.start,id:e.id})),win:{label:w.label}};
};

/* one execution with context (for the detail drawer) */
Q.pipelinesExecution=function(f,id){
  const e=DB.executions.find(x=>x.id===id);if(!e)return null;
  const p=DB.pipeline(e.pipeline),all=DB.executions.filter(x=>x.pipeline===p.id),ok=all.filter(x=>x.start<e.start&&x.status==='success').slice(0,10);
  const idx=all.findIndex(x=>x.id===id),m=p.model?DB.model(p.model):null;
  return Object.assign(execRow(p,e),{avgDurSec:meanOf(ok.map(x=>x.durSec)),ribbon:all.slice(Math.max(0,idx-9),idx+3).reverse().map(x=>({id:x.id,s:x.status,t:x.start})),
    pipeline:{id:p.id,name:p.name,schedule:p.schedule,kind:p.kind,kindLabel:KIND_LABEL[p.kind]||p.kind,owner:p.owner,cpu:p.cpu,mem:p.mem,gpu:!!p.gpu,gpuType:p.gpuType||null,modelName:m?m.name:null},
    pipelineAlerts:DB.alerts.filter(a=>a.sourceKind==='pipeline'&&a.source===p.id).map(a=>({id:a.id,title:a.title,status:a.status}))});
};

Q.pipelinesTraining=function(f){
  const b=Q.trainingRunsBoard(f),prod=f.env==='prod';
  const reasons={};b.rows.filter(r=>r.status==='failed'&&r.error).forEach(r=>{const dg=XK.diagnose(r.error,{});const k=dg.title;(reasons[k]=reasons[k]||{title:k,kind:dg.kind,n:0,examples:[]}).n++;if(reasons[k].examples.length<2)reasons[k].examples.push(r.name)});
  const fresh=prod?DB.pipelines.filter(p=>p.kind==='training'&&true).map(p=>{
    const all=DB.executions.filter(e=>e.pipeline===p.id),ok=all.find(e=>e.status==='success'),bad=all.find(e=>e.status==='failed');
    const ageH=ok?(DB.NOW-ok.start)/H:null,ratio=ageH!=null?ageH/p.everyH:null,m=p.model?DB.model(p.model):null;
    const lastFail=all[0]&&all[0].status==='failed'?all[0]:null;
    return{id:p.id,name:p.name,model:p.model,modelName:m?m.name:'',modelColor:m?m.color:'#8A7A7E',schedule:p.schedule,cadenceH:p.everyH,lastOkAt:ok?ok.start:null,ageH,ratio,state:ratio==null?'never':ratio>1.5?'overdue':ratio>1?'due':'on schedule',lastFailAt:bad?bad.start:null,lastFailed:!!lastFail,next:nextRun(p),avgMinPlan:p.avgMin,
      mean:meanOf(all.filter(e=>e.status==='success'&&e.start>=b.win.ts0).map(e=>e.durSec))}}):[];
  const planVsObs=prod?fresh.map(r=>({name:r.name,plan:r.avgMinPlan,obs:r.mean!=null?r.mean/60:null})).filter(r=>r.obs!=null):[];
  return{prod,counts:b.counts,total:b.total,gpuH:b.gpuH,cpuH:b.cpuH,spend:b.spend,durByGroup:b.durByGroup,durByModel:b.durByModel,rows:b.rows.slice(0,40),reasons:Object.keys(reasons).map(k=>reasons[k]).sort((a,c)=>c.n-a.n),fresh,planVsObs,running:b.running.map(r=>({id:r.id,name:r.dispName,durSec:r.durSec,progress:r.progress})),win:b.win,best:b.best,lastPipe:b.lastPipe,mode:b.mode};
};

/* ---------------------------------------------------------------- resources */
function kde(values,lo,hi,step,bw){
  const out=[],n=values.length;if(!n)return out;
  for(let y=lo;y<=hi+1e-9;y+=step){let d=0;for(let i=0;i<n;i++){const z=(y-values[i])/bw;d+=Math.exp(-.5*z*z)}out.push([+y.toFixed(2),d/(n*bw*Math.sqrt(2*Math.PI))])}
  return out;
}
const LOG_KB_PER_REQ=1.2;
Q.pipelinesResources=function(f){
  const sc=Q.scope(f),w=sc.win,eps=sc.endpoints,B=w.bucket,nb=w.nb,i0=w.i0,bs=Q._b.bsum;
  const tr=Q.traffic(f),res=tr.resources,hasGpu=res.hasGpu;
  const avgOf=a=>{const v=a.filter(x=>x===x);return v.length?U.mean(v):null},maxOf=a=>{const v=a.filter(x=>x===x);return v.length?Math.max.apply(null,v):null};
  /* per endpoint hourly utilisation */
  const perEp=eps.map(ep=>{
    const s=DB.series[ep.id],gpu=ep.def.inst.indexOf('gpu')===0,ser=k=>Array.from(s[k].slice(i0,NH)).filter(v=>v===v);
    const cpu=ser('cpu'),mem=ser('mem'),g=ser('gpu'),gm=ser('gmem'),req=U.sum(Array.from(s.req.slice(i0,NH)));
    const rate=ep.repl*ep.def.rate,cost=U.sum(Array.from(s.cfix.slice(i0,NH)))+U.sum(Array.from(s.cvar.slice(i0,NH)));
    return{id:ep.id,slug:ep.slug,model:ep.model,modelName:DB.model(ep.model).name,modelColor:DB.model(ep.model).color,instance:ep.def.inst,gpu,replicas:ep.repl,cpuAvg:avgOf(cpu),cpuPeak:maxOf(cpu),memAvg:avgOf(mem),memPeak:maxOf(mem),gpuAvg:gpu?avgOf(g):null,gpuPeak:gpu?maxOf(g):null,gmemAvg:gpu?avgOf(gm):null,
      satHours:cpu.filter(v=>v>=85).length,req,cost,costPerHour:rate};
  });
  /* GPU distribution (violin) */
  const gpuEps=perEp.filter(e=>e.gpu),gpuVals=gpuEps.map(e=>Array.from(DB.series[e.id].gpu.slice(i0,NH)).filter(v=>v===v));
  const violin=gpuEps.length?{categories:gpuEps.map(e=>e.slug),colors:gpuEps.map(e=>e.modelColor),densities:gpuVals.map(v=>kde(v,0,100,2,4)),medians:gpuVals.map(v=>U.quantile(U.sorted(v),.5)),q:gpuVals.map(v=>{const s=U.sorted(v);return[U.quantile(s,.25),U.quantile(s,.75)]}),n:gpuVals.map(v=>v.length),models:gpuEps.map(e=>e.modelName)}:null;
  /* cost by category (mirrors Q.cost classification) and the shared breakdown */
  const cost=Q.cost(f),cats={cpu:new Float64Array(nb),gpu:new Float64Array(nb),tok:new Float64Array(nb)};
  eps.forEach(ep=>{const s=DB.series[ep.id],gpu=ep.def.inst.indexOf('gpu')===0,cf=bs(s.cfix,i0,B,nb),cv=bs(s.cvar,i0,B,nb),llm=ep.def.kind==='llm';
    for(let b=0;b<nb;b++){(gpu?cats.gpu:cats.cpu)[b]+=cf[b];if(llm)cats.tok[b]+=cv[b];else(gpu?cats.gpu:cats.cpu)[b]+=cv[b]}});
  const trainS=cost.series.find(s=>s.id==='training'),storS=cost.series.find(s=>s.id==='storage');
  const catSeries=[{name:'Inference · CPU',color:'#2D4354',data:Array.from(cats.cpu)},{name:'Inference · GPU',color:'#9E6752',data:Array.from(cats.gpu)},{name:'LLM tokens',color:'#534145',data:Array.from(cats.tok)},{name:'Training and pipelines',color:'#E4A95F',data:trainS?trainS.data:[]},{name:'Storage and egress',color:'#73766A',data:storS?storS.data:[]}].filter(s=>U.sum(s.data)>0);
  /* storage (derived, cumulative, monotonic) */
  const ends=U.range(nb,b=>DB.tsH(i0+b*B+B-1)),events={art:[],ck:[]},envTl=DB.timeline[f.env]||{},seen={};
  sc.models.forEach(m=>{(envTl[m.id]||[]).forEach(seg=>{const vid=m.id+'-'+seg.version.replace(/\./g,'-'),v=DB.version(vid);if(!v||seen[vid])return;seen[vid]=1;events.art.push({ts:seg.from==null?-Infinity:seg.from,gb:v.artifact.sizeMB/1024})})});
  DB.runs.filter(r=>r.env===f.env&&sc.models.some(m=>m.id===r.model)).forEach(r=>(r.checkpoints||[]).forEach(k=>events.ck.push({ts:k.ts,gb:k.sizeMB/1024})));
  const cum=(list,t)=>U.sum(list.filter(e=>e.ts<=t).map(e=>e.gb));
  const logsCum=new Float64Array(nb);let base=0;
  eps.forEach(ep=>{const s=DB.series[ep.id].req;for(let h=0;h<i0;h++)base+=s[h]});
  const logIn=new Float64Array(nb);eps.forEach(ep=>{const r=bs(DB.series[ep.id].req,i0,B,nb);for(let b=0;b<nb;b++)logIn[b]+=r[b]});
  let run=base;for(let b=0;b<nb;b++){run+=logIn[b];logsCum[b]=run*LOG_KB_PER_REQ/1048576}
  const storage={labels:w.labels,artifacts:ends.map(t=>cum(events.art,t)),checkpoints:ends.map(t=>cum(events.ck,t)),logs:Array.from(logsCum)};
  storage.total=storage.artifacts.map((a,i)=>a+storage.checkpoints[i]+storage.logs[i]);
  const tStart=DB.tsH(i0)-H;storage.base={artifacts:cum(events.art,tStart),checkpoints:cum(events.ck,tStart),logs:base*LOG_KB_PER_REQ/1048576};
  storage.growthPerDay=(storage.total[nb-1]-storage.total[0])/Math.max(1,(w.hours-B)/24);
  /* pipeline compute consumption */
  const ts0=DB.NOW-w.hours*H,ids=new Set(sc.models.map(m=>m.id));
  const pipeCompute=f.env==='prod'?DB.pipelines.filter(p=>!p.model||ids.has(p.model)).map(p=>{const ex=DB.executions.filter(e=>e.pipeline===p.id&&e.start>=ts0);return{name:p.name,cpuH:U.sum(ex.map(e=>e.durSec/3600*e.cpuCores)),gpuH:U.sum(ex.map(e=>e.gpuHours)),memGBh:U.sum(ex.map(e=>e.durSec/3600*e.memGB)),cost:U.sum(ex.map(e=>e.cost)),runs:ex.length}}).filter(r=>r.runs):[];
  const topCpu=perEp.slice().sort((a,b)=>(b.cpuAvg||0)-(a.cpuAvg||0))[0]||null;
  return{labels:w.labels,hasGpu,endpointsN:eps.length,gpuEndpoints:gpuEps.length,
    res:{cpu:res.cpu,mem:res.mem,gpu:res.gpu,gmem:res.gmem},stats:{cpuAvg:avgOf(res.cpu),cpuPeak:maxOf(res.cpu),memAvg:avgOf(res.mem),memPeak:maxOf(res.mem),gpuAvg:avgOf(res.gpu),gpuPeak:maxOf(res.gpu),gmemAvg:avgOf(res.gmem),gmemPeak:maxOf(res.gmem)},
    perEp,violin,breakdown:cost.breakdown,prevBreakdown:cost.prevBreakdown,costTotal:cost.total,costPrev:cost.prevTotal,costPerDay:cost.perDay,budgetPerDay:cost.budgetPerDay,catSeries,storage,pipeCompute,topCpu,win:{label:w.label,bucket:B}};
};
})();
