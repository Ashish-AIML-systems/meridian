/* Page: Feature Analytics. What the model relies on and whether it is still seeing what it was trained on.
   Click a feature anywhere (importance bar, scatter point, correlation cell, table row) to update the detail panels. */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,ML=M.ML;
const SEV_NAME={none:'No drift',moderate:'Moderate',severe:'Severe',na:'No data'};
const SEV_COLOR={none:C.olive,moderate:C.peachDeep,severe:C.terra,na:C.olive300};
const SEV_BADGE={none:'ok',moderate:'warn',severe:'crit',na:'neutral'};
const sevOf=v=>v==null?'na':ML.sev(v);
const PDP_UNIT={binary:'Change in predicted probability (pp)',multiclass:'Change in top-class score (pp)',regression:'Change in forecast (% of mean)',llm:'Change in judge score (pp)'};
const fx=(v,u)=>v==null?'—':(Math.abs(v)>=100?v.toFixed(0):Math.abs(v)>=10?v.toFixed(1):v.toFixed(2))+(u?' '+u:'');

function derive(d,st){
  const W=M.settings.psiWarn,fs=d.features.map(f=>Object.assign({},f,{sev:sevOf(f.psi)}));
  const sorted=fs.slice().sort((a,b)=>b.importance-a.importance);sorted.forEach((f,i)=>f.rank=i+1);
  const med=U.quantile(sorted.map(f=>f.importance).sort((a,b)=>a-b),.5);
  fs.forEach(f=>{const s=sorted.find(z=>z.id===f.id);f.rank=s.rank;f.hi=f.importance>=med&&f.psi!=null&&f.psi>=W});
  const hi=sorted.filter(f=>f.hi);
  const fid=fs.some(f=>f.id===st.feature)?st.feature:(hi[0]||sorted.slice().sort((a,b)=>(b.psi||0)-(a.psi||0))[0]||sorted[0]).id;
  return{fs,sorted,med,hi,fid,feat:fs.find(f=>f.id===fid)};
}
function kpis(d,S){
  const nNum=S.fs.filter(f=>f.type==='num').length,top3=S.sorted.slice(0,3),share=U.sum(top3.map(f=>f.importance));
  let best=null;const c=d.corr;c.ids.forEach((a,i)=>c.ids.forEach((b,j)=>{if(j>i&&(best==null||Math.abs(c.matrix[i][j])>Math.abs(best[2])))best=[a,b,c.matrix[i][j]]}));
  const hiImp=U.sum(S.hi.map(f=>f.importance));
  return UI.kpi({cls:'c3 half',tone:'slate',label:'Features',tip:'Input features of the model, with their type.',value:S.fs.length,meta:nNum+' continuous · '+(S.fs.length-nNum)+' categorical'})+
    UI.kpi({cls:'c3 half',label:'Importance concentration',tip:'Share of total model importance carried by the three most important features. A high share means the model depends on few inputs.',value:Math.round(share*100)+'<small>%</small>',meta:'top 3: '+top3.map(f=>f.id).join(', ')})+
    UI.kpi({cls:'c3 half',label:'High-impact drifting',tip:'Features at or above median importance whose PSI is past the warning threshold ('+M.settings.psiWarn.toFixed(2)+'). These are the drifts most likely to hurt the model.',value:'<span style="color:'+(S.hi.length?'var(--terra)':'inherit')+'">'+S.hi.length+'</span>',meta:S.hi.length?Math.round(hiImp*100)+'% of importance affected':'none past PSI '+M.settings.psiWarn.toFixed(2)})+
    UI.kpi({cls:'c3 half',label:'Strongest correlation',tip:'Most strongly correlated feature pair (demo values). Correlated features share information, so permutation importance splits between them.',value:best?(best[2]>0?'+':'−')+Math.abs(best[2]).toFixed(2):'—',meta:best?'<span class="truncate" style="display:block;max-width:100%">'+U.esc(best[0])+' · '+U.esc(best[1])+'</span>':''});
}
function importanceOption(d,S){
  const items=S.sorted.map(f=>({name:f.id,value:f.importance*100,color:f.id===S.fid?C.peachDeep:f.hi?C.terra:C.slate,psi:f.psi,sev:f.sev,hi:f.hi}));
  return{items,opt:Ch.hbar({items,max:Math.max.apply(null,items.map(i=>i.value))*1.25,valueFmt:v=>v.toFixed(0)+'%',labelWidth:150,barWidth:12,tooltipFmt:i=>'<b>'+U.esc(i.name)+'</b><br>Importance '+i.value.toFixed(1)+'%<br>PSI '+(i.psi==null?'—':i.psi.toFixed(3))+' · '+SEV_NAME[i.sev]+(i.hi?'<br><b>High impact and drifting</b>':'')+'<br><span style="opacity:.6">Click to inspect</span>'})};
}
function scatterOption(d,S){
  const W=M.settings.psiWarn,Cr=M.settings.psiCrit,pts=S.fs.filter(f=>f.psi!=null),mxP=Math.max(Cr*1.25,U.max(pts.map(f=>f.psi))*1.15),mxI=Math.max.apply(null,S.fs.map(f=>f.importance*100))*1.15;
  const mk=sev=>pts.filter(f=>f.sev===sev).map(f=>({value:[f.importance*100,f.psi,f.missing==null?0:f.missing],name:f.id,
    itemStyle:f.id===S.fid?{color:Ch.rgba(C.peachDeep,.9),borderColor:C.ink,borderWidth:2.5}:undefined,
    label:{show:f.hi||f.id===S.fid||f.sev==='severe',formatter:f.id,position:'right',color:C.ink,fontSize:11,fontFamily:'Geist,Inter,sans-serif'}}));
  const series=[{name:'No drift',data:mk('none'),color:C.olive,sizeFn:v=>10+Math.sqrt(Math.max(0,v[2]))*9,opacity:.55},{name:'Moderate',data:mk('moderate'),color:C.peachDeep,sizeFn:v=>10+Math.sqrt(Math.max(0,v[2]))*9,opacity:.8},{name:'Severe',data:mk('severe'),color:C.terra,sizeFn:v=>10+Math.sqrt(Math.max(0,v[2]))*9,opacity:.8}];
  const opt=Ch.scatter({series,legend:false,xName:'Importance (% of model gain)',yName:'PSI today',xFmt:v=>v.toFixed(0)+'%',yFmt:v=>v.toFixed(2),xMin:0,xMax:Math.ceil(mxI),yMin:0,yMax:ML.nice(0,mxP,4)[1],
    lines:[{y:W,label:'Warning '+W.toFixed(2),color:C.peachDeep},{y:Cr,label:'Severe '+Cr.toFixed(2),color:C.terra},{x:S.med*100,label:'Median importance',color:C.mauve300}],
    tooltipFmt:p=>'<b>'+U.esc(p.name)+'</b><br>Importance '+p.value[0].toFixed(1)+'%<br>PSI '+p.value[1].toFixed(3)+' · '+SEV_NAME[sevOf(p.value[1])]+'<br>Missing '+p.value[2].toFixed(2)+'%<br><span style="opacity:.6">Click to inspect</span>'});
  opt.series[0].markLine.data.forEach(m=>{if(m.label)m.label.position='insideEndTop'});
  opt.series[0].markArea={silent:true,data:[[{xAxis:S.med*100,yAxis:W,itemStyle:{color:Ch.rgba(C.terra,.07)},label:{show:true,formatter:'High impact · drifting',position:'insideTopRight',color:C.terra,fontSize:11,fontWeight:600}},{xAxis:Math.ceil(mxI),yAxis:ML.nice(0,mxP,4)[1]}]]};
  return opt;
}
function corrOption(d,S){
  const ids=d.corr.ids,data=[];ids.forEach((a,i)=>ids.forEach((b,j)=>data.push([j,i,d.corr.matrix[i][j]])));
  const opt=Ch.heatmap({x:ids,y:ids,data,min:-1,max:1,colors:C.ramps.diverge,fmt:v=>v.toFixed(1),label:ids.length<=12,labelSize:10,labelFmt:(v,p)=>{const x=Array.isArray(p.data)?p.data:p.data.value;return x[2].toFixed(2)},xRotate:40,xTop:false,yLabelWidth:128,cell:1.5,vmHeight:150,
    tipFmt:v0=>{const v=Array.isArray(v0)?v0:v0.value;return '<b>'+U.esc(ids[v[1]])+'</b> vs <b>'+U.esc(ids[v[0]])+'</b><br>correlation '+(v[2]>0?'+':'')+v[2].toFixed(3)+'<br><span style="opacity:.6">Click to inspect '+U.esc(ids[v[1]])+'</span>'}});
  opt.series[0].label.color=undefined;opt.series[0].data=opt.series[0].data.map(it=>{const v=Array.isArray(it)?it:it.value;return{value:v,label:{color:Math.abs(v[2])>.55?'#FFFFFF':C.ink},itemStyle:ids[v[1]]===S.fid&&ids[v[0]]===S.fid?{borderColor:C.ink,borderWidth:2}:undefined}});
  opt.yAxis.axisLabel.color=v=>v===S.fid?C.terra:C.ink;opt.xAxis.axisLabel.color=v=>v===S.fid?C.terra:C.axis;
  return opt;
}
function pdpOption(d,S){
  const f=S.feat,p=f.pdp,eff=p.y.map(v=>(v-.5)*100),ykind=d.model.kind,yfmt=v=>(v>0?'+':'')+v.toFixed(1),yName=PDP_UNIT[ykind]||'Change in output';
  if(p.type==='cat')return Ch.bar({x:p.x,series:[{name:'Model response',data:eff,color:C.slate}],pointColors:eff.map(v=>v<0?C.terra:C.slate),yFmt:yfmt,legend:false,barMaxWidth:44,yName});
  const z=U.range(p.x.length,i=>-2.5+i*.25),dens=z.map(v=>U.pdf(v)),curD=z.map(v=>U.pdf(v,f.mu,f.sdr)),pk=Math.max(U.max(dens),U.max(curD)),dp=Math.abs(f.refSd)>=5?0:Math.abs(f.refSd)>=.5?1:2;
  const opt=Ch.line({legend:false,x:p.x.map(v=>v.toFixed(dp)),series:[{name:'Model response',data:eff,color:C.slate,width:2.6,z:5},{name:'Reference density',data:dens,color:C.olive,area:true,yAxisIndex:1,width:1.2,z:1},{name:'Current density',data:curD,color:C.terra300,dashed:true,width:1.4,yAxisIndex:1,z:2}],yFmt:yfmt,yName,xName:f.id+(f.unit?' ('+f.unit+')':''),
    tooltipFmt:ps=>'<b>'+U.esc(f.id)+' = '+ps[0].axisValue+'</b><br>'+ps.filter(q=>q.seriesName==='Model response').map(q=>q.marker+'Response <b>'+yfmt(q.value)+'</b>').join('')});
  opt.yAxis=[opt.yAxis,{type:'value',show:false,min:0,max:pk*3.3}];return opt;
}
function cmpOption(d,S){
  const f=S.feat,sev=f.sev==='none'?C.slate:f.sev==='severe'?C.terra:C.peachDeep;
  if(f.type==='cat')return Ch.groupedBar({x:f.cats,series:[{name:'Reference',data:f.refProbs.map(v=>v*100),color:C.olive},{name:'Current',data:f.curProbs.map(v=>v*100),color:sev}],yFmt:v=>v.toFixed(0)+'%',barMaxWidth:30});
  const dl=f.dist.labels,dens=[f.dist.ref,f.dist.cur].map(a=>dl.map((y,i)=>[y,a[i]]));
  return Ch.violin({categories:['Reference','Current'],densities:dens,colors:[C.olive,sev],medians:[f.refMean,f.curMean],q:[[f.refMean-.674*f.refSd,f.refMean+.674*f.refSd],[f.curMean-.674*f.curSd,f.curMean+.674*f.curSd]],yFmt:v=>fx(v),yMin:ML.nice(dl[0],dl[dl.length-1],4)[0],yMax:ML.nice(dl[0],dl[dl.length-1],4)[1],splitNumber:ML.nice(dl[0],dl[dl.length-1],4)[2]});
}
function classOption(d,S){
  const f=S.feat,b=d.byClass&&d.byClass[f.id];if(!b)return null;
  const names=d.groupNames.map((n,i)=>n+' (n '+d.groupN[i]+')');
  if(b.type==='cat'){const keep=d.groupN.map((n,i)=>n>0?i:-1).filter(i=>i>=0);
    return Ch.stackedBar({x:keep.map(i=>names[i]),series:b.cats.map((c,k)=>({name:c,data:keep.map(i=>b.shares[k][i]*100),color:C.series[k%C.series.length]})),yMax:100,yMin:0,yFmt:v=>v.toFixed(0)+'%',barMaxWidth:46,xRotate:keep.length>3?20:0})}
  const keep=b.dens.map((x,i)=>x?i:-1).filter(i=>i>=0);if(keep.length<2)return null;
  const g=b.dens[keep[0]];
  return Ch.violin({categories:keep.map(i=>names[i]),densities:keep.map(i=>b.dens[i]),colors:keep.map((i,k)=>C.series[k%C.series.length]),medians:keep.map(i=>b.med[i]),q:keep.map(i=>b.q[i]),yFmt:v=>fx(v),yMin:ML.nice(g[0][0],g[g.length-1][0],4)[0],yMax:ML.nice(g[0][0],g[g.length-1][0],4)[1],splitNumber:ML.nice(g[0][0],g[g.length-1][0],4)[2],xRotate:keep.length>3?20:0});
}
function summary(f){
  if(f.type==='num')return{ref:fx(f.refMean,f.unit)+' ± '+fx(f.refSd),cur:fx(f.curMean,f.unit)+' ± '+fx(f.curSd),shift:(f.mu>=0?'+':'−')+Math.abs(f.mu).toFixed(2)+' σ'};
  const top=f.cats.map((c,i)=>[c,f.refProbs[i],f.curProbs[i]]).sort((a,b)=>b[1]-a[1])[0];
  return{ref:f.cats.slice(0,3).map((c,i)=>c+' '+Math.round(f.refProbs[i]*100)+'%').join(' · '),cur:f.cats.slice(0,3).map((c,i)=>c+' '+Math.round(f.curProbs[i]*100)+'%').join(' · '),shift:'max '+(f.maxShift*100).toFixed(0)+' pp'};
}
function insight(d,S){
  const hi=S.hi.slice().sort((a,b)=>b.psi-a.psi);let title,text,feat=null;
  if(hi.length){feat=hi[0].id;title=hi.length+' high-impact feature'+(hi.length>1?'s':'')+' drifting';
    text=hi.slice(0,3).map(f=>f.id+' (importance '+Math.round(f.importance*100)+'%, PSI '+f.psi.toFixed(2)+')').join('; ')+'. Together they carry '+Math.round(U.sum(hi.map(f=>f.importance))*100)+'% of the model’s importance, so their drift is the most likely reason for any change in quality.'}
  else{const dr=S.fs.filter(f=>f.sev!=='none'&&f.sev!=='na').sort((a,b)=>b.psi-a.psi);
    if(dr.length){feat=dr[0].id;title='Drift is confined to minor features';text=dr.map(f=>f.id+' (PSI '+f.psi.toFixed(2)+', importance '+Math.round(f.importance*100)+'%)').join(', ')+' moved, but none sits above median importance. Keep watching; no action needed yet.'}
    else{title='No drift in the features that matter';text='All '+S.fs.length+' features are below PSI '+M.settings.psiWarn.toFixed(2)+'. The most important feature, '+S.sorted[0].id+' ('+Math.round(S.sorted[0].importance*100)+'%), is stable (PSI '+(S.sorted[0].psi==null?'—':S.sorted[0].psi.toFixed(3))+').';feat=S.sorted[0].id}}
  return UI.panel({cls:'c4',tone:'peach',title,sub:'Finding · '+DB.ENV_NAMES[d.env],body:'<p style="font-size:14px;line-height:1.5;margin:0">'+U.esc(text)+'</p><div class="row wrap gap8 mt12"><button class="btn sm" data-pick="'+U.esc(feat)+'">'+I('features',13)+'Inspect '+U.esc(feat)+'</button><button class="btn sm" data-drift="'+U.esc(feat)+'">'+I('drift',13)+'Open in Data Drift</button></div><div class="hr" style="background:rgba(32,33,43,.15)"></div><div class="eyebrow" style="color:rgba(32,33,43,.65)">Watchlist · top features by importance</div><div class="hlist mt8">'+S.sorted.slice(0,6).map(f=>'<div class="hrow" data-pick="'+U.esc(f.id)+'" tabindex="0" role="link" style="border-color:rgba(32,33,43,.12)"><span class="mono" style="width:18px">'+f.rank+'</span><div class="grow"><div class="nm">'+U.esc(f.id)+'</div></div><span class="mono">'+Math.round(f.importance*100)+'%</span>'+UI.badge(SEV_BADGE[f.sev],f.psi==null?'n/a':'PSI '+f.psi.toFixed(2))+'</div>').join('')+'</div>'});
}

