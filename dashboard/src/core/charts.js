/* Meridian: chart layer on Apache ECharts 5 (loaded from cdnjs). Namespace: window.M.Charts
   Usage:   const inst = M.Charts.mount('#chart-id', M.Charts.line({x, series:[...]}), {onClick});
   Builders return a complete ECharts option; pass raw ECharts options to mount() for anything custom (use Charts.base()).
   Colour semantics (see tokens.css): slate = current/primary, terra = drift/error/challenger, olive = quality/healthy/reference,
   mauve = experiments/previous, peach = highlight/selection/warning. Models keep a fixed colour: DB.model(id).color.
   Every builder supports: tooltip, legend toggling, {dark:true} for ink panels, NaN -> gap. */
(function(){
const M=window.M,U=M.U,DB=M.DB,Ch=M.Charts={};
const C=Ch.C={slate:'#2D4354',olive:'#73766A',peach:'#FED7A5',peachDeep:'#E4A95F',terra:'#9E6752',mauve:'#534145',ink:'#20212B',
  slate300:'#7F9AAD',terra300:'#C99480',olive300:'#A3A692',mauve300:'#8A7A7E',grid:'#E9E3D8',axis:'#6C655F',line:'#D5CBBA',surface:'#FDFBF7',cream:'#F6F2EB'};
C.series=[C.slate,C.terra,C.olive,C.mauve,C.peachDeep,C.slate300,C.terra300,C.olive300];
C.ramps={
  slate:['#F4F1EA','#DCE4EA','#A9BCCA','#6B8799','#2D4354'],
  terra:['#F7F0EA','#F0DDD4','#DDB6A5','#C99480','#9E6752','#7C4A38'],
  olive:['#F5F4EF','#E6E7DF','#C9CBB9','#A3A692','#73766A'],
  peach:['#FFF8EE','#FDE3C2','#FED7A5','#E4A95F','#B97A2E'],
  diverge:['#9E6752','#D9B7A8','#F6F2EB','#9DB0BE','#2D4354'],
  ink:['#2A2C38','#3F4A57','#5E7487','#8FA7B8','#FED7A5']
};
const FONT="Geist,Inter,system-ui,sans-serif";
const rgba=(hex,a)=>{const h=hex.replace('#','');const n=parseInt(h.length===3?h.split('').map(c=>c+c).join(''):h,16);return 'rgba('+(n>>16&255)+','+(n>>8&255)+','+(n&255)+','+a+')'};
Ch.rgba=rgba;
const nan=a=>Array.from(a,v=>(v==null||v!==v)?null:v);Ch.nan=nan;
function merge(a,b){if(Array.isArray(b))return b;if(b&&typeof b==='object'){const o=Object.assign({},a&&typeof a==='object'&&!Array.isArray(a)?a:{});Object.keys(b).forEach(k=>{o[k]=merge(o[k],b[k])});return o}return b===undefined?a:b}
Ch.merge=merge;
const reduced=()=>window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const T=dark=>({text:dark?'#EDE6DA':'#20212B',axis:dark?'rgba(237,230,218,.62)':C.axis,grid:dark?'rgba(237,230,218,.10)':C.grid,line:dark?'rgba(237,230,218,.22)':C.line,tipBg:dark?'#14151B':'#20212B',surface:dark?'#20212B':C.surface});

/* default option skeleton (axes, tooltip, legend, grid, fonts) */
Ch.base=function(o){
  o=o||{};const t=T(o.dark);
  return{
    animation:!reduced(),animationDuration:450,animationDurationUpdate:250,
    textStyle:{fontFamily:FONT,fontSize:11.5,color:t.axis},color:o.colors||C.series,
    grid:{left:6,right:14,top:o.legend===false?14:34,bottom:o.zoom?44:6,containLabel:true},
    tooltip:{trigger:o.trigger||'axis',confine:true,backgroundColor:t.tipBg,borderWidth:0,padding:[8,10],textStyle:{color:'#EDE6DA',fontSize:12,fontFamily:FONT},extraCssText:'border-radius:8px;box-shadow:0 10px 28px -8px rgba(0,0,0,.45);',axisPointer:{type:'line',lineStyle:{color:'#8C8794',type:'dashed',width:1},label:{backgroundColor:'#3A3C4B'}}},
    legend:o.legend===false?{show:false}:{type:'scroll',top:0,left:0,icon:'roundRect',itemWidth:10,itemHeight:10,itemGap:14,pageIconSize:10,textStyle:{color:o.dark?'#EDE6DA':C.mauve,fontSize:12,fontFamily:FONT},inactiveColor:o.dark?'#5a5c6b':'#C9C2B6'}
  };
};
const catAxis=(data,o)=>{const t=T(o.dark);return{type:'category',data,boundaryGap:!!o.boundaryGap,axisLine:{lineStyle:{color:t.line}},axisTick:{show:false},axisLabel:{color:t.axis,hideOverlap:true,margin:10,interval:o.xInterval!=null?o.xInterval:'auto',rotate:o.xRotate||0,formatter:o.xFmt},splitLine:{show:false},name:o.xName,nameLocation:'middle',nameGap:o.xRotate?46:28,nameTextStyle:{color:t.axis}}};
const valAxis=(o)=>{const t=T(o.dark);return{type:'value',min:o.yMin,max:o.yMax,scale:!!o.scale,name:o.yName,nameLocation:'end',nameTextStyle:{color:t.axis,align:'left',padding:[0,0,6,-4]},splitNumber:o.splitNumber||4,axisLabel:{color:t.axis,formatter:o.yFmt?(v=>o.yFmt(v)):undefined},axisLine:{show:false},axisTick:{show:false},splitLine:{lineStyle:{color:t.grid}}}};
const zoomOpt=(o)=>o.zoom?[{type:'inside',xAxisIndex:0,filterMode:'none'},{type:'slider',xAxisIndex:0,height:16,bottom:6,borderColor:'transparent',backgroundColor:o.dark?'rgba(255,255,255,.06)':'rgba(32,33,43,.05)',fillerColor:rgba(C.slate,.14),handleSize:12,showDataShadow:false,textStyle:{color:T(o.dark).axis,fontSize:10}}]:[];
const gradient=(c,top=.26)=>({type:'linear',x:0,y:0,x2:0,y2:1,colorStops:[{offset:0,color:rgba(c,top)},{offset:1,color:rgba(c,.02)}]});

/* ---------- mount / lifecycle ---------- */
const live=[];
Ch.mount=function(el,option,opts){
  el=typeof el==='string'?document.querySelector(el):el;if(!el)return null;opts=opts||{};
  if(!window.echarts){el.innerHTML='<div class="empty err" style="height:100%;margin:0"><b>Charts unavailable</b><p>The charting library could not be loaded. Check your connection and reload.</p></div>';return null}
  if(!option&&!opts.empty)opts.empty={title:'Nothing to chart'};
  if(opts.empty){el.innerHTML='<div class="empty" style="height:100%;min-height:'+(el.clientHeight||120)+'px;margin:0"><div class="ico-wrap">'+M.icon('inbox',18)+'</div><b>'+U.esc(opts.empty.title||'No data in this range')+'</b>'+(opts.empty.text?'<p>'+U.esc(opts.empty.text)+'</p>':'')+'</div>';return null}
  const old=echarts.getInstanceByDom(el);if(old)old.dispose();
  const inst=echarts.init(el,null,{renderer:'canvas'});inst.setOption(option,true);
  if(opts.onClick)inst.on('click',opts.onClick);if(opts.on)Object.keys(opts.on).forEach(k=>inst.on(k,opts.on[k]));
  const ro=window.ResizeObserver?new ResizeObserver(()=>{if(!inst.isDisposed())inst.resize()}):null;if(ro)ro.observe(el);
  live.push({inst,ro});return inst;
};
Ch.disposeAll=function(){while(live.length){const l=live.pop();try{if(l.ro)l.ro.disconnect();if(!l.inst.isDisposed())l.inst.dispose()}catch(e){}}};
Ch.resizeAll=()=>live.forEach(l=>{try{l.inst.resize()}catch(e){}});

/* ---------- line / area / stacked area / multi-series ---------- */
Ch.line=function(o){
  const B=Ch.base(o),t=T(o.dark);
  const series=o.series.map((s,i)=>{const col=s.color||C.series[i%C.series.length];
    const ser={name:s.name,type:'line',data:nan(s.data),smooth:s.smooth!=null?s.smooth:!!o.smooth,showSymbol:!!s.symbols,symbolSize:s.symbolSize||6,symbol:'circle',connectNulls:!!o.connectNulls,step:s.step,
      lineStyle:{width:s.width||2,type:s.dashed?'dashed':s.dotted?'dotted':'solid',color:col},itemStyle:{color:col,borderColor:t.surface,borderWidth:1.5},z:s.z||2,
      emphasis:{focus:o.focus||'none',lineStyle:{width:(s.width||2)+.5}},stack:s.stack||(o.stack?'total':undefined),
      areaStyle:(s.area||o.area)?(o.stack||s.stack?{color:rgba(col,.55)}:{color:gradient(col,s.areaTop||.26)}):undefined};
    if(s.yAxisIndex)ser.yAxisIndex=s.yAxisIndex;
    if(i===0&&(o.markLines||o.markAreas||o.markPoints)){
      if(o.markLines)ser.markLine={silent:true,symbol:'none',animation:false,data:o.markLines.map(m=>({yAxis:m.y,name:m.label,lineStyle:{color:m.color||C.terra,type:m.dash===false?'solid':'dashed',width:1.4},label:{show:!!m.label,formatter:m.label,position:m.pos||'insideEndTop',color:m.textColor||(o.dark?'#EDE6DA':C.mauve),fontSize:11,fontFamily:FONT,backgroundColor:o.dark?'transparent':rgba('#FDFBF7',.85),padding:[1,3]}}))};
      if(o.markAreas)ser.markArea={silent:true,data:o.markAreas.map(m=>[{xAxis:m.x0,name:m.label,itemStyle:{color:rgba(m.color||C.peach,m.alpha||.35)},label:{show:!!m.label,color:o.dark?'#EDE6DA':C.mauve,fontSize:11,position:'insideTop'}},{xAxis:m.x1}])};
      if(o.markPoints)ser.markPoint={symbol:'circle',symbolSize:o.markPoints.size||11,data:o.markPoints.map(m=>({coord:[m.x,m.y],name:m.label,itemStyle:{color:m.color||C.peachDeep,borderColor:t.surface,borderWidth:2},label:{show:false}})),animation:false};
    }
    return ser;
  });
  const tip=o.tooltipFmt?{formatter:o.tooltipFmt}:{valueFormatter:v=>v==null?'—':(o.yFmt?o.yFmt(v):v)};
  return Ch.merge(B,{grid:{bottom:o.zoom?44:6,top:(o.legend===false?14:34)+(o.yName?12:0)},xAxis:catAxis(o.x,o),yAxis:valAxis(o),series,dataZoom:zoomOpt(o),tooltip:tip});
};
Ch.area=o=>Ch.line(Object.assign({area:true},o));
Ch.stackedArea=o=>Ch.line(Object.assign({area:true,stack:true},o));

/* ---------- bars: grouped, stacked, optional horizontal ---------- */
Ch.bar=function(o){
  const B=Ch.base(o),t=T(o.dark),horiz=!!o.horizontal;
  const series=o.series.map((s,i)=>{const col=s.color||C.series[i%C.series.length];return{name:s.name,type:'bar',data:nan(s.data).map((v,k)=>(o.pointColors&&o.pointColors[k]&&!o.series[i+1]&&v!=null)?{value:v,itemStyle:{color:o.pointColors[k]}}:v),stack:s.stack||(o.stack?'total':undefined),
    barMaxWidth:o.barMaxWidth||28,barGap:o.barGap!=null?o.barGap:'12%',itemStyle:{color:col,borderRadius:(o.stack||s.stack)?0:horiz?[0,3,3,0]:[3,3,0,0]},emphasis:{focus:'series'},
    label:s.label?{show:true,position:horiz?'right':'top',color:t.text,fontSize:11,formatter:s.label===true?(p=>o.yFmt?o.yFmt(p.value):p.value):s.label}:undefined,
    markLine:(i===0&&o.markLines)?{silent:true,symbol:'none',animation:false,data:o.markLines.map(m=>({[horiz?'xAxis':'yAxis']:m.y,lineStyle:{color:m.color||C.terra,type:'dashed',width:1.4},label:{show:!!m.label,formatter:m.label,position:'insideEndTop',color:o.dark?'#EDE6DA':C.mauve,fontSize:11}}))}:undefined}});
  const cat=Object.assign(catAxis(o.x,Object.assign({boundaryGap:true},o)),{boundaryGap:true});
  const val=valAxis(o);
  return Ch.merge(B,{grid:{bottom:o.zoom?44:6},xAxis:horiz?val:cat,yAxis:horiz?Object.assign(cat,{inverse:true}):val,series,dataZoom:o.zoom?zoomOpt(o):[],tooltip:{trigger:'axis',axisPointer:{type:'shadow',shadowStyle:{color:'rgba(32,33,43,.05)'}},valueFormatter:v=>v==null?'—':(o.yFmt?o.yFmt(v):v)}});
};
Ch.groupedBar=Ch.bar;
Ch.stackedBar=o=>Ch.bar(Object.assign({stack:true},o));

/* ---------- ranking (horizontal bars, one series, per-item colour) ---------- */
Ch.hbar=function(o){
  const t=T(o.dark),items=o.items,B=Ch.base(Object.assign({legend:false},o));
  return Ch.merge(B,{grid:{left:4,right:o.rightPad||56,top:6,bottom:4,containLabel:true},
    xAxis:{type:'value',max:o.max,min:o.min||0,show:false},
    yAxis:{type:'category',inverse:true,data:items.map(i=>i.name),axisLine:{show:false},axisTick:{show:false},axisLabel:{color:t.text,fontSize:12,width:o.labelWidth||120,overflow:'truncate'}},
    series:[{type:'bar',data:items.map(i=>({value:i.value,itemStyle:{color:i.color||C.slate}})),barWidth:o.barWidth||14,itemStyle:{borderRadius:[0,3,3,0]},showBackground:true,backgroundStyle:{color:o.dark?'rgba(255,255,255,.06)':'rgba(32,33,43,.045)',borderRadius:[0,3,3,0]},
      label:{show:true,position:'right',color:t.text,fontSize:11.5,fontFamily:FONT,formatter:p=>o.valueFmt?o.valueFmt(p.value,items[p.dataIndex]):p.value},emphasis:{focus:'self'}}],
    tooltip:{trigger:'item',formatter:o.tooltipFmt?(p=>o.tooltipFmt(items[p.dataIndex])):(p=>'<b>'+U.esc(items[p.dataIndex].name)+'</b><br>'+(o.valueFmt?o.valueFmt(p.value,items[p.dataIndex]):p.value))}});
};

/* ---------- donut / pie ---------- */
Ch.donut=function(o){
  const B=Ch.base(Object.assign({legend:false},o)),t=T(o.dark),pie=!!o.pie,legendRight=o.legendPos==='right';
  const cx=legendRight?'36%':'50%',items=o.items.filter(i=>i.value>0||o.keepZero);
  const opt={tooltip:{trigger:'item',formatter:p=>'<span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:'+p.color+';margin-right:6px"></span>'+U.esc(p.name)+'<br><b>'+(o.valueFmt?o.valueFmt(p.value):p.value)+'</b> · '+p.percent.toFixed(1)+'%'},
    legend:o.legend===false?{show:false}:{type:'scroll',orient:legendRight?'vertical':'horizontal',[legendRight?'right':'bottom']:legendRight?4:0,top:legendRight?'middle':undefined,left:legendRight?'auto':'center',icon:'roundRect',itemWidth:10,itemHeight:10,itemGap:10,textStyle:{color:o.dark?'#EDE6DA':C.mauve,fontSize:12,fontFamily:FONT},formatter:n=>{const i=items.find(x=>x.name===n);return n+(i&&o.legendValue?'  '+o.legendValue(i):'')}},
    series:[{type:'pie',radius:pie?['0%','72%']:o.radius||['58%','80%'],center:[cx,o.legend===false||legendRight?'50%':'46%'],data:items.map(i=>({name:i.name,value:i.value,itemStyle:{color:i.color,borderColor:t.surface,borderWidth:2}})),label:{show:false},labelLine:{show:false},avoidLabelOverlap:true,emphasis:{scale:true,scaleSize:4}}]};
  if(o.center&&!pie)opt.title={text:o.center.value,subtext:o.center.title,left:cx,top:'middle',textAlign:'center',itemGap:2,textStyle:{color:t.text,fontSize:22,fontWeight:600,fontFamily:FONT},subtextStyle:{color:t.axis,fontSize:12,fontFamily:FONT}};
  const out=Ch.merge(B,opt);
  /* graphic text centering: ECharts anchors by left edge; shift using textAlign + position set */
  return out;
};
Ch.pie=o=>Ch.donut(Object.assign({pie:true},o));

/* ---------- histogram (bars with no gap; optional overlay of 2 series) ---------- */
Ch.histogram=function(o){
  const B=Ch.base(o),t=T(o.dark);
  const series=o.series.map((s,i)=>({name:s.name,type:'bar',data:nan(s.data),barGap:o.overlay?'-100%':'0%',barCategoryGap:'6%',itemStyle:{color:rgba(s.color||C.series[i],o.overlay&&i>0?.55:.85),borderColor:s.color||C.series[i],borderWidth:o.overlay?1:0,borderRadius:[2,2,0,0]},z:i+2,emphasis:{focus:'none'},
    markLine:(i===0&&o.markLines)?{silent:true,symbol:'none',animation:false,data:o.markLines.map(m=>({xAxis:m.x,lineStyle:{color:m.color||C.terra,type:'dashed',width:1.4},label:{show:!!m.label,formatter:m.label,position:'end',color:o.dark?'#EDE6DA':C.mauve,fontSize:11}}))}:undefined}));
  return Ch.merge(B,{grid:{bottom:o.xName?30:6},xAxis:Object.assign(catAxis(o.x,Object.assign({boundaryGap:true},o)),{boundaryGap:true}),yAxis:valAxis(o),series,tooltip:{axisPointer:{type:'shadow',shadowStyle:{color:'rgba(32,33,43,.05)'}},valueFormatter:v=>v==null?'—':(o.yFmt?o.yFmt(v):U.n(v))}});
};

/* ---------- heatmap (generic) and confusion matrix ---------- */
Ch.heatmap=function(o){
  const B=Ch.base(Object.assign({legend:false},o)),t=T(o.dark);
  const min=o.min!=null?o.min:0,max=o.max!=null?o.max:U.max(o.data.map(d=>d[2]));
  return Ch.merge(B,{grid:{left:6,right:o.visualMap===false?8:56,top:o.top!=null?o.top:8,bottom:o.bottom!=null?o.bottom:8,containLabel:true},
    tooltip:{trigger:'item',formatter:o.tipFmt?(p=>o.tipFmt(p.data,p)):(p=>'<b>'+U.esc(o.y[p.data[1]])+'</b> · '+U.esc(o.x[p.data[0]])+'<br>'+(o.fmt?o.fmt(p.data[2]):p.data[2]))},
    xAxis:{type:'category',data:o.x,splitArea:{show:false},axisTick:{show:false},axisLine:{show:false},axisLabel:{color:t.axis,rotate:o.xRotate||0,hideOverlap:true,interval:o.xInterval!=null?o.xInterval:'auto',formatter:o.xFmt},position:o.xTop?'top':'bottom'},
    yAxis:{type:'category',data:o.y,inverse:o.yInverse!==false,axisTick:{show:false},axisLine:{show:false},axisLabel:{color:t.text,width:o.yLabelWidth||110,overflow:'truncate',fontSize:11.5}},
    visualMap:o.visualMap===false?undefined:{min,max,calculable:false,orient:'vertical',right:0,top:'middle',itemHeight:o.vmHeight||110,itemWidth:9,text:[o.fmt?o.fmt(max):max,o.fmt?o.fmt(min):min],textStyle:{color:t.axis,fontSize:10.5},inRange:{color:o.colors||C.ramps.terra},outOfRange:{color:'#EFEAE0'}},
    series:[{type:'heatmap',data:o.data.map(d=>d[2]==null||d[2]!==d[2]?{value:[d[0],d[1],'-'],itemStyle:{color:'#EFEAE0'}}:d),itemStyle:{borderColor:o.dark?'#20212B':C.surface,borderWidth:o.cell!=null?o.cell:1.5,borderRadius:2},label:o.label?{show:true,fontSize:o.labelSize||11,fontFamily:FONT,color:o.labelColor||C.ink,formatter:p=>o.labelFmt?o.labelFmt(p.data[2],p):(o.fmt?o.fmt(p.data[2]):p.data[2])}:{show:false},emphasis:{itemStyle:{borderColor:C.ink,borderWidth:1.5}},progressive:0,animation:false}]});
};
/* confusion matrix: matrix[true][pred]; shows count and row-normalised share */
Ch.confusion=function(o){
  const K=o.labels.length,rows=o.matrix.map(r=>U.sum(r)),data=[];
  o.matrix.forEach((r,i)=>r.forEach((v,j)=>data.push([j,i,rows[i]?v/rows[i]:0,v])));
  const opt=Ch.heatmap({x:o.labels,y:o.labels,data:data.map(d=>[d[0],d[1],d[2]]),min:0,max:1,colors:o.colors||C.ramps.slate,fmt:v=>U.pct(v,1),label:true,labelSize:K>3?10.5:12,visualMap:o.visualMap!==false&&K>3?false:false,xTop:true,yLabelWidth:90,cell:2,top:30,bottom:4,
    labelFmt:(v,p)=>{const d=data[p.dataIndex];return U.compact(d[3],d[3]>=1e4?1:0)+(K<=3?'\n'+(d[2]*100).toFixed(1)+'%':'')},
    tipFmt:(d,p)=>{const x=data[p.dataIndex];return '<b>Actual: '+U.esc(o.labels[x[1]])+'</b><br>Predicted: '+U.esc(o.labels[x[0]])+'<br>'+U.n(x[3])+' rows · '+(x[2]*100).toFixed(1)+'% of actual '+U.esc(o.labels[x[1]])}});
  opt.visualMap=undefined;
  /* white text on dark cells */
  opt.series[0].label.color=undefined;opt.series[0].label.formatter=opt.series[0].label.formatter;
  opt.series[0].label.rich=undefined;
  opt.series[0].data=data.map(d=>({value:[d[0],d[1],d[2]],label:{color:d[2]>.5?'#FFFFFF':C.ink}}));
  opt.visualMap={show:false,min:0,max:1,inRange:{color:o.colors||C.ramps.slate},dimension:2};
  /* axis titles drawn as graphics in reserved margins so they never collide with tick labels */
  opt.grid=Object.assign({},opt.grid,{left:26,top:52,right:8,bottom:4,containLabel:true});
  opt.graphic=[{type:'text',left:'center',top:0,silent:true,style:{text:'Predicted class',fill:C.axis,font:'11.5px '+FONT,textAlign:'center'}},{type:'text',left:2,top:'middle',rotation:Math.PI/2,silent:true,style:{text:'Actual class',fill:C.axis,font:'11.5px '+FONT,textAlign:'center'}}];
  return opt;
};

/* ---------- value-axis curves: ROC, precision-recall, generic x/y ---------- */
Ch.curve=function(o){
  const B=Ch.base(o),t=T(o.dark);
  const series=o.series.map((s,i)=>{const col=s.color||C.series[i%C.series.length];return{name:s.name,type:'line',data:s.points.map(p=>[p[0],p[1]]),showSymbol:false,smooth:false,lineStyle:{width:s.width||2.2,type:s.dashed?'dashed':'solid',color:col},itemStyle:{color:col},areaStyle:s.area?{color:gradient(col,.18)}:undefined,z:s.z||3,emphasis:{focus:'series'}}});
  if(o.diagonal){series.push({name:o.diagonalName||'Chance',type:'line',data:o.diagonal===true?[[0,0],[1,1]]:o.diagonal,showSymbol:false,lineStyle:{width:1.2,type:'dashed',color:C.mauve300},silent:true,z:1,tooltip:{show:false}})}
  (o.marks||[]).forEach(m=>series.push({name:m.name,type:'scatter',data:[[m.x,m.y]],symbolSize:m.size||11,itemStyle:{color:m.color||C.peachDeep,borderColor:t.surface,borderWidth:2},z:6}));
  const ax=(name,min,max,fmt)=>({type:'value',min,max,name,nameLocation:'middle',nameGap:30,nameTextStyle:{color:t.axis},axisLabel:{color:t.axis,formatter:fmt?(v=>fmt(v)):undefined},splitLine:{lineStyle:{color:t.grid}},axisLine:{lineStyle:{color:t.line}},axisTick:{show:false},splitNumber:5});
  return Ch.merge(B,{grid:{left:8,right:16,top:34,bottom:o.xName?30:8,containLabel:true},xAxis:ax(o.xName,o.xMin!=null?o.xMin:0,o.xMax!=null?o.xMax:1,o.xFmt),yAxis:Object.assign(ax(o.yName,o.yMin!=null?o.yMin:0,o.yMax!=null?o.yMax:1,o.yFmt),{nameGap:38,nameRotate:90}),series,
    tooltip:{trigger:'axis',axisPointer:{type:'cross',lineStyle:{color:'#8C8794',type:'dashed'},label:{backgroundColor:'#3A3C4B',formatter:p=>Number(p.value).toFixed(2)}},valueFormatter:v=>v==null?'—':Number(v).toFixed(3)}});
};

/* ---------- scatter / bubble ---------- */
Ch.scatter=function(o){
  const B=Ch.base(o),t=T(o.dark);
  const series=o.series.map((s,i)=>{const col=s.color||C.series[i%C.series.length];return{name:s.name,type:'scatter',data:s.data,symbolSize:s.sizeFn?(v=>s.sizeFn(v)):(s.size||7),itemStyle:{color:rgba(col,s.opacity!=null?s.opacity:.7),borderColor:col,borderWidth:1},emphasis:{focus:'self',itemStyle:{borderWidth:2,borderColor:C.ink}},z:s.z||2,
    markLine:(i===0&&o.lines)?{silent:true,symbol:'none',animation:false,data:o.lines.map(l=>l.diag?[{coord:l.diag[0],lineStyle:{color:C.mauve300,type:'dashed',width:1.2}},{coord:l.diag[1]}]:{[l.x!=null?'xAxis':'yAxis']:l.x!=null?l.x:l.y,lineStyle:{color:l.color||C.terra,type:'dashed',width:1.3},label:{show:!!l.label,formatter:l.label,position:'insideEndTop',color:C.mauve,fontSize:11}})}:undefined}});
  const ax=(name,fmt,min,max)=>({type:'value',name,nameLocation:'middle',nameGap:32,nameTextStyle:{color:t.axis},scale:true,min,max,axisLabel:{color:t.axis,formatter:fmt?(v=>fmt(v)):undefined},splitLine:{lineStyle:{color:t.grid}},axisLine:{lineStyle:{color:t.line}},axisTick:{show:false}});
  return Ch.merge(B,{grid:{left:8,right:18,top:o.legend===false?14:34,bottom:o.xName?30:8,containLabel:true},xAxis:ax(o.xName,o.xFmt,o.xMin,o.xMax),yAxis:Object.assign(ax(o.yName,o.yFmt,o.yMin,o.yMax),{nameGap:44,nameRotate:90}),series,dataZoom:o.zoom?[{type:'inside',xAxisIndex:0,filterMode:'none'},{type:'inside',yAxisIndex:0,filterMode:'none'}]:[],
    tooltip:{trigger:'item',formatter:o.tooltipFmt||(p=>'<b>'+U.esc(p.seriesName)+'</b><br>'+(o.xName||'x')+': '+(o.xFmt?o.xFmt(p.value[0]):p.value[0])+'<br>'+(o.yName||'y')+': '+(o.yFmt?o.yFmt(p.value[1]):p.value[1]))}});
};

/* ---------- box plot ---------- */
Ch.box=function(o){
  const B=Ch.base(Object.assign({legend:false},o)),t=T(o.dark),col=o.color||C.slate;
  const series=[{name:o.name||'Distribution',type:'boxplot',data:o.boxes.map((b,i)=>({value:b,itemStyle:{color:rgba((o.colors&&o.colors[i])||col,.28),borderColor:(o.colors&&o.colors[i])||col,borderWidth:1.6}})),boxWidth:[10,30],emphasis:{itemStyle:{borderWidth:2.4}}}];
  if(o.outliers&&o.outliers.length)series.push({name:'Outliers',type:'scatter',data:o.outliers,symbolSize:6,itemStyle:{color:rgba(C.terra,.8)}});
  const cat=catAxis(o.categories,Object.assign({boundaryGap:true},o)),val=valAxis(o);
  return Ch.merge(B,{grid:{top:14,bottom:o.xRotate?30:6},xAxis:o.horizontal?val:Object.assign(cat,{boundaryGap:true}),yAxis:o.horizontal?Object.assign(cat,{inverse:true,boundaryGap:true}):val,series,
    tooltip:{trigger:'item',formatter:p=>{if(p.seriesType!=='boxplot')return '<b>Outlier</b><br>'+(o.yFmt?o.yFmt(p.value[1]):p.value[1]);const v=p.value.slice(-5),f=o.yFmt||(x=>x);return '<b>'+U.esc(p.name)+'</b><br>max '+f(v[4])+'<br>Q3 '+f(v[3])+'<br>median '+f(v[2])+'<br>Q1 '+f(v[1])+'<br>min '+f(v[0])}}});
};

/* ---------- violin (custom series). densities[i] = [[y, width], ...] sorted by y ---------- */
Ch.violin=function(o){
  const B=Ch.base(Object.assign({legend:false},o)),t=T(o.dark);
  const allY=[].concat(...o.densities.map(d=>d.map(p=>p[0])));
  const series=[{type:'custom',name:o.name||'Density',data:o.categories.map((c,i)=>[i,o.medians?o.medians[i]:0]),renderItem:(params,api)=>{
      const i=params.dataIndex,dens=o.densities[i];if(!dens||!dens.length)return null;const cx=api.coord([i,0])[0],band=api.size([1,0])[0],half=band*.38,mw=Math.max.apply(null,dens.map(d=>d[1]))||1,col=(o.colors&&o.colors[i])||o.color||C.slate;
      const left=[],right=[];dens.forEach(d=>{const y=api.coord([i,d[0]])[1];left.push([cx-d[1]/mw*half,y]);right.unshift([cx+d[1]/mw*half,y])});
      return{type:'polygon',shape:{points:left.concat(right)},style:{fill:rgba(col,.45),stroke:col,lineWidth:1.3},z2:2}},tooltip:{show:false}}];
  if(o.medians)series.push({type:'scatter',name:'Median',data:o.medians.map((m,i)=>[i,m]),symbolSize:8,itemStyle:{color:'#FDFBF7',borderColor:C.ink,borderWidth:1.6},z:5});
  if(o.q)series.push({type:'custom',name:'IQR',data:o.q.map((q,i)=>[i,q[0],q[1]]),renderItem:(p,api)=>{const i=p.dataIndex,x=api.coord([i,0])[0],a=api.coord([i,api.value(1)])[1],b=api.coord([i,api.value(2)])[1];return{type:'line',shape:{x1:x,x2:x,y1:a,y2:b},style:{stroke:C.ink,lineWidth:3,lineCap:'round'}}},z:4,tooltip:{show:false}});
  return Ch.merge(B,{grid:{top:14,bottom:o.xRotate?30:6},xAxis:Object.assign(catAxis(o.categories,Object.assign({boundaryGap:true},o)),{boundaryGap:true}),yAxis:Object.assign(valAxis(Object.assign({scale:true,yMin:o.yMin!=null?o.yMin:Math.min.apply(null,allY),yMax:o.yMax!=null?o.yMax:Math.max.apply(null,allY)},o))),series,
    tooltip:{trigger:'item',formatter:p=>p.seriesName==='Median'?'<b>'+U.esc(o.categories[p.value[0]])+'</b><br>median '+(o.yFmt?o.yFmt(p.value[1]):p.value[1]):''}});
};

/* ---------- funnel ---------- */
Ch.funnel=function(o){
  const B=Ch.base(Object.assign({legend:false},o));
  return Ch.merge(B,{tooltip:{trigger:'item',formatter:p=>'<b>'+U.esc(p.name)+'</b><br>'+(o.valueFmt?o.valueFmt(p.value):U.n(p.value))+(p.dataIndex>0?' · '+(p.value/o.items[0].value*100).toFixed(1)+'% of first stage':'')},
    series:[{type:'funnel',left:'6%',right:'6%',top:6,bottom:6,minSize:'18%',sort:'none',gap:3,label:{show:true,position:'inside',color:'#fff',fontSize:12,fontFamily:FONT,formatter:p=>p.name+'\n'+(o.valueFmt?o.valueFmt(p.value):U.compact(p.value))},itemStyle:{borderWidth:0},data:o.items.map(i=>({name:i.name,value:i.value,itemStyle:{color:i.color}}))}]});
};

/* ---------- gantt / timeline (time x-axis, category rows). bars: [{row, start, end, color, label}] ---------- */
Ch.gantt=function(o){
  const B=Ch.base(Object.assign({legend:false},o)),t=T(o.dark);
  return Ch.merge(B,{grid:{left:6,right:14,top:8,bottom:o.zoom?44:26,containLabel:true},
    xAxis:{type:'time',min:o.min,max:o.max,axisLabel:{color:t.axis,hideOverlap:true,formatter:o.xFmt||(v=>U.dt(v))},splitLine:{lineStyle:{color:t.grid}},axisLine:{lineStyle:{color:t.line}},axisTick:{show:false}},
    yAxis:{type:'category',data:o.rows,inverse:true,axisLine:{show:false},axisTick:{show:false},axisLabel:{color:t.text,fontSize:12,width:o.labelWidth||130,overflow:'truncate'},splitLine:{show:true,lineStyle:{color:t.grid}}},
    dataZoom:zoomOpt(o),
    tooltip:{trigger:'item',formatter:p=>o.tipFmt?o.tipFmt(o.bars[p.dataIndex]):'<b>'+U.esc(o.rows[p.value[0]])+'</b><br>'+U.dt(p.value[1])+' → '+U.dt(p.value[2])},
    series:[{type:'custom',data:o.bars.map(b=>({value:[b.row,b.start,b.end],itemStyle:{color:b.color||C.slate,opacity:b.opacity||.92}})),renderItem:(params,api)=>{const r=api.value(0),s=api.coord([api.value(1),r]),e=api.coord([api.value(2),r]),h=Math.min(18,api.size([0,1])[1]*.58);
      return{type:'rect',shape:{x:s[0],y:s[1]-h/2,width:Math.max(3,e[0]-s[0]),height:h,r:2},style:api.style()}},encode:{x:[1,2],y:0}}]});
};

/* ---------- radar ---------- */
Ch.radar=function(o){
  const B=Ch.base(o),t=T(o.dark);
  return Ch.merge(B,{radar:{indicator:o.indicators,radius:'66%',center:['50%','54%'],splitNumber:4,axisName:{color:t.text,fontSize:11.5},splitLine:{lineStyle:{color:t.grid}},splitArea:{show:false},axisLine:{lineStyle:{color:t.grid}}},
    tooltip:{trigger:'item'},series:[{type:'radar',symbolSize:4,data:o.series.map((s,i)=>({name:s.name,value:s.value,lineStyle:{color:s.color||C.series[i],width:2},itemStyle:{color:s.color||C.series[i]},areaStyle:{color:rgba(s.color||C.series[i],.14)}}))}]});
};

/* ---------- tiny helpers for pages ---------- */
Ch.fmtPct=v=>v==null?'—':(v*100).toFixed(1)+'%';
Ch.latest=a=>{for(let i=a.length-1;i>=0;i--)if(a[i]===a[i]&&a[i]!=null)return a[i];return NaN};
Ch.xLabels=(win)=>win.labels;
})();
