/* Page: Data Quality. Completeness, validity, uniqueness, freshness and schema stability of the data a model is served,
   rolled into one score (olive = data quality). Incidents are detected from the series and linked to schema changes, alerts and model impact. */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,ML=M.ML;
const SCORE_WARN=95,SCORE_CRIT=90,MISS_WARN=2,MISS_CRIT=5,OOR_WARN=1,OOR_CRIT=5,DUP_PENALTY=.3;   /* illustrative targets; not configurable in Settings */
const HEAT=['#2F313E','#454840','#73766A','#A3A692','#E6E7DF','#FED7A5'];
const PEN={missing:['Missing values',C.olive],oor:['Out-of-range values',C.peachDeep],dup:['Duplicates',C.mauve300],fresh:['Late data',C.slate300],schema:['Schema change',C.terra],other:['Other','#C9C2B6']};
const mins=v=>v==null?'—':v>=120?(v/60).toFixed(1)+' h':Math.round(v)+' min';
const status=(v,w,c)=>v>=c?'crit':v>=w?'warn':'ok';
const SNAME={ok:'Within target',warn:'Watch',crit:'Out of target'};
const dateRange=(d,a,b)=>a===b?d.x[a]:d.x[a]+' to '+d.x[b];

function derive(d,st){
  const N=d.N,k1=N-1,len=Math.max(d.win.days,14),k0=N-len;
  let day=st.day!=null&&st.day>=0&&st.day<N&&d.score[st.day]!=null?st.day:null;if(day==null)for(let i=N-1;i>=0;i--)if(d.score[i]!=null){day=i;break}
  const avg=(a,x,y)=>{const v=a.slice(x,y+1).filter(z=>z!=null);return v.length?U.mean(v):null};
  const rows=d.features.map(f=>{const mv=f.missing.slice(k0,k1+1),ov=f.oor.slice(k0,k1+1),mx=U.max(mv),mi=mv.indexOf(mx),ox=U.max(ov),oi=ov.indexOf(ox);
    const o={id:f.id,type:f.type,importance:f.importance,miss:avg(f.missing,k0,k1),missPeak:mx,missDay:k0+mi,oor:f.type==='num'?avg(f.oor,k0,k1):null,oorPeak:f.type==='num'?ox:null,oorDay:k0+oi,missToday:f.missing[day]};
    o.complete=o.miss==null?null:100-o.miss;o.st=Math.max(['ok','warn','crit'].indexOf(status(o.missPeak||0,MISS_WARN,MISS_CRIT)),f.type==='num'?['ok','warn','crit'].indexOf(status(o.oorPeak||0,OOR_WARN,OOR_CRIT)):0);o.status=['ok','warn','crit'][o.st];return o});
  const fid=d.features.some(f=>f.id===st.feature)?st.feature:rows.slice().sort((a,b)=>(b.missPeak||0)-(a.missPeak||0))[0].id;
  return{k0,k1,len,day,rows,fid,hm:st.hm==='oor'?'oor':'missing',feat:d.features.find(f=>f.id===fid)};
}
const runs=(vals,pred)=>{const o=[];let a=null;vals.forEach((v,i)=>{const on=v!=null&&pred(v);if(on&&a==null)a=i;if(!on&&a!=null){o.push([a,i-1]);a=null}});if(a!=null)o.push([a,vals.length-1]);return o};
const area=(x,a,b,color,alpha,label)=>({x0:x[a],x1:x[Math.min(b+(a===b?1:0),x.length-1)],color,alpha,label});