M.page('feature-analytics',{
  paramLabel:p=>(DB.model(p)||{name:p}).name,
  async load(ctx){
    const d=await M.Api.featuresOverview(ctx.f,ctx.param);
    if(M.hint&&M.hint.feature){if(d.features.some(f=>f.id===M.hint.feature))ctx.state.feature=M.hint.feature;M.hint={}}
    return d;
  },
  view(d,ctx){
    const head=UI.pageHeader({eyebrow:'Analytics',title:'Feature analytics',desc:d.model.name+' · '+DB.ENV_NAMES[d.env]+'. What the model relies on, how the inputs relate to each other, and whether serving data still looks like training data.',
      actions:d.hasData?'<button class="btn" data-export>'+I('download',14)+'Export feature table</button>':''});
    if(d.offlineOnly)return head+UI.filterBar(ML.modelSelect(d))+'<div class="grid">'+UI.panel({cls:'c12',body:UI.empty({icon:'lock',title:'Features are not monitored for this model',text:d.model.name+' is a text-pair model: its inputs are raw prompts and responses, not tabular features, and it has never served traffic. Feature statistics apply to the tabular and LLM models.'})})+'</div>';
    if(!d.hasData)return head+UI.filterBar(ML.modelSelect(d))+'<div class="grid">'+ML.noData(d,'feature-analytics')+'</div>';
    const S=derive(d,ctx.state),f=S.feat,sm=summary(f),partners=d.corr.ids.map((id,j)=>[id,d.corr.matrix[d.corr.ids.indexOf(f.id)][j]]).filter(p=>p[0]!==f.id).sort((a,b)=>Math.abs(b[1])-Math.abs(a[1])).slice(0,3);
    const bar=UI.filterBar(ML.modelSelect(d)+UI.select({id:'fa-feature',label:'Feature',attr:'ffeature',value:S.fid,options:S.sorted.map(x=>({v:x.id,label:'#'+x.rank+'  '+x.id}))})+'<div class="sp"></div><div class="muted" style="font-size:12px;max-width:380px">Click a feature in any chart or the table to update the detail panels. Importance is a property of the trained model; PSI and missing % are measured on '+U.compact(d.nCur,1)+' rows served today.</div>');
    const imp=S.sorted.length;
    const strip=UI.panel({cls:'c12',tone:'well',body:'<div class="row between wrap gap12"><div class="row gap12" style="align-items:center"><div><div class="eyebrow">Selected feature</div><div style="font-size:20px;font-weight:620;letter-spacing:-.02em">'+U.esc(f.id)+'</div></div>'+UI.badge(SEV_BADGE[f.sev],SEV_NAME[f.sev]+(f.psi!=null?' · PSI '+f.psi.toFixed(2):''))+(f.hi?UI.badge('crit','High impact'):'')+'</div><div class="row gap8"><button class="btn sm" data-drift="'+U.esc(f.id)+'">'+I('drift',13)+'Data Drift</button><button class="btn sm" data-quality="'+U.esc(f.id)+'">'+I('quality',13)+'Data Quality</button></div></div>'+
      '<div class="stat-row mt12" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))"><div class="s"><span>Type</span><b>'+(f.type==='num'?'Continuous'+(f.unit?' · '+U.esc(f.unit):''):'Categorical · '+f.cats.length)+'</b></div><div class="s"><span>Importance</span><b>'+(f.importance*100).toFixed(1)+'% · rank '+f.rank+' of '+imp+'</b></div><div class="s"><span>Reference</span><b style="font-size:13px">'+U.esc(sm.ref)+'</b></div><div class="s"><span>Current</span><b style="font-size:13px">'+U.esc(sm.cur)+'</b></div><div class="s"><span>Shift</span><b>'+U.esc(sm.shift)+'</b></div><div class="s"><span>Missing (range avg)</span><b>'+U.pc(f.missing,2)+'</b></div><div class="s"><span>Most correlated</span><b style="font-size:13px">'+partners.map(p=>U.esc(p[0])+' ('+(p[1]>0?'+':'−')+Math.abs(p[1]).toFixed(2)+')').join(' · ')+'</b></div></div>'});
    return head+bar+'<div class="grid">'+kpis(d,S)+
      UI.chartPanel({cls:'c4',id:'ch-imp',h:Math.max(260,60+imp*27),title:'Feature importance',sub:'Share of model gain · click to inspect',tip:'Importance is a property of the trained model. Terracotta bars are high-impact features (at or above median importance) whose PSI is past the warning threshold; peach is the selected feature.',aria:'Ranked bar chart of feature importance',legend:UI.legendRow([{color:C.slate,label:'Feature'},{color:C.terra,label:'High impact, drifting'},{color:C.peachDeep,label:'Selected'}])})+
      UI.chartPanel({cls:'c8',id:'ch-scatter',h:Math.max(300,60+imp*27),title:'Importance versus drift',sub:'Each dot is a feature · size = missing share · upper right = high-impact drift',tip:'x: importance in the model. y: PSI today. Bubble size: average missing share over the range. The shaded corner holds features that matter and have drifted. Click a dot to inspect it; use Data Drift for the full time series.',aria:'Scatter chart of feature importance against PSI',legend:UI.legendRow([{color:C.olive,label:'No drift'},{color:C.peachDeep,label:'Moderate'},{color:C.terra,label:'Severe'}])})+
      insight(d,S)+
      UI.chartPanel({cls:'c8',id:'ch-corr',h:Math.max(320,70+imp*30),title:'Feature correlation matrix',sub:'Pairwise correlation of feature values · demo values · terracotta negative, slate positive',tip:'Strongly correlated features carry overlapping information, so their individual importances are shared and drift in one can mask or mimic drift in another. Categorical features use encoded values here; a production system would use Cramér’s V for them.',aria:'Heatmap of pairwise feature correlations'})+
      strip+
      UI.chartPanel({cls:'c4',id:'ch-pdp',h:290,title:'Partial dependence',sub:'How the model output responds to '+f.id+' · illustrative',tip:'Illustrative response curve generated for the demo: the average change in model output as this feature varies with the others held at their usual values. Shaded areas show where the reference (olive) and current (dashed) data actually lie.',aria:'Partial dependence curve of the selected feature',legend:UI.legendRow([{color:C.slate,label:'Model response'},{color:C.olive,label:'Reference density'},{color:C.terra300,label:'Current density'}])})+
      UI.chartPanel({cls:'c4',id:'ch-cmp',h:290,title:f.type==='num'?'Reference versus current':'Category shares',sub:f.type==='num'?'Violin of '+f.id+' · dot = median, bar = interquartile range':'Reference against current share of each category',tip:'Reference is the training distribution. Current is today’s serving data. Colour follows the PSI severity.',aria:'Distribution of the selected feature, reference versus current'})+
      UI.chartPanel({cls:'c4',id:'ch-class',h:290,title:f.id+' by '+(d.groupLabel||'predicted class').toLowerCase(),sub:d.sample?'From a sample of '+U.n(d.sample)+' scored requests from the last 36 hours':'No prediction sample in this environment',tip:'Do predictions of different classes see different input values? A feature that separates the classes is doing its job; one that does not is dead weight.',aria:'Distribution of the selected feature by predicted class'})+
      UI.panel({cls:'c12',title:'Feature statistics',sub:'Reference = training distribution · current = today · click a row to inspect',flush:true,body:'<div id="tbl-feat"></div>'})+'</div>';
  },
  mount(root,d,ctx){
    ML.bindModel(root,'feature-analytics');
    if(!d.hasData)return;
    const S=derive(d,ctx.state),f=S.feat,pick=id=>id&&ctx.setState({feature:id});
    const im=importanceOption(d,S);Ch.mount('#ch-imp',im.opt,{onClick:p=>pick((im.items[p.dataIndex]||{}).name)});
    Ch.mount('#ch-scatter',scatterOption(d,S),{onClick:p=>pick(p.name)});
    Ch.mount('#ch-corr',corrOption(d,S),{onClick:p=>{if(p.data){const v=Array.isArray(p.data)?p.data:p.data.value;pick(d.corr.ids[v[1]])}}});
    Ch.mount('#ch-pdp',pdpOption(d,S));
    Ch.mount('#ch-cmp',cmpOption(d,S));
    const co=classOption(d,S);Ch.mount('#ch-class',co,co?{}:{empty:{title:'Not enough predictions',text:d.sample?'Fewer than 8 scored requests fall in all but one group in the sample.':'No scored-request sample exists for this model in '+DB.ENV_NAMES[d.env]+'.'}});
    const tb=root.querySelector('#tbl-feat');
    if(tb)UI.table(tb,{id:'feat-table-'+d.model.id,rowKey:r=>r.id,pageSize:12,search:{placeholder:'Filter features'},exportName:'meridian-features-'+d.model.id+'-'+d.env,rowClass:r=>r.id===S.fid?'sel':'',initialSort:{key:'importance',dir:'desc'},rows:S.fs,onRowClick:r=>pick(r.id),
      columns:[{key:'id',label:'Feature',render:r=>'<span class="name">'+U.esc(r.id)+'</span><span class="sub">'+(r.type==='num'?'continuous'+(r.unit?' · '+U.esc(r.unit):''):'categorical')+'</span>',text:r=>r.id},
        {key:'ref',label:'Reference',sort:r=>r.type==='num'?r.refMean:0,render:r=>'<span class="mono">'+U.esc(summary(r).ref)+'</span>',text:r=>summary(r).ref},
        {key:'shift',label:'Current shift',sort:r=>r.type==='num'?Math.abs(r.mu):r.maxShift,render:r=>'<span class="mono">'+U.esc(summary(r).shift)+'</span>',text:r=>summary(r).shift},
        {key:'missing',label:'Missing %',align:'r',mono:true,render:r=>U.pc(r.missing,2),text:r=>String(r.missing)},
        {key:'importance',label:'Importance',align:'r',mono:true,render:r=>'<b>'+(r.importance*100).toFixed(0)+'%</b><span class="sub">rank '+r.rank+'</span>',text:r=>String(r.importance)},
        {key:'psi',label:'PSI',align:'r',mono:true,render:r=>r.psi==null?'—':r.psi.toFixed(3),text:r=>String(r.psi)},
        {key:'trail',label:'30 days',sortable:false,export:false,render:r=>UI.spark(r.psiTrail.map(v=>v==null?NaN:v),{color:r.sev==='severe'?C.terra:r.sev==='moderate'?C.peachDeep:C.olive,w:84,h:22,min:0})},
        {key:'sev',label:'Severity',sort:r=>r.psi==null?-1:r.psi,render:r=>UI.badge(SEV_BADGE[r.sev],SEV_NAME[r.sev])+(r.hi?' '+UI.badge('crit','High impact'):''),text:r=>r.sev+(r.hi?' high impact':'')}]});
    UI.on(root,'change','[data-ffeature]',(e,t)=>pick(t.value));
    UI.on(root,'click','[data-pick]',(e,t)=>pick(t.dataset.pick));
    UI.on(root,'click','[data-drift]',(e,t)=>{M.hint={feature:t.dataset.drift};M.nav('data-drift',d.model.id)});
    UI.on(root,'click','[data-quality]',(e,t)=>{M.hint={feature:t.dataset.quality};M.nav('data-quality',d.model.id)});
    UI.on(root,'click','[data-export]',()=>UI.exportCsv('meridian-features-'+d.model.id+'-'+d.env,S.fs,[{label:'Feature',value:r=>r.id},{label:'Type',value:r=>r.type},{label:'Importance',value:r=>r.importance},{label:'Importance rank',value:r=>r.rank},{label:'Reference',value:r=>summary(r).ref},{label:'Current',value:r=>summary(r).cur},{label:'Shift',value:r=>summary(r).shift},{label:'Missing % (range avg)',value:r=>r.missing},{label:'PSI',value:r=>r.psi},{label:'Severity',value:r=>r.sev},{label:'High impact drifting',value:r=>r.hi}]));
  }
});
})();
