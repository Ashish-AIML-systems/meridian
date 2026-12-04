/* Page: Model comparison. Compare 2 to 4 model VERSIONS: offline metrics, live metrics, latency, cost, drift, radar, ROC overlay,
   delta table and rule-based selection insights. URL: #model-comparison--<versionId>--<versionId>[--...] (first = baseline).
   Honours M.hint.versions = [versionId, ...]. Data: q_model-comparison.js. */
(function(){
const M=window.M,U=M.U,DB=M.DB,UI=M.UI,Ch=M.Charts,I=M.icon,C=Ch.C,XK=M.XK,E=U.esc;
const ENV=e=>DB.ENV_NAMES[e]||e,MAXV=4;
const KIND={binary:'Binary classifier',multiclass:'Multiclass',regression:'Regression',llm:'LLM',preference:'Preference model'};
const fv=XK.fmtVal;
const isFrac=fmt=>fmt==='f3'||fmt==='p1'||fmt==='p2';
const TONE={ok:'var(--olive-300)',warn:'var(--peach-deep)',crit:'var(--terra-300)',info:'var(--slate-300)'};

M.page('model-comparison',{
  paramLabel:p=>String(p).split('--').map(id=>{const v=DB.version(id);return v?v.version:id}).join(' vs '),
  async load(ctx){
    const st=ctx.state,f=ctx.f,cat=await M.Api.modelComparisonCatalog(f),valid=new Set(cat.versions.map(v=>v.id));
    let ids;
    if(M.hint&&M.hint.versions){ids=M.hint.versions.slice();M.hint=null;st.cleared=false}
    else if(ctx.param){ids=ctx.param.split('--').filter(Boolean);st.cleared=false}
    else if(st.cleared)ids=[];
    else{const pr=cat.presets.find(p=>p.model==='churn-predictor')||cat.presets[0];ids=pr?[pr.baseline,pr.candidate]:[]}
    ids=U.uniq(ids.filter(id=>valid.has(id))).slice(0,MAXV);
    const cmp=await M.Api.modelComparisonCompare(f,ids);
    return{cat,ids,cmp};
  },
  view(d,ctx){return '<div class="mc-page">'+pageView(d,ctx)+'</div>'},
  mount(root,d,ctx){const R=root.querySelector('.mc-page')||root;pageMount(R,d,ctx)}
});

const go=ids=>{ids.length?M.nav('model-comparison',ids.join('--')):M.nav('model-comparison')};

/* ================================================================ view */
function slotHtml(d,i){
  const id=d.ids[i],v=id&&d.cat.versions.find(x=>x.id===id);
  if(!v)return '<button class="mc-slot empty" data-focus aria-label="Add a version to compare"><span style="font-size:20px;line-height:1">+</span><span>Add version '+(i+1)+'</span></button>';
  const col=['#2D4354','#9E6752','#73766A','#534145'][i];
  return '<div class="mc-slot" style="--c:'+col+'"><div class="t"><b>'+E(v.modelName)+'</b><button class="mc-x" data-rm="'+v.id+'" aria-label="Remove '+E(v.modelName+' '+v.version)+'">'+I('x',13)+'</button></div><div class="v"><span class="mono" style="font-size:12px">'+E(v.version)+'</span>'+UI.stage(v.stage)+(v.measured?UI.badge('ink','Measured'):'')+'</div><div class="a">'+(i===0?'<span class="mc-base">Baseline</span>':'<button class="btn sm ghost" data-base="'+v.id+'" data-tip="Move to the first position: all deltas are measured against it">Make baseline</button>')+'</div></div>';
}
function listHtml(d){
  const groups={};d.cat.versions.forEach(v=>{(groups[v.model]=groups[v.model]||{name:v.modelName,color:v.modelColor,kind:v.kind,items:[]}).items.push(v)});
  const full=d.ids.length>=MAXV;
  return Object.keys(groups).map(k=>{const g=groups[k];return '<div class="mc-g" data-g><div class="mc-grp"><i style="width:8px;height:8px;border-radius:2px;background:'+g.color+';display:inline-block"></i>'+E(g.name)+'<span style="font-weight:500;text-transform:none;letter-spacing:0">'+E(KIND[g.kind])+'</span></div>'+
    g.items.map(v=>{const sel=d.ids.indexOf(v.id)>=0;return '<button class="mc-item" data-add="'+v.id+'" data-hay="'+E((v.modelName+' '+v.version+' '+v.stage+' '+v.kind+' '+v.servingEnvs.join(' ')).toLowerCase())+'" '+(sel||full?'disabled':'')+'><span class="mono" style="font-size:12px;min-width:74px">'+E(v.version)+'</span>'+UI.stage(v.stage)+(v.servingEnvs.length?'<span class="muted" style="font-size:11.5px">serving '+v.servingEnvs.map(e=>({prod:'prod',staging:'staging',dev:'dev'})[e]).join(', ')+'</span>':'')+'<span class="sc">'+(v.primary!=null?E(XK.metricLabel(v.primaryKey))+' '+(v.primaryKey==='pairAcc'?U.pct(v.primary,1):v.primary.toFixed(3)):'')+'</span>'+(sel?'<span class="muted">selected</span>':'')+'</button>'}).join('')+'</div>'}).join('');
}
function pickerPanel(d,ctx){
  const ps=d.cat.presets,pm=ctx.state.pm&&ps.some(p=>p.model===ctx.state.pm)?ctx.state.pm:(d.ids.length?(DB.version(d.ids[0])||{}).model:null)||'churn-predictor';
  const pmUsed=ps.some(p=>p.model===pm)?pm:(ps[0]&&ps[0].model);ctx.state.pmUsed=pmUsed;
  const pr=ps.find(p=>p.model===pmUsed);
  const vs=d.cat.versions.filter(v=>v.model===pmUsed).sort((a,b)=>b.createdAt-a.createdAt);
  return UI.panel({cls:'c12',title:'Versions to compare',sub:'Choose two to four versions. The first is the baseline; every delta is measured against it',
    body:'<div class="mc-slots">'+[0,1,2,3].map(i=>slotHtml(d,i)).join('')+'</div>'+
    '<div class="grid mt16" style="gap:16px"><div class="c7"><div class="field"><label for="mc-q">Search versions</label><input class="inp" id="mc-q" type="search" placeholder="Model, version, stage or environment, for example churn, staging, 4.3" autocomplete="off"></div><div class="mc-list mt8" id="mc-list">'+listHtml(d)+'<div class="dt-empty hide" id="mc-none">No version matches.</div></div></div>'+
    '<div class="c5"><div class="field"><span class="lab">Presets</span></div><div class="col" style="gap:10px;margin-top:6px">'+UI.select({id:'mc-pm',label:'Model',options:ps.map(p=>({v:p.model,label:p.modelName})),value:pmUsed,attr:'pm'})+
      '<div class="row gap8 wrap"><button class="btn primary" data-preset="'+(pr&&pr.mode==='production'?pr.baseline+'--'+pr.candidate:'')+'" '+(pr&&pr.mode==='production'?'':'disabled data-tip="This model has no version in production to compare against"')+'>'+I('compare',14)+'Candidate vs production</button><button class="btn" data-preset="'+(vs.length>1?vs[1].id+'--'+vs[0].id:'')+'" '+(vs.length>1?'':'disabled')+'>Latest vs previous</button></div>'+
      (pr?'<div class="muted" style="font-size:12px;line-height:1.5">'+E(pr.label)+'. '+(pr.mode==='production'?'The production version becomes the baseline.':'No version is in production, so the newest two versions are used.')+'</div>':'')+
      '<div class="row gap8"><button class="btn sm ghost" data-clear '+(d.ids.length?'':'disabled')+'>Clear selection</button><button class="btn sm ghost" data-copylink>'+I('link',13)+'Copy link</button></div></div></div></div>'});
}
function pageView(d,ctx){
  const cmp=d.cmp,f=ctx.f;
  let out=UI.pageHeader({eyebrow:'Experimentation',title:'Model comparison',desc:'Offline metrics, live behaviour, latency, cost and drift for two to four model versions in '+ENV(f.env)+' · '+M.RANGES[f.range].label.toLowerCase()+', ending '+U.dtY(DB.NOW)+'. Offline numbers come from each version’s holdout set; live numbers cover only the time that exact version was serving.',actions:cmp.count>=2?'<button class="btn" data-exportcmp>'+I('download',14)+'Export CSV</button>':''});
  out+='<div class="grid">'+pickerPanel(d,ctx);
  if(cmp.count<2){
    out+='<div class="c12">'+UI.empty({icon:'compare',title:cmp.count===1?'Add one more version':'Select at least two versions',text:cmp.count===1?'One version is selected. Add a second to see metrics side by side.':'Pick versions above or start from a preset such as candidate against production. Versions of different models can be compared, but only items they share are shown.',action:'<div class="row gap8 mt8">'+(d.cat.presets.slice(0,3).map(p=>'<button class="btn" data-preset="'+p.baseline+'--'+p.candidate+'"><i class="sw-dot" style="display:inline-block;width:8px;height:8px;border-radius:2px;background:'+p.color+'"></i>'+E(p.modelName)+' '+E((d.cat.versions.find(v=>v.id===p.candidate)||{}).version||'')+'</button>').join(''))+'</div>'})+'</div>';
    return out+'</div>';
  }
  const items=cmp.items,base=items[0],rec=cmp.insights.recommendation;SAME_MODEL=U.uniq(items.map(o=>o.meta.model)).length===1;
  const noteMixed=!cmp.sameKind?'<div class="c12"><div class="callout">'+I('info',15)+'<div><b>Different kinds of model.</b> These versions are '+cmp.kinds.map(k=>KIND[k].toLowerCase()).join(', ')+'. Accuracy-style scores are not comparable across tasks, so only items every version shares are placed side by side.</div></div></div>':'';
  const envNote=(()=>{const envs=U.uniq(items.map(o=>o.evalEnv).filter(Boolean));if(!envs.length)return '';const nonF=items.filter(o=>o.evalEnv&&o.evalEnv!==f.env);
    return nonF.length?'<div class="c12"><div class="callout" style="background:var(--slate-50);border-color:var(--slate-100);color:var(--slate)">'+I('info',15)+'<div>Live, latency, cost and drift figures use '+(cmp.sameEnv?'<b>'+ENV(items[0].evalEnv)+'</b> for every version, because that is the environment they all served in during '+cmp.win.label.toLowerCase()+' (not every version served in '+ENV(f.env)+')':'the environment where each version served (shown in the table)')+'. Volumes in '+ENV('staging')+' and '+ENV('dev')+' are far smaller than in production.</div></div></div>':''})();
  out+=noteMixed+envNote;
  /* recommendation and insights */
  out+=UI.panel({cls:'c4',tone:'peach',title:'Recommendation',sub:'Rule-based, computed from this comparison',
    body:'<div style="font-size:16px;font-weight:620;letter-spacing:-.01em;margin-bottom:8px">'+E(rec.headline)+'</div><p style="font-size:13px;line-height:1.55">'+E(rec.text)+'</p>'+(rec.scores.length?'<div class="mc-rec-list"><div class="muted" style="border:0;padding:0;font-size:11px;text-transform:uppercase;letter-spacing:.07em;font-weight:650"><span>Challenger</span><span>Weighted score vs baseline</span></div>'+rec.scores.map(s=>'<div><span>'+E(s.version)+'</span><b class="num">'+(s.score>0?'+':'')+s.score.toFixed(1)+'</b></div>').join('')+'</div>':''),
    foot:'<div class="row gap8 wrap"><button class="btn sm" disabled data-tip="Promoting a version needs backend integration and the ml-deployer role. Not available in this demo.">'+I('deploy',13)+'Promote</button><span style="font-size:12px">Weighs offline quality, drift, latency and cost. A deployment decision still needs a human review.</span></div>'});
  out+=UI.panel({cls:'c8',tone:'ink',title:'Selection insights',sub:cmp.insights.list.length+' findings, from quality to readiness',bodyCls:'',body:'<div class="mc-insw">'+cmp.insights.list.map(i=>'<div class="mc-ins"><span class="mk" style="background:'+TONE[i.tone]+'"></span><div><b>'+E(i.title)+'</b><p>'+E(i.text)+'</p></div></div>').join('')+'</div>'});
  /* offline table + radar */
  out+=UI.panel({cls:'c7',title:'Offline metrics side by side',sub:(cmp.sameKind?KIND[cmp.kinds[0]]+' evaluation on each version’s holdout set. Best value per row is highlighted':'Only items shared by every version'),flush:true,body:'<div class="tbl-wrap">'+offlineTable(cmp)+'</div>'});
  const dims=cmp.radar.dims;
  const dimList='<div class="col" style="gap:0">'+dims.map(x=>'<div class="list-row" style="align-items:flex-start"><span style="color:var(--olive);margin-top:1px">'+I('checkCircle',15)+'</span><div class="grow"><b style="font-size:13px">'+E(x.label)+'</b><div class="muted" style="font-size:12.5px">'+items.map((o,i)=>E(o.meta.version)+' '+E(x.fmt(x.raw[i]))).join(' · ')+'</div></div></div>').join('')+cmp.radar.omitted.map(o=>'<div class="list-row" style="align-items:flex-start"><span style="color:var(--text-faint);margin-top:1px">'+I('x',15)+'</span><div class="grow"><b style="font-size:13px;color:var(--text-muted)">'+E(o.dim)+'</b><div class="muted" style="font-size:12.5px">Left out: '+E(o.reason)+'.</div></div></div>').join('')+'</div>';
  out+=dims.length>=3?UI.panel({cls:'c5',title:'Profile across dimensions',sub:'Quality, latency, cost, stability and drift, scaled within this selection',bodyCls:'fill',
    body:'<div class="chart fill" id="ch-radar" style="min-height:300px" role="img" aria-label="Radar chart of normalised dimensions"></div>',
    foot:'Relative scores: the worst version on a dimension scores 40, the best 100. Drift is absolute (0 means PSI of '+M.settings.psiCrit.toFixed(2)+' or more).'+(cmp.radar.omitted.length?' Left out: '+cmp.radar.omitted.map(o=>o.dim.toLowerCase()+' ('+o.reason+')').join('; ')+'.':'')})
    :UI.panel({cls:'c5',title:'Comparable dimensions',sub:'A radar needs three shared dimensions; here is what can and cannot be compared',body:dimList});
  /* delta + roc */
  out+=UI.panel({cls:'c7',title:'Delta against '+base.meta.label,sub:'Challenger minus baseline. Olive means better, terracotta worse, using each metric’s direction',flush:true,body:'<div class="tbl-wrap">'+deltaTable(cmp)+'</div>'});
  out+=cmp.roc.length?UI.chartPanel({cls:'c5',id:'ch-roc',h:330,title:'ROC curves',sub:'Binary versions only. Dots mark each version’s operating point on its holdout set',aria:'ROC curve overlay'})
    :UI.panel({cls:'c5',title:'ROC curves',sub:'Binary classifiers only',body:UI.empty({icon:'performance',title:'ROC does not apply',text:'ROC curves describe binary classifiers. None of the selected versions is one'+(cmp.kinds.indexOf('regression')>=0?' (regression models have residuals instead)':cmp.kinds.indexOf('llm')>=0?' (LLM quality is scored by a judge model)':'')+'.'})});
  /* operations */
  out+=UI.panel({cls:'c12',title:'Live behaviour and operations',sub:'Computed only from the hours and days each version was serving',flush:true,body:'<div class="tbl-wrap">'+opsTable(cmp)+'</div>'});
  out+=UI.chartPanel({cls:'c6',id:'ch-trend',h:260,title:'Live quality over time',sub:cmp.trend?cmp.trend.label+' per day, only on days the version was serving':'Not available',aria:'Line chart of live quality per day'});
  out+='<div class="c6 grid" style="gap:16px;grid-template-columns:repeat(2,minmax(0,1fr))">'+UI.chartPanel({cls:'',id:'ch-lat',h:260,title:'Latency',sub:'Request-weighted p50, p95, p99',aria:'Grouped bar chart of latency percentiles'})+UI.chartPanel({cls:'',id:'ch-cost',h:260,title:'Cost per 1K requests',sub:cmp.sameEnv?'Same environment':'Different environments: not comparable',aria:'Bar chart of cost per thousand requests'})+'</div>';
  return out+'</div>';
}
let SAME_MODEL=false;
const vh=(o,i)=>'<th><div class="mc-vh"><i style="background:'+o.meta.color+'"></i><div><b>'+E(SAME_MODEL?o.meta.version:o.meta.modelName)+'</b><span>'+E(SAME_MODEL?o.meta.modelName:o.meta.version)+' · '+E(o.meta.stage)+(i===0?' · baseline':'')+'</span></div></div></th>';
function offlineTable(cmp){
  const it=cmp.items,sec=t=>'<tr class="sec"><td colspan="'+(it.length+1)+'">'+t+'</td></tr>';
  const row=(lab,cells,sub)=>'<tr><td class="k">'+E(lab)+(sub?'<span class="sub">'+E(sub)+'</span>':'')+'</td>'+cells.join('')+'</tr>';
  let t='<table class="mc-tbl"><thead><tr><th></th>'+it.map(vh).join('')+'</tr></thead><tbody>';
  t+=sec('Offline evaluation');
  if(cmp.rows.length)t+=cmp.rows.map(r=>row(r.label,r.vals.map(v=>'<td class="v '+(r.best!=null&&v===r.best?'mc-best':'')+'">'+E(fv(r.fmt,v))+'</td>'),(r.primary?'primary metric · ':'')+(r.higher?'higher is better':'lower is better'))).join('');
  else t+='<tr><td class="k" colspan="'+(it.length+1)+'"><span class="muted">No metric is shared by these task types.</span></td></tr>';
  t+=row('Evaluation set',it.map(o=>'<td class="v">'+U.n(o.meta.evalN)+' '+(o.meta.kind==='preference'?'pairs':'rows')+'</td>'));
  t+=sec('Version');
  t+=row('Stage',it.map(o=>'<td class="v">'+UI.stage(o.meta.stage)+'</td>'));
  t+=row('Deployed now',it.map(o=>'<td class="v">'+(o.deployedNow.length?o.deployedNow.map(e=>UI.envTag(e)).join('<br>'):'<span class="muted">not deployed</span>')+'</td>'));
  t+=row('Created',it.map(o=>'<td class="v">'+U.dateY(o.meta.createdAt)+'</td>'));
  t+=row('Framework',it.map(o=>'<td class="v">'+E(o.meta.framework)+'</td>'));
  t+=row('Artifact size',it.map(o=>'<td class="v">'+U.bytes(o.meta.artifactMB*1048576)+'</td>'));
  return t+'</tbody></table>';
}
function deltaTable(cmp){
  const it=cmp.items;let group='',t='<table class="mc-tbl"><thead><tr><th></th><th><div class="mc-vh"><i style="background:'+it[0].meta.color+'"></i><div><b>'+E(it[0].meta.version)+'</b><span>baseline</span></div></div></th>'+it.slice(1).map(o=>'<th><div class="mc-vh"><i style="background:'+o.meta.color+'"></i><div><b>'+E(o.meta.version)+'</b><span>vs baseline</span></div></div></th>').join('')+'</tr></thead><tbody>';
  cmp.deltaRows.forEach(r=>{
    if(r.group!==group){group=r.group;t+='<tr class="sec"><td colspan="'+(it.length+1)+'">'+E(group)+'</td></tr>'}
    const b=r.vals[0];
    t+='<tr><td class="k">'+E(r.label)+'</td><td class="v">'+E(fv(r.fmt,b))+'</td>'+r.vals.slice(1).map(v=>'<td class="v">'+(v==null||b==null?'<span class="faint">n/a</span>':E(fv(r.fmt,v))+' '+(r.key==='drift'?UI.delta({cur:v,prev:b,mode:'abs',dp:2,good:'down',eps:.005,prevText:fv(r.fmt,b)}):UI.delta({cur:v,prev:b,mode:r.dmode==='pp'?'pp':r.dmode==='abs'?'abs':'pct',good:r.higher?'up':'down',dp:r.dmode==='abs'?3:1,eps:r.dmode==='pp'?.3:r.dmode==='abs'?.0005:2,prevText:fv(r.fmt,b)})))+'</td>').join('')+'</tr>';
  });
  return t+'</tbody></table>';
}
function opsTable(cmp){
  const it=cmp.items,row=(lab,fn,sub)=>'<tr><td class="k">'+E(lab)+(sub?'<span class="sub">'+E(sub)+'</span>':'')+'</td>'+it.map((o,i)=>'<td class="v">'+fn(o,i)+'</td>').join('')+'</tr>';
  const dash='<span class="faint">—</span>',off=o=>o.meta.offlineOnly,
    na=o=>o.meta.offlineOnly?'<span class="muted" data-tip="'+E(o.reason||'')+'">no telemetry</span>':'<span class="muted" data-tip="'+E(o.reason||'Not serving in this range')+'">not serving</span>';
  let t='<table class="mc-tbl"><thead><tr><th></th>'+it.map(vh).join('')+'</tr></thead><tbody>';
  t+=row('Measured in',o=>o.evalEnv?UI.envTag(o.evalEnv)+(cmp.sameEnv?'':'<span class="sub">own environment</span>'):na(o));
  t+=row('Serving time in range',o=>o.ops?XK.dur(o.ops.hours*3600)+'<span class="sub">'+U.compact(o.ops.req)+' requests</span>':na(o));
  const lr=cmp.liveRows.find(r=>r.key===cmp.items[0].meta.primaryKey);
  if(lr)t+=row('Live '+lr.label,(o,i)=>o.live&&o.live.agg?'<b>'+E(fv(lr.fmt,lr.vals[i]))+'</b><span class="sub">'+U.compact(o.live.n)+' labelled rows · '+o.live.days+' day'+(o.live.days===1?'':'s')+'</span>':dash,'live aggregate over serving days');
  t+=row('Error rate',o=>o.ops?o.ops.errRate.toFixed(2)+'%'+'<span class="sub">timeouts '+o.ops.toRate.toFixed(2)+'%</span>':dash);
  t+=row('Latency p50 / p95 / p99',o=>o.ops?U.ms(o.ops.p50)+' / <b>'+U.ms(o.ops.p95)+'</b> / '+U.ms(o.ops.p99)+'<span class="sub">p95 objective '+U.ms(o.ops.slo.p95)+'</span>':dash,'request-weighted');
  t+=row('Cost per 1K requests',o=>o.ops?'<b>'+U.usd(o.ops.costPer1k)+'</b><span class="sub">'+U.usd(o.ops.cost)+' in range</span>':dash,cmp.sameEnv?'':'environments differ: not comparable');
  t+=row('Drift since training',o=>o.drift?UI.badge(o.drift.status==='severe'?'crit':o.drift.status==='moderate'?'warn':'ok',o.drift.status==='severe'?'Severe':o.drift.status==='moderate'?'Moderate':'None')+'<span class="sub">'+(o.drift.status==='none'?'no feature past PSI '+M.settings.psiWarn.toFixed(2):E(o.drift.maxFeature)+' PSI '+o.drift.maxPsi.toFixed(2)+' · '+o.drift.severe+' severe')+'</span>':(off(o)?'<span class="muted">no telemetry</span>':dash),'inputs today vs the version’s creation day');
  t+=row('Monitor PSI',o=>o.drift?'<b class="num">'+o.drift.monitor.maxPsi.toFixed(2)+'</b><span class="sub">'+E(o.drift.monitor.maxFeature||'')+'</span>':dash,'against the shared reference (Data Drift page)');
  t+=row('Daily variation',o=>o.live&&o.live.cv!=null?o.live.cv.toFixed(2)+'%':dash,'spread of the live primary metric across days');
  return t+'</tbody></table>';
}

/* ================================================================ mount */
function pageMount(root,d,ctx){
  const cmp=d.cmp;
  /* events */
  UI.on(root,'click','[data-add]',(e,t)=>{if(t.disabled)return;go(d.ids.concat([t.dataset.add]))});
  UI.on(root,'click','[data-rm]',(e,t)=>{const ids=d.ids.filter(x=>x!==t.dataset.rm);if(!ids.length)ctx.state.cleared=true;go(ids)});
  UI.on(root,'click','[data-base]',(e,t)=>go([t.dataset.base].concat(d.ids.filter(x=>x!==t.dataset.base))));
  UI.on(root,'click','[data-preset]',(e,t)=>{if(t.disabled||!t.dataset.preset)return;go(t.dataset.preset.split('--'))});
  UI.on(root,'click','[data-clear]',()=>{ctx.state.cleared=true;M.nav('model-comparison')});
  UI.on(root,'click','[data-focus]',()=>{const q=root.querySelector('#mc-q');if(q){q.scrollIntoView({block:'center'});q.focus()}});
  UI.on(root,'click','[data-copylink]',()=>UI.copy(location.href,'Link copied'));
  UI.on(root,'change','[data-pm]',(e,t)=>ctx.setState({pm:t.value}));
  const q=root.querySelector('#mc-q');
  if(q)q.addEventListener('input',()=>{const s=q.value.trim().toLowerCase();let any=false;root.querySelectorAll('.mc-item').forEach(b=>{const m=!s||s.split(/\s+/).every(w=>b.dataset.hay.indexOf(w)>=0);b.classList.toggle('hide',!m);if(m)any=true});root.querySelectorAll('[data-g]').forEach(g=>g.classList.toggle('hide',!g.querySelector('.mc-item:not(.hide)')));const n=root.querySelector('#mc-none');if(n)n.classList.toggle('hide',any)});
  if(cmp.count<2)return;
  UI.on(root,'click','[data-exportcmp]',()=>{const it=cmp.items;UI.exportCsv('meridian-model-comparison',cmp.deltaRows,[{label:'Group',value:r=>r.group},{label:'Metric',value:r=>r.label}].concat(it.map((o,i)=>({label:o.meta.label,value:r=>r.vals[i]==null?'':r.vals[i]}))))});
  /* radar */
  const dims=cmp.radar.dims;
  if(dims.length>=3){
    const op=Ch.radar({indicators:dims.map(x=>({name:x.label.replace(/\s*\(.*\)/,''),max:100,min:0})),series:cmp.items.map((o,i)=>({name:o.meta.label,value:dims.map(x=>+x.score[i].toFixed(1)),color:o.meta.color}))});
    op.tooltip.formatter=p=>{const i=Math.max(0,cmp.items.findIndex(o=>o.meta.label===p.name));return '<b>'+E(p.name)+'</b><br>'+dims.map(x=>E(x.label.replace(/\s*\(.*\)/,''))+': '+E(x.fmt(x.raw[i]))+' <span style="opacity:.6">('+Math.round(x.score[i])+')</span>').join('<br>')};
    Ch.mount('#ch-radar',op);
  }
  /* roc */
  if(cmp.roc.length){
    const oneModel=U.uniq(cmp.items.map(o=>o.meta.model)).length===1,names=cmp.roc.map(r=>(oneModel?r.name.split(' ').pop():r.name)+' · AUC '+r.auc.toFixed(3));
    const op=Ch.curve({series:cmp.roc.map((r,i)=>({name:names[i],points:r.points,color:r.color,width:2.2})),diagonal:true,diagonalName:'Chance',xName:'False positive rate',yName:'True positive rate',marks:cmp.roc.filter(r=>r.op).map(r=>({name:r.name+' operating point',x:r.op.x,y:r.op.y,color:r.color,size:10})),xFmt:v=>v.toFixed(1),yFmt:v=>v.toFixed(1)});
    op.legend.data=names.concat(['Chance']);
    Ch.mount('#ch-roc',op);
  }
  /* trend */
  const tr=cmp.trend;
  if(tr&&tr.series.some(s=>s.data.some(v=>v===v))){
    const k=tr.key,fmt=k==='quality'||k==='auc'||k==='r2'||k==='macroF1'?(v=>v.toFixed(3)):(v=>v.toFixed(3));
    Ch.mount('#ch-trend',Ch.line({x:tr.labels,series:tr.series.filter(s=>s.data.some(v=>v===v)).map(s=>({name:s.name,data:s.data,color:s.color,symbols:tr.labels.length<20,symbolSize:6,width:2.4})),yFmt:fmt,scale:true,zoom:tr.labels.length>45,focus:'series'}));
  }else Ch.mount('#ch-trend',null,{empty:{title:'No live data to chart',text:cmp.sameKind?'None of the selected versions served traffic in '+cmp.win.label.toLowerCase()+' with labelled predictions.':'Live quality is only charted for versions of one task type.'}});
  /* latency and cost */
  const withOps=cmp.items.filter(o=>o.ops);
  if(withOps.length){
    Ch.mount('#ch-lat',Ch.bar({x:['p50','p95','p99'],series:withOps.map(o=>({name:o.meta.version,data:[o.ops.p50,o.ops.p95,o.ops.p99],color:o.meta.color})),yFmt:U.ms,barMaxWidth:26}));
    Ch.mount('#ch-cost',Ch.bar({x:withOps.map(o=>o.meta.version),series:[{name:'Cost per 1K requests',data:withOps.map(o=>o.ops.costPer1k)}],pointColors:withOps.map(o=>o.meta.color),yFmt:v=>U.usd(v),barMaxWidth:40,legend:false}));
  }else{
    Ch.mount('#ch-lat',null,{empty:{title:'No serving traffic',text:'None of the selected versions served requests in this range.'}});
    Ch.mount('#ch-cost',null,{empty:{title:'No serving traffic'}});
  }
}
})();
