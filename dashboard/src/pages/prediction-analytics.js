/* Page: Prediction Analytics. What the model is predicting: volume, class mix, confidence, anomalies, failures, and individual predictions
   (click a row for an inspector with probabilities and signed feature contributions). Content depends on model.kind. */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,ML=M.ML;
const VER_COLORS=[C.slate,C.mauve300,C.olive300,C.slate300,C.peachDeep,C.terra300];
const OUT_NAME={ok:'OK','low-quality':'Low quality',refusal:'Refusal',timeout:'Timeout'};
const OUT_BADGE={ok:'ok','low-quality':'warn',refusal:'neutral',timeout:'crit'};
const clf=d=>d.model.kind==='binary'||d.model.kind==='multiclass';
const isCls=k=>k==='binary'||k==='multiclass';
const vfmt=v=>ML.nf(v);
const pct1=v=>v==null?'—':(v*100).toFixed(1)+'%';

function derive(d,st){
  const ver=st.ver&&st.ver!=='all'&&st.vmodel===d.model.id&&d.versions.indexOf(st.ver)>=0?st.ver:'all',f=st.filter||'all';
  let rows=d.rows;
  if(ver!=='all')rows=rows.filter(r=>r.version===ver);
  if(f==='low')rows=rows.filter(r=>r.confidence!=null?r.confidence<d.lowConf:r.flags.some(x=>/low|large|timeout|refusal/.test(x)));
  if(f==='anom')rows=rows.filter(r=>r.anomaly);
  const n0=d.win.k1-d.win.k0+1,k0=d.win.k1-Math.max(n0,14)+1;
  return{ver,f,rows,k0,k1:d.win.k1,x:d.x.slice(k0)};
}
const verColor=(d,v)=>VER_COLORS[(d.versions.length-1-d.versions.indexOf(v))%VER_COLORS.length];

/* ---------------------------------------------------------------- insight */
function insight(d,S){
  const kind=d.model.kind;let title,text,btn='';
  if(isCls(kind)){
    const lc=d.lowCur,lp=d.lowPrev,top=d.classes.map(c=>{const a=d.mix[c.key].slice(d.win.k0,d.win.k1+1).filter(v=>v!=null),b=d.mix[c.key].slice(Math.max(0,d.win.k0-d.win.days),d.win.k0).filter(v=>v!=null);return{name:c.name,cur:U.mean(a),prev:b.length?U.mean(b):null}}).filter(c=>c.prev!=null).sort((a,b)=>Math.abs(b.cur-b.prev)/b.prev-Math.abs(a.cur-a.prev)/a.prev)[0];
    const anom=d.rows.filter(r=>r.anomaly),flagTypes={};anom.forEach(r=>r.flags.forEach(x=>{const k=x.replace(/\s*\(.*\)/,'');flagTypes[k]=(flagTypes[k]||0)+1}));const topFlag=Object.keys(flagTypes).sort((a,b)=>flagTypes[b]-flagTypes[a])[0];
    if(lc!=null&&lp!=null&&lc>lp*1.2&&lc-lp>.004){title='Confidence is falling';text='The share of low-confidence predictions (below '+Math.round(d.lowConf*100)+'%) rose from '+pct1(lp)+' to '+pct1(lc)+' against the previous period. '+(top&&Math.abs(top.cur-top.prev)/top.prev>.1?top.name+' predictions moved from '+pct1(top.prev)+' to '+pct1(top.cur)+' of the mix. ':'')+'Low confidence usually precedes a visible drop in accuracy; check Data Drift.';btn='<a class="btn sm" href="#data-drift--'+d.model.id+'">'+I('drift',13)+'Open Data Drift</a>'}
    else if(top&&top.prev&&Math.abs(top.cur-top.prev)/top.prev>.15){title='The prediction mix has shifted';text=top.name+' predictions went from '+pct1(top.prev)+' to '+pct1(top.cur)+' of all predictions ('+(top.cur>top.prev?'+':'−')+Math.round(Math.abs(top.cur-top.prev)/top.prev*100)+'% relative). If the real world did not change, this points at the inputs rather than the world.';btn='<a class="btn sm" href="#data-drift--'+d.model.id+'">'+I('drift',13)+'Open Data Drift</a>'}
    else{title='Predictions look steady';text='Low-confidence share is '+pct1(lc)+' (previous '+pct1(lp)+') and the class mix is within normal variation. In the last-36-hour sample '+(d.anomalyRate*100).toFixed(1)+'% of scored requests were flagged as anomalous'+(topFlag?', mostly “'+topFlag+'”':'')+'.';btn='<a class="btn sm" href="#model-performance--'+d.model.id+'">'+I('performance',13)+'Model performance</a>'}
  }else if(kind==='regression'){
    const cov=d.coverage;
    if(cov!=null&&cov<.85){title='Intervals are too narrow';text='The 90% prediction interval contained the actual value for '+Math.round(cov*100)+'% of '+d.coverageN+' labelled forecasts in the sample. Forecast errors are larger than the interval assumes; recalibrate the interval or check for a recent error spike.'}
    else{title='Intervals are well calibrated';text='The 90% prediction interval contained the actual value for '+(cov==null?'—':Math.round(cov*100)+'%')+' of '+d.coverageN+' labelled forecasts in the sample. Error spread is σ '+vfmt(d.resid?d.resid.sigma:null)+' '+(d.target.unit||'')+' with bias '+U.signed(d.resid?d.resid.bias:0,1)+'.'}
    btn='<a class="btn sm" href="#model-performance--'+d.model.id+'">'+I('performance',13)+'Model performance</a>';
  }else{
    const q=d.failCur,qp=d.failPrev.lowQ;
    if(q.lowQ!=null&&qp!=null&&q.lowQ>qp*1.15){title='Low-quality answers are increasing';text=q.lowQ.toFixed(1)+'% of responses score below 0.55, up from '+qp.toFixed(1)+'%. Timeouts '+q.timeout.toFixed(2)+'%, refusals '+q.refusal.toFixed(1)+'%. Longer prompts (see Data Drift) are the usual cause.';btn='<a class="btn sm" href="#data-drift--'+d.model.id+'">'+I('drift',13)+'Open Data Drift</a>'}
    else{title='Responses look healthy';text=q.lowQ.toFixed(1)+'% of responses score below 0.55, timeouts are '+q.timeout.toFixed(2)+'% and refusals '+q.refusal.toFixed(1)+'%. Each request costs '+U.usd(d.volume.costPerReqTotal,4)+' on average.';btn='<a class="btn sm" href="#model-performance--'+d.model.id+'">'+I('performance',13)+'Model performance</a>'}
  }
  const rs=d.rows,an=rs.filter(r=>r.anomaly).length,known=rs.filter(r=>r.correct!=null||r.actual!=null||kind==='llm').length,lowN=isCls(kind)?rs.filter(r=>r.confidence<d.lowConf).length:kind==='llm'?rs.filter(r=>r.outcome&&r.outcome!=='ok').length:rs.filter(r=>r.flags.some(x=>/large residual/.test(x))).length;
  const lat=U.sorted(rs.map(r=>r.latencyMs));
  return UI.panel({cls:'c4',tone:'peach',title,sub:'Finding · '+d.win.label,body:'<p style="font-size:14px;line-height:1.5;margin:0">'+U.esc(text)+'</p><div class="row wrap gap8 mt12">'+btn+'</div><div class="hr" style="background:rgba(32,33,43,.15)"></div><div class="eyebrow" style="color:rgba(32,33,43,.65);margin-bottom:8px">Last-36-hour sample</div>'+UI.kv([['Scored requests',U.n(rs.length)],['Anomalies',an+' ('+(rs.length?(an/rs.length*100).toFixed(1):'0')+'%)']].concat(kind==='multiclass'?[]:[[isCls(kind)?'Low confidence':kind==='llm'?'Not OK':'Large misses',lowN+' ('+(rs.length?(lowN/rs.length*100).toFixed(1):'0')+'%)']]).concat([['Labels known',known+' of '+rs.length],['Median latency',lat.length?U.ms(U.quantile(lat,.5)):'—']]))});
}

