/* Page: Data Drift. Reference (training) distribution versus current serving data, per feature and per day.
   Severity is derived here from M.settings (psiWarn, psiCrit). Clicking a heatmap cell selects feature and day for every other panel. */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,ML=M.ML;
const SEV_NAME={none:'No drift',moderate:'Moderate',severe:'Severe',na:'No data'};
const SEV_COLOR={none:C.olive,moderate:C.peachDeep,severe:C.terra,na:C.olive300};
const SEV_BADGE={none:'ok',moderate:'warn',severe:'crit',na:'neutral'};
const DATASET_SHARE=0.30,PARTIAL_SHARE=0.10;       /* share of features past the PSI warning threshold */
const HEAT=['#2F313E','#46393F','#7C4A38','#9E6752','#D49A83','#FED7A5'];
const HM={psi:{l:'PSI',max:.4,dp:3},js:{l:'JS divergence',max:.1,dp:3},kl:{l:'KL divergence',max:.3,dp:3}};
const METRICS=[
  {k:'psi',l:'PSI',num:true,cat:true,note:'Compares binned shares of reference and current data: ten reference-decile bins for numeric features, the categories themselves for categorical ones. Symmetric. Thresholds come from Settings.'},
  {k:'js',l:'Jensen-Shannon',num:true,cat:true,note:'Symmetric and bounded between 0 and 1 (log base 2), and always defined. The easiest score to compare across features.'},
  {k:'kl',l:'KL divergence',num:true,cat:true,note:'KL(current ‖ reference). Asymmetric, unbounded above, and unstable when a bin is empty in either distribution (ε = 0.0001 is applied here). Treat as a secondary signal.'},
  {k:'ks',l:'Kolmogorov-Smirnov',num:true,cat:false,note:'Largest gap between the two cumulative distributions. Defined for continuous, ordered features only; it is meaningless on unordered categories.'},
  {k:'chi',l:'Chi-square',num:false,cat:true,note:'Tests whether category frequencies differ from the reference. Categorical features only; categories with very small expected counts make it unreliable.'}
];
const sevOf=v=>v==null?'na':ML.sev(v);
const pTxt=p=>p==null?'—':p<0.001?'<0.001':p.toFixed(3);
const fnum=(v,dp)=>v==null?'—':v.toFixed(dp==null?3:dp);
/* start index of the run (allowing a one-day gap) that ends at k and stays at or above thr */
function runStart(arr,k,thr){let s=k;for(let i=k-1;i>=0;i--){if(arr[i]!=null&&arr[i]>=thr)s=i;else if(i>0&&arr[i-1]!=null&&arr[i-1]>=thr)continue;else break}return s}

function derive(d,st){
  const N=d.N,ok=k=>k!=null&&k>=0&&k<N&&d.features.some(f=>f.psi[k]!=null);
  const k=ok(st.day)?st.day:N-1,len=Math.max(d.win.days,14),k0=N-len;
  const snap=d.features.map(f=>{const o={id:f.id,type:f.type,importance:f.importance,psi:f.psi[k],js:f.js[k],kl:f.kl[k],ks:f.ks[k],ksP:f.ksP[k],chi:f.chi[k],chiP:f.chiP[k]};o.sev=sevOf(o.psi);o.p=f.type==='num'?o.ksP:o.chiP;return o});
  const byPsi=snap.slice().sort((a,b)=>(b.psi==null?-1:b.psi)-(a.psi==null?-1:a.psi));
  const fid=d.features.some(f=>f.id===st.feature)?st.feature:(byPsi[0]?byPsi[0].id:d.features[0].id);
  const feat=d.features.find(f=>f.id===fid),sel=snap.find(s=>s.id===fid);
  const valid=snap.filter(s=>s.psi!=null),nW=valid.filter(s=>s.sev!=='none').length,nS=valid.filter(s=>s.sev==='severe').length,nM=nW-nS;
  const share=valid.length?nW/valid.length:0;
  const verdict=share>=DATASET_SHARE?'drift':share>=PARTIAL_SHARE?'partial':'none';
  const kp=Math.max(0,k-Math.max(1,d.win.days));
  const pv=d.features.map(f=>f.psi[kp]).filter(v=>v!=null),pShare=pv.length?pv.filter(v=>v>=M.settings.psiWarn).length/pv.length:null,pSev=pv.filter(v=>v>=M.settings.psiCrit).length;
  const tf=(Array.isArray(st.tf)&&st.tfModel===d.model.id&&st.tf.length?st.tf.filter(id=>d.features.some(f=>f.id===id)):null)||byPsi.slice(0,3).map(s=>s.id);
  return{k,k0,len,snap,byPsi,fid,feat,sel,nW,nS,nM,nValid:valid.length,share,verdict,kp,pShare,pSev,tf:tf.length?tf:byPsi.slice(0,3).map(s=>s.id),hm:st.hm&&HM[st.hm]?st.hm:'psi'};
}

