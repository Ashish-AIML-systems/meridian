/* Page: Model Performance. Live and offline quality of one model, by version, with cross-filtering (click a day on the trend to
   recompute the confusion matrix) and a degradation timeline. Content depends on model.kind (binary, multiclass, regression, llm). */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,ML=M.ML;
const STAGE={production:'Production',staging:'Staging',development:'Development',candidate:'Candidate',archived:'Archived',failed:'Failed'};
const SEV_COLOR={none:C.slate,moderate:C.peachDeep,severe:C.terra,na:C.olive300};
const DARK_SERIES=[C.peach,'#A9BCCA',C.olive300,C.terra300];
const EV_COLOR={deploy:'#B9ABB0',rollback:'#B9ABB0',drift:C.terra300,quality:C.olive300,degradation:C.peach};
const EV_SHORT={deploy:e=>'Deploy '+e.version,rollback:e=>'Rollback '+e.version,drift:()=>'Drift alert',quality:()=>'Quality alert',degradation:()=>'Performance alert'};
const dayName=(d,k)=>d.x[k];
const wmean=(a,w)=>{let s=0,n=0;a.forEach((v,i)=>{if(v!=null&&w[i]>0){s+=v*w[i];n+=w[i]}});return n?s/n:null};

/* ---------------------------------------------------------------- derived view state */
function derive(d,st){
  const defs=ML.METRICS[d.model.kind],key=defs.some(x=>x.k===st.metric)?st.metric:d.primary,def=defs.find(x=>x.k===key);
  const ver=(st.ver&&st.ver!=='all'&&st.verModel===d.model.id)?d.versions.find(v=>v.version===st.ver)||null:null;
  const n0=d.win.k1-d.win.k0+1;let ks=d.win.k1-Math.max(n0,14)+1;
  if(ver&&ver.served&&ver.j0!=null)ks=Math.min(ks,Math.max(0,ver.j0-d.jBase-1));
  ks=Math.max(0,ks);
  const serving=d.versions.find(v=>v.version===d.serving)||d.versions[d.versions.length-1];
  const day=(st.day!=null&&st.day>=ks&&st.day<=d.win.k1&&d.conf[st.day])?st.day:null;
  return{defs,key,def,ver,ks,k1:d.win.k1,serving,day,primaryDef:defs.find(x=>x.k===d.primary)};
}
/* contiguous index runs where pred(value) holds; single-day runs are widened by one day so the shading is visible */
function runs(vals,pred){const out=[];let a=null;vals.forEach((v,i)=>{const on=v!=null&&pred(v);if(on&&a==null)a=i;if(!on&&a!=null){out.push([a,i-1]);a=null}});if(a!=null)out.push([a,vals.length-1]);return out}
const areas=(x,rs,color,alpha)=>rs.map(([a,b])=>({x0:x[a],x1:x[Math.min(b+(a===b?1:0),x.length-1)],color,alpha}));
const thr=(def,b,pct)=>b==null?null:def.up?b*(1-pct/100):b*(1+pct/100);

/* ---------------------------------------------------------------- the finding */
function finding(d,S){
  const kind=d.model.kind,key=d.primary,def=S.primaryDef,wp=M.settings.perfWarnPct,cp=M.settings.perfCritPct;
  const b=d.baseline&&d.baseline[key],r3=wmean(d.series[key].slice(-3),d.nDay.slice(-3));
  const top=d.features.filter(f=>f.psi!=null).sort((a,c)=>c.psi-a.psi)[0],topSev=top?ML.sev(top.psi):'none';
  if(b==null||r3==null)return{tone:'ok',title:'Not enough history',text:'There are too few days of labelled predictions in this environment to compute a 14-day baseline.',feat:null,kv:'',foot:''};
  const drop=(def.up?1-r3/b:r3/b-1)*100,level=drop>=cp?'crit':drop>=wp?'warn':'ok';
  const rel=d.degr.rel[key],len=rel.length;let end=len-1;while(end>0&&rel[end]==null)end--;
  let start=null;if(rel[end]!=null&&rel[end]<=-wp){start=end;for(let i=end-1;i>=0;i--){if(rel[i]!=null&&rel[i]<=-wp)start=i;else if(rel[i+1]!=null&&i>0&&rel[i-1]!=null&&rel[i-1]<=-wp)continue;else if(rel[i]==null)continue;else break}}
  const vals=d.series[key],low=vals.reduce((m,v,i)=>v!=null&&d.ver[i]===d.serving&&(m<0||(def.up?v<vals[m]:v>vals[m]))&&i>=S.ks?i:m,-1);
  let text,title;
  if(level==='ok'){title='Within thresholds';text=def.l+' over the last 3 days is '+ML.fmt(def,r3)+', '+Math.abs(drop).toFixed(1)+'% '+(drop<=0?'above':'below')+' the 14-day baseline of '+ML.fmt(def,b)+'. The weakest day in view was '+dayName(d,low)+' ('+ML.fmt(def,vals[low])+').'}
  else{title=level==='crit'?'Degradation detected':'Quality is slipping';text=def.l+' over the last 3 days is '+ML.fmt(def,r3)+', down '+drop.toFixed(1)+'% from the 14-day baseline of '+ML.fmt(def,b)+' ('+(level==='crit'?'critical':'warning')+' threshold '+(level==='crit'?cp:wp)+'%).'+(start!=null?' The metric first fell below the warning line on '+dayName(d,start)+'.':'')}
  if(top&&topSev!=='none')text+=' '+top.id+' is the most drifted input (PSI '+top.psi.toFixed(2)+', '+topSev+')'+(level==='ok'?', not yet visible in quality.':', the first place to look.');
  const f=ML.fmt,kvh=UI.kv([['14-day baseline',f(def,b)],['Last 3 days',f(def,r3)],['Change',(drop>0?'−':'+')+Math.abs(drop).toFixed(1)+'%'],['Thresholds','−'+wp+'% warn · −'+cp+'% critical']]);
  return{tone:level,title,text,feat:top&&topSev!=='none'?top.id:null,drop,level,kv:'<div class="hr" style="background:rgba(32,33,43,.15)"></div>'+kvh,foot:'Baseline: '+d.baselineRange.join(' to ')+'. Thresholds are set in Settings.'};
}