/* ---------------------------------------------------------------- KPIs */
function kpis(d,S){
  const kind=d.model.kind,v=d.volume,vol=UI.kpi({cls:'c4',tone:'slate',lg:true,label:'Predictions served',tip:'Requests answered by the model endpoint during the selected range. Compared with the previous period of equal length.',value:U.compact(v.total,1),delta:UI.delta({cur:v.total,prev:v.prevTotal,good:null,prevText:U.compact(v.prevTotal,1)}),meta:U.n(v.rps,1)+' req/s average · peak '+U.n(v.peak,1)+' req/s',spark:v.req.slice(-24),sparkColor:C.peach,sparkW:260,sparkH:34});
  const k=(label,tip,val,delta,meta,unit)=>UI.kpi({cls:'c2 half',label,tip,value:val,unit,delta:delta||'',meta});
  if(isCls(kind)){
    const c0=d.classes[0].key,okShare=U.mean(d.mix[c0].slice(d.win.k0,d.win.k1+1).filter(z=>z!=null)),okPrev=(()=>{const a=d.mix[c0].slice(Math.max(0,d.win.k0-d.win.days),d.win.k0).filter(z=>z!=null);return a.length?U.mean(a):null})();
    const topC=d.classes[d.classes.length-1],share=U.mean(d.mix[topC.key].slice(d.win.k0,d.win.k1+1).filter(z=>z!=null)),sharePrev=(()=>{const a=d.mix[topC.key].slice(Math.max(0,d.win.k0-d.win.days),d.win.k0).filter(z=>z!=null);return a.length?U.mean(a):null})();
    return vol+k('Average confidence','Mean confidence of the predicted class (from the confidence histogram).',d.conf?(d.conf.mean*100).toFixed(1):'—',d.conf&&d.confPrevMean!=null?UI.delta({cur:d.conf.mean,prev:d.confPrevMean,mode:'pp',good:'up',prevText:pct1(d.confPrevMean)}):'','',d.conf?'%':'')+
      k('Low confidence','Share of predictions with confidence below '+Math.round(d.lowConf*100)+'%. Computed per day from the score model and weighted by volume.',d.lowCur==null?'—':(d.lowCur*100).toFixed(1),d.lowCur!=null&&d.lowPrev!=null?UI.delta({cur:d.lowCur,prev:d.lowPrev,mode:'pp',good:'down',prevText:pct1(d.lowPrev)}):'','below '+Math.round(d.lowConf*100)+'%','%')+
      (kind==='binary'?k(d.model.id==='fraud-detector'?'Flag rate':'Predicted '+topC.name.toLowerCase(),'Share of predictions assigned to '+topC.name+'.',(share*100).toFixed(2),sharePrev!=null?UI.delta({cur:share,prev:sharePrev,mode:'pp',dp:2,good:null,prevText:pct1(sharePrev)}):'','training prevalence '+pct1(d.model.pi),'%'):k(d.model.id==='defect-vision'?'Defects flagged':'Not '+d.classes[0].name,'Share of predictions that are not '+d.classes[0].name+'.',((1-okShare)*100).toFixed(1),okPrev!=null?UI.delta({cur:1-okShare,prev:1-okPrev,mode:'pp',good:null,prevText:pct1(1-okPrev)}):'','predicted '+d.classes[0].name+' '+pct1(okShare),'%'))+
      k('Anomalous requests','Share of the last-36-hour sample with a feature outlier (|z| above 3.3). Sample of '+U.n(d.sampleN)+' requests; no previous period.',d.anomalyRate==null?'—':(d.anomalyRate*100).toFixed(1),'','sample of '+U.n(d.sampleN),'%');
  }
  if(kind==='regression'){
    const rs=d.rows.filter(r=>r.predicted!=null),mean=rs.length?U.mean(rs.map(r=>r.predicted)):null,big=d.rows.filter(r=>r.flags.some(x=>/large residual/.test(x))).length,lab=d.rows.filter(r=>r.actual!=null).length;
    return vol+k('Mean forecast','Mean predicted value in the last-36-hour sample.',vfmt(mean),'',d.target.unit||'')+
      k('Bias','Mean of predicted − actual over the range. Positive = over-forecasting.',d.cur?U.signed(d.cur.bias,1):'—',d.cur&&d.prev?UI.delta({cur:Math.abs(d.cur.bias),prev:Math.abs(d.prev.bias),mode:'abs',dp:1,good:'down',prevText:U.signed(d.prev.bias,1)}):'',d.target.unit||'')+
      k('Interval coverage','Share of labelled forecasts whose actual value fell inside the 90% prediction interval (nominal 90%).',d.coverage==null?'—':Math.round(d.coverage*100),'','n '+d.coverageN+' labelled','%')+
      k('Large misses','Labelled forecasts with an error above 2.6σ in the sample.',lab?(big/lab*100).toFixed(1):'—','',big+' of '+lab,'%');
  }
  const vv=d.volume,q=d.quality;
  return vol+k('p95 latency','Request-weighted p95 latency of the endpoint. SLO '+U.ms(vv.slo.p95)+'.',U.ms(vv.p95Total).replace(' s','<small>s</small>').replace(' ms','<small>ms</small>'),UI.delta({cur:vv.p95Total,prev:vv.prevP95,good:'down',prevText:U.ms(vv.prevP95)}),'SLO '+U.ms(vv.slo.p95))+
    k('Tokens out','Mean generated tokens per response.',U.n(vv.tokOutPerReq,0),vv.tokOutPerReqPrev?UI.delta({cur:vv.tokOutPerReq,prev:vv.tokOutPerReqPrev,good:null,prevText:U.n(vv.tokOutPerReqPrev,0)}):'','in '+U.n(vv.tokInPerReq,0)+' per request')+
    k('Cost per request','Inference compute plus token cost divided by requests.',U.usd(vv.costPerReqTotal,4),vv.prevCostPerReq?UI.delta({cur:vv.costPerReqTotal,prev:vv.prevCostPerReq,good:'down',prevText:U.usd(vv.prevCostPerReq,4)}):'','')+
    k('Low-quality answers','Share of responses with a judge score below 0.55.',d.failCur.lowQ==null?'—':d.failCur.lowQ.toFixed(1),d.failCur.lowQ!=null&&d.failPrev.lowQ!=null?UI.delta({cur:d.failCur.lowQ,prev:d.failPrev.lowQ,mode:'abs',dp:1,suffix:' pp',good:'down',prevText:d.failPrev.lowQ.toFixed(1)+'%'}):'','','%');
}

