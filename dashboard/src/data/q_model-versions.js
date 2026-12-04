/* Meridian: queries for the Model Versions page. Uses the shared helpers published by q_model-registry.js as Q._mm.
   Direction of "better" is explicit per metric (higher / lower) so deltas are coloured correctly. */
(function(){const M=window.M,U=M.U,DB=M.DB,Q=M.Q,NH=DB.NH;
const ALT={regression:{key:'rmse',label:'RMSE',higher:false,dp:1},llm:{key:'hallucination',label:'Hallucination %',higher:false,dp:1}};
const OPEN_STAGES=['staging','candidate','development'];

Q.versionsList=function(f){
  const mm=Q._mm,sc=Q.scope(f),rows=[],serving={},cands=[],ledger=[];
  sc.models.forEach(m=>{
    const vs=mm.sortedVersions(m.id),def=DB.metricDefs[m.primary],higher=def?def.higher:true,alt=ALT[m.kind];
    vs.forEach((v,i)=>{
      const pv=i>0?vs[i-1]:null,s=DB.primaryScore(v.id),ps=pv?DB.primaryScore(pv.id):null,exp=DB.experiment(v.exp),off=DB.offline(v.id),poff=pv?DB.offline(pv.id):null;
      rows.push({id:v.id,model:m.id,modelName:m.name,color:m.color,kind:m.kind,ws:m.ws,version:v.version,stage:v.stage,createdAt:v.createdAt,score:s.value,scoreKey:s.key,scoreLabel:DB.primaryLabel[s.key],
        prevScore:ps?ps.value:null,prevVersion:pv?pv.version:null,higher,alt:alt?{label:alt.label,key:alt.key,higher:alt.higher,dp:alt.dp,value:off[alt.key],prev:poff?poff[alt.key]:null,unit:alt.key==='rmse'&&m.target?m.target.unit:''}:null,
        exp:v.exp,expName:exp?exp.name:v.exp,dataset:mm.parseDataset(exp,m),sizeMB:v.artifact.sizeMB,servingEnvs:mm.servingEnvs(v),measured:!!v.measured,notes:v.notes||'',offlineOnly:!!m.offlineOnly});
    });
    serving[m.id]={bars:mm.servingBars(m.id),offlineOnly:!!m.offlineOnly};
    const prod=vs.slice().reverse().find(v=>v.stage==='production');
    vs.filter(v=>OPEN_STAGES.indexOf(v.stage)>=0&&(!prod||v.createdAt>prod.createdAt)).forEach(c=>{
      const cs=DB.primaryScore(c.id),ps=prod?DB.primaryScore(prod.id):null,h=Q.modelHealth(f,m.id);
      cands.push({model:m.id,modelName:m.name,color:m.color,cand:c.version,candId:c.id,stage:c.stage,key:cs.key,label:DB.primaryLabel[cs.key],score:cs.value,prod:prod?prod.version:null,prodId:prod?prod.id:null,prodScore:ps?ps.value:null,health:h.status,reason:h.reasons[0],measured:!!c.measured});
    });
  });
  const ids=new Set(sc.models.map(m=>m.id));
  DB.deployments.filter(d=>ids.has(d.model)).forEach(d=>d.history.forEach(h=>{if(h.type==='rollback')ledger.push({ts:h.ts,env:d.env,model:d.model,modelName:DB.model(d.model).name,color:DB.model(d.model).color,from:h.from,to:h.to,reason:h.reason,by:h.by,dep:d.id})}));
  ledger.sort((a,b)=>b.ts-a.ts);
  const stages={};rows.forEach(r=>stages[r.stage]=(stages[r.stage]||0)+1);
  const servingNow=rows.filter(r=>r.servingEnvs.indexOf(f.env)>=0).length;
  cands.sort((a,b)=>(b.prodScore==null?0:(b.score-b.prodScore))-(a.prodScore==null?0:(a.score-a.prodScore)));
  return{win:sc.win,env:f.env,rows,models:sc.models.map(m=>({id:m.id,name:m.name,color:m.color,offlineOnly:!!m.offlineOnly})),serving,span:{min:DB.NOW-DB.DAYS*U.D+U.D,max:DB.NOW},
    kpis:{total:rows.length,models:sc.models.length,servingNow,open:rows.filter(r=>OPEN_STAGES.indexOf(r.stage)>=0).length,archived:rows.filter(r=>r.stage==='archived').length,rollbacks:ledger.length,rollbacks30:ledger.filter(l=>l.ts>=DB.NOW-30*U.D).length},
    stages,candidates:cands,ledger};
};

Q.versionsDetail=function(f,versionId){
  const v=DB.version(versionId);if(!v)return{missing:true,param:versionId};
  const mm=Q._mm,m=DB.model(v.model),pv=mm.prevOf(v),nv=mm.nextOf(v),exp=DB.experiment(v.exp),run=mm.bestRun(v.exp),sc=DB.primaryScore(v.id),psc=pv?DB.primaryScore(pv.id):null;
  const off=mm.offlineFor(v),poff=pv?mm.offlineFor(pv):null,defs=mm.metricDefs(m.kind),key=mm.PRIMARY_LIVE[m.kind];
  /* live metrics per environment, restricted to the days this exact version served */
  const live=[];let chart=null;
  if(!m.offlineOnly)DB.ENVS.slice().reverse().forEach(env=>{
    const P=DB.perf(m.id,env).days,idx=[];P.forEach((d,j)=>{if(d&&d.version===v.version)idx.push(j)});if(!idx.length)return;
    const agg=DB.aggregate(m.id,idx.map(j=>P[j])),vals={};defs.forEach(d=>{vals[d.key]=agg?agg[d.key]:NaN});
    live.push({env,days:idx.length,n:agg?agg.n:0,first:DB.dayEnd(idx[0]),last:DB.dayEnd(idx[idx.length-1]),values:vals,idx,P});
  });
  if(live.length){
    const pick=live.find(l=>l.env===f.env)||live.slice().sort((a,b)=>b.days-a.days)[0],j0=Math.max(0,pick.idx[0]-2),j1=Math.min(DB.DAYS-1,pick.idx[pick.idx.length-1]);
    const seen=new Set(pick.idx);
    chart={env:pick.env,requested:pick.env===f.env,key,label:DB.primaryLabel[key],labels:U.range(j1-j0+1,k=>DB.dayLabel(j0+k)),values:U.range(j1-j0+1,k=>{const j=j0+k;return seen.has(j)&&pick.P[j][key]!=null?pick.P[j][key]:NaN}),offline:off[key]};
  }
  const liveOut=live.map(l=>({env:l.env,days:l.days,n:l.n,first:l.first,last:l.last,values:l.values}));
  return{missing:false,
    v:{id:v.id,version:v.version,stage:v.stage,createdAt:v.createdAt,notes:v.notes||'',measured:!!v.measured,framework:v.framework,sizeMB:v.artifact.sizeMB,uri:v.artifact.uri,sha:v.artifact.sha,exp:v.exp,expName:exp?exp.name:v.exp},
    model:{id:m.id,name:m.name,color:m.color,kind:m.kind,primary:m.primary,primaryLabel:DB.primaryLabel[m.primary],offlineOnly:!!m.offlineOnly,measured:!!m.measured,target:m.target||null,owner:m.owner,ownerName:DB.person(m.owner).name,team:m.team},
    env:f.env,score:sc.value,scoreKey:sc.key,prevScore:psc?psc.value:null,prev:pv?{id:pv.id,version:pv.version}:null,next:nv?{id:nv.id,version:nv.version}:null,
    offline:off,prevOffline:poff,metricDefs:defs,live:liveOut,chart,servingEnvs:mm.servingEnvs(v),periods:mm.servingPeriods(m.id,v.version),
    run:run?{id:run.id,name:run.name,final:run.final,metricKey:run.metricKey,device:run.device,seed:run.seed,epochs:run.epochs,lrSchedule:run.lrSchedule,durSec:run.durSec,hp:run.hp,note:run.note||'',measured:!!run.measured}:null,
    dataset:mm.parseDataset(exp,m),pipeline:!m.offlineOnly?{id:'p-feature-refresh',name:DB.pipeline('p-feature-refresh').name}:null,
    siblings:mm.sortedVersions(m.id).map(x=>({id:x.id,version:x.version,stage:x.stage})).reverse(),
    sameModelVersions:mm.sortedVersions(m.id).length};
};
})();
