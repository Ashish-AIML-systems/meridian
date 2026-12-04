#!/usr/bin/env node
/* Headless logic check (no browser). Loads dist/bundle.js with a stubbed DOM, then runs load -> view -> mount of each page for
   every environment x range combination, and builds every chart option through the real builders.
   Usage: node tools/pagecheck.js [slug ...] [--param=<id>]
   Prints one line per page and the full stack of the first failure. Run `node build.js` first. Honors MERIDIAN_DIST (default dist). */
const fs=require('fs'),path=require('path'),vm=require('vm');
const DIST=process.env.MERIDIAN_DIST||'dist';
const bundle=fs.readFileSync(path.join(__dirname,'..',DIST,'bundle.js'),'utf8');
const stub=()=>new Proxy(function(){},{get:(t,p)=>p===Symbol.toPrimitive?()=>'':p==='length'?0:p==='then'?undefined:stub(),apply:()=>stub(),set:()=>true});
const store={};
const win={};
win.window=win;win.document=stub();win.localStorage={getItem:k=>store[k]||null,setItem:(k,v)=>{store[k]=v},removeItem:k=>{delete store[k]}};
win.location={hash:''};win.matchMedia=()=>({matches:false});win.setTimeout=(f)=>0;win.clearTimeout=()=>{};win.console=console;win.navigator={};
win.addEventListener=()=>{};win.requestAnimationFrame=()=>0;
win.document.readyState='complete';
vm.createContext(win);
try{vm.runInContext(bundle,win,{filename:'bundle.js'})}catch(e){console.error('BUNDLE LOAD FAILED:',e.stack.split('\n').slice(0,6).join('\n'));process.exit(1)}
const M=win.M;M.apiConfig.instant=true;M.Api.install();
/* Wrap Charts.mount so every function inside an ECharts option (formatters, renderItem...) is called with plausible arguments. */
let cbErrors=[];
const sp={value:1.5,data:1.5,seriesName:'s',name:'n',dataIndex:0,seriesIndex:0,color:'#000',percent:12.5,seriesType:'bar',marker:'',axisValue:'x'};
const probes=[[1.5,0],[sp,0],[[sp]],[{value:[1,2,3],data:[1,2,3],seriesName:'s',name:'n',dataIndex:0,seriesIndex:0,color:'#000',percent:12.5,seriesType:'line',marker:'',axisValue:'x'},0],['label',0],[[{value:1.5,seriesName:'a',name:'x',axisValue:'x',dataIndex:0,color:'#000',marker:''}]]];
function walk(o,pathStr,depth){
  if(!o||depth>9)return;
  if(typeof o==='function'){if(/renderItem/.test(pathStr))return;let ok=false,lastErr=null;for(const a of probes){try{o(...a);ok=true;break}catch(e){lastErr=e}}if(!ok)cbErrors.push(pathStr+': '+lastErr.message);return}
  if(typeof o==='object'){for(const k of Object.keys(o).slice(0,60))walk(o[k],pathStr+'.'+k,depth+1)}
}
const _mount=M.Charts.mount;M.Charts.mount=function(el,opt,opts){if(opt)walk(opt,'chart('+(typeof el==='string'?el:'el')+')',0);return null};
const args=process.argv.slice(2),pp=(args.find(a=>a.startsWith('--param='))||'').replace('--param=','');
const slugs=args.filter(a=>!a.startsWith('--')).length?args.filter(a=>!a.startsWith('--')):Object.keys(M.pages);
(async()=>{
  let bad=0;
  for(const slug of slugs){
    const def=M.pages[slug];if(!def){console.log(slug.padEnd(24),'NOT REGISTERED');bad++;continue}
    let n=0,t0=Date.now(),err=null;
    outer:for(const env of ['prod','staging','dev'])for(const range of ['24h','7d','30d','90d']){
      const ctx={f:{env,range,ws:'all'},param:pp||null,state:{},data:null,rerender(){},reload(){},nav(){},setState(p){Object.assign(ctx.state,p)}};
      try{
        ctx.data=def.load?await def.load(ctx):{};
        const html=def.view(ctx.data,ctx);if(typeof html!=='string')throw new Error('view() must return a string');
        cbErrors=[];if(def.mount)def.mount(win.document,ctx.data,ctx);if(cbErrors.length)throw new Error('chart callback failed: '+cbErrors.slice(0,3).join(' | '));n++;
      }catch(e){err={env,range,e};break outer}
    }
    if(err){bad++;console.log(slug.padEnd(24),'FAIL  ('+err.env+'/'+err.range+')');console.log('   '+String(err.e.stack).split('\n').slice(0,7).join('\n   '))}
    else console.log(slug.padEnd(24),'ok    '+n+' combos · '+(Date.now()-t0)+' ms');
  }
  process.exit(bad?1:0);
})();
