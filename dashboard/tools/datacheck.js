// Loads the data layer in Node (no DOM) and prints sanity numbers.
const fs=require('fs'),path=require('path');
global.window=global;
['core/util.js','data/seed.js','data/seed_ml.js'].forEach(f=>{
  const src=fs.readFileSync(path.join(__dirname,'..','src',f),'utf8');
  try{(0,eval)(src)}catch(e){console.error('FAILED in',f,e.stack.split('\n').slice(0,4).join('\n'));process.exit(1)}
});
const {U,DB}=window.M;
const t0=Date.now();
console.log('models',DB.models.length,'versions',DB.versions.length,'endpoints',DB.endpoints.length,'deployments',DB.deployments.length,'alerts',DB.alerts.length,'runs',DB.runs.length,'experiments',DB.experiments.length,'executions',DB.executions.length);
const sum=(id,k,h0,h1)=>{let s=0;for(let h=h0;h<h1;h++)s+=DB.series[id][k][h]||0;return s};
let req7=0,cost7=0;DB.envEndpoints('prod').forEach(e=>{req7+=sum(e.id,'req',DB.NH-168,DB.NH);cost7+=sum(e.id,'cfix',DB.NH-168,DB.NH)+sum(e.id,'cvar',DB.NH-168,DB.NH)});
console.log('prod requests 7d',U.compact(req7),'cost 7d',U.usd(cost7));
DB.deployments.filter(d=>d.env==='prod').forEach(d=>console.log(' dep',d.id,d.version,d.status,d.statusReason,'p95',U.ms(d.p95),'err%',d.errRate.toFixed(2)));
const ch=DB.perf('churn-predictor','prod').days;console.log(' churn d:',[150,160,165,170,175,179].map(j=>j+':'+ch[j].d.toFixed(2)).join(' '));
[DB.DI('2026-11-10'),DB.DI('2026-11-19'),DB.DI('2026-12-02'),179].forEach(j=>{const d=ch[j];console.log(' churn day',j,DB.dayLabel(j),d.version,'auc',d.auc.toFixed(3),'acc',d.accuracy.toFixed(3),'rec',d.recall.toFixed(3),'prec',d.precision.toFixed(3),'n',d.n)});
const fr=DB.perf('fraud-detector','prod').days[179];console.log(' fraud today',fr.version,'acc',fr.accuracy.toFixed(3),'prec',fr.precision.toFixed(3),'rec',fr.recall.toFixed(3),'auc',fr.auc.toFixed(3));
const dv=DB.perf('defect-vision','prod').days[179];console.log(' defect',dv.accuracy.toFixed(3),dv.macroF1.toFixed(3));
const dm=DB.perf('demand-forecaster','prod').days[179];console.log(' demand mae',dm.mae.toFixed(1),'r2',dm.r2.toFixed(3));
const su=DB.perf('support-assistant','prod').days[179];console.log(' support q',su.quality.toFixed(3),'hall%',su.hallucination.toFixed(2));
const dr=DB.drift('churn-predictor','prod');dr.features.forEach(f=>console.log('  psi churn',f.id.padEnd(22),'12-01',f.psi[DB.DI('2026-12-01')].toFixed(3),'today',f.psi[179].toFixed(3)));
const dq=DB.quality('demand-forecaster','prod');console.log(' dq demand score 11-24/25/26',[DB.DI('2026-11-24'),DB.DI('2026-11-25'),DB.DI('2026-11-26')].map(j=>dq.score[j].toFixed(1)).join(' '),'today',dq.score[179].toFixed(1));
DB.alerts.slice(0,8).forEach(a=>console.log(' ',a.id,a.sev,a.status,a.title));
console.log(' ALR-1064:',DB.alert('ALR-1064').desc);
console.log(' ALR-1022:',DB.alert('ALR-1022').title,'|',DB.alert('ALR-1066').title,'|',DB.alert('ALR-1069').title);
console.log(' preds',DB.predictions('fraud-detector','prod').length,DB.predictions('support-assistant','prod').length,DB.predictions('defect-vision','prod').length,DB.predictions('demand-forecaster','prod').length);
const off=DB.offline('preferencelab-reward-v2-0-0');console.log(' PL v2',off.pairAcc,off.loss);
console.log(' runs running',DB.runs.filter(r=>r.status==='running').map(r=>r.name+':'+(r.metric||0).toFixed(3)).join(', '));
console.log(' logs prod',DB.logs('prod').length,'ms',Date.now()-t0);
