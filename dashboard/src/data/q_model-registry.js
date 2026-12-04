/* Meridian: queries for the Model Registry page (and shared helpers for Model Versions).
   Everything is derived from M.DB so numbers agree with the other pages. Functions that start with "_" are private helpers
   (not exposed through M.Api). Metric definitions are returned as plain data: {key,label,fmt,higher,delta,dp}. */
(function(){const M=window.M,U=M.U,DB=M.DB,Q=M.Q,NH=DB.NH;

/* ---------- shared helpers (used by q_model-versions.js too) ---------- */
const SETS={
  binary:[['auc','ROC-AUC','f3',1,'pp'],['prauc','PR-AUC','f3',1,'pp'],['accuracy','Accuracy','pct',1,'pp'],['precision','Precision','pct',1,'pp'],['recall','Recall','pct',1,'pp'],['f1','F1 score','pct',1,'pp'],['fpr','False positive rate','pct',0,'pp']],
  multiclass:[['macroF1','Macro F1','f3',1,'pp'],['accuracy','Accuracy','pct',1,'pp'],['macroPrecision','Macro precision','pct',1,'pp'],['macroRecall','Macro recall','pct',1,'pp']],
  regression:[['r2','R²','f3',1,'pp'],['rmse','RMSE','num',0,'abs'],['mae','MAE','num',0,'abs'],['bias','Bias','sg',null,'abs']],
  llm:[['quality','Judge quality','f3',1,'pp'],['hallucination','Hallucination rate','pc',0,'abs'],['refusal','Refusal rate','pc',0,'abs'],['thumbsUp','Agent thumbs-up','pc',1,'abs']],
  preference:[['pairAcc','Pairwise accuracy','pct',1,'pp'],['valAcc','Validation accuracy','pct',1,'pp'],['loss','Test loss','f3',0,'abs'],['ece','Calibration error (ECE)','f3',0,'abs'],['margin','Mean reward margin','f3',1,'abs']]
};
const PRIMARY_LIVE={binary:'auc',multiclass:'macroF1',regression:'r2',llm:'quality'};
const vid=(m,v)=>m+'-'+String(v).replace(/\./g,'-');
const metricDefs=kind=>(SETS[kind]||[]).map(a=>({key:a[0],label:a[1],fmt:a[2],higher:a[3],delta:a[4]}));
const sortedVersions=mid=>DB.modelVersions(mid).slice().sort((a,b)=>a.createdAt-b.createdAt);
const prevOf=v=>{const vs=sortedVersions(v.model),i=vs.findIndex(x=>x.id===v.id);return i>0?vs[i-1]:null};
const nextOf=v=>{const vs=sortedVersions(v.model),i=vs.findIndex(x=>x.id===v.id);return i>=0&&i<vs.length-1?vs[i+1]:null};
const servingEnvs=v=>DB.ENVS.filter(e=>DB.servingVersion(v.model,e,DB.NOW)===v.version);
const parseDataset=(exp,m)=>{const s=exp?exp.dataset:m.dataset,i=s.lastIndexOf(' ');
  if(i>0&&/^\d{4}\.\d{2}-r\d+$/.test(s.slice(i+1)))return{name:s.slice(0,i),ver:s.slice(i+1),full:s};
  return{name:s,ver:m.datasetVer,full:s+' @ '+m.datasetVer}};
const bestRun=expId=>{const rs=DB.runs.filter(r=>r.exp===expId&&r.status==='completed'&&r.final!=null);return rs.length?rs.reduce((a,b)=>b.final>a.final?b:a,rs[0]):null};
const offlineFor=(v,full)=>{const o=DB.offline(v.id),keep={};Object.keys(o).forEach(k=>{if(full||(k!=='roc'&&k!=='pr'))keep[k]=o[k]});return keep};
const servingPeriods=(mid,version)=>{
  const out=[];
  DB.ENVS.slice().reverse().forEach(env=>{
    const tl=(DB.timeline[env]||{})[mid];if(!tl)return;const ep=DB.modelEndpoint(mid,env);
    tl.forEach((seg,i)=>{if(seg.version!==version)return;
      const from=seg.from!=null?seg.from:(ep?ep.startTs:DB.NOW-DB.DAYS*U.D),to=seg.to;
      const prevV=i>0?DB.version(vid(mid,tl[i-1].version)):null,thisV=DB.version(vid(mid,seg.version));
      const rollback=!!(prevV&&thisV&&prevV.createdAt>thisV.createdAt);
      const ev=(DB.deployments.find(d=>d.env===env&&d.model===mid)||{history:[]}).history.find(h=>h.ts===seg.from);
      out.push({env,from,to,open:to==null,days:((to==null?DB.NOW:to)-from)/U.D,rollback,from_version:i>0?tl[i-1].version:null,reason:ev?ev.reason:null,by:ev?ev.by:null,estimatedStart:seg.from==null});
    });
  });
  return out.sort((a,b)=>b.from-a.from);
};
/* all serving segments of a model in every environment, clipped to the 180-day window */
const servingBars=mid=>{
  const t0=DB.NOW-DB.DAYS*U.D+U.D,bars=[];
  DB.ENVS.slice().reverse().forEach((env,row)=>{
    const tl=(DB.timeline[env]||{})[mid];if(!tl)return;const ep=DB.modelEndpoint(mid,env);
    tl.forEach((seg,i)=>{
      const from=Math.max(t0,seg.from!=null?seg.from:(ep?ep.startTs:t0)),to=seg.to==null?DB.NOW:seg.to;if(to<=from)return;
      const prevV=i>0?DB.version(vid(mid,tl[i-1].version)):null,thisV=DB.version(vid(mid,seg.version));
      const rollback=!!(prevV&&thisV&&prevV.createdAt>thisV.createdAt),open=seg.to==null;
      const ev=(DB.deployments.find(d=>d.env===env&&d.model===mid)||{history:[]}).history.find(h=>h.ts===seg.from);
      bars.push({row,env,version:seg.version,versionId:vid(mid,seg.version),start:from,end:to,open,rollback,kind:rollback?'rollback':open?'current':'previous',reason:ev?ev.reason:null,by:ev?ev.by:null,fromVersion:i>0?tl[i-1].version:null});
    });
  });
  return bars;
};
Q._mm={SETS,PRIMARY_LIVE,vid,metricDefs,sortedVersions,prevOf,nextOf,servingEnvs,parseDataset,bestRun,offlineFor,servingPeriods,servingBars};

const FILES_BY_KIND={
  binary:[['feature_schema.json',.004],['signature.json',.002]],multiclass:[['labels.json',.001],['preprocess.json',.003],['signature.json',.002]],
  regression:[['scaler.json',.006],['signature.json',.002]],llm:[['adapter_config.json',.001],['tokenizer.json',3.4],['generation_config.json',.001]],preference:[['config.json',.002],['tokenizer.json',2.4],['signature.json',.002]]
};
function artifactFiles(v,m){
  const main=v.artifact.uri.split('/').pop(),out=[{name:main,sizeMB:v.artifact.sizeMB,role:'Model weights'}];
  (FILES_BY_KIND[m.kind]||[]).forEach(([n,s])=>out.push({name:n,sizeMB:s,role:/signature|schema/.test(n)?'Input and output schema':/tokenizer/.test(n)?'Tokenizer':'Configuration'}));
  out.push({name:'metrics.json',sizeMB:.003,role:'Offline evaluation'},{name:'environment.yaml',sizeMB:.001,role:'Runtime dependencies'});
  return out;
}
function expSummary(x){
  const rs=DB.runs.filter(r=>r.exp===x.id),done=rs.filter(r=>r.status==='completed'&&r.final!=null);
  const best=done.length?done.reduce((a,b)=>b.final>a.final?b:a,done[0]):null;
  return{id:x.id,name:x.name,arch:x.arch,dataset:x.dataset,created:x.createdAt,desc:x.desc,measured:!!x.measured,metricKey:x.metric.key,metricLabel:x.metric.label,
    runs:rs.length,completed:done.length,running:rs.filter(r=>r.status==='running').length,failed:rs.filter(r=>r.status==='failed'||r.status==='stopped').length,
    status:rs.some(r=>r.status==='running')?'running':rs.length&&!done.length?'failed':'completed',best:best?best.final:null,bestRun:best?best.name:null,
    versions:DB.modelVersions(x.model).filter(v=>v.exp===x.id).map(v=>v.version)};
}

/* ---------- list ---------- */
Q.registryList=function(f){
  const sc=Q.scope(f),rows=sc.models.map(m=>{
    const h=Q.modelHealth(f,m.id),vs=DB.modelVersions(m.id).slice().sort((a,b)=>b.createdAt-a.createdAt);
    const serving=DB.servingVersion(m.id,f.env,DB.NOW),cur=serving?DB.version(vid(m.id,serving)):vs[0];
    const dep=DB.deployments.filter(d=>d.model===m.id),lastDeploy=dep.reduce((a,d)=>Math.max(a,d.history.length?d.history[0].ts:0,d.since||0),0);
    const sc2=DB.primaryScore(cur.id);
    return{id:m.id,name:m.name,color:m.color,kind:m.kind,framework:m.framework,team:m.team,owner:m.owner,ownerName:DB.person(m.owner).name,task:m.task,dataset:m.dataset,datasetVer:m.datasetVer,ws:m.ws,tags:m.tags,
      measured:!!m.measured,offlineOnly:!!m.offlineOnly,version:cur.version,versionId:cur.id,stage:cur.stage,serving:!!serving,
      scoreKey:sc2.key,scoreLabel:DB.primaryLabel[sc2.key],score:sc2.value,health:{status:h.status,label:h.label,reasons:h.reasons},
      deployedEnvs:DB.ENVS.filter(e=>DB.servingVersion(m.id,e,DB.NOW)!=null),versionsCount:vs.length,
      updatedAt:Math.max(vs[0].createdAt,lastDeploy)};
  });
  const kinds={},health={};rows.forEach(r=>{kinds[r.kind]=(kinds[r.kind]||0)+1;health[r.health.status]=(health[r.health.status]||0)+1});
  return{win:sc.win,env:f.env,rows,counts:{kinds,health},total:rows.length,workspaces:U.uniq(rows.map(r=>r.ws)).length,
    serving:rows.filter(r=>r.serving).length,measured:rows.filter(r=>r.measured).length};
};

/* ---------- detail ---------- */
function liveBlock(f,m){
  const dep=DB.deployments.find(d=>d.model===m.id&&d.env===f.env),ep=DB.modelEndpoint(m.id,f.env);
  if(m.offlineOnly||!dep||!ep)return{deployed:false,env:f.env,offlineOnly:!!m.offlineOnly};
  const tr=Q.traffic(f,{endpoints:[ep.id]}),T=tr.totals,PT=tr.prevTotals,w=tr.win,P=DB.perf(m.id,f.env).days,key=PRIMARY_LIVE[m.kind];
  const cur=DB.aggregate(m.id,P.slice(w.d0,w.d1+1)),prev=DB.aggregate(m.id,P.slice(w.pd0,w.pd1+1));
  const dr=DB.drift(m.id,f.env);let maxPsi=0,maxFeature=null,severe=0,moderate=0;
  dr.features.forEach(x=>{const v=x.psi[NH/24-1];if(v===v){if(v>maxPsi){maxPsi=v;maxFeature=x.id}if(v>=M.settings.psiCrit)severe++;else if(v>=M.settings.psiWarn)moderate++}});
  return{deployed:true,env:f.env,dep:{id:dep.id,version:dep.version,status:dep.status,reason:dep.statusReason,strategy:dep.strategy,replicas:dep.replicas,traffic:dep.traffic,since:dep.since,instance:dep.instance},
    endpoint:{id:ep.id,path:ep.path,slo:ep.slo},req:T.req,prevReq:PT.req,rps:T.rps,p95:T.p95,prevP95:PT.p95,errRate:T.errRate,prevErrRate:PT.errRate,toRate:T.toRate,spark:Array.from(tr.req),
    perf:{key,label:DB.primaryLabel[key],value:cur?cur[key]:NaN,prev:prev?prev[key]:NaN,n:cur?cur.n:0},
    daily:{labels:U.range(30,k=>DB.dayLabel(NH/24-30+k)),values:P.slice(NH/24-30).map(x=>x&&x[key]!=null?x[key]:NaN)},
    drift:{maxPsi,maxFeature,severe,moderate},windowLabel:w.label};
}
Q.registryDetail=function(f,modelId){
  const m=DB.model(modelId);if(!m)return{missing:true,param:modelId};
  const health=Q.modelHealth(f,m.id),vs=sortedVersions(m.id),exps=DB.experiments.filter(x=>x.model===m.id);
  const versions=vs.map(v=>{
    const exp=DB.experiment(v.exp),pv=prevOf(v),sc=DB.primaryScore(v.id),psc=pv?DB.primaryScore(pv.id):null,run=bestRun(v.exp),ds=parseDataset(exp,m);
    const off=offlineFor(v,true),poff=pv?offlineFor(pv):null;
    const pipe=!m.offlineOnly?DB.pipelines.find(p=>p.id==='p-feature-refresh'):null,retrain=DB.pipelines.find(p=>p.model===m.id&&p.kind==='training')||null;
    const curve=run?DB.runCurves(run):null;
    return{id:v.id,version:v.version,stage:v.stage,createdAt:v.createdAt,notes:v.notes||'',measured:!!v.measured,exp:v.exp,expName:exp?exp.name:v.exp,
      dataset:ds,framework:v.framework,sizeMB:v.artifact.sizeMB,uri:v.artifact.uri,sha:v.artifact.sha,format:v.artifact.uri.split('.').pop(),servingEnvs:servingEnvs(v),
      score:sc.value,scoreKey:sc.key,prevId:pv?pv.id:null,prevVersion:pv?pv.version:null,prevScore:psc?psc.value:null,
      offline:off,prevOffline:poff,files:artifactFiles(v,m),
      config:run?{model:{id:m.id,name:m.name,version:v.version,framework:m.framework},experiment:{id:exp.id,name:exp.name,architecture:exp.arch},
        run:{id:run.id,name:run.name,status:run.status,seed:run.seed,device:run.device,epochs:run.epochs,lr_schedule:run.lrSchedule,duration_sec:Math.round(run.durSec),measured:!!run.measured},
        hyperparameters:run.hp,data:{dataset:exp.dataset},result:{metric:run.metricKey,value:run.final}}:null,
      run:run?{id:run.id,name:run.name,final:run.final,metricKey:run.metricKey,device:run.device,note:run.note||'',measured:!!run.measured}:null,
      curve:curve?{x:curve.x,train:curve.train,val:curve.val,metric:curve.metric,provenance:curve.provenance}:null,
      pipeline:pipe?{id:pipe.id,name:pipe.name,schedule:pipe.schedule,features:(DB.features[m.id]||[]).length}:null,
      retrain:retrain?{id:retrain.id,name:retrain.name,schedule:retrain.schedule}:null};
  });
  const deps=DB.deployments.filter(d=>d.model===m.id).map(d=>({id:d.id,env:d.env,version:d.version,status:d.status,reason:d.statusReason,strategy:d.strategy,traffic:d.traffic,replicas:d.replicas,since:d.since,endpoint:d.endpoint,instance:d.instance}));
  const history=[];DB.deployments.filter(d=>d.model===m.id).forEach(d=>d.history.forEach(h=>history.push(Object.assign({env:d.env,dep:d.id},h))));
  history.sort((a,b)=>b.ts-a.ts);
  const serving={};DB.ENVS.forEach(e=>{serving[e]=DB.servingVersion(m.id,e,DB.NOW)});
  const defVer=serving[f.env]?vid(m.id,serving[f.env]):versions[versions.length-1].id;
  return{missing:false,model:{id:m.id,name:m.name,color:m.color,kind:m.kind,framework:m.framework,team:m.team,owner:m.owner,ownerName:DB.person(m.owner).name,ownerRole:DB.person(m.owner).role,ws:m.ws,task:m.task,desc:m.desc,tags:m.tags,dataset:m.dataset,datasetVer:m.datasetVer,
      measured:!!m.measured,offlineOnly:!!m.offlineOnly,primary:m.primary,primaryLabel:DB.primaryLabel[m.primary],labelDelayH:m.labelDelayH,pi:m.pi,fpr:m.fpr,classes:m.classes||null,target:m.target||null,
      featureCount:(DB.features[m.id]||[]).length,nEval:m.nEval||null},
    env:f.env,win:Q.window(f.range),health:{status:health.status,label:health.label,reasons:health.reasons,drop:health.drop,maxPsi:health.maxPsi,maxFeature:health.maxFeature,severe:health.severe,moderate:health.moderate},
    versions:versions.slice().reverse(),defaultVersion:defVer,metricDefs:metricDefs(m.kind),live:liveBlock(f,m),serving,deployments:deps,history,bars:servingBars(m.id),span:{min:DB.NOW-DB.DAYS*U.D+U.D,max:DB.NOW},
    experiments:exps.map(expSummary),runs:DB.runs.filter(r=>r.model===m.id).map(r=>({id:r.id,name:r.name,exp:r.exp,status:r.status,final:r.final,metricKey:r.metricKey,note:r.note||'',measured:!!r.measured,device:r.device,started:r.started,durSec:r.durSec,hp:r.hp})),workspace:(DB.workspaces.find(w=>w.id===m.ws)||{}).name,
    registered:vs[0].createdAt};
};
})();