/* ---------------------------------------------------------------- chart options */
function volumeOption(d){
  const v=d.volume;return Ch.line({x:v.labels,series:[{name:'Predictions',data:v.req,color:C.slate,area:true,width:2.2},{name:'Previous period',data:v.prevReq,color:C.mauve300,dotted:true,width:1.5}],yFmt:v=>U.compact(v,1),zoom:v.labels.length>=40,
    tooltipFmt:ps=>'<b>'+v.labels[ps[0].dataIndex]+'</b><br>'+ps.map(p=>p.marker+p.seriesName+': <b>'+U.n(p.value)+'</b>').join('<br>')});
}
function mixOption(d,S){
  const x=S.x,m=d.model;
  if(m.kind==='binary'){const pos=d.mix.positive.slice(S.k0).map(v=>v==null?null:v*100),nz=ML.nice(0,Math.max(U.max(pos),m.pi*100)*1.25,4);
    return Ch.line({x,series:[{name:'Predicted '+d.classes[1].name.toLowerCase(),data:pos,color:C.slate,area:true,width:2.2}],yMin:0,yMax:nz[1],splitNumber:nz[2],yFmt:v=>v.toFixed(1)+'%',legend:false,zoom:x.length>45,markLines:[{y:m.pi*100,label:'Training prevalence '+(m.pi*100).toFixed(1)+'%',color:C.mauve}],
      tooltipFmt:ps=>'<b>'+x[ps[0].dataIndex]+'</b><br>Flagged '+d.classes[1].name.toLowerCase()+': <b>'+(ps[0].value==null?'—':ps[0].value.toFixed(2)+'%')+'</b>'});}
  return Ch.stackedArea({x,series:d.classes.map((c,i)=>({name:c.name,data:d.mix[c.key].slice(S.k0).map(v=>v==null?null:v*100),color:[C.olive,C.slate,C.peachDeep,C.terra,C.mauve][i%5]})),yMax:100,yFmt:v=>v.toFixed(0)+'%',zoom:x.length>45});
}
function confOption(d){
  const c=d.conf,K=c.bins.length,w=(c.max-c.min)/K,labels=c.bins.map((_,i)=>Math.round((c.min+i*w)*100)+'%'),low=i=>c.min+(i+.5)*w<d.lowConf;
  return Ch.histogram({x:labels,series:[{name:'At or above '+Math.round(d.lowConf*100)+'%',data:c.bins.map((v,i)=>low(i)?null:v/c.n*100),color:C.slate},{name:'Low confidence',data:c.bins.map((v,i)=>low(i)?v/c.n*100:null),color:C.terra}],yFmt:v=>v.toFixed(0)+'%',xInterval:1,xFmt:(v,i)=>i%2===0?v:'',xName:'Confidence of the predicted class'});
}
function violinOption(d){
  const g=d.confByClass.filter(c=>c.dens);if(g.length<1)return null;
  const lo=d.model.kind==='binary'?.5:.2;
  return Ch.violin({categories:g.map(c=>c.name+' (n '+c.n+')'),densities:g.map(c=>c.dens),colors:g.map((c,i)=>[C.slate,C.terra,C.olive,C.peachDeep,C.mauve][i%5]),medians:g.map(c=>c.med),q:g.map(c=>c.q),yMin:lo,yMax:1,yFmt:v=>Math.round(v*100)+'%',xRotate:g.length>3?20:0});
}
function lowOption(d,S){
  const x=S.x,v=d.lowShare.slice(S.k0).map(z=>z==null?null:z*100),nz=ML.nice(0,Math.max(U.max(v)*1.2,1),4);
  return Ch.line({x,series:[{name:'Low-confidence share',data:v,color:C.terra,area:true,width:2.2}],yMin:0,yMax:nz[1],splitNumber:nz[2],legend:false,yFmt:z=>z.toFixed(1)+'%',zoom:x.length>45,
    tooltipFmt:ps=>'<b>'+x[ps[0].dataIndex]+'</b><br>Confidence below '+Math.round(d.lowConf*100)+': <b>'+(ps[0].value==null?'—':ps[0].value.toFixed(2)+'%')+'</b> of predictions'});
}
function fixLines(o){const s=o.series[0];if(s&&s.markLine)s.markLine.data.forEach(m=>{if(m.label)m.label.position='insideEndTop'});return o}
function anomOption(d,S){
  const kind=d.model.kind,rows=d.rows.filter(r=>S.ver==='all'||r.version===S.ver);let yv,yName,yFmt,lines;
  if(isCls(kind)){yv=r=>r.confidence;yName='Confidence';yFmt=v=>Math.round(v*100)+'%';lines=[{y:d.lowConf,label:'Low confidence '+Math.round(d.lowConf*100)+'%',color:C.peachDeep}]}
  else if(kind==='regression'){yv=r=>r.residual;yName='Forecast error ('+(d.target.unit||'')+')';yFmt=v=>vfmt(v);lines=[{y:0,color:C.mauve300}]}
  else{yv=r=>r.quality;yName='Judge quality';yFmt=v=>v.toFixed(2);lines=[{y:.55,label:'Low quality 0.55',color:C.peachDeep}]}
  const pt=r=>({value:[r.ts,yv(r)],name:r.id}),ok=rows.filter(r=>yv(r)!=null),an=ok.filter(r=>r.anomaly),lo=ok.filter(r=>!r.anomaly&&(isCls(kind)?r.confidence<d.lowConf:kind==='llm'?r.quality<.55:false)),nm=ok.filter(r=>!r.anomaly&&lo.indexOf(r)<0);
  const t1=Math.max.apply(null,d.rows.map(r=>r.ts).concat([0]))+1800e3,t0=t1-37*3600e3;
  return fixLines(Ch.scatter({series:[{name:'Normal',data:nm.map(pt),color:C.slate,size:6,opacity:.4},{name:isCls(kind)?'Low confidence':kind==='llm'?'Low quality':'Other',data:lo.map(pt),color:C.peachDeep,size:7,opacity:.8},{name:'Anomaly',data:an.map(pt),color:C.terra,size:10,opacity:.9,z:5}],
    xName:'Time (UTC)',yName,xFmt:v=>U.time(v),yFmt,xMin:t0,xMax:t1,lines,tooltipFmt:p=>'<b>'+U.esc(p.seriesName)+'</b> · '+U.dt(p.value[0])+'<br>'+yName+': <b>'+yFmt(p.value[1])+'</b><br><span style="opacity:.6">Click to inspect '+U.esc(p.name)+'</span>'}));
}
function bandOption(d,S){
  const x=S.x,B=d.bands.slice(S.k0),kind=d.model.kind,cols=[C.slate,C.peachDeep,C.terra],names=d.bandNames;
  const fmt=kind==='binary'?(v=>(v*100).toFixed(1)+'%'):kind==='multiclass'?(v=>Math.round(v*100)+'%'):(v=>vfmt(v));
  return Ch.line({x,series:names.map((n,i)=>({name:n,data:B.map(b=>b?b[i]:null),color:cols[i],width:i===(kind==='regression'||kind==='multiclass'?1:0)?2.4:1.6,dashed:i===2})),yFmt:fmt,scale:true,zoom:x.length>45,
    tooltipFmt:ps=>'<b>'+x[ps[0].dataIndex]+'</b><br>'+ps.map(p=>p.marker+U.esc(p.seriesName)+': <b>'+fmt(p.value)+'</b>').join('<br>')});
}
function verOption(d,S){
  const x=S.x;return Ch.stackedBar({x,series:d.versions.map(v=>({name:'v'+v,data:d.verBreak[v].slice(S.k0).map(z=>z||null),color:verColor(d,v)})),yFmt:v=>U.compact(v,1),barMaxWidth:30,zoom:false});
}
function scatterOption(d){
  const pts=d.scatter,lo=Math.min.apply(null,pts.map(p=>Math.min(p[0],p[1]))),hi=Math.max.apply(null,pts.map(p=>Math.max(p[0],p[1])));
  const bad=pts.filter(p=>Math.abs(p[1]-p[0])>2*d.resid.sigma),ok=pts.filter(p=>Math.abs(p[1]-p[0])<=2*d.resid.sigma);
  return Ch.scatter({series:[{name:'Within ±2σ',data:ok,color:C.slate,size:6,opacity:.5},{name:'Beyond ±2σ',data:bad,color:C.terra,size:8,opacity:.85,z:4}],xName:'Actual ('+(d.target.unit||'')+')',yName:'Predicted ('+(d.target.unit||'')+')',xFmt:v=>vfmt(v),yFmt:v=>vfmt(v),xMin:Math.floor(lo),xMax:Math.ceil(hi),yMin:Math.floor(lo),yMax:Math.ceil(hi),lines:[{diag:[[lo,lo],[hi,hi]]}]});
}
function residOption(d){
  const e=d.resid,lim=2*e.sigma,out=e.centers.map(c=>Math.abs(c-e.bias)>lim);
  return Ch.histogram({x:e.centers.map(c=>e.sigma>=5?String(Math.round(c)):c.toFixed(2)),series:[{name:'Within ±2σ',data:e.counts.map((v,i)=>out[i]?null:v),color:C.slate},{name:'Beyond ±2σ',data:e.counts.map((v,i)=>out[i]?v:null),color:C.terra}],yFmt:v=>U.compact(v,0),xInterval:2,xName:'Forecast error ('+(d.target.unit||'')+')'});
}
function residVsPredOption(d){
  const pts=d.scatter.map(p=>[p[1],p[1]-p[0]]),s=d.resid.sigma;
  return fixLines(Ch.scatter({series:[{name:'Forecast',data:pts,color:C.slate,size:6,opacity:.5}],xName:'Predicted ('+(d.target.unit||'')+')',yName:'Error (predicted − actual)',xFmt:v=>vfmt(v),yFmt:v=>vfmt(v),legend:false,lines:[{y:0,color:C.mauve300},{y:2*s,label:'+2σ',color:C.terra},{y:-2*s,label:'−2σ',color:C.terra}]}));
}
function intervalOption(d){
  const lab=d.rows.filter(r=>r.actual!=null&&r.interval).slice(0,70).sort((a,b)=>a.predicted-b.predicted),x=lab.map((r,i)=>i);
  const base=Ch.base({legend:true});
  return Ch.merge(base,{grid:{left:6,right:14,top:34,bottom:28,containLabel:true},xAxis:{type:'category',data:x,axisLabel:{show:false},axisTick:{show:false},axisLine:{lineStyle:{color:C.line}},name:'Labelled forecasts, sorted by predicted value',nameLocation:'middle',nameGap:12,nameTextStyle:{color:C.axis,fontSize:11}},
    yAxis:{type:'value',scale:true,axisLabel:{color:C.axis,formatter:v=>vfmt(v)},splitLine:{lineStyle:{color:C.grid}},},
    tooltip:{trigger:'axis',valueFormatter:v=>vfmt(v)},
    series:[{name:'Lower bound',type:'line',data:lab.map(r=>r.interval[0]),stack:'iv',lineStyle:{opacity:0},showSymbol:false,tooltip:{show:false}},{name:'90% interval',type:'line',data:lab.map(r=>r.interval[1]-r.interval[0]),stack:'iv',lineStyle:{opacity:0},showSymbol:false,areaStyle:{color:Ch.rgba(C.slate,.16)},tooltip:{show:false}},
      {name:'Predicted',type:'line',data:lab.map(r=>r.predicted),showSymbol:false,lineStyle:{color:C.slate,width:2}},
      {name:'Actual',type:'scatter',data:lab.map(r=>r.actual),symbolSize:7,itemStyle:{color:p=>{const r=lab[p.dataIndex];return r.actual<r.interval[0]||r.actual>r.interval[1]?C.terra:C.olive}}}],legend:{data:['90% interval','Predicted','Actual'],type:'plain',top:0,left:0,icon:'roundRect',itemWidth:10,itemHeight:10,textStyle:{color:C.mauve,fontSize:12}}});
}
function logHist(vals,lo,hi,K){const bins=new Array(K).fill(0),ll=Math.log10(lo),hh=Math.log10(hi);vals.forEach(v=>{const i=Math.floor((Math.log10(Math.max(v,lo))-ll)/(hh-ll)*K);bins[Math.min(K-1,Math.max(0,i))]++});return{bins,labels:U.range(K,i=>Math.round(Math.pow(10,ll+(i+.5)*(hh-ll)/K)))}}
function tokensOption(d){
  const a=logHist(d.rows.map(r=>r.tokensIn),20,4000,24),b=logHist(d.rows.map(r=>r.tokensOut),20,4000,24),tot=d.rows.length||1;
  return Ch.histogram({overlay:true,x:a.labels.map(String),series:[{name:'Tokens in (prompt)',data:a.bins.map(v=>v/tot*100),color:C.slate},{name:'Tokens out (response)',data:b.bins.map(v=>v/tot*100),color:C.peachDeep}],yFmt:v=>v.toFixed(0)+'%',xInterval:1,xFmt:(v,i)=>i%4===0?v:'',xName:'Tokens per request (log scale)'});
}
function latencyHistOption(d){
  const h=logHist(d.rows.map(r=>r.latencyMs),200,20000,24),tot=d.rows.length||1,idx=ms=>Math.min(23,Math.max(0,Math.floor((Math.log10(Math.max(ms,200))-Math.log10(200))/(Math.log10(20000)-Math.log10(200))*24)));
  return Ch.histogram({x:h.labels.map(v=>v>=1000?(v/1000).toFixed(1)+'s':v+'ms'),series:[{name:'Requests',data:h.bins.map(v=>v/tot*100),color:C.slate}],legend:false,yFmt:v=>v.toFixed(0)+'%',xInterval:1,xFmt:(v,i)=>i%4===0?v:'',xName:'Latency (log scale)',
    markLines:[{x:h.labels.map(v=>v>=1000?(v/1000).toFixed(1)+'s':v+'ms')[idx(d.volume.p50Total)],label:'p50',color:C.olive},{x:h.labels.map(v=>v>=1000?(v/1000).toFixed(1)+'s':v+'ms')[idx(d.volume.p95Total)],label:'p95',color:C.terra}]});
}
function judgeOption(d){
  const K=16,bins=new Array(K).fill(0);d.rows.forEach(r=>{if(r.quality!=null)bins[Math.min(K-1,Math.max(0,Math.floor((r.quality-.2)/.05)))]++});const tot=U.sum(bins)||1,lab=U.range(K,i=>(.2+.05*i).toFixed(2));
  return Ch.histogram({x:lab,series:[{name:'Acceptable',data:bins.map((v,i)=>.2+.05*i<.55-1e-9?null:v/tot*100),color:C.slate},{name:'Low quality (below 0.55)',data:bins.map((v,i)=>.2+.05*i<.55-1e-9?v/tot*100:null),color:C.terra}],yFmt:v=>v.toFixed(0)+'%',xInterval:1,xFmt:(v,i)=>i%2===0?v:'',xName:'Judge score'});
}
function failDaily(d,S){
  const x=S.x,f=d.fail;return Ch.stackedBar({x,series:[{name:'Low quality',data:f.lowQ.slice(S.k0),color:C.peachDeep},{name:'Refusal',data:f.refusal.slice(S.k0),color:C.mauve},{name:'Timeout',data:f.timeout.slice(S.k0),color:C.terra},{name:'Server error',data:f.error.slice(S.k0),color:C.terra300}],yFmt:v=>v.toFixed(1)+'%',barMaxWidth:26});
}
function latencyTrend(d){
  const v=d.volume;return Ch.line({x:v.labels,series:[{name:'p50',data:v.p50,color:C.olive,width:1.8},{name:'p95',data:v.p95,color:C.slate,width:2.4}],yFmt:U.ms,markLines:[{y:v.slo.p95,label:'p95 SLO '+U.ms(v.slo.p95),color:C.terra}],zoom:v.labels.length>=40,
    tooltipFmt:ps=>'<b>'+v.labels[ps[0].dataIndex]+'</b><br>'+ps.map(p=>p.marker+p.seriesName+': <b>'+U.ms(p.value)+'</b>').join('<br>')});
}
function costOption(d){
  const v=d.volume;return Ch.line({x:v.labels,series:[{name:'Cost per request',data:v.costPerReq,color:C.mauve,area:true,width:2.2}],legend:false,scale:true,yFmt:z=>U.usd(z,4),zoom:v.labels.length>=40,markLines:[{y:v.costPerReqTotal,label:'Average '+U.usd(v.costPerReqTotal,4),color:C.mauve300}],
    tooltipFmt:ps=>'<b>'+v.labels[ps[0].dataIndex]+'</b><br>Cost per request <b>'+U.usd(ps[0].value,4)+'</b>'});
}
function tokDaily(d,S){
  const x=S.x;return Ch.line({x,series:[{name:'Tokens in',data:d.tokIn.slice(S.k0),color:C.slate,width:2.2},{name:'Tokens out',data:d.tokOut.slice(S.k0),color:C.peachDeep,width:2.2}],yFmt:v=>U.n(v,0),scale:true,zoom:x.length>45});
}
function funnelPanel(d){
  const f=d.funnel,m=d.model;if(!f)return '';
  if(m.id==='fraud-detector')return UI.panel({cls:'c4',bodyCls:'fill',title:'Fraud review funnel',sub:'Scored → flagged → reviewed → confirmed · '+d.win.label,tip:'Counts are the labelled evaluation sample behind Model Performance, so they match its confusion matrix. “Reviewed” assumes analysts review '+Math.round(d.reviewRate*100)+'% of flags (a demo parameter); “confirmed” is the share of flagged cases that were truly fraud (true positives).',
    body:'<div id="ch-funnel" class="chart fill" style="min-height:230px" role="img" aria-label="Funnel from scored to confirmed fraud"></div><div class="stat-row mt8"><div class="s"><span>Precision</span><b>'+pct1(f.precision)+'</b></div><div class="s"><span>Recall</span><b>'+pct1(f.recall)+'</b></div><div class="s"><span>Flag rate</span><b>'+(f.flagged/f.scored*100).toFixed(2)+'%</b></div></div>'});
  if(m.kind==='binary')return UI.panel({cls:'c4',bodyCls:'fill',title:'Flagged accounts',sub:'Confirmed against false alarms · '+d.win.label,tip:'Of everything the model flagged at its operating threshold, how much turned out right (true positives) versus a false alarm. Same counts as Model Performance.',
    body:'<div class="row gap12" style="align-items:center"><div id="ch-funnel" style="width:170px;height:170px;flex:none"></div><div class="grow"><div class="legend-row" style="flex-direction:column;gap:6px"><span><i style="background:'+C.slate+'"></i>Confirmed <b style="color:var(--text)">'+U.compact(f.tp,1)+'</b></span><span><i style="background:'+C.terra300+'"></i>False alarms <b style="color:var(--text)">'+U.compact(f.fp,1)+'</b></span></div></div></div><div class="stat-row mt12"><div class="s"><span>Precision</span><b>'+pct1(f.precision)+'</b></div><div class="s"><span>Recall</span><b>'+pct1(f.recall)+'</b></div><div class="s"><span>Scored</span><b>'+U.compact(f.scored,1)+'</b></div></div>'});
  return '';
}
function classSharePanel(d){
  return UI.panel({cls:'c4',bodyCls:'fill',title:'Predicted class share',sub:d.win.label+' · share of all predictions',body:'<div class="row gap12" style="align-items:center"><div id="ch-funnel" style="width:170px;height:170px;flex:none"></div><div class="grow"><div class="legend-row" style="flex-direction:column;gap:6px">'+d.classes.map((c,i)=>{const v=U.mean(d.mix[c.key].slice(d.win.k0,d.win.k1+1).filter(z=>z!=null));return '<span><i style="background:'+[C.olive,C.slate,C.peachDeep,C.terra,C.mauve][i%5]+'"></i>'+U.esc(c.name)+' <b style="color:var(--text)">'+pct1(v)+'</b></span>'}).join('')+'</div></div></div>'});
}