/* ---------------------------------------------------------------- chart options */
function trendOption(d,S,st){
  const {ks,k1,def,key}=S,x=d.x.slice(ks,k1+1),vals=d.series[key].slice(ks,k1+1),vers=d.ver.slice(ks,k1+1);
  const series=[];
  if(S.ver){
    series.push({name:'Other versions',data:vals.map((v,i)=>vers[i]===S.ver.version?null:v),color:C.mauve300,width:1.6,dotted:true});
    series.push({name:'Live · v'+S.ver.version,data:vals.map((v,i)=>vers[i]===S.ver.version?v:null),color:C.slate,width:2.6,symbols:true,symbolSize:5});
  }else series.push({name:'Live '+def.l,data:vals,color:C.slate,width:2.4});
  const offV=S.ver||S.serving,off=offV&&offV.offline?offV.offline[key]:null;
  if(off!=null)series.push({name:'Offline evaluation · v'+offV.version,data:x.map(()=>off),color:C.olive,dashed:true,width:1.6});
  const b=d.baseline&&d.baseline[key],wp=M.settings.perfWarnPct,cp=M.settings.perfCritPct,warn=thr(def,b,wp),crit=thr(def,b,cp);
  const markLines=[];if(warn!=null)markLines.push({y:warn,label:'Warning '+(def.up?'−':'+')+wp+'%',color:C.peachDeep});if(crit!=null)markLines.push({y:crit,label:'Critical '+(def.up?'−':'+')+cp+'%',color:C.terra});
  const nums=vals.filter(v=>v!=null).concat([off,warn,crit].filter(v=>v!=null)),lo=Math.min.apply(null,nums),hi=Math.max.apply(null,nums),pad=(hi-lo)*.1||Math.abs(hi)*.01||.01;
  const shadeV=S.ver?S.ver.version:d.serving,shade=vals.map((v,i)=>vers[i]===shadeV?v:null);
  const bounded=def.t!=='num',nz=ML.nice(bounded?Math.max(0,lo-pad):lo-pad,bounded&&def.up?Math.min(1,hi+pad):hi+pad,4);
  const opt=Ch.line({x,series,yMin:nz[0],yMax:bounded&&def.up?Math.min(1,nz[1]):nz[1],splitNumber:nz[2],yFmt:v=>def.t==='num'?ML.nf(v):ML.fmt(def,v),markLines,zoom:x.length>=45,
    markAreas:warn!=null?areas(x,runs(shade,v=>def.up?v<crit:v>crit),C.terra,.16).concat(areas(x,runs(shade,v=>(def.up?v<warn&&v>=crit:v>warn&&v<=crit)),C.peach,.5)):undefined,
    tooltipFmt:ps=>{const i=ps[0].dataIndex,v=vals[i];return '<b>'+x[i]+'</b>'+(vers[i]?' · v'+vers[i]:'')+'<br>'+def.l+': <b>'+ML.fmt(def,v)+'</b>'+(off!=null?'<br>Offline: '+ML.fmt(def,off):'')+'<br>'+U.n(d.nDay[ks+i])+' labelled rows<br><span style="opacity:.6">Click to recompute the matrix for this day</span>'}});
  const ev=d.events.filter(e=>(e.kind==='deploy'||e.kind==='rollback')&&e.j-d.jBase>=ks&&e.j-d.jBase<=k1).map(e=>({x:x[e.j-d.jBase-ks],label:'v'+e.version,color:C.mauve,pos:'insideEndTop'}));
  if(S.day!=null)ev.push({x:x[S.day-ks],label:'Matrix day',color:C.peachDeep,dash:false,width:2});
  ML.vlines(opt,ev);return opt;
}
function confMatrix(d,S){
  if(S.day!=null)return{m:d.conf[S.day],label:'Day: '+d.x[S.day],n:d.nDay[S.day],day:true};
  if(S.ver&&S.ver.live){const a=S.ver.live;return{m:d.model.kind==='binary'?[[a.tn,a.fp],[a.fn,a.tp]]:a.matrix,label:'v'+S.ver.version+' · '+S.ver.days+' days served',n:a.n}}
  return{m:d.confPeriod,label:d.win.label,n:d.cur&&d.cur.n};
}
function confOpt(d,matrix){
  const o=Ch.confusion({labels:d.model.kind==='binary'?d.model.classNames:d.model.classes,matrix});
  o.xAxis.axisLabel.interval=0;o.xAxis.axisLabel.fontSize=10.5;o.xAxis.axisLabel.formatter=v=>v.length>8?v.slice(0,7)+'…':v;o.yAxis.axisLabel.formatter=v=>v.length>12?v.slice(0,11)+'…':v;
  o.grid.top=50;o.xAxis.nameLocation='middle';o.xAxis.nameGap=30;o.xAxis.nameTextStyle={color:C.axis,fontSize:11.5,padding:0};
  o.yAxis.nameLocation='middle';o.yAxis.nameRotate=90;o.yAxis.nameGap=d.model.kind==='binary'?66:74;o.yAxis.nameTextStyle={color:C.axis,fontSize:11.5,padding:0};return o;
}
function curveSeries(d,S,which){
  const out=[],marks=[];let live=S.ver&&S.ver.liveCurve?S.ver.liveCurve:d.curve;
  d.versions.forEach(v=>{const o=v.offline;if(!o||!o[which])return;const isSel=S.ver?v.version===S.ver.version:v.version===d.serving;
    const auc=which==='roc'?o.auc:o.prauc;
    out.push({name:'v'+v.version+' offline · '+auc.toFixed(3),points:o[which].map(p=>[p[0],p[1]]),color:isSel?C.olive:v.served?C.mauve300:C.terra300,width:isSel?2:1.2,dashed:isSel||!v.served,z:isSel?4:2})});
  if(live){const a=which==='roc'?live.auc:live.prauc;out.unshift({name:'Live '+(S.ver?'v'+S.ver.version:'period')+' · '+a.toFixed(3),points:live[which],color:C.slate,width:2.6,z:5});
    marks.push(which==='roc'?{name:'Live operating point',x:live.op.fpr,y:live.op.tpr,color:C.peachDeep,size:12}:{name:'Live operating point',x:live.op.tpr,y:live.op.precision,color:C.peachDeep,size:12})}
  const sel=S.ver||S.serving;if(sel&&sel.offline&&sel.offline.op&&which==='roc')marks.push({name:'Offline operating point',x:sel.offline.op.fpr,y:sel.offline.op.tpr,color:C.olive,size:9});
  if(sel&&sel.offline&&which==='pr')marks.push({name:'Offline operating point',x:sel.offline.recall,y:sel.offline.precision,color:C.olive,size:9});
  return{series:out,marks};
}
function versionCompare(d,S){
  const vs=d.versions.filter(v=>v.served||(v.offline&&v.offline[S.key]!=null)),def=S.def;
  return Ch.groupedBar({x:vs.map(v=>'v'+v.version),series:[{name:'Offline evaluation',data:vs.map(v=>v.offline?v.offline[S.key]:null),color:C.olive,label:false},{name:'Live (all days served here)',data:vs.map(v=>v.live?v.live[S.key]:null),color:C.slate}],scale:def.t!=='num'||true,yFmt:v=>def.t==='num'?ML.nf(v):ML.fmt(def,v),barMaxWidth:30});
}
function errOption(d){
  const e=d.err;if(!e)return null;
  if(e.kind==='conf'){const nc=U.sum(e.correct)||1,nw=U.sum(e.wrong)||1;
    return Ch.histogram({x:e.labels,series:[{name:'Correct predictions',data:e.correct.map(v=>v/nc*100),color:C.olive},{name:'Wrong predictions',data:e.wrong.map(v=>v/nw*100),color:C.terra}],yFmt:v=>v.toFixed(0)+'%',xInterval:1,xFmt:(v,i)=>i%2===0?v:'',xName:'Confidence of the predicted class'})}
  if(e.kind==='resid'){const lim=2*e.sigma,out=e.centers.map(c=>Math.abs(c-e.bias)>lim);
    return Ch.histogram({x:e.centers.map(c=>e.sigma>=5?String(Math.round(c)):c.toFixed(2)),series:[{name:'Within ±2σ',data:e.counts.map((v,i)=>out[i]?null:v),color:C.slate},{name:'Beyond ±2σ',data:e.counts.map((v,i)=>out[i]?v:null),color:C.terra}],yFmt:v=>U.compact(v),xInterval:2,xName:'Forecast error ('+e.unit+')'})}
  return Ch.histogram({x:e.labels,series:[{name:'Acceptable',data:e.bins.map((v,i)=>.2+.05*i<.55-1e-9?null:v),color:C.slate},{name:'Low quality (below 0.55)',data:e.bins.map((v,i)=>.2+.05*i<.55-1e-9?v:null),color:C.terra}],yFmt:v=>U.compact(v),xInterval:1,xFmt:(v,i)=>i%2===0?v:'',xName:'Judge score'});
}
function degrOption(d,S){
  const len=Math.max(30,d.win.k1-d.win.k0+1),k0=Math.max(0,d.win.k1-len+1),k1=d.win.k1,x=d.x.slice(k0,k1+1),wp=M.settings.perfWarnPct,cp=M.settings.perfCritPct;
  const series=d.degr.keys.map((k,i)=>({name:d.degr.labels[i],data:d.degr.rel[k].slice(k0,k1+1),color:DARK_SERIES[i],width:i===0?2.6:1.5,dotted:i>0}));
  const prim=series[0].data.map((v,i)=>d.ver[k0+i]===d.serving?v:null),all=[].concat.apply([],series.map(s=>s.data)).filter(v=>v!=null);
  const opt=Ch.line({dark:true,x,series,yMin:Math.min(-cp*1.5,Math.min.apply(null,all)-1),yMax:Math.max(3,Math.max.apply(null,all)+1),yFmt:v=>(v>0?'+':'')+v.toFixed(0)+'%',zoom:false,
    markLines:[{y:0,label:'Baseline',color:'#8C8794',textColor:'#A9A3AE'},{y:-wp,label:'Warning −'+wp+'%',color:C.peach},{y:-cp,label:'Critical −'+cp+'%',color:C.terra300}],
    markAreas:areas(x,runs(prim,v=>v<=-cp),C.terra300,.28).concat(areas(x,runs(prim,v=>v<=-wp&&v>-cp),C.peach,.18)),
    tooltipFmt:ps=>{const i=ps[0].dataIndex;return '<b>'+x[i]+'</b>'+(d.ver[k0+i]?' · v'+d.ver[k0+i]:'')+'<br>'+ps.map(p=>p.marker+p.seriesName+': <b>'+(p.value==null?'—':(p.value>0?'+':'')+p.value.toFixed(1)+'%')+'</b>').join('<br>')+'<br><span style="opacity:.6">Change vs 14-day baseline; negative is worse</span>'}});
  const evs=d.events.filter(e=>e.j-d.jBase>=k0&&e.j-d.jBase<=k1);
  ML.vlines(opt,evs.map(e=>({x:x[e.j-d.jBase-k0],label:EV_SHORT[e.kind](e),color:EV_COLOR[e.kind],textColor:'#EDE6DA',bg:'rgba(32,33,43,.8)'})));
  return{opt,evs,k0};
}
function importanceItems(d){return d.features.map(f=>({name:f.id,value:f.importance*100,color:SEV_COLOR[f.psi==null?'na':ML.sev(f.psi)],psi:f.psi,sev:f.psi==null?'na':ML.sev(f.psi)}))}

