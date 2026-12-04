const fs=require('fs'),path=require('path');global.window=global;
['core/util.js','data/seed.js','data/seed_ml.js','data/queries.js','adapters/api.js'].forEach(f=>{const src=fs.readFileSync(path.join(__dirname,'..','src',f),'utf8');try{(0,eval)(src)}catch(e){console.error('FAILED',f,e.stack.split('\n').slice(0,5).join('\n'));process.exit(1)}});
const {U,DB,Q}=window.M;
for(const env of ['prod','staging','dev'])for(const range of ['24h','7d','30d','90d']){
  const k=Q.kpis({env,range,ws:'all'});
  console.log(env.padEnd(8),range.padEnd(4),'models',k.models.registered,'deployed',k.deployed.now,'/',k.deployed.prev,'acc',U.pct(k.accuracy.value),'(',U.pct(k.accuracy.prev),') req',U.compact(k.requests.value),'avgLat',U.ms(k.latency.avg),'err',U.pc(k.errors.value,2),'driftAlerts',k.drift.active,'sev',k.drift.severeFeatures,'cost',U.usd(k.cost.value),'prev',U.usd(k.cost.prev));
}
const ms=Q.modelsSummary({env:'prod',range:'7d',ws:'all'});ms.forEach(m=>console.log(' ',m.id.padEnd(22),m.health.status.padEnd(9),m.health.reasons.join(' | ')));
const tr=Q.traffic({env:'prod',range:'24h',ws:'all'});console.log('24h buckets',tr.nb,'byEndpoint',tr.byEndpoint.map(e=>e.slug+':'+U.compact(e.req)).join(' '));
const c=Q.cost({env:'prod',range:'30d',ws:'ws-core'});console.log('cost ws-core 30d',U.usd(c.total),c.breakdown.map(b=>b.name+' '+U.usd(b.value)).join(', '));