/* ---------------------------------------------------------------- inspector drawer */
function waterfall(contrib,kind){
  const rows=contrib.slice();let cum=0;const bars=rows.map((c,i)=>{const s=cum;cum+=c.value;return{name:c.feature,start:s,end:cum,v:c.value}});bars.push({name:'Total shift',start:0,end:cum,v:cum,total:true});
  const lo=Math.min.apply(null,bars.map(b=>Math.min(b.start,b.end,0))),hi=Math.max.apply(null,bars.map(b=>Math.max(b.start,b.end,0))),pad=(hi-lo)*.12||.1;
  const unit=kind==='binary'?'log-odds':'relative units';
  return Ch.merge(Ch.base({legend:false}),{grid:{left:6,right:56,top:6,bottom:22,containLabel:true},tooltip:{trigger:'item',formatter:p=>{const b=bars[p.dataIndex];return '<b>'+U.esc(b.name)+'</b><br>'+(b.total?'Net shift':'Contribution')+' <b>'+U.signed(b.v,3)+'</b> '+unit}},
    xAxis:{type:'value',min:lo-pad,max:hi+pad,axisLabel:{color:C.axis,formatter:v=>U.signed(v,1)},splitLine:{lineStyle:{color:C.grid}},name:'Contribution ('+unit+', illustrative)',nameLocation:'middle',nameGap:26,nameTextStyle:{color:C.axis}},
    yAxis:{type:'category',inverse:true,data:bars.map(b=>b.name),axisTick:{show:false},axisLine:{show:false},axisLabel:{color:C.ink,fontSize:12,width:130,overflow:'truncate'}},
    series:[{type:'custom',data:bars.map((b,i)=>[b.start,b.end,i]),renderItem:(p,api)=>{const i=api.value(2),b=bars[i],a=api.coord([api.value(0),i]),z=api.coord([api.value(1),i]),h=Math.min(18,api.size([0,1])[1]*.6),x=Math.min(a[0],z[0]),w=Math.max(2,Math.abs(z[0]-a[0]));
      return{type:'group',children:[{type:'rect',shape:{x,y:a[1]-h/2,width:w,height:h,r:2},style:{fill:b.total?C.ink:b.v>=0?C.slate:C.terra,opacity:b.total?.9:.88}},{type:'text',style:{text:U.signed(b.v,2),x:(b.v>=0?x+w:x)+(b.v>=0?6:-6),y:a[1],textAlign:b.v>=0?'left':'right',textVerticalAlign:'middle',fill:C.ink,font:'11.5px Geist,Inter,sans-serif'}}]}}}]});
}
function openRow(d,r){
  const lag=h=>h>=48?Math.round(h/24)+' days':h+' h',kind=d.model.kind,meta=[['Request',r.id,false],['Time',U.dtY(r.ts),false],['Model version','v'+r.version,false],['Latency',U.ms(r.latencyMs),false]];
  let head='',pr='';
  if(isCls(kind)){
    head='<div class="row between"><div><div class="muted" style="font-size:12px">Predicted</div><div style="font-size:24px;font-weight:620;letter-spacing:-.03em">'+U.esc(r.predicted)+'</div></div><div class="right"><div class="muted" style="font-size:12px">Confidence</div><div style="font-size:24px;font-weight:620;letter-spacing:-.03em">'+pct1(r.confidence)+'</div></div></div>';
    pr='<h4 class="mt16" style="font-size:13px">Class probabilities</h4><div class="mt8">'+r.probs.slice().sort((a,b)=>b.p-a.p).map(p=>'<div class="row gap8" style="margin:6px 0"><span style="width:110px;font-size:12.5px">'+U.esc(p.name)+'</span><div class="grow">'+UI.meter(p.p*100,p.name===r.predicted?C.slate:C.slate300)+'</div><span class="mono" style="width:56px;text-align:right">'+pct1(p.p)+'</span></div>').join('')+'</div>';
    meta.push(['Label',r.actual==null?'Not yet known (labels arrive after '+lag(d.model.labelDelayH)+')':U.esc(r.actual)+' · '+(r.correct?'prediction correct':'prediction wrong'),true]);
  }else if(kind==='regression'){
    head='<div class="row between"><div><div class="muted" style="font-size:12px">Predicted</div><div style="font-size:24px;font-weight:620;letter-spacing:-.03em">'+vfmt(r.predicted)+' <small class="muted" style="font-size:13px">'+U.esc(d.target.unit||'')+'</small></div></div><div class="right"><div class="muted" style="font-size:12px">90% interval</div><div style="font-size:20px;font-weight:620">'+vfmt(r.interval[0])+' to '+vfmt(r.interval[1])+'</div></div></div>';
    meta.push(['Actual',r.actual==null?'Not yet known (arrives after '+lag(d.model.labelDelayH)+')':vfmt(r.actual)+' · error '+U.signed(r.residual,1)+(r.actual<r.interval[0]||r.actual>r.interval[1]?' · outside the interval':' · inside the interval'),false]);
  }else{
    head='<div class="row between"><div><div class="muted" style="font-size:12px">Outcome</div><div style="font-size:24px;font-weight:620;letter-spacing:-.03em">'+U.esc(OUT_NAME[r.outcome]||r.outcome)+'</div></div><div class="right"><div class="muted" style="font-size:12px">Judge quality</div><div style="font-size:24px;font-weight:620">'+r.quality.toFixed(2)+'</div></div></div>';
    meta.push(['Tokens',U.n(r.tokensIn)+' in · '+U.n(r.tokensOut)+' out',false],['Agent rating',r.thumbs?(r.thumbs==='up'?'Thumbs up':'Thumbs down'):'No rating',false]);
  }
  const flags=r.flags.length?'<div class="row wrap gap4 mt12">'+r.flags.map(f=>'<span class="badge b-'+(/outlier|large|timeout/.test(f)?'crit':'warn')+'">'+U.esc(f)+'</span>').join('')+'</div>':'';
  UI.drawer({title:'Prediction '+r.id,sub:d.model.name+' · '+DB.ENV_NAMES[d.env],wide:true,
    body:head+flags+pr+'<h4 class="mt16" style="font-size:13px">Feature contributions</h4><div class="muted" style="font-size:12px">Signed contribution of each input to this prediction, largest first, accumulating to the net shift. Illustrative attribution for the demo.</div><div id="dr-contrib" style="height:'+(60+(r.contrib.length+1)*28)+'px;margin-top:6px"></div>'+
      '<h4 class="mt16" style="font-size:13px">Request</h4>'+UI.kv(meta)+'<h4 class="mt16" style="font-size:13px">Input features</h4>'+UI.kv(Object.keys(r.features).map(k=>[k,String(r.features[k])])),
    foot:'<button class="btn" data-copyid>'+I('copy',14)+'Copy request id</button>',
    onMount:(body,dr)=>{Ch.mount(body.querySelector('#dr-contrib'),waterfall(r.contrib,kind));const b=dr.querySelector('[data-copyid]');if(b)b.onclick=()=>UI.copy(r.id,'Request id copied')}});
}