/* ---------------------------------------------------------------- views */
function kpis(d,S){
  const kind=d.model.kind,a=S.ver?(S.ver.live||S.ver.offline):d.cur,ref=S.ver?(S.ver.live?S.ver.offline:null):d.prev;
  const refText=S.ver?'Offline evaluation of v'+S.ver.version:'Previous period';
  const order=S.defs.slice().sort((p,q)=>(q.k===d.primary)-(p.k===d.primary));
  const unit=d.model.target?d.model.target.unit:'';
  return order.map(def=>{
    const v=a?a[def.k]:null,prev=ref?ref[def.k]:null,isP=def.k===d.primary;
    const spark=!S.ver?d.series[def.k].slice(-14).map(x=>x==null?NaN:x):null;
    const valText=def.t==='pct'?(v*100).toFixed(1):def.t==='pct2'?(v*100).toFixed(2):def.t==='f3'?(v==null?'—':v.toFixed(3)):ML.nf(v),u=def.t==='pct'||def.t==='pct2'?'%':def.t==='pc'?'%':(def.k==='mae'||def.k==='rmse')?unit:def.k==='mse'?(unit?unit+'²':''):'';
    const meta=ref?'Prev. '+ML.fmt(def,prev):S.ver&&!S.ver.live?'Offline only':'';
    return UI.kpi({cls:'c3 half',tone:isP?'slate':'',label:def.l+(isP?' · primary':''),tip:def.tip+(S.ver?' Value is for the days v'+S.ver.version+' served here.':''),value:v==null||v!==v?'—':valText,unit:v==null||v!==v?'':u,
      delta:ref&&v!=null?ML.delta(def,v,prev,ML.fmt(def,prev)+' ('+refText.toLowerCase()+')'):'',meta,spark,sparkColor:isP?C.peach:C.slate,sparkW:170,sparkH:28});
  }).join('');
}
function filterBar(d,S){
  const verOpts=[{v:'all',label:'All versions (live)'}].concat(d.versions.slice().reverse().map(v=>({v:v.version,label:'v'+v.version+' · '+(STAGE[v.stage]||v.stage)+(v.served?'':' · not served here')})));
  return UI.filterBar(ML.modelSelect(d)+UI.select({id:'perf-ver',label:'Version',attr:'pver',value:S.ver?S.ver.version:'all',options:verOpts})+UI.select({id:'perf-metric',label:'Trend metric',attr:'pmetric',value:S.key,options:S.defs.map(x=>({v:x.k,label:x.l}))})+'<div class="sp"></div><div class="muted" style="font-size:12px;max-width:340px">Date range follows the global selector ('+U.esc(d.win.label.toLowerCase())+'). Live metrics use labelled predictions only.</div>');
}
function header(d,S){
  const m=d.model,sub=m.name+' · '+(ML.KIND[m.kind]||m.kind)+' · '+(d.offlineOnly?'offline evaluation only':DB.ENV_NAMES[d.env]+(d.serving?' · serving v'+d.serving:''));
  return UI.pageHeader({eyebrow:'Analytics',title:'Model performance',desc:d.hasData?sub+'. Deltas compare with the previous period of equal length.':sub,
    actions:d.hasData?'<button class="btn" data-export>'+I('download',14)+'Export daily metrics</button>':''});
}
function viewOffline(d){
  const m=d.model,v2=d.versions.find(v=>v.version==='v2.0.0')||d.versions[d.versions.length-1],o=v2.offline,v1=d.versions[0].offline;
  const k=(label,val,tip,meta,tone,cls)=>UI.kpi({cls:cls||'c2',tone,label,tip,value:val,meta});
  const kp=[k('Pairwise accuracy',U.pct(o.pairAcc,1),'Share of held-out preference pairs where the chosen response scored higher. Measured on '+U.n(o.n)+' test pairs of HH-RLHF helpful-base.','Measured · v2.0.0','slate'),
    k('Longer-wins baseline',U.pct(o.baselineLonger,1),'Accuracy of the trivial rule that always prefers the longer response.','Model is +'+((o.pairAcc-o.baselineLonger)*100).toFixed(1)+' pp'),
    k('Validation accuracy',U.pct(o.valAcc,1),'Accuracy on the validation split used for checkpoint selection.','Measured'),
    k('Test loss',U.f(o.loss,3),'Bradley-Terry loss on the test split. ln 2 = 0.693 means chance level.','Chance = 0.693'),
    k('Calibration (ECE)',U.f(o.ece,3),'Expected calibration error of the preference probability.','Measured'),
    k('Mean margin',U.f(o.margin,2),'Average reward gap between chosen and rejected responses.','v1.0.0: '+U.f(v1.margin,2))].join('');
  const runs=d.runs.filter(r=>r.final!=null);
  return header(d,null)+UI.filterBar(ML.modelSelect(d)+'<div class="sp"></div><span class="badge b-ok">'+I('checkCircle',12)+'Measured results</span>')+
    '<div class="grid">'+
      UI.panel({cls:'c12',tone:'well',body:'<div class="row gap12" style="align-items:flex-start"><span style="color:var(--mauve);margin-top:2px">'+I('lock',18)+'</span><div><b>Offline only. No production telemetry exists for this model.</b><div class="muted" style="margin-top:2px">The figures below are measured results from the PreferenceLab experiment runs. Live accuracy, drift, data quality and prediction analytics are not available because the model has never served traffic. Nothing here is simulated.</div></div></div>'})+
      kp+
      UI.chartPanel({cls:'c7',id:'ch-off-runs',h:300,title:'Test accuracy by training run',sub:'Pairwise accuracy on held-out pairs. Dashed lines: chance (50%) and the longer-wins baseline',tip:'v1 runs finished at chance level. gate_3k is scored on a 500-pair sample and is noisy. main_10k (v2) is the final model.',aria:'Bar chart of pairwise accuracy by run'})+
      UI.panel({cls:'c5',title:'Runs behind these numbers',sub:d.runs.length+' runs across '+d.versions.length+' versions',body:'<div class="hlist">'+d.runs.map(r=>'<a class="hrow" href="#training-runs--'+r.id+'" style="text-decoration:none;color:inherit"><span class="badge b-'+(r.status==='completed'?'ok':'neutral')+'">'+(r.status==='completed'?'Completed':U.esc(r.status))+'</span><div class="grow"><div class="nm">'+U.esc(r.name)+'</div><div class="why">'+(r.final!=null?'Test accuracy '+U.pct(r.final,1):'No result')+(r.valAcc!=null?' · validation '+U.pct(r.valAcc,1):'')+'</div></div></a>').join('')+'</div>',foot:'<a class="link" href="#experiments--exp-pl-v2">Open experiment exp-pl-v2</a>'})+
      UI.panel({cls:'c12',body:UI.empty({icon:'inbox',title:'Live analytics are not available for this model',text:'Confusion matrix over time, version-by-day trends, ROC from production traffic, drift and null-rate monitoring all need served predictions. Deploy the model to an environment first.'})})+
    '</div>';
}
function view(d,ctx){
  if(d.offlineOnly)return viewOffline(d);
  if(!d.hasData)return header(d,null)+UI.filterBar(ML.modelSelect(d))+'<div class="grid">'+ML.noData(d,'model-performance')+'</div>';
  const st=ctx.state,S=derive(d,st),kind=d.model.kind,F=finding(d,S),m=d.model,cm=confMatrix(d,S);
  const sc=S.ver?'v'+S.ver.version:'all versions',nImp=d.features.length;
  const note=S.ver?UI.panel({cls:'c12',tone:'well',body:'<div class="row gap8"><span style="color:var(--mauve)">'+I('info',16)+'</span><div>'+(S.ver.served?'Showing v'+U.esc(S.ver.version)+': live metrics are the '+S.ver.days+' day'+(S.ver.days>1?'s':'')+' it served in '+DB.ENV_NAMES[d.env]+' ('+U.esc(d.x[Math.max(0,S.ver.j0-d.jBase)])+(S.ver.j1>S.ver.j0?' to '+U.esc(d.x[S.ver.j1-d.jBase]):'')+'). KPI deltas compare live with its offline evaluation.':'v'+U.esc(S.ver.version)+' ('+U.esc(STAGE[S.ver.stage]||S.ver.stage)+') has not served traffic in '+DB.ENV_NAMES[d.env]+'. KPIs show its offline evaluation; trend and error panels fall back to the whole model.')+'</div></div>'}):'';
  const P={
    trend:cls=>UI.chartPanel({cls,id:'ch-trend',h:300,title:S.def.l+' over time',sub:(S.ver?'Live for v'+S.ver.version+' against other versions':'Daily live value')+' · dashed olive = offline evaluation · shaded = beyond warning / critical',tip:'Thresholds are relative to the 14-day baseline ('+d.baselineRange.join(' to ')+') and come from Settings. Vertical dashed lines mark deployments.'+(kind==='binary'||kind==='multiclass'?' Click a day to recompute the confusion matrix.':''),aria:'Line chart of the selected metric over time'}),
    matrix:cls=>UI.chartPanel({cls,id:'ch-matrix',h:300,title:'Confusion matrix',sub:cm.label+(cm.n?' · '+U.compact(cm.n,1)+' labelled':''),actions:S.day!=null?'<button class="btn sm" data-clearday>Show period</button>':'<span class="legend-note">Click a day on the trend</span>',tip:'Rows are actual classes, columns are predictions. Colour is the share of each actual class. Cross-filtered by the day you click on the trend chart.',aria:'Confusion matrix heatmap'}),
    imp:cls=>UI.chartPanel({cls,id:'ch-imp',h:Math.max(230,60+nImp*27),title:'Feature importance',sub:'Share of model gain · colour = current drift severity',tip:'Importance is a property of the trained model. Colour shows today’s PSI severity from Settings thresholds, so an important feature that drifts stands out. Click a bar to open it in Feature Analytics.',aria:'Ranked bar chart of feature importance',legend:UI.legendRow([{color:C.slate,label:'No drift'},{color:C.peachDeep,label:'Moderate'},{color:C.terra,label:'Severe'}])}),
    vcmp:cls=>UI.chartPanel({cls,id:'ch-vcmp',h:260,title:'Version comparison: offline versus live',sub:S.def.l+' per version · axis does not start at zero',tip:'Offline = holdout evaluation at release. Live = every day the version served in this environment. A persistent gap points to training-serving skew or label delay.',aria:'Grouped bars of offline versus live metric by version'}),
    verT:cls=>UI.panel({cls,title:'Versions',sub:'Click a row to inspect one version · live = every day it served here',flush:true,body:'<div id="tbl-ver"></div>'}),
    insight:UI.panel({cls:'c4',tone:'peach',title:F.title,sub:'Finding · '+sc,body:'<p style="font-size:14px;line-height:1.5;margin:0">'+U.esc(F.text)+'</p><div class="row wrap gap8 mt12">'+(F.feat?'<button class="btn sm" data-drift="'+U.esc(F.feat)+'">'+I('drift',13)+'Inspect '+U.esc(F.feat)+'</button>':'')+'<a class="btn sm" href="#model-versions">'+I('versions',13)+'Model versions</a></div>'+F.kv,foot:F.foot}),
    degr:UI.panel({cls:'c8',tone:'ink',bodyCls:'fill',title:'Performance degradation timeline',sub:'Change versus 14-day baseline · negative is worse · shaded = '+S.primaryDef.l+' beyond thresholds',tip:'Each line is direction-normalised, so a fall always plots downward. Vertical lines are deployments and alerts for this model.',
      body:'<div id="ch-degr" class="chart fill" style="min-height:270px" role="img" aria-label="Degradation timeline"></div><div id="degr-events" class="mt8"></div>'})
  };
  const errTitle=kind==='regression'?'Error distribution':kind==='llm'?'Judge score distribution':'Error distribution by confidence';
  const errSub=kind==='regression'?'Forecast error = predicted − actual · '+d.win.label+(d.err?' · σ '+ML.nf(d.err.sigma)+' '+d.err.unit+', bias '+U.signed(d.err.bias,1):''):kind==='llm'?(d.err?U.pct(d.err.lowShare,1)+' of responses score below 0.55 · '+d.win.label:''):'Share of correct and wrong predictions by confidence'+(d.err?' · '+U.compact(U.sum(d.err.wrong),1)+' wrong of '+U.compact(U.sum(d.err.wrong)+U.sum(d.err.correct),1):'');
  const errTip=kind==='regression'?'A centred bell is healthy. A shifted centre is bias; heavy tails beyond 2σ (terracotta) are the large misses planners notice.':kind==='llm'?'Scores come from the nightly judge model. Responses below 0.55 count as low quality in Prediction Analytics.':'Confidently wrong predictions (right-hand bars) are the costly ones: a confidence filter will not catch them.';
  P.err=(cls,h)=>UI.chartPanel({cls,id:'ch-err',h:h||260,title:errTitle,sub:errSub,tip:errTip,aria:errTitle});
  let body;
  if(kind==='binary'){
    body=P.trend('c8')+P.matrix('c4')+
      UI.chartPanel({cls:'c4',id:'ch-pr-bars',h:280,title:'Precision versus recall by version',sub:'Offline (light) and live (solid) at each version’s threshold',tip:'The two trade off: raising the threshold lifts precision and lowers recall. A version that gains one at the expense of the other has moved its threshold, not improved.',aria:'Grouped bars of precision and recall by version',legend:UI.legendRow([{color:C.slate,label:'Precision · live'},{color:C.slate300,label:'Precision · offline'},{color:C.peachDeep,label:'Recall · live'},{color:C.peach,label:'Recall · offline'}])})+
      UI.chartPanel({cls:'c4',id:'ch-roc',h:280,title:'ROC curve',sub:'Live, offline and other versions · dot = operating point',tip:'ROC-AUC does not depend on the threshold. The dot shows where the model operates (false positive rate against recall). Hover for each version’s AUC.',aria:'ROC curve',legend:UI.legendRow([{color:C.slate,label:'Live'},{color:C.olive,label:'Offline (this version)'},{color:C.mauve300,label:'Other versions'},{color:C.terra300,label:'Not served here'}])})+
      UI.chartPanel({cls:'c4',id:'ch-prc',h:280,title:'Precision-recall curve',sub:'Dashed grey = prevalence (a model with no skill)',tip:'With rare positives this curve is more honest than ROC. The dot shows live precision and recall at the operating point. Hover for each version’s PR-AUC.',aria:'Precision-recall curve',legend:UI.legendRow([{color:C.slate,label:'Live'},{color:C.olive,label:'Offline (this version)'},{color:C.mauve300,label:'Other versions'},{color:C.terra300,label:'Not served here'}])})+
      P.vcmp('c6')+P.err('c6')+P.insight+P.degr+P.imp('c4')+P.verT('c8');
  }else if(kind==='multiclass'){
    const pc=(S.ver&&S.ver.live?S.ver.live:d.cur).perClass;
    body=P.trend('c8')+P.matrix('c4')+
      UI.chartPanel({cls:'c7',id:'ch-class',h:280,title:'Performance by class',sub:'Precision, recall and F1 per defect class · '+(S.ver&&S.ver.live?'v'+S.ver.version:d.win.label),tip:'Rare classes (crack, discoloration) have the lowest support, so their recall is the first to move when camera or lighting changes.',aria:'Grouped bars of per-class precision, recall and F1'})+
      UI.panel({cls:'c5',title:'Per-class detail',sub:'Support = labelled images in the period',flush:true,body:'<div class="tbl-wrap"><table class="dt"><thead><tr><th>Class</th><th class="r">Support</th><th class="r">Precision</th><th class="r">Recall</th><th class="r">F1</th></tr></thead><tbody>'+pc.map(c=>'<tr><td><span class="name">'+U.esc(c.cls)+'</span></td><td class="r mono">'+U.n(c.support)+'</td><td class="r mono">'+U.pct(c.precision,1)+'</td><td class="r mono">'+U.pct(c.recall,1)+'</td><td class="r mono">'+U.pct(c.f1,1)+'</td></tr>').join('')+'</tbody></table></div>',foot:'ROC and precision-recall curves are defined per class for multiclass models and are not collected for this model.'})+
      P.vcmp('c6')+P.err('c6')+P.insight+P.degr+P.imp('c4')+P.verT('c8');
  }else if(kind==='regression'){
    body=P.trend('c8')+P.err('c4',300)+
      UI.panel({cls:'c4',title:'ROC and precision-recall curves',sub:'Not applicable',body:UI.empty({icon:'info',title:'No decision threshold to sweep',text:'This model predicts a number, not a class, so ROC and precision-recall curves do not apply. Read the error distribution, bias and R² instead.'})})+P.vcmp('c8')+
      UI.chartPanel({cls:'c6',id:'ch-bias',h:260,title:'Bias and error spread by day',sub:'Error σ (left axis) and mean bias (right axis), in '+(m.target?m.target.unit:'units'),tip:'Bias is the mean of predicted − actual. Spread is the standard deviation of the error.',aria:'Line chart of error spread and bias'})+P.imp('c6')+
      P.insight+P.degr+P.verT('c12');
  }else{
    body=P.trend('c8')+P.err('c4',300)+
      ['quality','hallucination','refusal','thumbsUp'].map(k=>{const df=S.defs.find(x=>x.k===k);return UI.chartPanel({cls:'c3',id:'ch-mini-'+k,h:150,title:df.l,sub:'Period '+ML.fmt(df,d.cur?d.cur[k]:null)+(d.prev?' · previous '+ML.fmt(df,d.prev[k]):''),tip:df.tip,aria:df.l+' trend'})}).join('')+
      P.vcmp('c6')+P.imp('c6')+P.insight+P.degr+P.verT('c12');
  }
  const na=kind==='llm'?'<div class="muted" style="font-size:12px;margin-top:12px">Accuracy, ROC and precision-recall do not apply to a generative model, so they are not shown.</div>':'';
  return header(d,S)+filterBar(d,S)+'<div class="grid">'+note+kpis(d,S)+body+'</div>'+na;
}