/* ---------------------------------------------------------------- panels */
function insight(d,S){
  const W=M.settings.psiWarn,Cr=M.settings.psiCrit,sv=S.snap.filter(s=>s.sev==='severe').sort((a,b)=>b.psi-a.psi),mo=S.snap.filter(s=>s.sev==='moderate').sort((a,b)=>b.psi-a.psi);
  const drifted=S.snap.filter(s=>s.sev!=='none'&&s.sev!=='na'),impShare=drifted.reduce((a,s)=>a+s.importance,0),when=d.x[S.k];
  let title,text,feat=null;
  if(sv.length){const top=sv[0],f=d.features.find(z=>z.id===top.id),st0=runStart(f.psi,S.k,W);feat=top.id;
    title=sv.length+' feature'+(sv.length>1?'s':'')+' past the severe threshold';
    text=sv.length>1?sv.slice(0,3).map(s=>s.id+' ('+s.psi.toFixed(2)+')').join(', ')+' exceed PSI '+Cr.toFixed(2)+'. ':top.id+' exceeds PSI '+Cr.toFixed(2)+' at '+top.psi.toFixed(2)+'. ';
    text+=top.id+' crossed the warning line on '+d.x[st0]+'. Drifted features carry '+Math.round(impShare*100)+'% of the model’s total importance.';
    const P=d.perf,s0=P.series.slice(Math.max(0,st0-10),st0).filter(v=>v!=null),s1=P.series.slice(Math.max(0,S.k-2),S.k+1).filter(v=>v!=null);
    if(s0.length&&s1.length){const a=U.mean(s0),b=U.mean(s1);if(Math.abs(b/a-1)>.01)text+=' '+P.label+' moved from '+a.toFixed(3)+' to '+b.toFixed(3)+' over the same period.'}
  }else if(mo.length){feat=mo[0].id;title=mo.length+' feature'+(mo.length>1?'s':'')+' with moderate drift';text=mo.slice(0,3).map(s=>s.id+' ('+s.psi.toFixed(2)+')').join(', ')+' are between PSI '+W.toFixed(2)+' and '+Cr.toFixed(2)+'. None is past the severe threshold; watch the trend before retraining.'}
  else{const top=S.byPsi[0];title='No feature past the warning threshold';text=top&&top.psi!=null?'All '+S.nValid+' features are below PSI '+W.toFixed(2)+'. The highest is '+top.id+' at '+top.psi.toFixed(3)+' on '+when+'.':'There is no serving data for this day.'}
  return UI.panel({cls:'c4',tone:'peach',title,sub:'Finding · '+when,body:'<p style="font-size:14px;line-height:1.5;margin:0">'+U.esc(text)+'</p><div class="row wrap gap8 mt12">'+(feat?'<button class="btn sm" data-pick="'+U.esc(feat)+'">'+I('drift',13)+'Inspect '+U.esc(feat)+'</button>':'')+'<a class="btn sm" href="#model-performance--'+d.model.id+'">'+I('performance',13)+'Model performance</a></div>'+
    '<div class="hr" style="background:rgba(32,33,43,.15)"></div>'+UI.kv([['Features at risk',S.nW+' of '+S.nValid+' past PSI '+W.toFixed(2)],['Severe',S.nS+' (PSI ≥ '+Cr.toFixed(2)+')'],['Dataset share',Math.round(S.share*100)+'% · threshold '+Math.round(DATASET_SHARE*100)+'%']])});
}
function kpis(d,S){
  const top=S.byPsi[0],jsMean=U.mean(S.snap.map(s=>s.js).filter(v=>v!=null)),verdictTxt={drift:'Dataset drift',partial:'Partial drift',none:'No dataset drift'}[S.verdict],vk={drift:'crit',partial:'warn',none:'ok'}[S.verdict];
  const prevLbl=d.x[S.kp];
  return UI.kpi({cls:'c4',tone:'slate',lg:true,label:'Dataset drift',tip:'Share of features whose PSI is at or above the warning threshold ('+M.settings.psiWarn.toFixed(2)+') on the selected day. The verdict flips to dataset drift at '+Math.round(DATASET_SHARE*100)+'% (partial at '+Math.round(PARTIAL_SHARE*100)+'%).',value:Math.round(S.share*100)+'<small>% of features</small>',
      delta:UI.delta({cur:S.share,prev:S.pShare,mode:'pp',good:'down',dp:0,prevText:S.pShare==null?'—':Math.round(S.pShare*100)+'% on '+prevLbl}),meta:UI.badge(vk,verdictTxt)+' · '+S.nW+' of '+S.nValid+' features past PSI '+M.settings.psiWarn.toFixed(2)})+
    UI.kpi({cls:'c2 half',label:'Severe features',tip:'Features at or above the severe PSI threshold ('+M.settings.psiCrit.toFixed(2)+').',value:'<span style="color:'+(S.nS?'var(--terra)':'inherit')+'">'+S.nS+'</span>',delta:UI.delta({cur:S.nS,prev:S.pSev,mode:'abs',dp:0,good:'down',prevText:String(S.pSev)}),meta:'of '+S.nValid})+
    UI.kpi({cls:'c2 half',label:'Highest PSI',tip:'Largest Population Stability Index across features.',value:top&&top.psi!=null?top.psi.toFixed(2):'—',meta:top?'<span class="truncate" style="display:block;max-width:100%">'+U.esc(top.id)+'</span>':''})+
    UI.kpi({cls:'c2 half',label:'Mean JS divergence',tip:'Average Jensen-Shannon divergence (0 to 1) across features: a threshold-free summary of how far the whole dataset has moved.',value:fnum(jsMean,3),meta:'bounded 0 to 1'})+
    UI.kpi({cls:'c2 half',label:'Rows compared',tip:'Reference = training distribution. Current = requests served on the selected day.',value:U.compact(d.nCur[S.k],1),meta:'ref '+U.compact(d.nRef,0)+' · cur '+U.compact(d.nCur[S.k],1)});
}
function heatOption(d,S){
  const rank=d.features.slice().map(f=>({f,mx:U.max(f[S.hm].slice(S.k0))})).sort((a,b)=>(b.mx||0)-(a.mx||0)).map(o=>o.f),hm=HM[S.hm];
  const x=d.x.slice(S.k0),data=[];
  rank.forEach((f,yi)=>x.forEach((_,xi)=>{const v=f[S.hm][S.k0+xi];data.push([xi,yi,v])}));
  const opt=Ch.heatmap({dark:true,x,y:rank.map(f=>f.id),data,min:0,max:hm.max,colors:HEAT,fmt:v=>v.toFixed(2),yLabelWidth:128,cell:1.5,vmHeight:150,
    tipFmt:(v0,p)=>{const v=Array.isArray(v0)?v0:v0.value;const f=rank[v[1]],i=S.k0+v[0],ps=f.psi[i];return '<b>'+U.esc(f.id)+'</b> · '+x[v[0]]+'<br>'+hm.l+' <b>'+(v[2]==null||v[2]==='-'?'no data':v[2].toFixed(3))+'</b>'+(ps!=null?'<br>PSI '+ps.toFixed(3)+' · '+SEV_NAME[sevOf(ps)]:'')+'<br><span style="opacity:.6">Click to inspect this feature and day</span>'}});
  opt.yAxis.axisLabel.color=v=>v===S.fid?C.peach:'#EDE6DA';
  const si=rank.findIndex(f=>f.id===S.fid),sx=S.k-S.k0;
  if(si>=0&&sx>=0){const idx=si*x.length+sx;const it=opt.series[0].data[idx];opt.series[0].data[idx]={value:Array.isArray(it)?it:it.value,itemStyle:{borderColor:C.peach,borderWidth:2.5}}}
  return{opt,rank};
}
function distOption(d,S){
  const dist=d.dist[S.fid],cur=dist.cur[S.k];if(!cur)return null;
  const sevC=S.sel.sev==='none'?C.slate:S.sel.sev==='severe'?C.terra:C.peachDeep;
  if(dist.type==='cat')return Ch.groupedBar({x:dist.labels,series:[{name:'Reference (training)',data:dist.ref.map(v=>v*100),color:C.olive},{name:'Current · '+d.x[S.k],data:cur.map(v=>v*100),color:sevC}],yFmt:v=>v.toFixed(0)+'%',barMaxWidth:34});
  const f=d.features.find(z=>z.id===S.fid),step=dist.labels.length>1?Math.abs(dist.labels[1]-dist.labels[0]):1,dp=step>=5?0:step>=.5?1:2;
  return Ch.histogram({overlay:true,x:dist.labels.map(v=>v.toFixed(dp)),series:[{name:'Reference (training)',data:dist.ref.map(v=>v*100),color:C.olive},{name:'Current · '+d.x[S.k],data:cur.map(v=>v*100),color:sevC}],yFmt:v=>v.toFixed(1)+'%',xInterval:1,xFmt:(v,i)=>i%3===0?v:'',xName:S.feat.id+(f.unit?' ('+f.unit+')':'')});
}
function trendOption(d,S){
  const x=d.x.slice(S.k0),W=M.settings.psiWarn,Cr=M.settings.psiCrit;
  const series=S.tf.map((id,i)=>{const f=d.features.find(z=>z.id===id);return{name:id,data:f.psi.slice(S.k0),color:id===S.fid?C.terra:C.series[(i+1)%C.series.length],width:id===S.fid?2.6:1.7}});
  const mx=Math.max(Cr*1.3,U.max([].concat.apply([],series.map(s=>s.data.filter(v=>v!=null)))));
  const opt=Ch.line({x,series,yMin:0,yMax:ML.nice(0,mx,4)[1],yFmt:v=>v.toFixed(2),zoom:x.length>45,markLines:[{y:W,label:'Warning '+W.toFixed(2),color:C.peachDeep},{y:Cr,label:'Severe '+Cr.toFixed(2),color:C.terra}],
    tooltipFmt:ps=>'<b>'+x[ps[0].dataIndex]+'</b><br>'+ps.map(p=>p.marker+U.esc(p.seriesName)+': <b>'+(p.value==null?'—':p.value.toFixed(3))+'</b>').join('<br>')+'<br><span style="opacity:.6">Click a day to inspect it</span>'});
  ML.vlines(opt,[{x:x[S.k-S.k0],label:'Inspecting',color:C.peachDeep,dash:false,width:2}]);return opt;
}
function ganttData(d,S){
  const W=M.settings.psiWarn,Cr=M.settings.psiCrit,rows=[],bars=[];
  d.features.forEach(f=>{
    const bs=[];let cur=null;
    f.psi.forEach((v,i)=>{const s=v==null?'na':v>=Cr?'severe':v>=W?'moderate':'none';
      if(cur&&cur.sev===s){cur.b=i;cur.peak=Math.max(cur.peak,v)}else{if(cur&&cur.sev!=='none'&&cur.sev!=='na')bs.push(cur);cur=(s==='none'||s==='na')?null:{sev:s,a:i,b:i,peak:v}}});
    if(cur&&cur.sev!=='none')bs.push(cur);
    if(bs.length)rows.push({f,bs,first:bs[0].a});
  });
  rows.sort((a,b)=>a.first-b.first||b.f.importance-a.f.importance);
  rows.slice(0,12).forEach((r,ri)=>r.bs.forEach(b=>bars.push({row:ri,start:d.dayTs[b.a]-864e5,end:d.dayTs[b.b],color:b.sev==='severe'?C.terra:C.peachDeep,feature:r.f.id,sev:b.sev,peak:b.peak,a:b.a,b:b.b})));
  return{rows:rows.slice(0,12).map(r=>r.f.id),bars,total:rows.length};
}
function shareOption(d,S){
  const x=d.x.slice(S.k0),W=M.settings.psiWarn,Cr=M.settings.psiCrit,mod=[],sev=[];
  for(let i=S.k0;i<d.N;i++){const v=d.features.map(f=>f.psi[i]).filter(z=>z!=null);if(!v.length){mod.push(null);sev.push(null);continue}sev.push(v.filter(z=>z>=Cr).length/v.length*100);mod.push(v.filter(z=>z>=W&&z<Cr).length/v.length*100)}
  return Ch.stackedArea({x,series:[{name:'Severe',data:sev,color:C.terra},{name:'Moderate',data:mod,color:C.peachDeep}],yMin:0,yMax:100,yFmt:v=>v.toFixed(0)+'%',zoom:x.length>45,markLines:[{y:DATASET_SHARE*100,label:'Dataset drift at '+Math.round(DATASET_SHARE*100)+'%',color:C.mauve}],
    tooltipFmt:ps=>'<b>'+x[ps[0].dataIndex]+'</b><br>'+ps.map(p=>p.marker+p.seriesName+': <b>'+(p.value==null?'—':p.value.toFixed(0)+'%')+'</b> of features').join('<br>')});
}
function detailPanel(d,S){
  const s=S.sel,f=S.feat,isNum=f.type==='num',val={psi:fnum(s.psi,3),js:fnum(s.js,3),kl:fnum(s.kl,3),ks:s.ks==null?'—':'D = '+s.ks.toFixed(3)+' · p '+pTxt(s.ksP),chi:s.chi==null?'—':'χ² = '+s.chi.toFixed(1)+' · p '+pTxt(s.chiP)};
  const rows=METRICS.map(m=>{const ok=isNum?m.num:m.cat;return '<tr'+(ok?'':' style="opacity:.55"')+'><td><b>'+m.l+'</b></td><td class="mono nowrap">'+(ok?val[m.k]:'—')+'</td><td>'+(ok?'<span class="badge b-ok">Applies</span>':'<span class="badge b-outline" data-tip="'+(isNum?'Not defined for continuous features. Chi-square compares category counts.':'Not defined for categorical features: there is no ordering to build a cumulative distribution on.')+'">Not applicable</span>')+'</td><td class="muted" style="font-size:12px;min-width:200px">'+m.note+'</td></tr>'}).join('');
  const nCur=d.nCur[S.k];
  return UI.panel({cls:'c7',title:S.fid+' · metrics and applicability',sub:(isNum?'Continuous feature':'Categorical feature')+' · '+d.x[S.k],
    actions:UI.badge(SEV_BADGE[s.sev],SEV_NAME[s.sev]+(s.psi!=null?' · PSI '+s.psi.toFixed(2):'')),flush:true,
    body:'<div class="tbl-wrap"><table class="dt"><thead><tr><th>Metric</th><th>Value</th><th>For this feature</th><th>How to read it</th></tr></thead><tbody>'+rows+'</tbody></table></div>',
    foot:'p-values with '+U.compact(nCur,1)+' rows are almost always below 0.001, even for shifts too small to matter: judge impact with PSI or JS, and use the test only to confirm a shift is real.'});
}
function tableRows(d,S){return S.snap.map(s=>Object.assign({},s))}