function scoreOption(d,S){
  const x=d.x.slice(S.k0),v=d.score.slice(S.k0),nums=v.filter(z=>z!=null),lo=Math.min(U.min(nums)-1,SCORE_CRIT-1),nz=ML.nice(lo,100,4);
  const areas=[];d.schema.filter(s=>s.k>=S.k0).forEach(s=>areas.push(area(x,s.k-S.k0,s.k-S.k0,s.kind==='breaking'?C.terra:C.olive300,s.kind==='breaking'?.22:.2,s.kind==='breaking'?'Breaking schema change':'')));
  d.incidents.filter(i=>i.k1>=S.k0&&i.kind!=='freshness').forEach(i=>areas.push(area(x,Math.max(0,i.k0-S.k0),i.k1-S.k0,C.peach,.45,'')));
  const opt=Ch.line({x,series:[{name:'Data quality score',data:v,color:C.olive,area:true,width:2.4}],yMin:nz[0],yMax:100,splitNumber:nz[2],yFmt:z=>z.toFixed(0),legend:false,zoom:x.length>45,
    markLines:[{y:SCORE_WARN,label:'Target '+SCORE_WARN,color:C.peachDeep},{y:SCORE_CRIT,label:'Critical '+SCORE_CRIT,color:C.terra}],markAreas:areas,
    tooltipFmt:ps=>{const i=ps[0].dataIndex,k=S.k0+i;return '<b>'+x[i]+'</b><br>Quality score <b>'+(v[i]==null?'—':v[i].toFixed(1))+'</b><br>Missing '+U.pc(d.avgMiss[k],2)+' · out of range '+U.pc(d.avgOor[k],2)+'<br>Duplicates '+U.pc(d.dup[k],2)+' · lag '+mins(d.fresh[k])+'<br><span style="opacity:.6">Click to inspect this day</span>'}});
  ML.vlines(opt,[{x:x[S.day-S.k0]||x[x.length-1],label:'Inspecting',color:C.olive,dash:false,width:2}]);return opt;
}
function heatOption(d,S){
  const rank=S.rows.slice().sort((a,b)=>((S.hm==='missing'?b.missPeak:b.oorPeak)||0)-((S.hm==='missing'?a.missPeak:a.oorPeak)||0)).map(r=>r.id),x=d.x.slice(S.k0),data=[];
  const key=S.hm,unit=key==='missing'?'missing':'out of range';
  rank.forEach((id,yi)=>{const f=d.features.find(z=>z.id===id);x.forEach((_,xi)=>data.push([xi,yi,f.type==='cat'&&key==='oor'?null:f[key][S.k0+xi]]))});
  const opt=Ch.heatmap({dark:true,x,y:rank,data,min:0,max:4,colors:HEAT,fmt:v=>v.toFixed(1)+'%',yLabelWidth:128,cell:1.5,vmHeight:140,
    tipFmt:v0=>{const v=Array.isArray(v0)?v0:v0.value;return '<b>'+U.esc(rank[v[1]])+'</b> · '+x[v[0]]+'<br>'+(v[2]==null||v[2]==='-'?(d.features.find(z=>z.id===rank[v[1]]).type==='cat'&&key==='oor'?'Categorical: no range check':'No data'):'<b>'+v[2].toFixed(2)+'%</b> '+unit)+'<br><span style="opacity:.6">Click to inspect</span>'}});
  opt.yAxis.axisLabel.color=v=>v===S.fid?C.peach:'#EDE6DA';
  const si=rank.indexOf(S.fid),sx=S.day-S.k0;if(si>=0&&sx>=0&&sx<x.length){const idx=si*x.length+sx,it=opt.series[0].data[idx];opt.series[0].data[idx]={value:Array.isArray(it)?it:it.value,itemStyle:{borderColor:C.peach,borderWidth:2.5}}}
  return{opt,rank};
}
function nullOption(d,S){
  const cur=d.nulls[S.day],prevs=d.nulls.slice(Math.max(0,S.day-14),S.day).filter(Boolean);if(!cur)return null;
  const base=prevs.length?[0,1,2,3,4].map(i=>U.mean(prevs.map(p=>p[i]))):null,lab=['1','2','3','4+'];
  const series=[{name:d.x[S.day],data:cur.slice(1).map(v=>v*100),color:C.olive}];if(base)series.push({name:'Average of the 14 days before',data:base.slice(1).map(v=>v*100),color:C.mauve300});
  return Ch.groupedBar({x:lab,series,yFmt:v=>v>=1?v.toFixed(0)+'%':v.toFixed(2)+'%',barMaxWidth:30,xName:'Null fields in the row',xInterval:0});
}
function rankOption(rows,key,peak,warn,crit,label){
  const it=rows.filter(r=>r[key]!=null).sort((a,b)=>b[key]-a[key]).map(r=>({name:r.id,value:r[key],color:r[peak]>=crit?C.terra:r[peak]>=warn?C.peachDeep:C.olive,peakV:r[peak],day:r[peak==='missPeak'?'missDay':'oorDay']}));
  return{items:it,opt:Ch.hbar({items:it,max:Math.max(U.max(it.map(i=>i.value))*1.3,.5),valueFmt:v=>v.toFixed(2)+'%',labelWidth:140,barWidth:11,tooltipFmt:i=>'<b>'+U.esc(i.name)+'</b><br>Average '+i.value.toFixed(2)+'%<br>Peak '+i.peakV.toFixed(2)+'%'+'<br><span style="opacity:.6">Click to inspect</span>'})};
}
function featureTrend(d,S){
  const x=d.x.slice(S.k0),f=S.feat,series=[{name:'Missing %',data:f.missing.slice(S.k0),color:C.olive,width:2.2}];if(f.type==='num')series.push({name:'Out of range %',data:f.oor.slice(S.k0),color:C.terra,width:1.8});
  const opt=Ch.line({x,series,yMin:0,yFmt:v=>v.toFixed(1)+'%',scale:false,zoom:false,tooltipFmt:ps=>'<b>'+x[ps[0].dataIndex]+'</b><br>'+ps.map(p=>p.marker+p.seriesName+': <b>'+(p.value==null?'—':p.value.toFixed(2)+'%')+'</b>').join('<br>')});
  ML.vlines(opt,[{x:x[S.day-S.k0]||x[x.length-1],color:C.olive,dash:false,width:2}]);return opt;
}
function freshOption(d,S){
  const x=d.x.slice(S.k0),v=d.fresh.slice(S.k0),mx=Math.max(U.max(v),d.sla*1.15),hr=mx>=240,nz0=ML.nice(0,hr?mx/60:mx,4),nz=hr?[0,nz0[1]*60,nz0[2]]:nz0;
  return Ch.line({x,series:[{name:'Data lag',data:v,color:C.olive,area:true,width:2.2}],yMin:0,yMax:nz[1],splitNumber:nz[2],legend:false,yFmt:mins,zoom:x.length>45,markLines:[{y:d.sla,label:'SLA '+mins(d.sla),color:C.terra}],markAreas:runs(v,z=>z>d.sla).map(([a,b])=>area(x,a,b,C.terra,.16,'')),
    tooltipFmt:ps=>'<b>'+x[ps[0].dataIndex]+'</b><br>Data lag <b>'+mins(ps[0].value)+'</b>'+(ps[0].value>d.sla?'<br><span style="color:#E7B7A3">Breached the '+mins(d.sla)+' SLA</span>':'')});
}
function dupOption(d,S){
  const x=d.x.slice(S.k0),v=d.dup.slice(S.k0),nz=ML.nice(0,Math.max(U.max(v),DUP_PENALTY*1.3),4);
  return Ch.line({x,series:[{name:'Duplicate records',data:v,color:C.mauve,area:true,width:2.2}],yMin:0,yMax:nz[1],splitNumber:nz[2],legend:false,yFmt:z=>z.toFixed(2)+'%',zoom:x.length>45,markLines:[{y:DUP_PENALTY,label:'Score penalty above '+DUP_PENALTY.toFixed(2)+'%',color:C.peachDeep}],
    tooltipFmt:ps=>'<b>'+x[ps[0].dataIndex]+'</b><br>Duplicates <b>'+(ps[0].value==null?'—':ps[0].value.toFixed(2)+'%')+'</b> of rows'});
}
function penaltyOption(d,S){
  const x=d.x.slice(S.k0);
  return Ch.stackedBar({x,series:Object.keys(PEN).map(k=>({name:PEN[k][0],data:d.penalty[k].slice(S.k0),color:PEN[k][1]})),yFmt:v=>v.toFixed(1),barMaxWidth:26,
    tooltipFmt:ps=>'<b>'+x[ps[0].dataIndex]+'</b><br>'+ps.filter(p=>p.value>0.005).map(p=>p.marker+p.seriesName+': <b>−'+p.value.toFixed(2)+'</b>').join('<br>')+'<br>Score '+(d.score[S.k0+ps[0].dataIndex]==null?'—':d.score[S.k0+ps[0].dataIndex].toFixed(1))});
}
function insight(d,S){
  let lo=null;for(let k=S.k0;k<=S.k1;k++)if(d.score[k]!=null&&(lo==null||d.score[k]<d.score[lo]))lo=k;
  let title,text,link=null;
  if(lo!=null&&d.score[lo]<SCORE_WARN){
    const comps=Object.keys(PEN).map(k=>[k,d.penalty[k][lo]||0]).sort((a,b)=>b[1]-a[1]).filter(c=>c[1]>.2).slice(0,3);
    const worst=d.features.map(f=>[f.id,f.missing[lo]]).sort((a,b)=>b[1]-a[1])[0];
    title='Score fell to '+d.score[lo].toFixed(1)+' on '+d.x[lo];
    text='Lost points: '+comps.map(c=>PEN[c[0]][0].toLowerCase()+' −'+c[1].toFixed(1)).join(', ')+'. '+(worst&&worst[1]>MISS_WARN?worst[0]+' was '+worst[1].toFixed(1)+'% null that day. ':'');
    const inc=d.incidents.find(i=>i.k0-2<=lo&&i.k1+1>=lo);if(inc){link=inc.feature;const im=inc.impact;
      text+=im?'Live '+im.label+' moved '+(Math.abs(im.pct)<1?'by only '+Math.abs(im.pct).toFixed(1)+'%, within normal variation.':(im.pct<0?'down ':'up ')+Math.abs(im.pct).toFixed(1)+'% (to '+im.worst.toFixed(3)+') on '+d.x[im.day-d.jBase]+'.'):''}
  }else{
    const w=S.rows.slice().sort((a,b)=>(b.miss||0)-(a.miss||0))[0],sc=d.score.slice(S.k0).filter(z=>z!=null);
    title='Quality is on target';text='The score stayed between '+U.min(sc).toFixed(1)+' and '+U.max(sc).toFixed(1)+' over '+d.win.label.toLowerCase()+'. The least complete feature is '+w.id+' ('+w.miss.toFixed(2)+'% null on average, peak '+w.missPeak.toFixed(2)+'%).';link=w.id;
  }
  return UI.panel({cls:'c4',tone:'peach',title,sub:'Finding · '+d.win.label,body:'<p style="font-size:14px;line-height:1.5;margin:0">'+U.esc(text)+'</p><div class="row wrap gap8 mt12">'+(link?'<button class="btn sm" data-pick="'+U.esc(link)+'">'+I('quality',13)+'Inspect '+U.esc(link)+'</button>':'')+'<a class="btn sm" href="#model-performance--'+d.model.id+'">'+I('performance',13)+'Model performance</a></div>'});
}
function incidentList(d,S){
  const list=d.incidents.slice(0,6);
  if(!list.length)return UI.empty({icon:'checkCircle',title:'No incidents detected',text:'No feature had a missing or out-of-range spike, and data stayed inside its freshness SLA, in the last '+d.N+' days.'});
  return '<div class="hlist">'+list.map(i=>{
    const title=i.kind==='freshness'?'Data later than the SLA':i.feature+(i.kind==='missing'?' null spike':' out-of-range spike');
    const peak=i.kind==='freshness'?mins(i.peak)+' lag against a '+mins(i.base)+' SLA':i.peak.toFixed(1)+'% against a '+i.base.toFixed(1)+'% typical level';
    const im=i.impact?(Math.abs(i.impact.pct)<1.5?'No measurable effect on live '+i.impact.label+' ('+(i.impact.pct>0?'+':'')+i.impact.pct.toFixed(1)+'% at worst, within noise).':'Live '+i.impact.label+' fell '+Math.abs(i.impact.pct).toFixed(1)+'% on '+d.x[i.impact.day-d.jBase]+'.'):'';
    return '<div class="hrow" style="cursor:default;align-items:flex-start"><span style="margin-top:2px;color:var(--'+(i.kind==='freshness'?'slate':'terra')+')">'+I(i.kind==='freshness'?'clock':'warn',16)+'</span><div class="grow"><div class="nm">'+U.esc(title)+' · '+U.esc(dateRange(d,i.k0,i.k1))+'</div><div class="why">'+U.esc(peak)+'</div>'+
      i.schema.map(s=>'<div class="why"><b>Schema:</b> '+U.esc(s.text)+'</div>').join('')+(im?'<div class="why">'+U.esc(im)+'</div>':'')+
      (i.alerts.length?'<div class="why">'+i.alerts.slice(0,2).map(a=>'<a class="link" href="#alerts-incidents--'+M.param(a.id)+'">'+U.esc(a.id)+'</a> '+U.esc(a.title.length>56?a.title.slice(0,54)+'…':a.title)).join(' · ')+'</div>':'')+'</div></div>'}).join('')+'</div>';
}
function schemaList(d,S){
  if(!d.schema.length)return UI.empty({icon:'checkCircle',title:'No schema changes',text:'This model’s inputs have not changed shape in the last 180 days.'});
  return '<div class="timeline">'+d.schema.slice().sort((a,b)=>b.ts-a.ts).map(s=>{
    const inc=d.incidents.find(i=>i.k0-2<=s.k&&i.k1+2>=s.k&&i.kind!=='freshness'),inRange=s.k>=S.k0;
    return '<div class="tl-item '+(s.kind==='breaking'?'crit':'ok')+'"><div class="t">'+U.dt(s.ts)+' · '+(s.kind==='breaking'?'Breaking':'Additive')+(inRange?' · in view':'')+'</div><div style="font-size:13px">'+U.esc(s.text)+'</div>'+
      (inc?'<div class="why muted" style="font-size:12px;margin-top:2px">Affected days: <b>'+U.esc(dateRange(d,inc.k0,inc.k1))+'</b> · '+U.esc(inc.feature||'freshness')+' peaked at '+(inc.kind==='freshness'?mins(inc.peak):inc.peak.toFixed(1)+'%')+'</div>':'<div class="muted" style="font-size:12px;margin-top:2px">No quality impact detected in the series.</div>')+'</div>'}).join('')+'</div>';
}
function kpis(d,S){
  const c=d.cur,p=d.prev,score=c.score,st=score>=SCORE_WARN?['ok','On target']:score>=SCORE_CRIT?['warn','Watch']:['crit','Degraded'];
  const hero=UI.kpi({cls:'c4',label:'Data quality score',tip:'100 minus penalties for missing values, out-of-range values, duplicates, late data and breaking schema changes. Target '+SCORE_WARN+', critical '+SCORE_CRIT+' (illustrative). Average over the selected range.',
    value:'<div class="row gap12" style="align-items:center">'+UI.ring({value:score,max:100,size:96,stroke:10,color:score>=SCORE_WARN?C.olive:score>=SCORE_CRIT?C.peachDeep:C.terra,label:score.toFixed(1),sub:'of 100'})+'<div style="font-size:13px;font-weight:500;letter-spacing:0">'+UI.badge(st[0],st[1])+'<div class="mt8">'+(p.score!=null?UI.delta({cur:score,prev:p.score,mode:'abs',dp:1,suffix:' pts',good:'up',prevText:p.score.toFixed(1)}):'')+'</div><div class="muted mt4" style="font-size:12px">'+(d.cur.breaking?d.cur.breaking+' breaking change'+(d.cur.breaking>1?'s':'')+' in range':'No breaking changes')+'</div></div></div>',
    extra:'<div class="spark" style="margin-top:6px">'+UI.spark(d.score.slice(-30).map(z=>z==null?NaN:z),{color:C.olive,w:260,h:30})+'</div>'});
  const k=(label,tip,val,unit,cur,prev,meta,good)=>UI.kpi({cls:'c2 half',label,tip,value:val,unit,delta:prev!=null&&cur!=null?UI.delta({cur,prev,mode:good==='pct'?'pct':'abs',dp:good==='pct'?1:2,suffix:good==='pct'?'':' pp',good:'down',prevText:good==='pct'?mins(prev):prev.toFixed(2)+'%'}):'',meta});
  return hero+k('Missing values','Share of feature values that are null, averaged over features and days in range.',c.missing==null?'—':c.missing.toFixed(2),'%',c.missing,p.missing,'avg per feature')+
    k('Out of range','Share of numeric values outside the range seen in training (physical or business limits).',c.oor==null?'—':c.oor.toFixed(2),'%',c.oor,p.oor,'numeric features')+
    k('Duplicate records','Share of rows that repeat an earlier request id in the same window.',c.dup==null?'—':c.dup.toFixed(2),'%',c.dup,p.dup,'penalty above '+DUP_PENALTY.toFixed(2)+'%')+
    k('Data freshness','Average lag between an event and its features being available to the model.',c.fresh==null?'—':mins(c.fresh).replace(' min','<small>min</small>').replace(' h','<small>h</small>'),'',c.fresh,p.fresh,(c.freshOk==null?'':Math.round(c.freshOk*100)+'% of days within the '+mins(d.sla)+' SLA'),'pct');
}

