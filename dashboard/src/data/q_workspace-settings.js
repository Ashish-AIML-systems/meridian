/* Queries for Workspace settings.
   Q.settingsOverview(f)  environments (endpoints, GPU capacity, budgets), access roster and the facts shown on the About tab
   Q.settingsImpact(f)    what the current thresholds (read from M.settings) flag right now: features by PSI severity, models by quality drop and health */
(function(){const M=window.M,U=M.U,DB=M.DB,Q=M.Q,NH=DB.NH,H=U.H;
const PERF_KEY={binary:'auc',multiclass:'macroF1',regression:'r2',llm:'quality'};
const ROLES=[{id:'viewer',name:'Viewer',desc:'Read dashboards, models, logs and reports.'},{id:'analyst',name:'Analyst',desc:'Viewer plus exports, alert acknowledgement and owner assignment.'},
  {id:'ml-engineer',name:'ML engineer',desc:'Analyst plus resolving alerts, editing thresholds and starting training runs.'},{id:'ml-deployer',name:'ML deployer',desc:'ML engineer plus deploy, promote and roll back model versions.'},{id:'admin',name:'Admin',desc:'Everything, including environments, access and API configuration.'}];
const PERMS=[['View dashboards, models, logs and reports',[1,1,1,1,1]],['Export reports and tables',[0,1,1,1,1]],['Acknowledge alerts and assign owners',[0,1,1,1,1]],['Resolve and reopen alerts',[0,0,1,1,1]],['Edit alert and drift thresholds',[0,0,1,1,1]],
  ['Start and stop training runs',[0,0,1,1,1]],['Deploy, promote or roll back a model version',[0,0,0,1,1]],['Manage environments, API configuration and access',[0,0,0,0,1]]];
const MEMBER_ROLE={'u-mo':'ml-deployer','u-si':'ml-engineer','u-lb':'ml-deployer','u-dw':'ml-engineer','u-jm':'ml-engineer','u-rt':'analyst','u-you':'ml-engineer'};

Q.settingsOverview=function(f){
  const envs=DB.ENVS.slice().reverse().map(env=>{
    const eps=DB.envEndpoints(env),deps=DB.deployments.filter(d=>d.env===env),gpuEps=eps.filter(e=>e.def.inst.indexOf('gpu')===0);
    const gpuTypes={};gpuEps.forEach(e=>{const t=e.def.inst.replace('gpu.','').toUpperCase();gpuTypes[t]=(gpuTypes[t]||0)+e.repl});
    let req24=0;eps.forEach(e=>{for(let h=NH-24;h<NH;h++)req24+=DB.series[e.id].req[h]});
    const models=new Set(eps.map(e=>e.model));
    return{id:env,name:DB.ENV_NAMES[env],endpoints:eps.length,deployments:deps.length,models:models.size,replicas:eps.reduce((a,e)=>a+e.repl,0),gpuEndpoints:gpuEps.length,gpuTypes:Object.keys(gpuTypes).map(k=>({type:k,replicas:gpuTypes[k]})),
      budget:M.settings.costDailyBudget[env],req24,openAlerts:DB.alerts.filter(a=>a.env===env&&a.status!=='resolved').length,
      instances:eps.map(e=>({slug:e.slug,model:DB.model(e.model).name,color:DB.model(e.model).color,inst:e.def.inst,gpu:e.def.inst.indexOf('gpu')===0,replicas:e.repl,rateLimit:e.rateLimit,auth:e.auth})),
      trainingGpus:env==='prod'?'Not used for training':env==='staging'?'Shared pool for candidate evaluation':'Training and experiments (T4, A10G)'};
  });
  const members=DB.people.map(p=>({id:p.id,name:p.name,team:p.team,title:p.role,role:MEMBER_ROLE[p.id]||'viewer'}));
  members.unshift({id:DB.me.id,name:DB.me.name,team:DB.me.team,title:DB.me.role,role:'ml-engineer',self:true});
  /* facts for the About tab */
  const v2=DB.offline('preferencelab-reward-v2-0-0'),v1=DB.offline('preferencelab-reward-v1-0-0');
  const runs=DB.runs.filter(r=>r.measured).map(r=>({id:r.id,name:r.name,status:r.status,final:r.final,durSec:r.durSec,note:r.note,pairs:r.hp&&r.hp.pairs,precision:r.hp&&r.hp.precision,pooling:r.hp&&r.hp.pooling,testLoss:r.testLoss,valAcc:r.valAcc}));
  const logsProd=DB.logs('prod').length;
  const about={measured:{v2,v1,runs,model:DB.model('preferencelab-reward').name,dataset:DB.model('preferencelab-reward').dataset},
    counts:{models:DB.models.length,versions:DB.versions.length,endpoints:DB.endpoints.length,deployments:DB.deployments.length,hourlyPoints:DB.endpoints.length*DB.NH*16,pipelines:DB.pipelines.length,executions:DB.executions.length,experiments:DB.experiments.length,runs:DB.runs.length,alerts:DB.alerts.length,logsProd,events:DB.events.length,days:DB.DAYS,features:Object.keys(DB.features).reduce((a,k)=>a+DB.features[k].length,0)},
    from:DB.tsH(0),to:DB.NOW};
  return{f,envs,roles:ROLES,perms:PERMS,members,about,local:{alertOverrides:Object.keys(M.Alerts?M.Alerts.store:{}).length}};
};

Q.settingsImpact=function(f){
  const S=M.settings,sc=Q.scope(f),rows=[];
  sc.models.forEach(m=>{if(m.offlineOnly)return;DB.drift(m.id,f.env).features.forEach(x=>{const v=x.psi[DB.DAYS-1];if(v===v)rows.push({model:m.name,modelId:m.id,feature:x.id,psi:v,sev:DB.psiSeverity(v,S.psiWarn,S.psiCrit)})})});
  rows.sort((a,b)=>b.psi-a.psi);
  const feat={total:rows.length,severe:rows.filter(r=>r.sev==='severe').length,moderate:rows.filter(r=>r.sev==='moderate').length};feat.none=feat.total-feat.severe-feat.moderate;
  const models=sc.models.filter(m=>!m.offlineOnly&&DB.modelEndpoint(m.id,f.env)).map(m=>{
    const key=PERF_KEY[m.kind],P=DB.perf(m.id,f.env).days,cur=DB.aggregate(m.id,P.slice(NH/24-3)),base=DB.aggregate(m.id,P.slice(NH/24-17,NH/24-3));
    const drop=cur&&base&&key&&base[key]?(1-cur[key]/base[key])*100:NaN,h=Q.modelHealth(f,m.id);
    return{id:m.id,name:m.name,color:m.color,drop,level:drop===drop?(drop>=S.perfCritPct?'critical':drop>=S.perfWarnPct?'warning':'ok'):'na',health:h.status};
  });
  const q={critical:models.filter(m=>m.level==='critical').length,warning:models.filter(m=>m.level==='warning').length,ok:models.filter(m=>m.level==='ok').length};
  const hs={healthy:models.filter(m=>m.health==='healthy').length,warning:models.filter(m=>m.health==='warning').length,critical:models.filter(m=>m.health==='critical').length};
  return{f,thresholds:{psiWarn:S.psiWarn,psiCrit:S.psiCrit,perfWarnPct:S.perfWarnPct,perfCritPct:S.perfCritPct},feat,top:rows.slice(0,10),models,q,health:hs,maxPsi:rows.length?rows[0].psi:0};
};
})();