/* ---------------------------------------------------------------- mount */
M.page('model-performance',{
  paramLabel:p=>(DB.model(p)||{name:p}).name,
  async load(ctx){
    const d=await M.Api.performanceModel(ctx.f,ctx.param);const key=d.model.id+'|'+ctx.f.env+'|'+ctx.f.range;
    if(ctx.state.key!==key){ctx.state.day=null;ctx.state.key=key}
    if(ctx.state.verModel!==d.model.id){ctx.state.ver='all';ctx.state.verModel=d.model.id}
    return d;
  },
  view,
  mount(root,d,ctx){
    const st=ctx.state;
    ML.bindModel(root,'model-performance');
    if(d.offlineOnly){
      const runs=d.runs.filter(r=>r.final!=null),o2=d.versions[d.versions.length-1].offline;
      const ob=Ch.bar({x:runs.map(r=>r.name),series:[{name:'Test accuracy',data:runs.map(r=>r.final),color:C.slate,label:v=>U.pct(v.value,1)}],yMin:.4,yMax:.75,yFmt:v=>U.pct(v,0),pointColors:runs.map(r=>/v2/.test(r.name)?C.slate:C.mauve300),barMaxWidth:46,legend:false,
        markLines:[{y:.5,label:'Chance 50%',color:C.mauve},{y:o2.baselineLonger,label:'Longer-wins '+U.pct(o2.baselineLonger,1),color:C.peachDeep}]});
      ob.series[0].markLine.data.forEach(m=>m.label.position='insideStartTop');Ch.mount('#ch-off-runs',ob);
      return;
    }
    if(!d.hasData)return;
    const S=derive(d,st),kind=d.model.kind;
    /* trend (click a day to cross-filter the confusion matrix) */
    const tInst=Ch.mount('#ch-trend',trendOption(d,S,st));
    ML.indexClick(tInst,i=>{const k=S.ks+i;if(k>=S.ks&&k<=S.k1&&d.conf[k])ctx.setState({day:st.day===k?null:k})});
    /* confusion matrix */
    if(kind==='binary'||kind==='multiclass'){const cm=confMatrix(d,S);Ch.mount('#ch-matrix',cm.m?confOpt(d,cm.m):null,cm.m?{}:{empty:{title:'No labelled predictions'}})}
    /* kind-specific */
    if(kind==='binary'){
      const vs=d.versions.filter(v=>v.offline&&v.offline.precision!=null),isSel=v=>S.ver&&S.ver.version===v.version;
      Ch.mount('#ch-pr-bars',Ch.groupedBar({x:vs.map(v=>'v'+v.version),series:[{name:'Precision · offline',data:vs.map(v=>v.offline.precision),color:C.slate300},{name:'Precision · live',data:vs.map(v=>v.live?v.live.precision:null),color:C.slate},{name:'Recall · offline',data:vs.map(v=>v.offline.recall),color:C.peach},{name:'Recall · live',data:vs.map(v=>v.live?v.live.recall:null),color:C.peachDeep}],yMin:0,yMax:1,yFmt:v=>U.pct(v,0),barMaxWidth:18,barGap:'6%',legend:false}));
      const roc=curveSeries(d,S,'roc'),prc=curveSeries(d,S,'pr');
      Ch.mount('#ch-roc',Ch.curve({series:roc.series,marks:roc.marks,diagonal:true,diagonalName:'Chance',legend:false,xName:'False positive rate',yName:'Recall (true positive rate)',xFmt:v=>v.toFixed(1),yFmt:v=>v.toFixed(1)}));
      Ch.mount('#ch-prc',Ch.curve({series:prc.series,marks:prc.marks,diagonal:[[0,d.model.pi],[1,d.model.pi]],diagonalName:'Prevalence',legend:false,xName:'Recall',yName:'Precision',xFmt:v=>v.toFixed(1),yFmt:v=>v.toFixed(1)}));
    }
    if(kind==='multiclass'){
      const a=S.ver&&S.ver.live?S.ver.live:d.cur,pc=a.perClass;
      Ch.mount('#ch-class',Ch.groupedBar({x:pc.map(c=>c.cls),series:[{name:'Precision',data:pc.map(c=>c.precision),color:C.slate},{name:'Recall',data:pc.map(c=>c.recall),color:C.peachDeep},{name:'F1',data:pc.map(c=>c.f1),color:C.olive}],yMin:Math.max(0,Math.floor((Math.min.apply(null,pc.map(c=>Math.min(c.precision,c.recall,c.f1)))-.03)*20)/20),yMax:1,yFmt:v=>U.pct(v,0),barMaxWidth:26}));
    }
    if(kind==='regression'){
      const ks=S.ks,k1=S.k1,x=d.x.slice(ks,k1+1),opt=Ch.line({x,series:[{name:'Error σ',data:d.series.sigma.slice(ks,k1+1),color:C.slate,width:2.2},{name:'Bias',data:d.series.bias.slice(ks,k1+1),color:C.terra,width:1.8,yAxisIndex:1}],yFmt:v=>ML.nf(v),scale:true,
        tooltipFmt:ps=>'<b>'+x[ps[0].dataIndex]+'</b><br>'+ps.map(p=>p.marker+p.seriesName+': <b>'+ML.nf(p.value)+'</b>').join('<br>')});
      opt.yAxis=[opt.yAxis,Ch.merge(opt.yAxis,{position:'right',splitLine:{show:false},axisLabel:{color:C.terra}})];Ch.mount('#ch-bias',opt);
    }
    if(kind==='llm'){
      const ks=S.ks,k1=S.k1,x=d.x.slice(ks,k1+1);
      [['quality',C.slate],['hallucination',C.terra],['refusal',C.mauve],['thumbsUp',C.olive]].forEach(([k,col])=>{const df=S.defs.find(z=>z.k===k),v=d.series[k].slice(ks,k1+1);
        Ch.mount('#ch-mini-'+k,Ch.line({x,series:[{name:df.l,data:v,color:col,area:true,width:2}],legend:false,scale:true,yFmt:y=>ML.fmt(df,y),splitNumber:3,tooltipFmt:ps=>'<b>'+x[ps[0].dataIndex]+'</b><br>'+df.l+': <b>'+ML.fmt(df,ps[0].value)+'</b>'}))});
    }
    /* shared */
    Ch.mount('#ch-vcmp',versionCompare(d,S));
    if(d.err)Ch.mount('#ch-err',errOption(d));else if(document.querySelector('#ch-err'))Ch.mount('#ch-err',null,{empty:{title:'No labelled predictions in this period'}});
    const items=importanceItems(d);
    Ch.mount('#ch-imp',Ch.hbar({items,max:Math.max.apply(null,items.map(i=>i.value))*1.25,valueFmt:v=>v.toFixed(0)+'%',labelWidth:150,barWidth:12,tooltipFmt:i=>'<b>'+U.esc(i.name)+'</b><br>Importance '+i.value.toFixed(1)+'%<br>PSI today '+(i.psi==null?'—':i.psi.toFixed(3))+' · '+(i.sev==='na'?'no data':i.sev)+'<br><span style="opacity:.6">Click to open in Feature Analytics</span>'}),
      {onClick:p=>{const it=items[p.dataIndex];if(it){M.hint={feature:it.name};M.nav('feature-analytics',d.model.id)}}});
    const g=degrOption(d,S);Ch.mount('#ch-degr',g.opt);
    const el=root.querySelector('#degr-events');
    if(el)el.innerHTML=g.evs.length?'<div class="legend-row" style="gap:6px 16px">'+g.evs.slice(-5).map(e=>'<span><i style="background:'+EV_COLOR[e.kind]+'"></i><b style="color:var(--on-dark);font-weight:600">'+U.esc(d.x[e.j-d.jBase])+'</b>&nbsp;'+U.esc(e.label.length>60?e.label.slice(0,58)+'…':e.label)+'</span>').join('')+'</div>':'<div class="legend-row"><span>No deployments or alerts for this model in the last '+Math.max(30,d.win.k1-d.win.k0+1)+' days.</span></div>';
    /* versions table */
    const tv=root.querySelector('#tbl-ver'),pdef=S.primaryDef;
    if(tv)UI.table(tv,{id:'perf-versions-'+d.model.id,rowKey:r=>r.version,search:false,pageSize:6,exportName:'meridian-versions-'+d.model.id,onRowClick:r=>ctx.setState({ver:S.ver&&S.ver.version===r.version?'all':r.version,verModel:d.model.id}),rowClass:r=>S.ver&&S.ver.version===r.version?'sel':'',
      columns:[{key:'version',label:'Version',sort:r=>r.createdAt,render:r=>'<span class="name">v'+U.esc(r.version)+'</span>'+(r.version===d.serving?' <span class="badge b-info">Serving</span>':'')},{key:'stage',label:'Stage',render:r=>UI.stage(r.stage),text:r=>r.stage},
        {key:'days',label:'Days served',align:'r',mono:true,render:r=>r.served?r.days:'—'},
        {key:'live',label:'Live '+pdef.l,align:'r',mono:true,sort:r=>r.live?r.live[d.primary]:null,render:r=>r.live?ML.fmt(pdef,r.live[d.primary]):'—',text:r=>r.live?ML.fmt(pdef,r.live[d.primary]):''},
        {key:'off',label:'Offline '+pdef.l,align:'r',mono:true,sort:r=>r.offline[d.primary],render:r=>ML.fmt(pdef,r.offline[d.primary]),text:r=>ML.fmt(pdef,r.offline[d.primary])},
        {key:'gap',label:'Live − offline',align:'r',mono:true,sort:r=>r.live?r.live[d.primary]-r.offline[d.primary]:null,render:r=>r.live?'<span style="color:'+((r.live[d.primary]-r.offline[d.primary])*(pdef.up?1:-1)<0?'var(--terra-700)':'var(--olive-700)')+'">'+(pdef.t==='f3'||pdef.t==='num'?U.signed(r.live[d.primary]-r.offline[d.primary],3):U.signed((r.live[d.primary]-r.offline[d.primary])*100,1)+' pp')+'</span>':'—',text:r=>r.live?String(r.live[d.primary]-r.offline[d.primary]):''}],
      rows:d.versions.slice().reverse()});
    /* events */
    UI.on(root,'change','[data-pver]',(e,t)=>ctx.setState({ver:t.value,verModel:d.model.id,day:null}));
    UI.on(root,'change','[data-pmetric]',(e,t)=>ctx.setState({metric:t.value}));
    UI.on(root,'click','[data-clearday]',()=>ctx.setState({day:null}));
    UI.on(root,'click','[data-drift]',(e,t)=>{M.hint={feature:t.dataset.drift};M.nav('data-drift',d.model.id)});
    UI.on(root,'click','[data-export]',()=>{
      const rows=U.range(d.N,i=>i).filter(i=>d.ver[i]);
      UI.exportCsv('meridian-performance-'+d.model.id+'-'+d.env,rows,[{label:'Day',value:i=>d.x[i]},{label:'Version',value:i=>d.ver[i]},{label:'Labelled rows',value:i=>d.nDay[i]}].concat(S.defs.map(df=>({label:df.l,value:i=>d.series[df.k][i]}))));
    });
  }
});
})();
