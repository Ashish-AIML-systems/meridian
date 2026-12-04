/* Meridian: System Health overview. Everything is derived from M.DB so the numbers agree with other pages:
   error rates and latency from DB.series (via Q.traffic), incidents from DB.alerts, model health from Q.modelHealth,
   pipeline results from DB.executions, data quality from DB.quality, utilisation from DB.series.
   Component scores (0..100) and statuses are computed here from documented rules; thresholds: >=85 operational, >=60 degraded, else critical. */
(function(){const M=window.M,U=M.U,DB=M.DB,Q=M.Q,NH=DB.NH,H=U.H,D=U.D;
const WEIGHTS={serving:35,models:25,data:15,training:10,infra:15};
const statusOf=s=>s>=85?'healthy':s>=60?'warning':'critical';
const ev=(kind,text)=>({kind,text});
const mean=a=>{const v=a.filter(x=>x===x&&x!=null);return v.length?U.mean(v):NaN};
const NONE=(id,name,why)=>({id,name,score:NaN,status:'none',weight:WEIGHTS[id],headline:why,evidence:[ev('info',why)]});

Q.healthOverview=function(f){
  const sc=Q.scope(f),w=sc.win,tr=Q.traffic(f),ids=new Set(sc.models.map(m=>m.id)),envN=DB.ENV_NAMES[f.env];

  /* ---------- SLO compliance per endpoint (selected range) ---------- */
  const slo=tr.byEndpoint.map(e=>{
    const ep=DB.endpoint(e.id),dep=DB.deployments.find(d=>d.endpoint===e.id),m=DB.model(e.model),has=e.req>0&&e.p95===e.p95;
    const p95=has?e.p95:NaN,errRate=e.errRate,toRate=e.toRate,avail=has?100-errRate-toRate:NaN,burn=has?(errRate+toRate)/ep.slo.err:NaN;
    const p95Now=dep?dep.p95:NaN,errNow=dep?dep.errRate:NaN,nowBad=!!dep&&dep.status!=='healthy';
    const p95Eff=Math.max(has?p95:0,p95Now===p95Now?p95Now:0),errEff=Math.max(has?errRate:0,errNow===errNow?errNow:0);
    const score=has||dep?100*Math.min(1,ep.slo.p95/Math.max(p95Eff,1e-9),ep.slo.err/Math.max(errEff,1e-9)):NaN;
    const breachP=has&&p95>ep.slo.p95,breachE=has&&errRate>ep.slo.err;
    const status=!has?'none':(breachP&&breachE)||burn>1?'crit':(breachP||breachE||nowBad||burn>=.75)?'warn':'ok';
    return{id:ep.id,slug:ep.slug,path:ep.path,model:e.model,modelName:m.name,color:m.color,req:e.req,rps:e.rps,avail,p95,p95Now,sloP95:ep.slo.p95,p95Pct:has?p95/ep.slo.p95*100:NaN,errRate,toRate,errNow,sloErr:ep.slo.err,errPct:has?errRate/ep.slo.err*100:NaN,
      burn,budgetUsed:burn*100,status,nowDegraded:nowBad,reason:dep&&dep.statusReason||'',score};
  });

  /* ---------- 90-day uptime strips (daily cells from hourly series) ---------- */
  const DAYS=90,j0=DB.DAYS-DAYS,uptime=sc.endpoints.map(ep=>{
    const s=DB.series[ep.id],cells=[];let R=0,B=0,good=0,days=0;
    for(let j=j0;j<DB.DAYS;j++){
      let n=0,b=0,r=0,e=0,t=0,pw=0,pk=0;
      for(let h=j*24;h<j*24+24;h++){const q=s.req[h];if(!(q>0))continue;n++;r+=q;e+=s.err[h];t+=s.to[h];pw+=s.p95[h]*q;if(s.p95[h]>pk)pk=s.p95[h];if(s.err[h]/q*100>ep.slo.err||s.p95[h]>ep.slo.p95)b++}
      if(!n){cells.push({j,label:DB.dayLabel(j),dow:U.dow(DB.dayEnd(j)),state:'na'});continue}
      const errRate=e/r*100,p95=pw/r,state=b===0?'ok':(b>=6||errRate>2*ep.slo.err)?'crit':'warn';
      cells.push({j,label:DB.dayLabel(j),dow:U.dow(DB.dayEnd(j)),state,req:r,errRate,toRate:t/r*100,p95,peak:pk,breach:b});
      days++;if(state==='ok')good++;R+=r;B+=e+t;
    }
    const m=DB.model(ep.model);
    return{id:ep.id,slug:ep.slug,path:ep.path,model:ep.model,modelName:m.name,color:m.color,sloP95:ep.slo.p95,sloErr:ep.slo.err,cells,days,good,uptime:R?100*(1-B/R):NaN};
  });

  /* ---------- incidents, last 30 days ---------- */
  const t30=DB.NOW-30*D,al=Q.alertsFor(f).filter(a=>a.ts>=t30).sort((a,b)=>b.ts-a.ts);
  const rowOf=a=>a.sourceKind==='pipeline'?(DB.pipeline(a.source)||{name:a.source}).name:a.sourceKind==='endpoint'?a.source:(DB.model(a.source)||{name:a.source}).name;
  const incidents=al.map(a=>({id:a.id,sev:a.sev,type:a.type,title:a.title,source:rowOf(a),sourceKind:a.sourceKind,model:a.model||null,status:a.status,ts:a.ts,end:a.resolvedAt||(a.status==='resolved'?a.ts:DB.NOW),ackAt:a.ackAt,resolvedAt:a.resolvedAt,endpoint:a.endpoint||null}));
  const rowNames=[];incidents.forEach(i=>{if(rowNames.indexOf(i.source)<0)rowNames.push(i.source)});
  const ackM=incidents.filter(i=>i.ackAt).map(i=>(i.ackAt-i.ts)/6e4),resM=incidents.filter(i=>i.resolvedAt&&i.status==='resolved').map(i=>(i.resolvedAt-i.ts)/6e4);
  const open=incidents.filter(i=>i.status!=='resolved');
  const bySev={critical:0,warning:0,info:0};incidents.forEach(i=>{bySev[i.sev]=(bySev[i.sev]||0)+1});

  /* ---------- model health ---------- */
  const health=sc.models.map(m=>({m,h:Q.modelHealth(f,m.id)}));
  const tracked=health.filter(x=>x.h.status!=='offline'&&x.h.status!=='none'),cnt={healthy:0,warning:0,critical:0};tracked.forEach(x=>cnt[x.h.status]++);
  const attention=tracked.filter(x=>x.h.status!=='healthy').map(x=>({id:x.m.id,name:x.m.name,color:x.m.color,kind:x.m.kind,status:x.h.status,reasons:x.h.reasons,drop:x.h.drop,maxPsi:x.h.maxPsi,maxFeature:x.h.maxFeature,severe:x.h.severe||0,
    rank:(x.h.status==='critical'?100:50)+(x.h.drop||0)*3+(x.h.maxPsi||0)*10,serving:x.h.dep?x.h.dep.version:null})).sort((a,b)=>b.rank-a.rank);

  /* ---------- utilisation ---------- */
  const depRows=sc.deployments.map(d=>{
    const ep=DB.endpoint(d.endpoint),s=DB.series[ep.id],gpu=d.instance.indexOf('gpu')===0,res={};
    ['cpu','mem'].concat(gpu?['gpu','gmem']:[]).forEach(k=>{const a=Array.from(s[k].slice(w.i0,w.i1)).filter(v=>v===v),so=a.slice().sort((x,y)=>x-y);res[k]={mean:mean(a),p95:so.length?U.quantile(so,.95):NaN,max:so.length?so[so.length-1]:NaN}});
    const peaks=Object.keys(res).map(k=>({k,v:res[k].p95})).sort((a,b)=>b.v-a.v)[0];
    return{id:d.id,model:d.model,modelName:DB.model(d.model).name,color:DB.model(d.model).color,slug:ep.slug,res,gpu,ready:d.replicas.ready,desired:d.replicas.desired,peakKind:peaks?peaks.k:null,peak:peaks?peaks.v:NaN};
  });
  const gpuRows=depRows.filter(r=>r.gpu);
  const sat={n:depRows.length,cpu:{mean:mean(depRows.map(r=>r.res.cpu.mean)),peak:U.max(depRows.map(r=>r.res.cpu.p95))},mem:{mean:mean(depRows.map(r=>r.res.mem.mean)),peak:U.max(depRows.map(r=>r.res.mem.p95))},
    gpu:{n:gpuRows.length,mean:mean(gpuRows.map(r=>r.res.gpu.mean)),peak:U.max(gpuRows.map(r=>r.res.gpu.p95))},hot:depRows.slice().sort((a,b)=>b.peak-a.peak).slice(0,3),ready:U.sum(depRows.map(r=>r.ready)),desired:U.sum(depRows.map(r=>r.desired))};

  /* ---------- pipelines and data quality ---------- */
  const pHours=Math.max(w.hours,168),pFrom=DB.NOW-pHours*H,t30e=DB.NOW-30*D;
  const execs=(kinds,from)=>DB.executions.filter(e=>e.start>=from&&kinds.indexOf(DB.pipeline(e.pipeline).kind)>=0&&e.status!=='running');
  const dataEx=execs(['data','monitoring','batch','evaluation'],pFrom),dataFail=dataEx.filter(e=>e.status==='failed'),trainEx=execs(['training'],t30e),trainFail=trainEx.filter(e=>e.status==='failed');
  const failBy=a=>{const o={};a.forEach(e=>{const n=DB.pipeline(e.pipeline).name;o[n]=(o[n]||0)+1});return Object.keys(o).sort((x,y)=>o[y]-o[x]).map(n=>n+(o[n]>1?' ×'+o[n]:''))};
  const dq=[];sc.models.forEach(m=>{if(!(DB.features[m.id]||[]).length)return;const q=DB.quality(m.id,f.env);if(q.first==null)return;
    const arr=Array.from(q.score.slice(w.d0,w.d1+1)).filter(v=>v===v);if(!arr.length)return;const jn=DB.DAYS-1,fr=q.fresh[jn];
    dq.push({id:m.id,name:m.name,score:U.mean(arr),fresh:fr,sla:q.freshSla,freshOk:fr===fr?fr<=q.freshSla:null})});
  const dqMean=mean(dq.map(x=>x.score)),dqLow=dq.slice().sort((a,b)=>a.score-b.score)[0];
  const breaking=DB.schemaChanges.filter(s=>s.kind==='breaking'&&s.ts>=w.i0*0+DB.tsH(w.i0)&&ids.has(s.model)).length;

  /* ---------- components ---------- */
  const comps=[];
  /* 1 serving */
  if(!slo.length)comps.push(NONE('serving','Inference serving','No endpoints in '+envN+' for this workspace'));
  else{
    const ok=slo.filter(r=>r.status==='ok').length,score=mean(slo.map(r=>r.score)),worst=slo.filter(r=>r.status!=='ok').sort((a,b)=>a.score-b.score)[0],crit=slo.filter(r=>r.status==='crit').length;
    const T=tr.totals,avail=100-T.errRate-T.toRate,topBurn=slo.filter(r=>r.burn===r.burn).sort((a,b)=>b.burn-a.burn)[0];
    const evd=[ev(ok===slo.length?'ok':'warn',ok+' of '+slo.length+' endpoint'+(slo.length>1?'s':'')+' within p95 and error-rate SLOs')];
    if(worst)evd.push(ev(worst.status==='crit'?'crit':'warn',worst.slug+': '+(worst.reason||('p95 '+U.ms(worst.p95)+' against '+U.ms(worst.sloP95)+' SLO'))));
    evd.push(ev('info','Request availability '+U.pc(avail,2)+' over '+w.label.toLowerCase()+' (errors '+U.pc(T.errRate,2)+', timeouts '+U.pc(T.toRate,2)+')'));
    if(topBurn)evd.push(ev(topBurn.burn>=1?'crit':topBurn.burn>=.75?'warn':'ok','Highest error-budget use: '+topBurn.slug+' at '+U.n(topBurn.budgetUsed,0)+'%'));
    let status=statusOf(score);if(crit&&status==='healthy')status='warning';if(crit>=slo.length/2)status='critical';else if(!crit&&worst&&status==='healthy')status='warning';
    comps.push({id:'serving',name:'Inference serving',score,status,weight:WEIGHTS.serving,headline:ok===slo.length?'All endpoints within SLO':(slo.length-ok)+' of '+slo.length+' endpoints outside SLO',evidence:evd,href:'#inference-monitoring',linkLabel:'Inference monitoring'});
  }
  /* 2 models */
  if(!tracked.length)comps.push(NONE('models','Models','No deployed models in '+envN));
  else{
    const score=100*(cnt.healthy+.6*cnt.warning)/tracked.length,worst=attention[0];
    const evd=[ev(cnt.critical?'crit':cnt.warning?'warn':'ok',cnt.healthy+' healthy · '+cnt.warning+' need attention · '+cnt.critical+' critical (of '+tracked.length+' deployed)')];
    if(worst)evd.push(ev(worst.status==='critical'?'crit':'warn',worst.name+': '+worst.reasons[0]));
    if(attention[1])evd.push(ev(attention[1].status==='critical'?'crit':'warn',attention[1].name+': '+attention[1].reasons[0]));
    const excl=health.length-tracked.length;if(excl)evd.push(ev('info',excl+' model'+(excl>1?'s':'')+' not scored (offline only or not deployed in '+envN+')'));
    let status=statusOf(score);if(cnt.critical&&status==='healthy')status='warning';
    comps.push({id:'models',name:'Models',score,status,weight:WEIGHTS.models,headline:cnt.critical||cnt.warning?(cnt.critical+cnt.warning)+' of '+tracked.length+' models flagged':'All models within thresholds',evidence:evd,href:'#model-registry',linkLabel:'Model registry'});
  }
  /* 3 data pipelines and quality */
  {
    const okRate=dataEx.length?100*(1-dataFail.length/dataEx.length):NaN;
    if(!dataEx.length&&!dq.length)comps.push(NONE('data','Data pipelines and quality','No pipeline runs or quality scans in this window'));
    else{
      const parts=[okRate,dqMean].filter(v=>v===v),score=mean(parts),evd=[];
      if(dataEx.length)evd.push(ev(dataFail.length?'warn':'ok',(dataEx.length-dataFail.length)+' of '+dataEx.length+' data, monitoring and batch runs succeeded in the last '+Math.round(pHours/24)+' days'+(dataFail.length?' (failed: '+failBy(dataFail).slice(0,2).join(', ')+')':'')));
      if(dq.length)evd.push(ev(dqMean>=90?'ok':dqMean>=75?'warn':'crit','Mean data-quality score '+U.n(dqMean,1)+' of 100'+(dqLow&&dq.length>1?'; lowest '+dqLow.name+' '+U.n(dqLow.score,1):'')));
      const fr=dq.filter(x=>x.freshOk!=null),frOk=fr.filter(x=>x.freshOk).length;
      if(fr.length)evd.push(ev(frOk===fr.length?'ok':'warn','Feature freshness within SLA for '+frOk+' of '+fr.length+' models today'));
      if(breaking)evd.push(ev('warn',breaking+' breaking schema change'+(breaking>1?'s':'')+' in this window'));
      if(f.env!=='prod')evd.push(ev('info','Pipelines are shared across environments; their results are the production runs'));
      comps.push({id:'data',name:'Data pipelines and quality',score,status:statusOf(score),weight:WEIGHTS.data,headline:dataFail.length?dataFail.length+' failed pipeline run'+(dataFail.length>1?'s':''):'Pipelines and data quality healthy',evidence:evd,href:'#data-quality',linkLabel:'Data quality'});
    }
  }
  /* 4 training pipelines */
  if(!trainEx.length)comps.push(NONE('training','Training pipelines','No training runs in the last 30 days'));
  else{
    const score=100*(1-trainFail.length/trainEx.length),lastOk={};DB.executions.filter(e=>e.status==='success'&&DB.pipeline(e.pipeline).kind==='training').forEach(e=>{if(!lastOk[e.pipeline]||e.start>lastOk[e.pipeline])lastOk[e.pipeline]=e.start});
    const evd=[ev(trainFail.length?'warn':'ok',(trainEx.length-trainFail.length)+' of '+trainEx.length+' training runs succeeded in the last 30 days')];
    trainFail.slice(0,2).forEach(e=>evd.push(ev('warn',DB.pipeline(e.pipeline).name+', '+U.date(e.start)+': '+e.error)));
    const stale=Object.keys(lastOk).map(id=>({id,name:DB.pipeline(id).name,age:(DB.NOW-lastOk[id])/D})).sort((a,b)=>b.age-a.age)[0];
    if(stale)evd.push(ev('info','Longest since a successful run: '+stale.name+' ('+Math.round(stale.age)+' days)'));
    if(f.env!=='prod')evd.push(ev('info','Training pipelines run once for all environments; results are the production runs'));
    comps.push({id:'training',name:'Training pipelines',score,status:statusOf(score),weight:WEIGHTS.training,headline:trainFail.length?trainFail.length+' failed training run'+(trainFail.length>1?'s':'')+' in 30 days':'All training runs succeeded',evidence:evd,href:'#pipelines',linkLabel:'Pipelines'});
  }
  /* 5 infrastructure */
  if(!depRows.length)comps.push(NONE('infra','Infrastructure','No deployments in '+envN));
  else{
    const readyShare=sat.desired?sat.ready/sat.desired:1,pen=mean(depRows.map(r=>Math.max(0,r.peak-85)*2)),score=Math.max(0,100*readyShare-pen),hot=sat.hot[0];
    const evd=[ev(sat.ready===sat.desired?'ok':'warn',sat.ready+' of '+sat.desired+' replicas ready across '+depRows.length+' deployment'+(depRows.length>1?'s':''))];
    if(hot)evd.push(ev(hot.peak>=90?'crit':hot.peak>=75?'warn':'ok','Least headroom: '+hot.slug+' '+(hot.peakKind==='gmem'?'GPU memory':hot.peakKind==='mem'?'memory':hot.peakKind.toUpperCase())+' at '+U.n(hot.peak,0)+'% in its busiest hours'));
    evd.push(ev('info','Mean utilisation: CPU '+U.n(sat.cpu.mean,0)+'%, memory '+U.n(sat.mem.mean,0)+'%'+(sat.gpu.n?', GPU '+U.n(sat.gpu.mean,0)+'%':'; no GPU deployments in '+envN)));
    comps.push({id:'infra',name:'Infrastructure',score,status:statusOf(score),weight:WEIGHTS.infra,headline:sat.ready===sat.desired&&hot&&hot.peak<85?'Replicas ready, headroom available':'Capacity needs attention',evidence:evd,href:'#deployments',linkLabel:'Deployments'});
  }
  const live=comps.filter(c=>c.status!=='none'),wsum=U.sum(live.map(c=>c.weight)),total=wsum?U.sum(live.map(c=>c.score*c.weight))/wsum:NaN;
  const bad=live.filter(c=>c.status!=='healthy'),critN=live.filter(c=>c.status==='critical').length;
  let label=!live.length?'No data':total>=90&&!bad.length?'All systems operational':total>=75&&!critN?'Partially degraded':total>=60?'Degraded':'Major issues';
  if(live.length&&total>=90&&bad.length)label='Operational with warnings';
  const overall={score:total,label,status:!live.length?'none':critN?'critical':bad.length?'warning':'healthy',weights:WEIGHTS,
    headline:!live.length?'Nothing to assess in '+envN:bad.length?bad.map(c=>c.name).join(', ')+(bad.length>1?' need':' needs')+' attention':'Every component is inside its thresholds'};
  return{env:f.env,win:w,generatedAt:DB.NOW,overall,components:comps,slo,uptime,uptimeDays:DAYS,
    incidents:{list:incidents,rows:rowNames,open:open.length,total:incidents.length,bySev,mtta:mean(ackM),mttr:mean(resM)},attention,counts:cnt,sat};
};
})();
