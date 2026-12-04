#!/usr/bin/env node
/* Render dist/index.html in headless Edge and save a screenshot; prints console errors.
   Usage: node tools/shot.js <hash> [width=1440] [height=1100] [out] [budgetMs=9000]
   Example: node tools/shot.js model-performance--fraud-detector 1440 1600
   Phone-width render (400px iframe so media queries see a phone viewport):
            node tools/shot.js --phone dashboard 400 2400 */
const cp=require('child_process'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..'),DIST=process.env.MERIDIAN_DIST||'dist';
let a=process.argv.slice(2),phone=false;if(a[0]==='--phone'){phone=true;a=a.slice(1)}
const hash=a[0]||'dashboard',W=+(a[1]||1440),H=+(a[2]||1100),out=path.join(root,a[3]||(DIST+'/shots/'+hash.replace(/[^\w-]/g,'_')+(phone?'-phone':'')+'.png')),budget=a[4]||'9000';
const BS=String.fromCharCode(92);
const slash=p=>p.split(BS).join('/');
const edge=['C:'+BS+'Program Files (x86)'+BS+'Microsoft'+BS+'Edge'+BS+'Application'+BS+'msedge.exe','C:'+BS+'Program Files'+BS+'Microsoft'+BS+'Edge'+BS+'Application'+BS+'msedge.exe'].find(fs.existsSync);
if(!edge){console.error('Edge not found');process.exit(1)}
fs.mkdirSync(path.dirname(out),{recursive:true});
let url='file:///'+slash(path.join(root,DIST,'index.html'))+'#'+hash,win=[W,H];
if(phone){
  const wrap=path.join(root,DIST,'phone.html');
  fs.writeFileSync(wrap,'<!doctype html><html><body style="margin:0;background:#444"><iframe src="index.html#'+hash+'" style="width:400px;height:'+H+'px;border:0;display:block;margin:0 auto"></iframe></body></html>');
  url='file:///'+slash(wrap);win=[520,H];
}
const r=cp.spawnSync(edge,['--headless=new','--disable-gpu','--hide-scrollbars','--window-size='+win.join(','),'--virtual-time-budget='+budget,'--enable-logging=stderr','--v=0','--screenshot='+out,url],{encoding:'utf8',timeout:120000});
const log=(r.stderr||'')+(r.stdout||'');
log.split('\n').filter(l=>/CONSOLE/.test(l)&&!/ProtocolLaunch/.test(l)).slice(0,8).forEach(l=>console.log(l.replace(/^.*CONSOLE[^"]*/,'console: ').slice(0,300)));
console.log(fs.existsSync(out)?'saved '+out:'NO SCREENSHOT');