M.page('data-quality',{
  paramLabel:p=>(DB.model(p)||{name:p}).name,
  async load(ctx){
    const d=await M.Api.qualityOverview(ctx.f,ctx.param);
    if(M.hint&&M.hint.feature){if(d.features.some(f=>f.id===M.hint.feature))ctx.state.feature=M.hint.feature;M.hint={}}
    return d;
  },
  view(d,ctx){
    const head=UI.pageHeader({eyebrow:'Analytics',title:'Data quality',desc:d.model.name+' · '+DB.ENV_NAMES[d.env]+'. Completeness, validity, uniqueness, freshness and schema stability of the features this model is served, with incidents linked to what they did to the model.',
      actions:d.hasData?'<button class="btn" data-export>'+I('download',14)+'Export feature table</button>':''});
    if(d.offlineOnly)return head+UI.filterBar(ML.modelSelect(d))+'<div class="grid">'+UI.panel({cls:'c12',body:UI.empty({icon:'lock',title:'No serving data to validate',text:d.model.name+' has never served traffic, so there are no live feature values to check for nulls, ranges, duplicates or freshness. Its training data is validated by the pipeline that builds the dataset.'})})+'</div>';
    if(!d.hasData)return head+UI.filterBar(ML.modelSelect(d))+'<div class="grid">'+ML.noData(d,'data-quality')+'</div>';
    const S=derive(d,ctx.state),f=S.feat;
    const bar=UI.filterBar(ML.modelSelect(d)+UI.select({id:'dq-feature',label:'Feature',attr:'qfeature',value:S.fid,options:S.rows.map(r=>({v:r.id,label:r.id}))})+'<div class="field"><label>Day inspected</label><div class="row gap8"><b style="height:30px;display:inline-flex;align-items:center">'+U.esc(d.x[S.day])+'</b><button class="btn sm" data-today'+(S.day===d.N-1?' disabled':'')+'>Latest</button></div></div><div class="sp"></div><div class="muted" style="font-size:12px;max-width:320px">Click a day on the score trend or the heatmap to inspect it. Range follows the global selector ('+U.esc(d.win.label.toLowerCase())+').</div>');
    const nd=d.nulls[S.day],complete=nd?nd[0]:null;
    const rm=rankOption(S.rows,'miss','missPeak',MISS_WARN,MISS_CRIT),ro=rankOption(S.rows.filter(r=>r.type==='num'),'oor','oorPeak',OOR_WARN,OOR_CRIT);
    const hCount=Math.max(d.features.length,6);
    return head+bar+'<div class="grid">'+kpis(d,S)+
      UI.chartPanel({cls:'c8',id:'ch-score',h:290,title:'Data quality score',sub:'Daily · shaded = breaking schema change (terracotta), detected incident (peach)',tip:'The score is 100 minus the penalties shown further down. Click a day to inspect it everywhere on the page.',aria:'Line chart of the data quality score'})+
      UI.panel({cls:'c4',title:'Schema changes',sub:'Recorded changes to this model’s inputs',body:schemaList(d,S)})+
      UI.panel({cls:'c8',tone:'ink',bodyCls:'fill',title:'Missing-value heatmap',sub:(S.hm==='missing'?'Null share':'Out-of-range share')+' per feature per day · features ranked by worst day',tip:'Brighter cells are worse; the scale tops out at 4%. Click a cell to inspect that feature and day.',actions:UI.seg([{v:'missing',label:'Missing'},{v:'oor',label:'Out of range'}],S.hm,'hm'),
        body:'<div id="ch-heat" class="chart fill" style="min-height:'+Math.max(250,hCount*26+46)+'px" role="img" aria-label="Heatmap of missing values by feature and day"></div>'})+
      UI.chartPanel({cls:'c4',id:'ch-nulls',h:250,title:'Nulls per row',sub:(complete==null?'':U.pct(complete,1)+' of rows are complete on ')+d.x[S.day]+' · rows with at least one null',tip:'How many fields are null in the same row. A model degrades faster when nulls cluster in one row than when they spread out.',aria:'Bar chart of the number of null fields per row'})+
      UI.panel({cls:'c4',title:'Missing values by feature',sub:'Average over range · colour by peak: olive, peach above '+MISS_WARN+'%, terracotta above '+MISS_CRIT+'%',body:'<div id="ch-rank-miss" class="chart" style="height:'+Math.max(180,rm.items.length*28+16)+'px" role="img" aria-label="Ranking of features by missing share"></div>'})+
      UI.panel({cls:'c4',title:'Out-of-range values by feature',sub:'Numeric features · peach above '+OOR_WARN+'%, terracotta above '+OOR_CRIT+'%',body:ro.items.length?'<div id="ch-rank-oor" class="chart" style="height:'+Math.max(180,ro.items.length*28+16)+'px" role="img" aria-label="Ranking of numeric features by out-of-range share"></div>':UI.empty({title:'No numeric features',text:'Categorical features have no range check.'})})+
      UI.panel({cls:'c4',title:S.fid+' over time',sub:(f.type==='num'?'Missing and out-of-range':'Missing')+' share · '+d.win.label.toLowerCase(),body:'<div id="ch-feat" class="chart" style="height:'+Math.max(180,rm.items.length*28+16)+'px" role="img" aria-label="Trend of the selected feature"></div>'})+
      UI.chartPanel({cls:'c4',id:'ch-fresh',h:230,title:'Data freshness against SLA',sub:'Lag between event and feature availability · SLA '+mins(d.sla),tip:'Shaded days breached the SLA. Late features are served stale or imputed.',aria:'Line chart of data lag with the SLA'})+
      UI.chartPanel({cls:'c4',id:'ch-dup',h:230,title:'Duplicate records',sub:'Share of rows repeating an earlier request',aria:'Line chart of duplicate share'})+
      insight(d,S)+
      UI.chartPanel({cls:'c7',id:'ch-pen',h:250,title:'What pulls the score down',sub:'Points lost per day by cause, stacked · 100 minus the stack is the score',tip:'Reconstructed from the stored series with the same weights as the score. “Other” is the remainder.',aria:'Stacked bars of score penalties by cause'})+
      UI.panel({cls:'c5',title:'Detected incidents',sub:'Spikes in the last '+d.N+' days, linked to schema changes, alerts and model impact',body:incidentList(d,S)})+
      UI.panel({cls:'c12',title:'Feature quality',sub:'Statistics over '+d.win.label.toLowerCase()+' · click a row to inspect · status uses peak values',flush:true,body:'<div id="tbl-q"></div>'})+'</div>';
  },
  mount(root,d,ctx){
    ML.bindModel(root,'data-quality');
    if(!d.hasData)return;
    const S=derive(d,ctx.state);
    const t=Ch.mount('#ch-score',scoreOption(d,S));ML.indexClick(t,i=>{const k=S.k0+i;if(d.score[k]!=null)ctx.setState({day:k})});
    const H=heatOption(d,S);Ch.mount('#ch-heat',H.opt,{onClick:p=>{if(p.data){const v=Array.isArray(p.data)?p.data:p.data.value,id=H.rank[v[1]];if(id)ctx.setState({feature:id,day:S.k0+v[0]})}}});
    const no=nullOption(d,S);Ch.mount('#ch-nulls',no,no?{}:{empty:{title:'No data on this day'}});
    const rm=rankOption(S.rows,'miss','missPeak',MISS_WARN,MISS_CRIT),ro=rankOption(S.rows.filter(r=>r.type==='num'),'oor','oorPeak',OOR_WARN,OOR_CRIT);
    Ch.mount('#ch-rank-miss',rm.opt,{onClick:p=>{const i=rm.items[p.dataIndex];if(i)ctx.setState({feature:i.name,day:i.day})}});
    if(ro.items.length)Ch.mount('#ch-rank-oor',ro.opt,{onClick:p=>{const i=ro.items[p.dataIndex];if(i)ctx.setState({feature:i.name,day:i.day})}});
    Ch.mount('#ch-feat',featureTrend(d,S));
    Ch.mount('#ch-fresh',freshOption(d,S));Ch.mount('#ch-dup',dupOption(d,S));Ch.mount('#ch-pen',penaltyOption(d,S));
    const tb=root.querySelector('#tbl-q');
    if(tb)UI.table(tb,{id:'dq-table-'+d.model.id,rowKey:r=>r.id,pageSize:12,search:{placeholder:'Filter features'},exportName:'meridian-quality-'+d.model.id+'-'+d.env,rowClass:r=>r.id===S.fid?'sel':'',initialSort:{key:'missPeak',dir:'desc'},rows:S.rows,onRowClick:r=>ctx.setState({feature:r.id,day:r.missDay}),
      columns:[{key:'id',label:'Feature',render:r=>'<span class="name">'+U.esc(r.id)+'</span><span class="sub">'+(r.type==='num'?'numeric':'categorical')+' · '+(r.complete==null?'—':r.complete.toFixed(1))+'% complete</span>',text:r=>r.id},
        {key:'miss',label:'Missing avg',align:'r',mono:true,render:r=>U.pc(r.miss,2),text:r=>String(r.miss)},{key:'missPeak',label:'Missing peak',align:'r',mono:true,render:r=>U.pc(r.missPeak,2)+'<span class="sub">'+U.esc(d.x[r.missDay])+'</span>',text:r=>String(r.missPeak)},
        {key:'oor',label:'Out-of-range avg',align:'r',mono:true,render:r=>r.oor==null?'<span class="faint">n/a</span>':U.pc(r.oor,2),text:r=>r.oor==null?'':String(r.oor)},{key:'oorPeak',label:'Out-of-range peak',align:'r',mono:true,render:r=>r.oorPeak==null?'<span class="faint">n/a</span>':U.pc(r.oorPeak,2)+'<span class="sub">'+U.esc(d.x[r.oorDay])+'</span>',text:r=>r.oorPeak==null?'':String(r.oorPeak)},
        {key:'importance',label:'Importance',align:'r',mono:true,render:r=>(r.importance*100).toFixed(0)+'%',text:r=>String(r.importance)},
        {key:'status',label:'Status',sort:r=>r.st,render:r=>UI.badge(r.status,SNAME[r.status]),text:r=>r.status}]});
    UI.on(root,'change','[data-qfeature]',(e,t)=>ctx.setState({feature:t.value}));
    UI.on(root,'click','[data-today]',()=>ctx.setState({day:null}));
    UI.on(root,'click','[data-hm]',(e,t)=>ctx.setState({hm:t.dataset.hm}));
    UI.on(root,'click','[data-pick]',(e,t)=>ctx.setState({feature:t.dataset.pick}));
    UI.on(root,'click','[data-export]',()=>UI.exportCsv('meridian-quality-'+d.model.id+'-'+d.env,S.rows,[{label:'Feature',value:r=>r.id},{label:'Type',value:r=>r.type},{label:'Completeness %',value:r=>r.complete},{label:'Missing avg %',value:r=>r.miss},{label:'Missing peak %',value:r=>r.missPeak},{label:'Missing peak day',value:r=>d.x[r.missDay]},{label:'Out-of-range avg %',value:r=>r.oor},{label:'Out-of-range peak %',value:r=>r.oorPeak},{label:'Importance',value:r=>r.importance},{label:'Status',value:r=>r.status}]));
  }
});
})();
