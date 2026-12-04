const fs=require('fs'),path=require('path');global.window=global;
['core/util.js','data/seed.js','data/seed_ml.js'].forEach(f=>(0,eval)(fs.readFileSync(path.join(__dirname,'..','src',f),'utf8')));
const {DB}=window.M;
['defect-vision','fraud-detector','churn-predictor'].forEach(m=>{const p=DB.predictions(m,'prod'),low=p.filter(x=>x.confidence<.58).length;const h=DB.confHist(m,'prod',DB.DAYS-7,DB.DAYS-1);const lowH=h?h.bins.slice(0,Math.round((.58-h.min)/(h.max-h.min)*20)).reduce((a,b)=>a+b,0)/h.n:null;console.log(m,'sampled low-confidence share',(low/p.length*100).toFixed(1)+'%','| histogram',lowH==null?'n/a':(lowH*100).toFixed(1)+'%')});
