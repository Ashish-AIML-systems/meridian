/* Meridian: ML-specific generators on top of seed.js.
   Consistency rules (so every page agrees):
   - Binary classifiers use a binormal score model: negatives ~ N(0,1), positives ~ N(d,1), threshold fixed by the
     model's operating FPR. AUC = Phi(d/sqrt2). Confusion counts, accuracy, precision, recall, F1, FPR, FNR, ROC and PR
     curves, prediction probabilities and the confidence histogram all come from (d, prevalence, threshold).
   - Drift is computed analytically from each feature's reference distribution and a time-varying shift, so the PSI trend,
     the distributions overlaid in charts, and the heatmap are the same numbers.
   - Quality percentages are arrays per feature per day; the null-count distribution is derived from them.
   Conventions: metrics are fractions 0..1; *_pct and rates in quality are percent numbers 0..100. Day arrays have length DAYS
   (180); entries before an environment's first deployment are NaN. */
(function(){
const M=window.M,U=M.U,DB=M.DB,T=U.parseTs,DAYS=DB.DAYS,H=U.H;
const {phi,phiInv,gauss}=U;
const DI=s=>DB.dIdx(T(s+'T12'));
const bump=(j,a,b,r)=>U.smooth((j-a+1)/(r+1))*(1-U.smooth((j-b)/(r+1)));
DB.DI=DI;
const ENV_N={prod:1,staging:.08,dev:.02};

/* ---------------------------------------------------------------- features */
const N=(id,imp,mean,sd,dr,extra)=>Object.assign({id,type:'num',importance:imp,mean,sd,drift:dr||[],sign:U.hash(id)%2?1:-1},extra||{});
const C=(id,imp,cats,probs,dr,extra)=>Object.assign({id,type:'cat',importance:imp,cats,probs,drift:dr||[],sign:U.hash(id)%2?1:-1},extra||{});
const seg=(from,o)=>Object.assign({from:DI(from),ramp:10,shift:0,sdr:1,w:0,target:null},o);
const tmp=(from,to,o)=>Object.assign({from:DI(from),to:DI(to),ramp:1,shift:0,sdr:1,w:0,target:null,temp:true},o);
DB.features={
  'fraud-detector':[
    N('txn_amount',.17,3.6,1.1,[],{unit:'ln USD'}),N('merchant_risk_score',.15,.32,.18,[seg('2026-11-29',{ramp:6,shift:.3})]),
    N('velocity_1h',.14,1.4,1.1,[tmp('2026-11-26','2026-11-28',{ramp:1,shift:1.15,sdr:1.4})],{unit:'txn'}),N('velocity_24h',.10,5.2,3.1,[],{unit:'txn'}),
    N('device_age_days',.08,240,180,[],{unit:'days'}),N('geo_distance_km',.08,2.1,1.4,[],{unit:'ln km'}),
    C('card_present',.06,['no','yes'],[.78,.22]),C('mcc_group',.05,['retail','travel','digital','dining','grocery','other'],[.28,.14,.2,.13,.15,.10]),
    N('hour_of_day',.04,13.4,5.8,[],{unit:'h'}),N('account_age_days',.05,610,420,[],{unit:'days'}),
    C('avs_match',.04,['full','partial','none'],[.71,.19,.10]),N('ip_risk_score',.04,.27,.2,[])],
  'churn-predictor':[
    N('tenure_months',.19,22,14,[seg('2026-11-22',{ramp:10,shift:.62})],{unit:'months'}),N('monthly_spend',.13,54,21,[seg('2026-11-25',{ramp:8,sdr:1.3})],{unit:'USD'}),
    N('support_tickets_30d',.21,1.3,1.4,[seg('2026-11-18',{ramp:12,shift:1.0})],{unit:'tickets'}),N('logins_7d',.12,4.6,3.2,[],{unit:'logins'}),
    C('plan_tier',.08,['basic','plus','pro','enterprise','basic-plus'],[.45,.30,.20,.04,.01],[seg('2026-11-20',{ramp:9,w:.32,target:[.28,.22,.12,.03,.35]})]),
    C('contract_type',.07,['monthly','annual','multi-year'],[.58,.35,.07]),N('nps_last',.06,31,28,[]),C('discount_active',.05,['no','yes'],[.81,.19]),
    N('device_count',.04,2.4,1.3,[]),N('payment_failures_90d',.05,.4,.8,[])],
  'demand-forecaster':[
    N('price_index',.12,1.0,.06,[]),C('promo_flag',.17,['no','yes'],[.83,.17],[seg('2026-11-24',{ramp:5,w:.55,target:[.55,.45]})]),
    N('temperature_c',.09,9,8,[seg('2026-09-20',{ramp:75,shift:.38})],{unit:'°C'}),N('lag_7d_sales',.24,540,210,[],{unit:'units'}),N('lag_28d_sales',.15,535,205,[],{unit:'units'}),
    C('holiday_flag',.07,['no','yes'],[.94,.06],[seg('2026-11-25',{ramp:4,w:.28,target:[.7,.3]})]),N('stock_level',.05,1200,480,[]),N('competitor_price_idx',.06,1.01,.07,[]),
    C('region',.05,['north','south','east','west','central'],[.24,.21,.22,.19,.14])],
  'support-assistant':[
    N('prompt_tokens',.26,640,310,[seg('2026-11-27',{ramp:8,shift:.40,sdr:1.08})],{unit:'tokens'}),N('conversation_turns',.18,3.2,2.1,[]),
    C('ticket_category',.22,['billing','technical','account','shipping'],[.31,.38,.17,.14]),
    C('language',.12,['en','de','fr','other'],[.81,.08,.06,.05],[seg('2026-12-01',{ramp:3,w:.18,target:[.70,.14,.09,.07]})]),
    C('customer_tier',.12,['free','paid','enterprise'],[.52,.38,.10]),C('attachment_present',.10,['no','yes'],[.87,.13])],
  'defect-vision':[
    N('image_brightness',.16,118,22,[seg('2026-11-10',{ramp:15,shift:.4})]),N('image_sharpness',.19,.72,.09,[]),N('exposure_ms',.08,8,1.4,[],{unit:'ms'}),
    C('camera_id',.15,['C1','C2','C3','C4'],[.33,.33,.31,.03],[seg('2026-11-10',{ramp:6,w:.25,target:[.20,.20,.20,.40]})]),
    C('part_family',.17,['housing','bracket','panel','shaft'],[.31,.27,.24,.18]),C('line_id',.10,['L1','L2','L3'],[.4,.35,.25]),N('blur_index',.15,.21,.08,[])],
  'price-elasticity':[
    N('base_price',.22,42,18,[],{unit:'USD'}),N('competitor_idx',.15,1.0,.08,[]),N('seasonality_idx',.14,1.0,.12,[seg('2026-11-15',{ramp:20,shift:.3})]),
    C('category',.13,['grocery','home','beauty','apparel','toys','other'],[.26,.2,.16,.18,.11,.09]),N('inventory_days',.12,38,21,[],{unit:'days'}),
    C('channel',.10,['web','app','store'],[.52,.33,.15]),N('margin_pct',.14,31,9,[],{unit:'%'})],
  'preferencelab-reward':[]
};
DB.feature=(m,id)=>(DB.features[m]||[]).find(f=>f.id===id);
const driftAt=(f,j)=>{let mu=0,sdr=1,w=0,target=null;f.drift.forEach(s=>{const t=s.temp?bump(j,s.from,s.to,s.ramp):U.smooth((j-s.from)/s.ramp);mu+=s.shift*t;sdr*=1+(s.sdr-1)*t;w+=s.w*t;if(s.target)target=s.target});return{mu,sdr,w,target}};
DB.driftAt=driftAt;

/* ---------------------------------------------------------------- serving helpers */
DB.modelEndpoint=(model,env)=>DB.endpoints.find(e=>e.model===model&&e.env===env)||null;
DB.firstDay=(model,env)=>{const tl=(DB.timeline[env]||{})[model];if(!tl)return null;return tl[0].from==null?0:Math.max(0,DB.dIdx(tl[0].from))};
DB.dailyReq=(model,env)=>{const ep=DB.modelEndpoint(model,env);const out=new Float64Array(DAYS);if(!ep)return out;const s=DB.series[ep.id].req;for(let j=0;j<DAYS;j++){let a=0;for(let h=j*24;h<j*24+24;h++)a+=s[h];out[j]=a}return out};

/* ---------------------------------------------------------------- binormal model */
const ops=(d,fpr)=>{const t=phiInv(1-fpr);return{t,tpr:1-phi(t-d),fpr}};
DB.dFromAuc=a=>Math.SQRT2*phiInv(U.clamp(a,.501,.9995));
DB.aucFromD=d=>phi(d/Math.SQRT2);
DB.rocCurve=(d,n=90)=>{const out=[];for(let i=0;i<=n;i++){const t=(d+5)-(d+10)*i/n;out.push([+(1-phi(t)).toFixed(5),+(1-phi(t-d)).toFixed(5),+t.toFixed(3)])}return out};
DB.prCurve=(d,pi,n=90)=>{const out=[];for(let i=0;i<=n;i++){const t=(d+5)-(d+10)*i/n;const fpr=1-phi(t),tpr=1-phi(t-d);const den=pi*tpr+(1-pi)*fpr;out.push([+tpr.toFixed(5),+(den>0?pi*tpr/den:1).toFixed(5),+t.toFixed(3)])}return out};
DB.prAuc=(d,pi)=>{const c=DB.prCurve(d,pi,120);let a=0;for(let i=1;i<c.length;i++)a+=(c[i][0]-c[i-1][0])*(c[i][1]+c[i-1][1])/2;return a};
function conf(n,pi,tpr,fpr,r){
  const nP=Math.round(n*pi),nN=n-nP;
  const tp=U.clamp(Math.round(nP*tpr+gauss(r)*Math.sqrt(Math.max(1,nP*tpr*(1-tpr)))),0,nP);
  const fp=U.clamp(Math.round(nN*fpr+gauss(r)*Math.sqrt(Math.max(1,nN*fpr*(1-fpr)))),0,nN);
  return{tp,fp,fn:nP-tp,tn:nN-fp};
}
DB.clfMetrics=c=>{const n=c.tp+c.fp+c.fn+c.tn,prec=c.tp/Math.max(1,c.tp+c.fp),rec=c.tp/Math.max(1,c.tp+c.fn);return{n,accuracy:(c.tp+c.tn)/n,precision:prec,recall:rec,f1:2*prec*rec/Math.max(1e-9,prec+rec),fpr:c.fp/Math.max(1,c.fp+c.tn),fnr:c.fn/Math.max(1,c.fn+c.tp)}};

/* multiclass */
const AFF={ok:[0,.5,.2,.1,.2],scratch:[.45,0,.15,.3,.1],dent:[.4,.2,0,.3,.1],crack:[.25,.45,.25,0,.05],discoloration:[.6,.1,.05,.25,0]};
const ERR0=[.02,.12,.14,.18,.12];
function multiMatrix(m,acc,n,kScale,r){
  const cl=m.classes,K=cl.length,sumE=m.freq.reduce((a,f,i)=>a+f*ERR0[i],0),k=(1-acc)/sumE*kScale;
  const mat=cl.map(()=>Array(K).fill(0));
  cl.forEach((c,i)=>{const ni=Math.round(n*m.freq[i]);const rec=U.clamp(1-k*ERR0[i]+gauss(r)*.004,.4,.999);const diag=Math.round(ni*rec);mat[i][i]=diag;const miss=ni-diag;let left=miss;AFF[c].forEach((a,j)=>{if(j!==i&&a>0){const x=Math.round(miss*a);mat[i][j]=x;left-=x}});mat[i][(i+1)%K===i?0:(i===0?1:0)]+=left});
  return mat;
}
DB.multiMetrics=(mat,classes)=>{
  const K=classes.length,rowSum=mat.map(r=>U.sum(r)),colSum=classes.map((_,j)=>mat.reduce((a,r)=>a+r[j],0)),n=U.sum(rowSum),diag=mat.reduce((a,r,i)=>a+r[i],0);
  const per=classes.map((c,i)=>{const p=mat[i][i]/Math.max(1,colSum[i]),rc=mat[i][i]/Math.max(1,rowSum[i]);return{cls:c,precision:p,recall:rc,f1:2*p*rc/Math.max(1e-9,p+rc),support:rowSum[i]}});
  return{n,accuracy:diag/n,macroPrecision:U.mean(per.map(p=>p.precision)),macroRecall:U.mean(per.map(p=>p.recall)),macroF1:U.mean(per.map(p=>p.f1)),perClass:per,matrix:mat,classes};
};

/* ---------------------------------------------------------------- live performance per model/env/day */
const PERF_FX={
  'churn-predictor':j=>({dd:-.34*U.smooth((j-DI('2026-11-20'))/14)}),
  'fraud-detector':j=>({dd:-.34*bump(j,DI('2026-11-26'),DI('2026-11-28'),1)}),
  'demand-forecaster':j=>({sdm:1+.34*bump(j,DI('2026-11-25'),DI('2026-11-26'),.3)+(j===DI('2026-11-06')?.5:0)}),
  'support-assistant':j=>({dq:-.012*bump(j,DI('2026-12-03'),DI('2026-12-04'),.5)-.028*bump(j,DI('2026-11-27'),DI('2026-11-27'),.3)}),
  'defect-vision':j=>({dk:.14*U.smooth((j-DI('2026-11-12'))/16)})
};
const _perf={};
DB.perf=function(modelId,env){
  const key=modelId+'|'+env;if(_perf[key])return _perf[key];
  const m=DB.model(modelId),r=U.rng('perf-'+key),days=new Array(DAYS).fill(null),fxf=PERF_FX[modelId]||(()=>({}));
  const nBase=m.nEval*(ENV_N[env]||1);
  for(let j=0;j<DAYS;j++){
    const ver=DB.dayVersion(modelId,env,j);if(!ver||m.offlineOnly)continue;
    const v=DB.version(modelId+'-'+ver.replace(/\./g,'-')),fx=fxf(j),n=Math.max(m.kind==='regression'?20:60,Math.round(nBase*(.82+.36*r())));
    const day={j,ts:DB.dayEnd(j),version:ver,n};
    if(m.kind==='binary'){
      const d=DB.dFromAuc(v.q)-.04+(fx.dd||0)+gauss(r)*.015,o=ops(d,m.fpr),c=conf(n,m.pi,o.tpr,m.fpr,r),mm=DB.clfMetrics(c);
      Object.assign(day,c,mm,{d,auc:U.clamp(DB.aucFromD(d)+gauss(r)*.12/Math.sqrt(Math.max(30,n*m.pi*(1-m.pi))),.5,.999),prauc:DB.prAuc(d,m.pi)+gauss(r)*.004});
    }else if(m.kind==='multiclass'){
      const mat=multiMatrix(m,v.q-.004,n,1+(fx.dk||0),r),mm=DB.multiMetrics(mat,m.classes);
      Object.assign(day,{matrix:mat},{accuracy:mm.accuracy,macroPrecision:mm.macroPrecision,macroRecall:mm.macroRecall,macroF1:mm.macroF1});
    }else if(m.kind==='regression'){
      const sd=v.q*(fx.sdm||1)*(1+gauss(r)*.025),bias=(m.target.sd*.015)*gauss(r),mse=sd*sd+bias*bias;
      Object.assign(day,{sigma:sd,bias,mse,rmse:Math.sqrt(mse),mae:.7979*sd*(1+gauss(r)*.02),r2:1-mse/(m.target.sd*m.target.sd)});
    }else if(m.kind==='llm'){
      const q=U.clamp(v.q-.01+(fx.dq||0)+gauss(r)*.008,.5,.99);
      Object.assign(day,{quality:q,hallucination:U.clamp((1-q)*17+gauss(r)*.25,.4,20),refusal:U.clamp(1.4+gauss(r)*.2,.3,4),thumbsUp:U.clamp(46+55*(q-.6)+gauss(r)*1.2,30,92)});
    }
    days[j]=day;
  }
  return _perf[key]={model:modelId,env,kind:m.kind,days};
};
/* aggregate a list of day records (non-null) into one metrics object */
DB.aggregate=function(modelId,list){
  const m=DB.model(modelId),L=list.filter(Boolean);if(!L.length)return null;
  const wm=(k)=>{let s=0,w=0;L.forEach(x=>{if(x[k]===x[k]){s+=x[k]*x.n;w+=x.n}});return w?s/w:NaN};
  const n=U.sum(L.map(x=>x.n));
  if(m.kind==='binary'){const c=L.reduce((a,x)=>({tp:a.tp+x.tp,fp:a.fp+x.fp,fn:a.fn+x.fn,tn:a.tn+x.tn}),{tp:0,fp:0,fn:0,tn:0});return Object.assign({n},c,DB.clfMetrics(c),{auc:wm('auc'),prauc:wm('prauc'),d:wm('d')})}
  if(m.kind==='multiclass'){const K=m.classes.length,mat=m.classes.map((_,i)=>m.classes.map((_,j)=>U.sum(L.map(x=>x.matrix[i][j]))));return Object.assign({n},DB.multiMetrics(mat,m.classes))}
  if(m.kind==='regression'){const mse=wm('mse'),sd=Math.sqrt(wm('sigma')**2);return{n,mse,rmse:Math.sqrt(mse),mae:wm('mae'),r2:1-mse/(m.target.sd**2),bias:wm('bias'),sigma:sd}}
  if(m.kind==='llm')return{n,quality:wm('quality'),hallucination:wm('hallucination'),refusal:wm('refusal'),thumbsUp:wm('thumbsUp')};
  return{n};
};
/* offline evaluation of a version on its holdout set (fixed n); includes curves for binary models */
const _off={};
DB.offline=function(versionId){
  if(_off[versionId])return _off[versionId];
  const v=DB.version(versionId),m=DB.model(v.model),r=U.rng('off-'+versionId),n=m.kind==='regression'?1200:m.kind==='llm'?800:20000;let o={n};
  if(m.kind==='binary'){const d=DB.dFromAuc(v.q),op=ops(d,m.fpr),c=conf(n,m.pi,op.tpr,m.fpr,r);o=Object.assign({d,auc:DB.aucFromD(d),prauc:DB.prAuc(d,m.pi),roc:DB.rocCurve(d),pr:DB.prCurve(d,m.pi),op},c,DB.clfMetrics(c))}
  else if(m.kind==='multiclass'){const mat=multiMatrix(m,v.q,n,1,r);o=Object.assign({n},DB.multiMetrics(mat,m.classes))}
  else if(m.kind==='regression'){const sd=v.q,mse=sd*sd;o={n,sigma:sd,mse,rmse:sd,mae:.7979*sd,r2:1-mse/(m.target.sd**2),bias:0}}
  else if(m.kind==='llm'){o={n,quality:v.q,hallucination:(1-v.q)*17,refusal:1.4,thumbsUp:46+55*(v.q-.6)}}
  else if(m.kind==='preference'){
    if(v.version==='v2.0.0')o={n:2339,pairAcc:.6618,valAcc:.686,loss:.598,ece:.021,margin:.44,baselineLonger:.601,measured:true};
    else o={n:2339,pairAcc:.483,loss:.6931,ece:null,margin:0,baselineLonger:.601,measured:true};
  }
  return _off[versionId]=o;
};
/* primary evaluation score for a version (shown in the registry) */
DB.primaryScore=versionId=>{const v=DB.version(versionId),m=DB.model(v.model),o=DB.offline(versionId);const k=m.primary;return{key:k,value:o[k]!=null?o[k]:null}};
DB.primaryLabel={auc:'ROC-AUC',macroF1:'Macro F1',r2:'R²',quality:'Judge quality',pairAcc:'Pairwise accuracy'};

/* residual histogram and scatter for regression models */
DB.residualHist=function(modelId,env,j0,j1){
  const m=DB.model(modelId),P=DB.perf(modelId,env),list=P.days.slice(j0,j1+1).filter(Boolean);
  const agg=DB.aggregate(modelId,list);if(!agg)return null;
  const sd=agg.sigma||agg.rmse,b=agg.bias||0,bins=[],edges=[];const k=24,lo=-4*sd+b,hi=4*sd+b,w=(hi-lo)/k;
  for(let i=0;i<k;i++){const a=lo+i*w,c=a+w;edges.push(+((a+c)/2).toFixed(2));bins.push(Math.round(agg.n*(phi((c-b)/sd)-phi((a-b)/sd))))}
  return{centers:edges,counts:bins,sigma:sd,bias:b,n:agg.n};
};
DB.scatter=function(modelId,env,j,n=240){
  const m=DB.model(modelId),P=DB.perf(modelId,env),d=P.days[j]||P.days.filter(Boolean).slice(-1)[0];if(!d)return[];
  const r=U.rng('sc-'+modelId+env+j),out=[];
  for(let i=0;i<n;i++){const a=m.target.mean+m.target.sd*gauss(r);const resid=d.sigma*gauss(r)+d.bias;out.push([+a.toFixed(3),+(a+resid).toFixed(3)])}
  return out;
};

/* ---------------------------------------------------------------- drift */
const D10=Array.from({length:9},(_,i)=>phiInv((i+1)/10));
function psiNum(mu,sdr){
  const edges=[-Infinity].concat(D10,[Infinity]);let psi=0,kl=0,js=0;const pr=.1;
  for(let i=0;i<10;i++){const a=edges[i],b=edges[i+1];let pc=phi((b-mu)/sdr)-phi((a-mu)/sdr);pc=Math.max(pc,1e-4);psi+=(pc-pr)*Math.log(pc/pr);kl+=pc*Math.log(pc/pr);const mix=(pc+pr)/2;js+=.5*pc*Math.log2(pc/mix)+.5*pr*Math.log2(pr/mix)}
  return{psi,kl,js};
}
function psiCat(p,q){let psi=0,kl=0,js=0;for(let i=0;i<p.length;i++){const pc=Math.max(q[i],1e-4),pr=Math.max(p[i],1e-4);psi+=(pc-pr)*Math.log(pc/pr);kl+=pc*Math.log(pc/pr);const mix=(pc+pr)/2;js+=.5*pc*Math.log2(pc/mix)+.5*pr*Math.log2(pr/mix)}return{psi,kl,js}}
const catProbs=(f,st)=>{if(!st.target||st.w<=0)return f.probs.slice();const p=f.probs.map((x,i)=>x*(1-st.w)+st.target[i]*st.w);const s=U.sum(p);return p.map(x=>x/s)};
const ksNum=(mu,sdr)=>{let d=0;for(let z=-5;z<=5;z+=.1){const x=Math.abs(phi((z-mu)/sdr)-phi(z));if(x>d)d=x}return d};
const chiP=(x,k)=>{if(k<1)return 1;const z=(Math.pow(x/k,1/3)-(1-2/(9*k)))/Math.sqrt(2/(9*k));return 1-phi(z)};
const _drift={};
DB.drift=function(modelId,env){
  const key=modelId+'|'+env;if(_drift[key])return _drift[key];
  const fs=DB.features[modelId]||[],first=DB.firstDay(modelId,env),r=U.rng('drift-'+key),nDay=DB.dailyReq(modelId,env);
  const rows=fs.map(f=>{
    const psi=new Float32Array(DAYS).fill(NaN),kl=new Float32Array(DAYS).fill(NaN),js=new Float32Array(DAYS).fill(NaN),ks=new Float32Array(DAYS).fill(NaN),ksP=new Float32Array(DAYS).fill(NaN),chi=new Float32Array(DAYS).fill(NaN),chiP_=new Float32Array(DAYS).fill(NaN);
    for(let j=0;j<DAYS;j++){
      if(first==null||j<first)continue;
      const st=driftAt(f,j),noise=Math.abs(gauss(r))*(env==='prod'?.0025:.006),n=Math.max(50,nDay[j]);
      if(f.type==='num'){const o=psiNum(st.mu+gauss(r)*.012,st.sdr*(1+gauss(r)*.006));psi[j]=o.psi+noise;kl[j]=o.kl+noise*.5;js[j]=o.js+noise*.3;const D=ksNum(st.mu,st.sdr);ks[j]=D;const neff=1e5*n/(1e5+n);ksP[j]=U.clamp(2*Math.exp(-2*neff*D*D),0,1)}
      else{const q=catProbs(f,st);const o=psiCat(f.probs,q);psi[j]=o.psi+noise;kl[j]=o.kl+noise*.5;js[j]=o.js+noise*.3;let x=0;for(let i=0;i<q.length;i++){const e=Math.max(f.probs[i],1e-4);x+=(q[i]-f.probs[i])**2/e}x*=n;chi[j]=x;chiP_[j]=chiP(x,f.cats.length-1)}
    }
    return{id:f.id,type:f.type,psi,kl,js,ks,ksP,chi,chiP:chiP_};
  });
  return _drift[key]={model:modelId,env,first,features:rows};
};
DB.psiSeverity=(psi,warn=.1,crit=.25)=>psi!==psi?'na':psi>=crit?'severe':psi>=warn?'moderate':'none';
/* reference vs current distribution for one feature on one day: numeric -> 24 bins on standardised axis, categorical -> categories */
DB.featureDist=function(modelId,featureId,j,env){
  const f=DB.feature(modelId,featureId);if(!f)return null;const st=driftAt(f,j),n=DB.dailyReq(modelId,env||'prod')[j];
  if(f.type==='cat'){const cur=catProbs(f,st);return{type:'cat',labels:f.cats,ref:f.probs.slice(),cur,nRef:100000,nCur:Math.round(n)}}
  const k=24,labels=[],ref=[],cur=[];
  for(let i=0;i<k;i++){const a=-4+8*i/k,b=-4+8*(i+1)/k;labels.push(+(f.mean+f.sd*(a+b)/2).toFixed(2));ref.push(phi(b)-phi(a));cur.push(phi((b-st.mu)/st.sdr)-phi((a-st.mu)/st.sdr))}
  return{type:'num',labels,ref,cur,mu:st.mu,sdr:st.sdr,nRef:100000,nCur:Math.round(n),unit:f.unit||''};
};

/* ---------------------------------------------------------------- data quality */
const DQ_FX=[
  {model:'demand-forecaster',feature:'promo_flag',from:'2026-11-25',to:'2026-11-26',missing:17.5},
  {model:'fraud-detector',feature:'merchant_risk_score',from:'2026-10-19',to:'2026-10-20',oor:22},
  {model:'churn-predictor',feature:'tenure_months',from:'2026-11-24',to:'2026-11-24',missing:3.4},
  {model:'support-assistant',feature:'language',from:'2026-12-02',to:'2026-12-03',missing:2.2}
];
DB.schemaChanges=[
  {model:'demand-forecaster',ts:T('2026-11-25T03'),kind:'breaking',text:'Column promo_flag renamed upstream; promo_depth added. Nulls received for 22 h.'},
  {model:'fraud-detector',ts:T('2026-10-19T06'),kind:'breaking',text:'merchant_risk_score rescaled 0–1 → 0–100 by the feature store, then reverted.'},
  {model:'support-assistant',ts:T('2026-11-12T08'),kind:'additive',text:'Column attachment_present added.'},
  {model:'defect-vision',ts:T('2026-11-10T08'),kind:'additive',text:'New category value camera_id = C4 (camera onboarded).'},
  {model:'churn-predictor',ts:T('2026-11-20T09'),kind:'additive',text:'New category value plan_tier = basic-plus.'}
];
const FRESH={'fraud-detector':[2,15],'churn-predictor':[95,360],'demand-forecaster':[190,720],'support-assistant':[5,30],'defect-vision':[3,15],'price-elasticity':[120,480],'preferencelab-reward':[0,0]};
const _dq={};
DB.quality=function(modelId,env){
  const key=modelId+'|'+env;if(_dq[key])return _dq[key];
  const fs=DB.features[modelId]||[],first=DB.firstDay(modelId,env),r=U.rng('dq-'+key);
  const feats=fs.map(f=>{
    const base=.08+((U.hash(f.id)%100)/100)*1.4,oorBase=.02+((U.hash(f.id+'o')%100)/100)*.3,missing=new Float32Array(DAYS).fill(NaN),oor=new Float32Array(DAYS).fill(NaN);
    for(let j=0;j<DAYS;j++){if(first==null||j<first)continue;let mv=base*Math.exp(gauss(r)*.12),ov=f.type==='num'?oorBase*Math.exp(gauss(r)*.18):0;
      DQ_FX.forEach(e=>{if(e.model===modelId&&e.feature===f.id&&j>=DI(e.from)&&j<=DI(e.to)){if(e.missing)mv+=e.missing*(j===DI(e.from)?.85:1);if(e.oor)ov+=e.oor}});
      missing[j]=mv;oor[j]=ov}
    return{id:f.id,type:f.type,missing,oor};
  });
  const dup=new Float32Array(DAYS).fill(NaN),fresh=new Float32Array(DAYS).fill(NaN),score=new Float32Array(DAYS).fill(NaN),sc=new Float32Array(DAYS).fill(0),avgMiss=new Float32Array(DAYS).fill(NaN),avgOor=new Float32Array(DAYS).fill(NaN);
  const[freshBase,freshSla]=FRESH[modelId]||[10,60];
  DB.schemaChanges.forEach(s=>{if(s.model===modelId&&s.kind==='breaking'){const j=DB.dIdx(s.ts);if(j>=0&&j<DAYS)sc[j]+=1}});
  for(let j=0;j<DAYS;j++){
    if(first==null||j<first||!feats.length)continue;
    dup[j]=.12+.05*gauss(r)*.5+((U.hash(modelId)%30)/100)+(modelId==='churn-predictor'&&j>=DI('2026-11-24')&&j<=DI('2026-11-24')?.5:0);
    fresh[j]=freshBase*(1+Math.abs(gauss(r))*.35)+(modelId==='demand-forecaster'&&j===DI('2026-11-25')?620:0)+(modelId==='churn-predictor'&&j===DI('2026-11-24')?330:0);
    avgMiss[j]=U.mean(feats.map(f=>f.missing[j]));avgOor[j]=U.mean(feats.map(f=>f.oor[j]));
    const pen=2.4*avgMiss[j]+2*avgOor[j]+6*Math.max(0,dup[j]-.3)+Math.min(14,Math.max(0,(fresh[j]-freshSla)/freshSla*7))+sc[j]*6;
    score[j]=U.clamp(100-pen,0,100);
  }
  return _dq[key]={model:modelId,env,first,features:feats,dup,fresh,freshSla,score,avgMiss,avgOor,schema:DB.schemaChanges.filter(s=>s.model===modelId)};
};
/* distribution of "number of null fields per row" (0,1,2,3,4+) from per-feature missing % on a day (Poisson-binomial) */
DB.nullDist=function(modelId,env,j){
  const q=DB.quality(modelId,env),ps=q.features.map(f=>f.missing[j]/100).filter(v=>v===v);let dist=[1];
  ps.forEach(p=>{const nd=Array(dist.length+1).fill(0);dist.forEach((v,k)=>{nd[k]+=v*(1-p);nd[k+1]+=v*p});dist=nd});
  const out=[dist[0]||0,dist[1]||0,dist[2]||0,dist[3]||0,1-U.sum(dist.slice(0,4))];return out.map(x=>Math.max(0,x));
};
/* correlation matrix of the model's features (valid: built from a latent-factor model) */
const _corr={};
DB.corr=function(modelId){
  if(_corr[modelId])return _corr[modelId];
  const fs=DB.features[modelId]||[],r=U.rng('corr-'+modelId),K=3,L=fs.map(()=>Array.from({length:K},()=>gauss(r)*.55));
  const cov=fs.map((_,i)=>fs.map((_,j)=>{let s=0;for(let k=0;k<K;k++)s+=L[i][k]*L[j][k];return s+(i===j?.6:0)}));
  const corr=cov.map((row,i)=>row.map((v,j)=>+(v/Math.sqrt(cov[i][i]*cov[j][j])).toFixed(3)));
  return _corr[modelId]={ids:fs.map(f=>f.id),matrix:corr};
};
/* partial-dependence-style curve for one feature (illustrative response of the model output) */
DB.pdp=function(modelId,featureId){
  const f=DB.feature(modelId,featureId),m=DB.model(modelId);if(!f)return null;
  const h=U.hash(modelId+featureId),amp=.04+(h%7)*.012,slope=.6+(h%5)*.25,sg=f.sign;
  if(f.type==='cat')return{type:'cat',x:f.cats,y:f.cats.map((c,i)=>+(.5+sg*amp*(i-(f.cats.length-1)/2)*.9).toFixed(3))};
  const x=[],y=[];for(let z=-2.5;z<=2.5001;z+=.25){x.push(+(f.mean+f.sd*z).toFixed(2));y.push(+(.5+sg*amp*Math.tanh(slope*z)).toFixed(4))}
  return{type:'num',x,y};
};

/* ---------------------------------------------------------------- predictions */
const _pred={};
DB.predictions=function(modelId,env){
  const key=modelId+'|'+env;if(_pred[key])return _pred[key];
  const m=DB.model(modelId),fs=DB.features[modelId]||[],ep=DB.modelEndpoint(modelId,env);
  if(!ep||m.offlineOnly)return _pred[key]=[];
  const r=U.rng('pred-'+key),out=[],jNow=DAYS-1,P=DB.perf(modelId,env).days[jNow],ser=DB.series[ep.id];
  const nS=env==='prod'?640:160;
  for(let i=0;i<nS;i++){
    const ts=DB.NOW-Math.floor(r()*36*H)-Math.floor(r()*H),h=DB.hIdx(ts),lat=ser.p50[Math.min(NH(),Math.max(0,h))]*Math.exp(.4*gauss(r));
    const ver=DB.servingVersion(modelId,env,ts)||ep&&DB.deployments.find(d=>d.endpoint===ep.id).version;
    const row={id:'pred-'+U.hash(key+i).toString(36).slice(0,7),ts,version:ver,latencyMs:lat,features:{},flags:[]};
    let zmax=0;
    fs.forEach(f=>{const st=driftAt(f,jNow);if(f.type==='num'){const z=st.mu+st.sdr*gauss(r);row.features[f.id]=+(f.mean+f.sd*z).toFixed(2);if(Math.abs(z)>zmax)zmax=Math.abs(z);row['_z'+f.id]=z}else{const p=catProbs(f,st);let u=r(),k=0;while(k<p.length-1&&u>p[k]){u-=p[k];k++}row.features[f.id]=f.cats[k];row['_z'+f.id]=0}});
    if(m.kind==='binary'){
      const y=r()<m.pi?1:0,d=P&&P.d!=null?P.d:DB.dFromAuc(.9),t=phiInv(1-m.fpr),s=gauss(r)+y*d,p=1/(1+Math.exp(-(s-t)*1.6));
      row.probs={negative:1-p,positive:p};row.score=p;row.predicted=p>=.5?'positive':'negative';row.confidence=Math.max(p,1-p);
      const known=ts<DB.NOW-m.labelDelayH*H;row.actual=known?(y?'positive':'negative'):null;row.correct=known?(row.actual===row.predicted):null;
    }else if(m.kind==='multiclass'){
      const y=(()=>{let u=r(),k=0;while(k<m.freq.length-1&&u>m.freq[k]){u-=m.freq[k];k++}return k})(),rec=P?P.matrix[y][y]/Math.max(1,U.sum(P.matrix[y])):.9;
      const logits=m.classes.map((c,k)=>(k===y?4.0+gauss(r)*1.1:gauss(r)*.8)+(r()>rec&&k!==y&&AFF[m.classes[y]][k]>.3?2.8:0));const mx=Math.max(...logits),ex=logits.map(v=>Math.exp(v-mx)),sm=U.sum(ex);
      row.probs={};m.classes.forEach((c,k)=>row.probs[c]=ex[k]/sm);const pk=ex.indexOf(Math.max(...ex));row.predicted=m.classes[pk];row.confidence=ex[pk]/sm;
      const known=ts<DB.NOW-m.labelDelayH*H;row.actual=known?m.classes[y]:null;row.correct=known?row.actual===row.predicted:null;
    }else if(m.kind==='regression'){
      const a=m.target.mean+m.target.sd*gauss(r),res=(P?P.sigma:m.target.sd*.3)*gauss(r)+(P?P.bias:0);row.predicted=+(a+res).toFixed(3);
      const known=ts<DB.NOW-m.labelDelayH*H;row.actual=known?+a.toFixed(3):null;row.residual=known?+(row.predicted-a).toFixed(3):null;
      row.interval=[+(row.predicted-1.64*(P?P.sigma:10)).toFixed(3),+(row.predicted+1.64*(P?P.sigma:10)).toFixed(3)];row.confidence=null;
    }else if(m.kind==='llm'){
      const tin=Math.max(40,Math.round(ep.def.tin*Math.exp(.45*gauss(r)))),tout=Math.max(20,Math.round(ep.def.tout*Math.exp(.5*gauss(r))));
      const q=U.clamp((P?P.quality:.82)+.12*gauss(r),.2,1),to=r()<.004,ref=r()<.014;
      row.tokensIn=tin;row.tokensOut=tout;row.quality=q;row.latencyMs=ep.def.p50*Math.exp(.35*gauss(r))*(tout/ep.def.tout)**.6;row.outcome=to?'timeout':ref?'refusal':q<.55?'low-quality':'ok';
      row.predicted=row.outcome;row.confidence=null;row.thumbs=r()<.3?(q>.7?'up':'down'):null;
    }
    /* anomalies */
    if(zmax>3.3){row.flags.push('feature outlier (|z| '+zmax.toFixed(1)+')')}
    if(row.confidence!=null&&row.confidence<.58)row.flags.push('low confidence');
    if(m.kind==='regression'&&row.residual!=null&&Math.abs(row.residual)>2.6*(P?P.sigma:1))row.flags.push('large residual');
    if(m.kind==='llm'&&row.outcome!=='ok')row.flags.push(row.outcome);
    row.anomaly=row.flags.some(f=>/outlier|large residual|timeout/.test(f));
    /* feature contributions (signed, sum to log-odds shift) */
    row.contrib=fs.map(f=>({feature:f.id,value:+(f.importance*f.sign*(row['_z'+f.id]||(r()-.5)*1.4)*2.2).toFixed(3)})).sort((a,b)=>Math.abs(b.value)-Math.abs(a.value)).slice(0,7);
    fs.forEach(f=>delete row['_z'+f.id]);
    out.push(row);
  }
  out.sort((a,b)=>b.ts-a.ts);
  return _pred[key]=out;
};
function NH(){return DB.NH-1}
/* confidence histogram (20 bins) for a model/env over a day range, from the model's score distribution */
DB.confHist=function(modelId,env,j0,j1){
  const m=DB.model(modelId);if(m.kind!=='binary'&&m.kind!=='multiclass')return null;
  const r=U.rng('conf-'+modelId+env+j0+j1),list=DB.perf(modelId,env).days.slice(j0,j1+1).filter(Boolean);if(!list.length)return null;
  const bins=Array(20).fill(0);const nS=4000;
  if(m.kind==='binary'){const d=U.mean(list.map(x=>x.d)),t=phiInv(1-m.fpr);for(let i=0;i<nS;i++){const y=r()<m.pi?1:0,s=gauss(r)+y*d,p=1/(1+Math.exp(-(s-t)*1.6)),c=Math.max(p,1-p);bins[Math.min(19,Math.floor((c-.5)*2*20))]++}}
  else{const acc=U.mean(list.map(x=>x.accuracy));for(let i=0;i<nS;i++){const c=U.clamp(r()<acc?.55+.45*Math.pow(r(),.45):.3+.45*r(),.2,1);bins[Math.min(19,Math.floor(c*20))]++}}
  return{bins,min:m.kind==='binary'?.5:0,max:1,n:nS};
};
/* daily prediction mix: share of predicted classes per day */
DB.predMix=function(modelId,env){
  const m=DB.model(modelId),P=DB.perf(modelId,env),out=[];
  P.days.forEach(d=>{
    if(!d){out.push(null);return}
    if(m.kind==='binary')out.push({n:d.n,shares:{negative:1-(d.tp+d.fp)/d.n,positive:(d.tp+d.fp)/d.n}});
    else if(m.kind==='multiclass'){const K=m.classes.length,col=m.classes.map((c,j)=>d.matrix.reduce((a,r)=>a+r[j],0)),n=U.sum(col),s={};m.classes.forEach((c,j)=>s[c]=col[j]/n);out.push({n,shares:s})}
    else out.push({n:d.n,shares:{}});
  });
  return out;
};

/* ---------------------------------------------------------------- alert text derived from the data (keeps numbers truthful) */
(function patchAlerts(){
  const A=id=>DB.alert(id);
  const set=(id,title,desc)=>{const a=A(id);if(!a)return;if(title)a.title=title;if(desc)a.desc=desc};
  const ch=DB.perf('churn-predictor','prod').days,j0=DI('2026-11-06'),j1=DI('2026-11-19'),j2=DI('2026-12-02');
  const base=DB.aggregate('churn-predictor',ch.slice(DAYS-17,DAYS-3)),cur=DB.aggregate('churn-predictor',ch.slice(DAYS-3));   /* same windows as Q.modelHealth: last 3 days vs the 14 days before */
  if(base&&cur)set('ALR-1064','ROC-AUC down '+((1-cur.auc/base.auc)*100).toFixed(1)+'% against the 14-day baseline','Live ROC-AUC for churn-predictor 2.7.0 fell from '+base.auc.toFixed(3)+' to '+cur.auc.toFixed(3)+'. Recall at the operating point dropped '+((base.recall-cur.recall)*100).toFixed(0)+' points.');
  const dr=DB.drift('churn-predictor','prod'),jd=DI('2026-12-01'),pf=id=>dr.features.find(f=>f.id===id).psi[jd];
  set('ALR-1061',null,'support_tickets_30d (PSI '+pf('support_tickets_30d').toFixed(2)+'), tenure_months (PSI '+pf('tenure_months').toFixed(2)+') and plan_tier (PSI '+pf('plan_tier').toFixed(2)+') exceed their thresholds.');
  const sd=DB.drift('support-assistant','prod');set('ALR-1067',null,'prompt_tokens PSI '+sd.features.find(f=>f.id==='prompt_tokens').psi[DI('2026-12-02')].toFixed(2)+'. Mean prompt length is up about 0.4 standard deviations since 27 Nov.');
  const fd=DB.drift('fraud-detector','prod').features.find(f=>f.id==='velocity_1h'),pk=Math.max(...Array.from(fd.psi.slice(DI('2026-11-25'),DI('2026-11-29'))));set('ALR-1036','velocity_1h drift during an attack campaign','velocity_1h PSI peaked at '+pk.toFixed(2)+'. Traffic was 50% above normal.');
  const fp=DB.perf('fraud-detector','prod').days,fb=DB.aggregate('fraud-detector',fp.slice(DI('2026-11-10'),DI('2026-11-24')));
  const fmin=Math.min(...fp.slice(DI('2026-11-26'),DI('2026-11-29')).filter(Boolean).map(x=>x.recall));if(fb)set('ALR-1038','Fraud recall dipped '+Math.round((fb.recall-fmin)*100)+' points during the campaign','Recall at the operating threshold fell from '+fb.recall.toFixed(2)+' to '+fmin.toFixed(2)+' while the attack pattern was new.');
  const dm=DB.perf('demand-forecaster','prod').days,db0=DB.aggregate('demand-forecaster',dm.slice(DI('2026-11-10'),DI('2026-11-23'))),dmax=Math.max(...dm.slice(DI('2026-11-25'),DI('2026-11-27')).filter(Boolean).map(x=>x.mae));
  if(db0)set('ALR-1032','Forecast MAE up '+Math.round((dmax/db0.mae-1)*100)+'% while promo_flag was null','MAE rose from '+db0.mae.toFixed(0)+' to '+dmax.toFixed(0)+' units. Recovered after the schema fix.');
  const q=DB.quality('demand-forecaster','prod').features.find(f=>f.id==='promo_flag'),qm=Math.max(...Array.from(q.missing.slice(DI('2026-11-25'),DI('2026-11-27'))));set('ALR-1031','promo_flag null rate '+qm.toFixed(1)+'% (baseline '+U.mean(Array.from(q.missing.slice(DI('2026-11-10'),DI('2026-11-23')))).toFixed(1)+'%)',null);
  const S=(id)=>DB.series[id],win=(id,a,b)=>{const s=S(id),i0=Math.max(0,DB.hIdx(T(a))),i1=Math.min(DB.NH-1,DB.hIdx(T(b)));return{s,i0,i1}};
  let w=win('prod:support-chat','2026-12-03T20','2026-12-04T12');let mx=0;for(let h=w.i0;h<=w.i1;h++)mx=Math.max(mx,w.s.p95[h]);set('ALR-1066','p95 latency '+U.ms(mx)+' against a '+U.ms(DB.endpoint('prod:support-chat').slo.p95)+' SLO','support-chat p95 peaked at '+U.ms(mx)+' during long-context traffic.');
  w=win('prod:price-quote','2026-12-02T16','2026-12-02T19');mx=0;for(let h=w.i0;h<=w.i1;h++)mx=Math.max(mx,w.s.err[h]/Math.max(1,w.s.req[h])*100);set('ALR-1049','price-quote error rate '+mx.toFixed(1)+'% (upstream catalogue)',null);
  w=win('prod:support-chat','2026-11-27T02','2026-11-27T08');mx=0;for(let h=w.i0;h<=w.i1;h++)mx=Math.max(mx,w.s.to[h]/Math.max(1,w.s.req[h])*100);set('ALR-1040','support-chat timeout rate '+mx.toFixed(1)+'%',null);
  w=win('prod:defect-detect','2026-11-08T09','2026-11-08T11');mx=0;for(let h=w.i0;h<=w.i1;h++)mx=Math.max(mx,w.s.err[h]/Math.max(1,w.s.req[h])*100);set('ALR-1011','defect-detect error rate '+mx.toFixed(0)+'%',null);
  w=win('prod:fraud-score','2026-11-18T13','2026-11-19T21');mx=0;let pre=[];for(let h=w.i0-24;h<w.i0;h++)pre.push(w.s.p99[h]);for(let h=w.i0;h<=w.i1;h++)mx=Math.max(mx,w.s.p99[h]);set('ALR-1022','fraud-score p99 latency '+(mx/U.mean(pre)).toFixed(1)+'× baseline',null);
  /* cost anomaly */
  const sc=DB.series['prod:support-chat'];const cost=(s,a,b)=>{let t=0;for(let h=a;h<b;h++)t+=s.cfix[h]+s.cvar[h];return t};
  const day24=cost(sc,DB.NH-24,DB.NH),prev7=cost(sc,DB.NH-24*8,DB.NH-24)/7;set('ALR-1069','Inference spend '+Math.round((day24/prev7-1)*100)+'% above the 7-day average','support-chat spend in the last 24 h was '+U.usd(day24)+' against a '+U.usd(prev7)+' daily average, driven by longer prompts and generations.');
})();
})();
