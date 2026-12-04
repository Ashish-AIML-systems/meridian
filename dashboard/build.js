#!/usr/bin/env node
/* Meridian build: concatenates src/ into two files.
     dist/index.html     standalone page (open directly in a browser)
     dist/artifact.html  page fragment for the Artifact publisher (it adds the document skeleton)
   Usage: node build.js            (also runs a syntax check on the bundled script)
   Source order matters: core utilities -> data -> adapter -> UI/charts -> app shell (defines M.page) -> pages. Boot is deferred. */
const fs=require('fs'),path=require('path'),cp=require('child_process');
const root=__dirname,src=p=>path.join(root,'src',p),read=p=>fs.readFileSync(src(p),'utf8');
/* Parallel work: MERIDIAN_DIST=dist/a1 builds into its own folder; MERIDIAN_PAGES=slugA,slugB bundles only those pages. */
const DIST=path.join(root,process.env.MERIDIAN_DIST||'dist'),ONLY=(process.env.MERIDIAN_PAGES||'').split(',').filter(Boolean);
const order=['core/util.js','core/icons.js','data/seed.js','data/seed_ml.js','data/queries.js'];
const extra=fs.readdirSync(src('data')).filter(f=>/^q_.*\.js$/.test(f)&&(!ONLY.length||ONLY.some(s=>f==='q_'+s+'.js'))).sort().map(f=>'data/'+f);   // optional per-area query modules
const tail=['adapters/api.js','core/ui.js','core/charts.js'];
const pages=fs.readdirSync(src('pages')).filter(f=>f.endsWith('.js')&&(!ONLY.length||ONLY.indexOf(f.replace(/\.js$/,''))>=0)).sort().map(f=>'pages/'+f);
const files=order.concat(extra,tail,['core/app.js'],pages);
const pageCss=fs.readdirSync(src('styles')).filter(f=>/^p_.*\.css$/.test(f)&&(!ONLY.length||ONLY.some(s=>f==='p_'+s+'.css'))).sort().map(f=>'styles/'+f);   // optional per-page CSS (p_<slug>.css)
const css=['styles/tokens.css','styles/base.css'].concat(pageCss).map(read).join('\n');
const js=files.map(f=>'/* ===== '+f+' ===== */\n'+read(f)).join('\n');
if(js.indexOf('</script')>=0)throw new Error('A source file contains </script');
const FONTS='https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap';
const ECHARTS='https://cdnjs.cloudflare.com/ajax/libs/echarts/5.5.0/echarts.min.js';
const body='<title>Meridian ML Observability</title>\n<link rel="preconnect" href="https://fonts.googleapis.com">\n<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<link rel="stylesheet" href="'+FONTS+'">\n<style>\n'+css+'\n</style>\n<div id="app"></div>\n<script src="'+ECHARTS+'"></script>\n<script>\n'+js+'\n</script>\n';
fs.mkdirSync(DIST,{recursive:true});
fs.writeFileSync(path.join(DIST,'artifact.html'),body);
fs.writeFileSync(path.join(DIST,'index.html'),'<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>[hidden]{display:none!important}body{margin:0}</style></head><body>\n'+body+'</body></html>\n');
fs.writeFileSync(path.join(DIST,'bundle.js'),js);
try{cp.execFileSync(process.execPath,['--check',path.join(DIST,'bundle.js')],{stdio:'pipe'})}catch(e){console.error('SYNTAX ERROR in bundle:\n'+String(e.stderr||e.message).split('\n').slice(0,8).join('\n'));process.exit(1)}
console.log('built into',path.relative(root,DIST),'·',files.length,'js files ·',(Buffer.byteLength(body)/1024).toFixed(0)+' KB · pages:',pages.map(p=>path.basename(p,'.js')).join(', '));
