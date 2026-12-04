/* Meridian: queries for the Training Runs page.
   Experiment runs exist in Development and Staging (run.env). Production has no experiment runs: retraining there runs as scheduled
   pipelines, so the production board is built from training-type pipeline executions (source: 'pipeline'). */
(function(){
const M=window.M,U=M.U,DB=M.DB,Q=M.Q,XK=M.XK,H=U.H;
const GPU_PIPE={T4:'T4 16GB',A10G:'A10G 24GB'};
const pipeStatus=s=>s==='success'?'completed':s;
function runBoardRow(r){
  const x=DB.experiment(r.exp),m=DB.model(r.model),def=DB.metricDefs[r.metricKey]||{label:r.metricKey};
  return{id:r.id,source:'run',name:r.name,groupId:r.exp,groupName:x?x.name:r.exp,arch:x?x.arch:'',model:r.model,modelName:m.name,modelColor:m.color,status:r.status,progress:r.progress,epochsDone:r.epochsDone,epochs:r.epochs,
    device:r.device,gpu:XK.isGpu(r.device),gpuUtil:r.gpuUtil===r.gpuUtil?r.gpuUtil:null,gpuMemGB:r.gpuMemGB===r.gpuMemGB&&r.gpuMemGB!=null?r.gpuMemGB:null,durSec:r.durSec,cost:r.cost,metric:r.metric,metricKey:r.metricKey,metricLabel:def.label,env:r.env,started:r.started,end:r.started+r.durSec*1000,error:r.error,owner:r.owner,measured:!!r.measured,note:r.note||''};
}
function pipeBoardRow(e){
  const p=DB.pipeline(e.pipeline),m=p.model?DB.model(p.model):null,gpu=!!p.gpu;
  const est=p.avgMin*60;
  return{id:e.id,source:'pipeline',name:p.name+' · '+U.date(e.start),groupId:p.id,groupName:p.name,arch:'Scheduled pipeline',model:p.model||null,modelName:m?m.name:'Platform',modelColor:m?m.color:'#8A7A7E',status:pipeStatus(e.status),
    progress:e.status==='success'?1:e.status==='running'?Math.min(.95,e.durSec/est):null,epochsDone:null,epochs:null,device:gpu?GPU_PIPE[p.gpuType]||p.gpuType:'CPU '+p.cpu+' cores',gpu,gpuUtil:null,gpuMemGB:null,durSec:e.durSec,cost:e.cost,metric:null,metricKey:null,metricLabel:'',
    env:p.env,started:e.start,end:e.start+e.durSec*1000,error:e.error,owner:p.owner,gpuHoursReported:e.gpuHours,pipelineId:p.id,trigger:e.trigger,estSec:est};
}
Q.trainingRunsBoard=function(f){
  const sc=Q.scope(f),w=sc.win,ts0=DB.NOW-w.hours*H,ids=new Set(sc.models.map(m=>m.id));
  let rows=DB.runs.filter(r=>r.env===f.env&&ids.has(r.model)&&(r.status==='running'||r.started+r.durSec*1000>=ts0||r.started>=ts0)).map(runBoardRow);
  let pipeRows=[];
  if(f.env==='prod'){
    const pids=new Set(DB.pipelines.filter(p=>p.kind==='training'&&(!p.model||ids.has(p.model))).map(p=>p.id));
    pipeRows=DB.executions.filter(e=>pids.has(e.pipeline)&&(e.status==='running'||e.start+e.durSec*1000>=ts0)).map(pipeBoardRow);
    rows=rows.concat(pipeRows);
  }
  rows.sort((a,b)=>b.started-a.started);
  const seen={};rows.forEach(r=>{seen[r.name]=(seen[r.name]||0)+1});
  rows.forEach(r=>{r.dispName=seen[r.name]>1?r.name+' ('+r.id.slice(-3)+')':r.name});
  rows.forEach(r=>{r.frac=XK.overlapFrac({started:r.started,durSec:r.durSec},ts0);r.gpuH=r.gpu?r.durSec/3600*r.frac:0;r.costR=r.cost*r.frac;r.durMin=r.durSec/60});
  const n={completed:0,running:0,failed:0,stopped:0};rows.forEach(r=>n[r.status]=(n[r.status]||0)+1);
  const gpuH=U.sum(rows.map(r=>r.gpuH)),cpuH=U.sum(rows.filter(r=>!r.gpu).map(r=>r.durSec/3600*r.frac)),spend=U.sum(rows.map(r=>r.costR));
  /* durations by group (experiment or pipeline) and by model, completed only, minutes */
  const grp=(keyFn,nameFn,colorFn)=>{const m={};rows.filter(r=>r.status==='completed'&&r.durSec>0).forEach(r=>{const k=keyFn(r);(m[k]=m[k]||{name:nameFn(r),color:colorFn(r),values:[]}).values.push(r.durMin)});return Object.keys(m).map(k=>m[k]).sort((a,b)=>U.mean(b.values)-U.mean(a.values))};
  const durByGroup=grp(r=>r.groupId,r=>r.groupName,r=>XK.HEX.mauve),durByModel=grp(r=>r.model||'platform',r=>r.modelName,r=>r.modelColor);
  const topCost=rows.filter(r=>r.cost>0).sort((a,b)=>b.cost-a.cost).slice(0,8).map(r=>({id:r.id,name:r.dispName,value:r.cost,color:r.modelColor,model:r.modelName,status:r.status}));
  const byDev={};rows.filter(r=>r.gpu).forEach(r=>{const d=byDev[r.device]||(byDev[r.device]={device:r.device,hours:0,runs:0,cost:0});d.hours+=r.gpuH;d.runs++;d.cost+=r.costR});
  const gpuDevices=Object.keys(byDev).map(k=>byDev[k]).sort((a,b)=>b.hours-a.hours);
  /* swimlanes: one lane per experiment (or pipeline) */
  const laneOrder=[];rows.forEach(r=>{if(laneOrder.indexOf(r.groupId)<0)laneOrder.push(r.groupId)});
  const lanes=laneOrder.map(id=>{const rr=rows.filter(r=>r.groupId===id);return{id,name:rr[0].groupName,color:rr[0].modelColor}});
  const bars=rows.map(r=>({row:laneOrder.indexOf(r.groupId),start:r.started,end:Math.max(Math.min(r.end,DB.NOW),r.started+60e3),status:r.status,id:r.id,name:r.dispName,durSec:r.durSec,cost:r.cost,device:r.device}));
  const minStart=rows.length?Math.min.apply(null,rows.map(r=>r.started)):ts0;
  const best=rows.filter(r=>r.source==='run'&&r.status==='completed'&&r.metric!=null&&!XK.chance(r.metricKey,r.metric)).sort((a,b)=>b.metric-a.metric)[0]||null;
  const lastPipe=pipeRows.filter(r=>r.status==='completed').sort((a,b)=>b.started-a.started)[0]||null;
  const experiments=[];rows.forEach(r=>{if(!experiments.some(e=>e.id===r.groupId))experiments.push({id:r.groupId,name:r.groupName})});
  return{rows,counts:n,total:rows.length,gpuH,cpuH,spend,durByGroup,durByModel,topCost,gpuDevices,lanes,bars,gantt:{min:Math.max(ts0,minStart-H),max:DB.NOW+H},best,lastPipe,experiments,
    mode:f.env==='prod'?'pipelines':'experiments',win:{label:w.label,hours:w.hours,ts0},running:rows.filter(r=>r.status==='running')};
};

Q.trainingRunsDetail=function(f,id){
  const r=DB.run(id);
  if(!r){
    const e=DB.executions.find(z=>z.id===id);
    if(!e)return{missing:true,id};
    const p=DB.pipeline(e.pipeline),row=pipeBoardRow(e),prev=DB.executions.filter(z=>z.pipeline===p.id&&z.start<e.start&&z.status==='success').slice(0,10);
    const avg=U.mean(prev.map(z=>z.durSec));
    return{missing:false,kind:'pipeline',row,pipeline:{id:p.id,name:p.name,kind:p.kind,schedule:p.schedule,owner:p.owner,cpu:p.cpu,mem:p.mem,gpu:p.gpu,gpuType:p.gpuType||null,model:p.model||null},avgDurSec:avg,
      diagnosis:e.error?XK.diagnose(e.error,{}):null,alert:DB.alerts.filter(a=>a.sourceKind==='pipeline'&&a.source===p.id).sort((a,b)=>Math.abs(a.ts-e.start)-Math.abs(b.ts-e.start))[0]||null};
  }
  const x=DB.experiment(r.exp),m=DB.model(r.model),run=XK.runRow(r);
  const sib=x.runIds.map(DB.run),done=sib.filter(z=>z.status==='completed'&&z.metric!=null).sort((a,b)=>b.metric-a.metric);
  const rank=r.status==='completed'&&r.metric!=null?done.findIndex(z=>z.id===r.id)+1:null;
  const eta=r.status==='running'&&r.progress>0?r.durSec*(1-r.progress)/r.progress:null;
  const siblings=sib.map(z=>({id:z.id,name:z.name,status:z.status,metric:z.metric,metricKey:z.metricKey,color:XK.runColor(x.id,z.id),current:z.id===r.id}));
  const dg=r.status==='failed'?XK.diagnose(r.error,{epoch:r.epochsDone}):null;
  const versions=DB.versions.filter(v=>v.exp===x.id).map(v=>({id:v.id,version:v.version,stage:v.stage}));
  return{missing:false,kind:'run',run,exp:{id:x.id,name:x.name,arch:x.arch,metricKey:x.metric.key,metricLabel:x.metric.label,measured:!!x.measured,dataset:x.dataset},model:{id:m.id,name:m.name,color:m.color,kind:m.kind,offlineOnly:!!m.offlineOnly},
    rank,doneCount:done.length,eta,siblings,diagnosis:dg,versions,ref:null,
    mem:r.device&&XK.isGpu(r.device)?(({'T4 16GB':16,'A10G 24GB':24,'A100 40GB':40,'Colab T4 (free)':15})[r.device]||null):null,
    hostMem:r.device==='CPU 32c'?64:null};
};
})();