M.page('data-drift',{
  paramLabel:p=>(DB.model(p)||{name:p}).name,
  async load(ctx){
    const d=await M.Api.driftOverview(ctx.f,ctx.param);
    if(M.hint&&M.hint.feature){if(d.features.some(f=>f.id===M.hint.feature)){ctx.state.feature=M.hint.feature;ctx.state.day=null}M.hint={}}
    return d;
  },
  view(d,ctx){
    const head=UI.pageHeader({eyebrow:'Analytics',title:'Data drift',desc:d.model.name+' · '+DB.ENV_NAMES[d.env]+'. Reference = training distribution ('+U.compact(100000,0)+' rows); current = serving data per day. Severity thresholds (PSI '+M.settings.psiWarn.toFixed(2)+' / '+M.settings.psiCrit.toFixed(2)+') come from Settings.',
      actions:d.hasData?'<button class="btn" data-export>'+I('download',14)+'Export drift table</button>':''});
    if(d.offlineOnly)return head+UI.filterBar(ML.modelSelect(d))+'<div class="grid">'+UI.panel({cls:'c12',body:UI.empty({icon:'lock',title:'No serving data to compare',text:d.model.name+' is evaluated offline only and has never served traffic, so there is no current distribution to compare with its training data. Drift monitoring starts once it is deployed.'})})+'</div>';
    if(!d.hasData)return head+UI.filterBar(ML.modelSelect(d))+'<div class="grid">'+ML.noData(d,'data-drift')+'</div>';
    const st=ctx.state,S=derive(d,st),f=S.feat,s=S.sel;
    const featOpts=S.byPsi.map(x=>({v:x.id,label:x.id+(x.psi!=null?'  ·  PSI '+x.psi.toFixed(2):'')}));
    const bar=UI.filterBar(ML.modelSelect(d)+UI.select({id:'dd-feature',label:'Feature',attr:'dfeature',value:S.fid,options:featOpts})+
      '<div class="field"><label for="dd-day">Day inspected: <b id="dd-daylab">'+U.esc(d.x[S.k])+'</b></label><input id="dd-day" type="range" data-dday min="'+S.k0+'" max="'+(d.N-1)+'" value="'+S.k+'" style="width:220px" aria-label="Day inspected"></div>'+
      '<div class="row gap8" style="align-self:flex-end"><button class="btn sm" data-today'+(S.k===d.N-1?' disabled':'')+'>Today</button><button class="btn sm" data-peak>Peak day of '+U.esc(S.fid)+'</button></div><div class="sp"></div>'+
      '<div class="muted" style="font-size:12px;max-width:300px">Reference rows '+U.compact(d.nRef,0)+' · current rows on '+U.esc(d.x[S.k])+' '+U.compact(d.nCur[S.k],1)+'. Range follows the global selector.</div>');
    const heatPanel=UI.panel({cls:'c8',tone:'ink',bodyCls:'fill',title:'Feature drift heatmap',sub:HM[S.hm].l+' per feature per day · '+d.win.label.toLowerCase()+(S.len>d.win.days?' (14 days minimum)':''),tip:'Rows are features ranked by their worst value in view; columns are days. Brighter means more drift. Click a cell to select that feature and day everywhere on the page. '+(S.hm==='psi'?'Thresholds: '+M.settings.psiWarn.toFixed(2)+' warning, '+M.settings.psiCrit.toFixed(2)+' severe.':'Severity thresholds apply to PSI only.'),
      actions:UI.seg([{v:'psi',label:'PSI'},{v:'js',label:'JS'},{v:'kl',label:'KL'}],S.hm,'hm'),
      body:'<div id="ch-heat" class="chart fill" style="min-height:'+Math.max(260,d.features.length*26+46)+'px" role="img" aria-label="Heatmap of drift by feature and day"></div>'});
    const sevCounts={none:S.nValid-S.nW,moderate:S.nM,severe:S.nS};
    const verdictTxt={drift:'Dataset drift detected',partial:'Partial drift',none:'No dataset drift'}[S.verdict];
    const donut=UI.panel({cls:'c4',bodyCls:'fill',title:'Drift severity breakdown',sub:'Features by PSI severity on '+d.x[S.k],body:'<div class="row gap12" style="align-items:center"><div id="ch-donut" style="width:160px;height:160px;flex:none"></div><div class="grow"><div class="legend-row" style="flex-direction:column;gap:6px">'+['none','moderate','severe'].map(k=>'<span><i style="background:'+SEV_COLOR[k]+'"></i>'+SEV_NAME[k]+' <b style="color:var(--text)">'+sevCounts[k]+'</b></span>').join('')+'</div></div></div>'+
      '<div class="hr"></div><div class="row between"><div><div class="muted" style="font-size:12px">Dataset verdict</div><div style="font-weight:620;font-size:15px">'+verdictTxt+'</div></div>'+UI.badge({drift:'crit',partial:'warn',none:'ok'}[S.verdict],Math.round(S.share*100)+'% of features')+'</div><div class="muted mt8" style="font-size:12px">Dataset drift when at least '+Math.round(DATASET_SHARE*100)+'% of features are past the warning threshold; partial from '+Math.round(PARTIAL_SHARE*100)+'%. A single severe feature is flagged separately.</div>'});
    const distPanel=UI.panel({cls:'c6',bodyCls:'fill',title:'Reference versus current: '+S.fid,sub:(f.type==='num'?'Distribution on a standardised grid':'Category shares')+' · '+d.x[S.k]+' · n reference '+U.compact(d.nRef,0)+', n current '+U.compact(d.nCur[S.k],1),tip:'Reference is the training distribution (olive). Current is the serving data for the inspected day; its colour follows the PSI severity. Move the day slider above to scrub through time.',
      actions:UI.badge(SEV_BADGE[s.sev],SEV_NAME[s.sev]+(s.psi!=null?' · PSI '+s.psi.toFixed(2):'')),body:'<div id="ch-dist" class="chart fill" style="min-height:270px" role="img" aria-label="Reference versus current distribution"></div>'});
    const trendPanel=UI.panel({cls:'c6',bodyCls:'fill',title:'PSI trend',sub:'Selected features against the warning and severe thresholds from Settings',tip:'Click a feature chip to add or remove it from the chart. Click a day on the chart to inspect that day.',
      body:'<div class="row wrap gap4" style="margin-bottom:8px">'+UI.chips(S.byPsi.slice(0,8).map(x=>({v:x.id,label:x.id})),S.tf,'tf')+'</div><div id="ch-trend" class="chart fill" style="min-height:250px" role="img" aria-label="PSI trend lines"></div>'});
    const G=ganttData(d,S);
    const ganttPanel=UI.panel({cls:'c8',bodyCls:'fill',title:'Feature anomaly timeline',sub:'When each feature first crossed a threshold, and how long it stayed there · '+G.total+' feature'+(G.total===1?'':'s')+' crossed in the last '+d.N+' days',tip:'Each bar is a continuous stretch above the warning (peach) or severe (terracotta) PSI threshold. The left edge of the first bar is the first crossing.',
      body:G.rows.length?'<div id="ch-gantt" class="chart fill" style="min-height:'+Math.max(170,G.rows.length*30+52)+'px" role="img" aria-label="Timeline of feature drift crossings"></div><div class="legend-row mt8"><span><i style="background:'+C.peachDeep+'"></i>Moderate</span><span><i style="background:'+C.terra+'"></i>Severe</span></div>':UI.empty({icon:'checkCircle',title:'No feature crossed a threshold',text:'Every feature stayed below PSI '+M.settings.psiWarn.toFixed(2)+' for the last '+d.N+' days in '+DB.ENV_NAMES[d.env]+'.'})});
    const sharePanel=UI.chartPanel({cls:'c5',id:'ch-share',h:240,title:'Share of features drifting',sub:'Moderate and severe, as a share of all features, per day',tip:'The dataset-level view. When the stack passes the dashed line the dataset is flagged as drifting.',aria:'Stacked area chart of the share of drifting features'});
    const table=UI.panel({cls:'c12',title:'Features ranked by drift',sub:'On '+d.x[S.k]+' · click a row to inspect · n/a = metric does not apply to that feature type',flush:true,body:'<div id="tbl-drift"></div>'});
    return head+bar+'<div class="grid">'+kpis(d,S)+heatPanel+donut+distPanel+trendPanel+insight(d,S)+ganttPanel+detailPanel(d,S)+sharePanel+table+'</div>';
  },
  mount(root,d,ctx){
    ML.bindModel(root,'data-drift');
    if(!d.hasData)return;
    const st=ctx.state,S=derive(d,st);
    /* heatmap */
    const H=heatOption(d,S);
    Ch.mount('#ch-heat',H.opt,{onClick:p=>{if(p.data){const v=Array.isArray(p.data)?p.data:p.data.value,f=H.rank[v[1]];if(f)ctx.setState({feature:f.id,day:S.k0+v[0]})}}});
    /* severity donut */
    const cnt=[['None',S.nValid-S.nW,C.olive],['Moderate',S.nM,C.peachDeep],['Severe',S.nS,C.terra]];
    Ch.mount('#ch-donut',Ch.donut({legend:false,items:cnt.map(c=>({name:c[0],value:c[1],color:c[2]})),radius:['62%','86%'],center:{value:String(S.nValid),title:'features'}}));
    /* distribution */
    const dopt=distOption(d,S);Ch.mount('#ch-dist',dopt,dopt?{}:{empty:{title:'No serving data on this day',text:'This environment had not started serving yet.'}});
    /* PSI trend */
    const t=Ch.mount('#ch-trend',trendOption(d,S));ML.indexClick(t,i=>{const k=S.k0+i;if(k>=S.k0&&k<d.N)ctx.setState({day:k})});
    /* anomaly timeline */
    const G=ganttData(d,S);
    if(G.rows.length)Ch.mount('#ch-gantt',Ch.gantt({rows:G.rows,bars:G.bars,max:d.dayTs[d.N-1]+36e5,xFmt:v=>U.date(v),labelWidth:150,min:d.dayTs[Math.max(0,d.N-Math.max(30,d.win.days))]-864e5,
      tipFmt:b=>'<b>'+U.esc(b.feature)+'</b> · '+SEV_NAME[b.sev]+'<br>'+d.x[b.a]+(b.b>b.a?' to '+d.x[b.b]:'')+'<br>peak PSI '+b.peak.toFixed(3)}),{onClick:p=>{const b=G.bars[p.dataIndex];if(b)ctx.setState({feature:b.feature,day:b.b})}});
    Ch.mount('#ch-share',shareOption(d,S));
    /* table */
    const tb=root.querySelector('#tbl-drift');
    if(tb)UI.table(tb,{id:'drift-table-'+d.model.id,rowKey:r=>r.id,pageSize:12,search:{placeholder:'Filter features'},exportName:'meridian-drift-'+d.model.id+'-'+d.env,rowClass:r=>r.id===S.fid?'sel':'',initialSort:{key:'psi',dir:'desc'},rows:tableRows(d,S),onRowClick:r=>ctx.setState({feature:r.id}),
      columns:[{key:'id',label:'Feature',render:r=>'<span class="name">'+U.esc(r.id)+'</span>'},{key:'type',label:'Type',render:r=>'<span class="tag">'+(r.type==='num'?'continuous':'categorical')+'</span>',text:r=>r.type},
        {key:'importance',label:'Importance',align:'r',mono:true,render:r=>(r.importance*100).toFixed(0)+'%',text:r=>String(r.importance)},
        {key:'psi',label:'PSI',align:'r',mono:true,render:r=>fnum(r.psi,3),text:r=>fnum(r.psi,4)},{key:'js',label:'JS',align:'r',mono:true,render:r=>fnum(r.js,3),text:r=>fnum(r.js,4)},{key:'kl',label:'KL',align:'r',mono:true,render:r=>fnum(r.kl,3),text:r=>fnum(r.kl,4)},
        {key:'stat',label:'Test statistic',align:'r',mono:true,sort:r=>r.type==='num'?r.ks:r.chi,render:r=>r.type==='num'?(r.ks==null?'—':'KS D '+r.ks.toFixed(3)):(r.chi==null?'—':'χ² '+r.chi.toFixed(1)),text:r=>r.type==='num'?'KS '+fnum(r.ks,4):'chi2 '+fnum(r.chi,2)},
        {key:'p',label:'p-value',align:'r',mono:true,render:r=>pTxt(r.p),text:r=>fnum(r.p,5)},
        {key:'sev',label:'Severity',sort:r=>r.psi==null?-1:r.psi,render:r=>UI.badge(SEV_BADGE[r.sev],SEV_NAME[r.sev]),text:r=>r.sev}]});
    /* events */
    UI.on(root,'change','[data-dfeature]',(e,t)=>ctx.setState({feature:t.value}));
    UI.on(root,'input','[data-dday]',(e,t)=>{const l=root.querySelector('#dd-daylab');if(l)l.textContent=d.x[+t.value]});
    UI.on(root,'change','[data-dday]',(e,t)=>ctx.setState({day:+t.value}));
    UI.on(root,'click','[data-today]',()=>ctx.setState({day:null}));
    UI.on(root,'click','[data-peak]',()=>{const f=S.feat,vals=f.psi.slice(S.k0),mx=U.max(vals),i=vals.indexOf(mx);if(i>=0)ctx.setState({day:S.k0+i})});
    UI.on(root,'click','[data-hm]',(e,t)=>ctx.setState({hm:t.dataset.hm}));
    UI.on(root,'click','[data-pick]',(e,t)=>ctx.setState({feature:t.dataset.pick}));
    UI.on(root,'click','[data-tf]',(e,t)=>{const id=t.dataset.tf,cur=S.tf.slice(),i=cur.indexOf(id);if(i>=0){if(cur.length>1)cur.splice(i,1)}else{cur.push(id);if(cur.length>5)cur.shift()}ctx.setState({tf:cur,tfModel:d.model.id})});
    UI.on(root,'click','[data-export]',()=>UI.exportCsv('meridian-drift-'+d.model.id+'-'+d.env,S.snap,[{label:'Feature',value:r=>r.id},{label:'Type',value:r=>r.type},{label:'Importance',value:r=>r.importance},{label:'PSI',value:r=>r.psi},{label:'JS',value:r=>r.js},{label:'KL',value:r=>r.kl},{label:'KS D',value:r=>r.ks},{label:'KS p',value:r=>r.ksP},{label:'Chi-square',value:r=>r.chi},{label:'Chi-square p',value:r=>r.chiP},{label:'Severity',value:r=>r.sev}]));
  }
});
})();