/* ---------------------------------------------------------------- page */
M.page('prediction-analytics',{
  paramLabel:p=>(DB.model(p)||{name:p}).name,
  async load(ctx){
    const d=await M.Api.predictionsOverview(ctx.f,ctx.param);
    if(ctx.state.vmodel!==d.model.id){ctx.state.ver='all';ctx.state.vmodel=d.model.id;ctx.state.filter='all'}
    return d;
  },
  view(d,ctx){
    const head=UI.pageHeader({eyebrow:'Analytics',title:'Prediction analytics',desc:d.model.name+' · '+DB.ENV_NAMES[d.env]+'. What the model is predicting: volume, mix, confidence, anomalies and individual predictions. Scored-request panels use a sample of the last 36 hours.',
      actions:d.hasData?'<button class="btn" data-export>'+I('download',14)+'Export samples</button>':''});
    if(d.offlineOnly)return head+UI.filterBar(ML.modelSelect(d))+'<div class="grid">'+UI.panel({cls:'c12',body:UI.empty({icon:'lock',title:'No predictions to analyse',text:d.model.name+' is evaluated offline only and has never served traffic. Its measured offline results are on the Model Performance page.',action:'<a class="btn" href="#model-performance--'+d.model.id+'">Open Model Performance</a>'})})+'</div>';
    if(!d.hasData)return head+UI.filterBar(ML.modelSelect(d))+'<div class="grid">'+ML.noData(d,'prediction-analytics')+'</div>';
    const S=derive(d,ctx.state),kind=d.model.kind,v=d.volume;
    const verOpts=[{v:'all',label:'All versions'}].concat(d.versions.slice().reverse().map(x=>({v:x,label:'v'+x})));
    const bar=UI.filterBar(ML.modelSelect(d)+UI.select({id:'pa-ver',label:'Version (samples and anomalies)',attr:'pver',value:S.ver,options:verOpts})+'<div class="sp"></div><div class="muted" style="font-size:12px;max-width:360px">Volume, mix and confidence trends follow the global range ('+U.esc(d.win.label.toLowerCase())+'). The scatter, violins and table use '+U.n(d.sampleN)+' scored requests from the last 36 hours.</div>');
    let body;
    const vol=UI.chartPanel({cls:'c8',id:'ch-vol',h:250,title:'Prediction volume',sub:'Requests per '+(d.win.bucket===1?'hour':d.win.bucket===24?'day':d.win.bucket+' hours')+' against the previous period',tip:'Counts every request the endpoint answered, successful or not.',aria:'Line chart of prediction volume'});
    const ver=UI.chartPanel({cls:'c6',id:'ch-ver',h:260,title:'Predictions by model version',sub:'Requests per day, stacked by serving version',tip:'Hour-level routing: a day with a deployment is split between the two versions.',aria:'Stacked bars of requests by version'});
    const tableP=UI.panel({cls:'c12',title:'Prediction samples',sub:U.n(S.rows.length)+' of '+U.n(d.sampleN)+' scored requests from the last 36 hours · click a row to inspect',flush:true,
      actions:UI.seg([{v:'all',label:'All'},{v:'low',label:isCls(kind)?'Low confidence':kind==='llm'?'Failures':'Large misses'},{v:'anom',label:'Anomalies'}],S.f,'pf'),body:'<div id="tbl-pred"></div>'});
    if(isCls(kind)){
      const chips=d.lowShare.slice(-1);
      const lowList=S.rows.filter(r=>r.confidence!=null).slice().sort((a,b)=>a.confidence-b.confidence).slice(0,4);
      body=vol+(funnelPanel(d)||classSharePanel(d))+
        UI.chartPanel({cls:'c8',id:'ch-mix',h:260,title:kind==='binary'?'Flag rate over time':'Predicted class mix over time',sub:kind==='binary'?'Share of predictions assigned to '+d.classes[1].name.toLowerCase()+' per day':'Share of predictions per class per day',tip:'A sudden shift here with no change in the real world usually means the inputs changed.',aria:'Chart of the prediction class mix'})+
        UI.chartPanel({cls:'c4',id:'ch-conf',h:260,title:'Confidence distribution',sub:'Share of predictions by confidence · '+d.win.label,tip:'Terracotta bins are below the '+Math.round(d.lowConf*100)+'% low-confidence threshold. A healthy model is right-heavy.',aria:'Histogram of prediction confidence'})+
        UI.chartPanel({cls:'c6',id:'ch-violin',h:290,title:'Confidence by predicted class',sub:'Violin per class · dot = median, bar = interquartile range · sample of '+U.n(d.sampleN),tip:'Do all classes get equally confident predictions? A class with a wide, low violin is one the model finds hard.',aria:'Violin plot of confidence by predicted class'})+
        UI.panel({cls:'c6',title:'Low-confidence predictions',sub:'Share per day below '+Math.round(d.lowConf*100)+'% and the lowest-confidence recent requests',body:'<div id="ch-low" class="chart" style="height:170px"></div><div class="hlist mt8">'+lowList.map(r=>'<div class="hrow" data-row="'+r.id+'" tabindex="0" role="link"><span class="badge b-warn">'+pct1(r.confidence)+'</span><div class="grow"><div class="nm">'+U.esc(r.predicted)+' · '+U.esc(r.id)+'</div><div class="why">'+U.dt(r.ts)+' · v'+U.esc(r.version)+(r.actual?' · actual '+U.esc(r.actual):'')+'</div></div></div>').join('')+'</div>'})+
        UI.chartPanel({cls:'c8',id:'ch-anom',h:300,title:'Prediction anomalies',sub:'Confidence of each scored request against time · terracotta = anomaly, peach = low confidence',tip:'Anomalies are requests with an input far outside the training range (|z| above 3.3). Click a dot to inspect that request.'+(kind==='multiclass'?' Demo note: this 36-hour sample is generated independently of the daily confidence model, so its share of low-confidence points differs from the trend above.':''),aria:'Scatter plot of confidence against time with anomalies highlighted'})+insight(d,S)+
        UI.chartPanel({cls:'c6',id:'ch-band',h:260,title:'Output distribution over time',sub:kind==='binary'?'Quantiles of the predicted positive-class probability per day':'Quantiles of the top-class confidence per day',tip:'The output distribution should be stable. A rising p99 means more cases look risky to the model; a falling median means it is getting less decisive.',aria:'Line chart of output quantiles'})+ver+tableP;
    }else if(kind==='regression'){
      body=vol+UI.panel({cls:'c4',title:'Forecast quality at a glance',sub:d.win.label+' · '+d.target.name,body:UI.kv([['Error spread (σ)',vfmt(d.resid?d.resid.sigma:null)+' '+(d.target.unit||'')],['Bias',U.signed(d.resid?d.resid.bias:0,1)+' '+(d.target.unit||'')],['Interval coverage',(d.coverage==null?'—':Math.round(d.coverage*100)+'%')+' observed · 90% nominal'],['Labelled forecasts',U.n(d.coverageN)+' of '+U.n(d.sampleN)+' in the sample'],['Labels arrive after',d.model.labelDelayH+' h'],['Residuals',U.n(d.resid?d.resid.n:0)+' in range'],['Target',d.target.name+' (mean '+vfmt(d.target.mean)+', σ '+vfmt(d.target.sd)+')']]),foot:'Class probabilities, confidence and class mix do not exist for a regression model, so they are not shown.'})+
        UI.chartPanel({cls:'c6',id:'ch-scatter',h:300,title:'Predicted versus actual',sub:'240 labelled forecasts from the latest day · dashed = perfect forecast',tip:'Points on the diagonal were forecast exactly. Terracotta points are more than 2σ away.',aria:'Scatter of predicted against actual'})+
        UI.chartPanel({cls:'c6',id:'ch-resid',h:300,title:'Residual distribution',sub:'Forecast error = predicted − actual · '+d.win.label+' · σ '+vfmt(d.resid.sigma)+', bias '+U.signed(d.resid.bias,1),tip:'Should be a centred bell. A shifted centre is bias; heavy tails are large misses.',aria:'Histogram of residuals'})+
        UI.chartPanel({cls:'c6',id:'ch-rvp',h:290,title:'Residual versus predicted',sub:'Does the error depend on the size of the forecast? · dashed = ±2σ',tip:'A funnel shape means the error grows with the forecast (heteroscedasticity); a slope means bias at one end of the range.',aria:'Scatter of residuals against predicted value'})+
        UI.chartPanel({cls:'c6',id:'ch-interval',h:290,title:'Prediction intervals',sub:'Labelled forecasts sorted by predicted value · terracotta dot = actual outside the 90% interval',tip:'About 90% of actual values should fall inside the shaded interval. Coverage '+(d.coverage==null?'—':Math.round(d.coverage*100)+'%')+' in this sample.',aria:'Chart of prediction intervals and actual values'})+
        UI.chartPanel({cls:'c8',id:'ch-band',h:260,title:'Forecast distribution over time',sub:'p10, median and p90 of the predicted value per day',tip:'Shows what the model has been predicting, not how well. Compare with Data Drift when the level moves.',aria:'Line chart of forecast quantiles'})+insight(d,S)+
        UI.chartPanel({cls:'c6',id:'ch-anom',h:280,title:'Forecast errors over time',sub:'Error of each labelled forecast · only forecasts older than '+d.model.labelDelayH+' h have an actual yet · terracotta = large residual or outlier',aria:'Scatter of forecast error against time'})+ver+tableP;
    }else{
      const fc=d.failCur;
      body=vol+UI.panel({cls:'c4',bodyCls:'fill',title:'Failure categories',sub:'Share of requests that did not produce a good answer · '+d.win.label,tip:'Timeouts and server errors come from the endpoint; refusals and low-quality answers from the judge model. They can overlap slightly.',
          body:'<div class="row gap12" style="align-items:center"><div id="ch-failpie" style="width:150px;height:150px;flex:none"></div><div class="grow"><div class="legend-row" style="flex-direction:column;gap:5px">'+[['Low quality',fc.lowQ,C.peachDeep],['Refusal',fc.refusal,C.mauve],['Timeout',fc.timeout,C.terra],['Server error',fc.error,C.terra300]].map(x=>'<span><i style="background:'+x[2]+'"></i>'+x[0]+' <b style="color:var(--text)">'+(x[1]==null?'—':x[1].toFixed(2)+'%')+'</b></span>').join('')+'</div></div></div>'})+
        UI.chartPanel({cls:'c4',id:'ch-tokens',h:250,title:'Tokens in and out',sub:'Distribution per request · log scale · sample of '+U.n(d.sampleN),tip:'Prompt length drives cost and latency. A heavier right tail on the prompt side is the usual cause of timeouts.',aria:'Histogram of tokens per request'})+
        UI.chartPanel({cls:'c4',id:'ch-lathist',h:250,title:'Latency distribution',sub:'Per request · log scale · dashed = period p50 and p95',aria:'Histogram of request latency'})+
        UI.chartPanel({cls:'c4',id:'ch-judge',h:250,title:'Judge-quality distribution',sub:'Scores of sampled responses · '+d.model.name,tip:'Responses below 0.55 are counted as low quality.',aria:'Histogram of judge scores'})+
        UI.chartPanel({cls:'c8',id:'ch-fail',h:270,title:'Failure categories over time',sub:'Share of requests per day, stacked',aria:'Stacked bars of failure categories per day'})+insight(d,S)+
        UI.chartPanel({cls:'c6',id:'ch-lat',h:250,title:'Latency over time',sub:'Request-weighted p50 and p95 against the p95 SLO',aria:'Line chart of latency percentiles'})+
        UI.chartPanel({cls:'c6',id:'ch-cost',h:250,title:'Cost per request',sub:'Compute plus token cost per request · '+d.win.label,aria:'Line chart of cost per request'})+
        UI.chartPanel({cls:'c6',id:'ch-band',h:250,title:'Tokens per request over time',sub:'Mean prompt and response tokens per day',tip:'Output distribution of a generative model: how long its answers are, and how long the prompts are.',aria:'Line chart of tokens per request'})+ver+
        UI.chartPanel({cls:'c12',id:'ch-anom',h:260,title:'Response quality over time',sub:'Judge score of each sampled response · terracotta = timeout, peach = low quality',aria:'Scatter of judge score against time'})+tableP;
    }
    return head+bar+'<div class="grid">'+kpis(d,S)+body+'</div>';
  },
  mount(root,d,ctx){
    ML.bindModel(root,'prediction-analytics');
    if(!d.hasData)return;
    const S=derive(d,ctx.state),kind=d.model.kind,byId=id=>d.rows.find(r=>r.id===id),openId=id=>{const r=byId(id);if(r)openRow(d,r)};
    Ch.mount('#ch-vol',volumeOption(d));
    Ch.mount('#ch-ver',verOption(d,S));
    Ch.mount('#ch-anom',anomOption(d,S),{onClick:p=>{if(p.name)openId(p.name)}});
    if(isCls(kind)){
      const f=d.funnel;
      if(f&&d.model.id==='fraud-detector')Ch.mount('#ch-funnel',Ch.funnel({items:[{name:'Scored',value:f.scored,color:C.slate},{name:'Flagged',value:f.flagged,color:C.slate300},{name:'Reviewed',value:f.reviewed,color:C.peachDeep},{name:'Confirmed',value:f.confirmed,color:C.terra}],valueFmt:v=>U.compact(v,1)}));
      else if(f)Ch.mount('#ch-funnel',Ch.donut({legend:false,items:[{name:'Confirmed',value:f.tp,color:C.slate},{name:'False alarms',value:f.fp,color:C.terra300}],radius:['60%','84%'],center:{value:pct1(f.precision),title:'precision'}}));
      else Ch.mount('#ch-funnel',Ch.donut({legend:false,items:d.classes.map((c,i)=>({name:c.name,value:U.mean(d.mix[c.key].slice(d.win.k0,d.win.k1+1).filter(z=>z!=null)),color:[C.olive,C.slate,C.peachDeep,C.terra,C.mauve][i%5]})),radius:['60%','84%'],center:{value:String(d.classes.length),title:'classes'},valueFmt:v=>pct1(v)}));
      Ch.mount('#ch-mix',mixOption(d,S));
      Ch.mount('#ch-conf',d.conf?confOption(d):null,d.conf?{}:{empty:{title:'No confidence data'}});
      const vo=violinOption(d);Ch.mount('#ch-violin',vo,vo?{}:{empty:{title:'Not enough scored requests',text:'Fewer than 8 requests in every class in the sample.'}});
      Ch.mount('#ch-low',lowOption(d,S));
      Ch.mount('#ch-band',bandOption(d,S));
    }else if(kind==='regression'){
      Ch.mount('#ch-scatter',d.scatter.length?scatterOption(d):null,d.scatter.length?{}:{empty:{title:'No labelled forecasts'}});
      Ch.mount('#ch-resid',d.resid?residOption(d):null,d.resid?{}:{empty:{title:'No labelled forecasts in range'}});
      Ch.mount('#ch-rvp',d.scatter.length?residVsPredOption(d):null,d.scatter.length?{}:{empty:{title:'No labelled forecasts'}});
      const ivs=d.rows.filter(r=>r.actual!=null&&r.interval).length;Ch.mount('#ch-interval',ivs?intervalOption(d):null,ivs?{}:{empty:{title:'No labelled forecasts in the sample'}});
      Ch.mount('#ch-band',bandOption(d,S));
    }else{
      const fc=d.failCur;Ch.mount('#ch-failpie',Ch.donut({legend:false,items:[{name:'Low quality',value:fc.lowQ||0,color:C.peachDeep},{name:'Refusal',value:fc.refusal||0,color:C.mauve},{name:'Timeout',value:fc.timeout||0,color:C.terra},{name:'Server error',value:fc.error||0,color:C.terra300}],radius:['60%','84%'],valueFmt:v=>v.toFixed(2)+'%',center:{value:((fc.lowQ||0)+(fc.refusal||0)+(fc.timeout||0)+(fc.error||0)).toFixed(1)+'%',title:'failing'}}));
      Ch.mount('#ch-tokens',tokensOption(d));Ch.mount('#ch-lathist',latencyHistOption(d));Ch.mount('#ch-judge',judgeOption(d));Ch.mount('#ch-fail',failDaily(d,S));Ch.mount('#ch-lat',latencyTrend(d));Ch.mount('#ch-cost',costOption(d));Ch.mount('#ch-band',tokDaily(d,S));
    }
    /* table */
    const tb=root.querySelector('#tbl-pred');
    const base=[{key:'ts',label:'Time (UTC)',render:r=>U.dt(r.ts),text:r=>U.iso(r.ts)},{key:'id',label:'Request',mono:true,render:r=>'<span class="mono">'+U.esc(r.id)+'</span>'},{key:'version',label:'Version',render:r=>'v'+U.esc(r.version),text:r=>r.version}];
    const flagCol={key:'flags',label:'Flags',sortable:false,render:r=>r.flags.length?r.flags.slice(0,2).map(f=>'<span class="badge b-'+(/outlier|large|timeout/.test(f)?'crit':'warn')+'">'+U.esc(f.replace(/\s*\(.*\)/,''))+'</span>').join(' '):'<span class="faint">none</span>',text:r=>r.flags.join('; ')};
    const lat={key:'latencyMs',label:'Latency',align:'r',mono:true,render:r=>U.ms(r.latencyMs),text:r=>String(Math.round(r.latencyMs))};
    let cols;
    if(isCls(kind))cols=base.concat([{key:'predicted',label:'Predicted',render:r=>'<b>'+U.esc(r.predicted)+'</b>',text:r=>r.predicted},{key:'confidence',label:'Confidence',align:'r',mono:true,render:r=>pct1(r.confidence),text:r=>String(r.confidence)},
      {key:'correct',label:'Label',sort:r=>r.correct==null?-1:r.correct?1:0,render:r=>r.correct==null?'<span class="faint">pending</span>':r.correct?UI.badge('ok','Correct'):UI.badge('crit','Wrong'),text:r=>r.correct==null?'pending':r.correct?'correct':'wrong'},lat,flagCol]);
    else if(kind==='regression')cols=base.concat([{key:'predicted',label:'Predicted',align:'r',mono:true,render:r=>vfmt(r.predicted),text:r=>String(r.predicted)},{key:'interval',label:'90% interval',align:'r',mono:true,sort:r=>r.interval[1]-r.interval[0],render:r=>vfmt(r.interval[0])+' to '+vfmt(r.interval[1]),text:r=>r.interval.join(' to ')},
      {key:'actual',label:'Actual',align:'r',mono:true,render:r=>r.actual==null?'<span class="faint">pending</span>':vfmt(r.actual),text:r=>r.actual==null?'':String(r.actual)},{key:'residual',label:'Error',align:'r',mono:true,render:r=>r.residual==null?'—':U.signed(r.residual,1),text:r=>r.residual==null?'':String(r.residual)},lat,flagCol]);
    else cols=base.concat([{key:'outcome',label:'Outcome',render:r=>UI.badge(OUT_BADGE[r.outcome],OUT_NAME[r.outcome]),text:r=>r.outcome},{key:'quality',label:'Judge score',align:'r',mono:true,render:r=>r.quality.toFixed(2),text:r=>String(r.quality)},{key:'tokens',label:'Tokens in / out',align:'r',mono:true,sort:r=>r.tokensIn+r.tokensOut,render:r=>U.n(r.tokensIn)+' / '+U.n(r.tokensOut),text:r=>r.tokensIn+'/'+r.tokensOut},lat,{key:'thumbs',label:'Rating',render:r=>r.thumbs?(r.thumbs==='up'?'Up':'Down'):'<span class="faint">none</span>',text:r=>r.thumbs||''},flagCol]);
    if(tb)UI.table(tb,{id:'pred-table-'+d.model.id,rowKey:r=>r.id,pageSize:10,search:{placeholder:'Filter by id, class or flag'},exportName:'meridian-predictions-'+d.model.id+'-'+d.env,rows:S.rows,columns:cols,initialSort:{key:'ts',dir:'desc'},onRowClick:r=>openRow(d,r)});
    UI.on(root,'change','[data-pver]',(e,t)=>ctx.setState({ver:t.value,vmodel:d.model.id}));
    UI.on(root,'click','[data-pf]',(e,t)=>ctx.setState({filter:t.dataset.pf}));
    UI.on(root,'click','[data-row]',(e,t)=>openId(t.dataset.row));
    UI.on(root,'keydown','[data-row]',(e,t)=>{if(e.key==='Enter')openId(t.dataset.row)});
    UI.on(root,'click','[data-export]',()=>UI.exportCsv('meridian-predictions-'+d.model.id+'-'+d.env,S.rows,[{label:'Time',value:r=>U.iso(r.ts)},{label:'Request',value:r=>r.id},{label:'Version',value:r=>r.version},{label:'Predicted',value:r=>r.predicted},{label:'Confidence',value:r=>r.confidence},{label:'Actual',value:r=>r.actual},{label:'Latency ms',value:r=>Math.round(r.latencyMs)},{label:'Flags',value:r=>r.flags.join('; ')}]));
  }
});
})();
