/* Meridian: utilities. Namespace: window.M.U
   CONVENTIONS used across the whole app:
   - Rates that are reported as percentages (error rate, missing %, CPU %) are numbers 0..100.
   - ML quality metrics (accuracy, precision, recall, f1, auc, r2 ...) are fractions 0..1.
   - All timestamps are epoch milliseconds, displayed in UTC. */
(function(){
const M=window.M=window.M||{};
const U=M.U={};
const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DOW=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];

U.NOW=Date.UTC(2026,11,4,12,0,0);   // fixed "now" for the demo dataset
U.H=3600e3; U.D=864e5;

U.esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
U.clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
U.lerp=(a,b,t)=>a+(b-a)*t;
U.smooth=t=>{t=U.clamp(t,0,1);return t*t*(3-2*t)};
U.sum=a=>{let s=0;for(let i=0;i<a.length;i++){const v=a[i];if(v===v&&v!=null)s+=v}return s};
U.mean=a=>{let s=0,n=0;for(let i=0;i<a.length;i++){const v=a[i];if(v===v&&v!=null){s+=v;n++}}return n?s/n:NaN};
U.std=a=>{const m=U.mean(a);let s=0,n=0;for(let i=0;i<a.length;i++){const v=a[i];if(v===v&&v!=null){s+=(v-m)*(v-m);n++}}return n>1?Math.sqrt(s/(n-1)):0};
U.max=a=>{let m=-Infinity;for(let i=0;i<a.length;i++){const v=a[i];if(v===v&&v!=null&&v>m)m=v}return m===-Infinity?NaN:m};
U.min=a=>{let m=Infinity;for(let i=0;i<a.length;i++){const v=a[i];if(v===v&&v!=null&&v<m)m=v}return m===Infinity?NaN:m};
U.quantile=(sorted,q)=>{if(!sorted.length)return NaN;const p=(sorted.length-1)*q,i=Math.floor(p),f=p-i;return sorted[i]+(sorted[Math.min(i+1,sorted.length-1)]-sorted[i])*f};
U.sorted=a=>Array.from(a).filter(v=>v===v&&v!=null).sort((x,y)=>x-y);
U.range=(n,f)=>Array.from({length:n},(_,i)=>f?f(i):i);
U.last=a=>a[a.length-1];
U.uniq=a=>Array.from(new Set(a));
U.sortBy=(a,f,dir)=>a.slice().sort((x,y)=>{const A=f(x),B=f(y);return (A<B?-1:A>B?1:0)*(dir==='desc'?-1:1)});
U.groupBy=(a,f)=>a.reduce((m,x)=>{(m[f(x)]=m[f(x)]||[]).push(x);return m},{});
U.slug=s=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
U.debounce=(fn,ms)=>{let t;return(...a)=>{clearTimeout(t);t=setTimeout(()=>fn(...a),ms)}};

/* seeded randomness */
U.hash=str=>{let h=2166136261;for(let i=0;i<str.length;i++){h^=str.charCodeAt(i);h=Math.imul(h,16777619)}return h>>>0};
U.rng=seed=>{let a=(typeof seed==='string'?U.hash(seed):seed)>>>0;return function(){a=(a+0x6D2B79F5)|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}};
U.gauss=r=>{let u=0,v=0;while(u===0)u=r();v=r();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)};

/* normal distribution */
U.erf=x=>{const s=x<0?-1:1;x=Math.abs(x);const t=1/(1+0.3275911*x);const y=1-(((((1.061405429*t-1.453152027)*t)+1.421413741)*t-0.284496736)*t+0.254829592)*t*Math.exp(-x*x);return s*y};
U.phi=x=>0.5*(1+U.erf(x/Math.SQRT2));
U.pdf=(x,m=0,s=1)=>Math.exp(-0.5*((x-m)/s)**2)/(s*Math.sqrt(2*Math.PI));
U.phiInv=p=>{ // Acklam
  if(p<=0)return -Infinity;if(p>=1)return Infinity;
  const a=[-3.969683028665376e+01,2.209460984245205e+02,-2.759285104469687e+02,1.383577518672690e+02,-3.066479806614716e+01,2.506628277459239e+00];
  const b=[-5.447609879822406e+01,1.615858368580409e+02,-1.556989798598866e+02,6.680131188771972e+01,-1.328068155288572e+01];
  const c=[-7.784894002430293e-03,-3.223964580411365e-01,-2.400758277161838e+00,-2.549732539343734e+00,4.374664141464968e+00,2.938163982698783e+00];
  const d=[7.784695709041462e-03,3.224671290700398e-01,2.445134137142996e+00,3.754408661907416e+00];
  const pl=0.02425,ph=1-pl;let q,r;
  if(p<pl){q=Math.sqrt(-2*Math.log(p));return(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5])/((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1)}
  if(p>ph){q=Math.sqrt(-2*Math.log(1-p));return-(((((c[0]*q+c[1])*q+c[2])*q+c[3])*q+c[4])*q+c[5])/((((d[0]*q+d[1])*q+d[2])*q+d[3])*q+1)}
  q=p-0.5;r=q*q;return(((((a[0]*r+a[1])*r+a[2])*r+a[3])*r+a[4])*r+a[5])*q/(((((b[0]*r+b[1])*r+b[2])*r+b[3])*r+b[4])*r+1);
};

/* number formatting */
U.n=(v,dp=0)=>v==null||v!==v?'—':Number(v).toLocaleString('en-US',{minimumFractionDigits:dp,maximumFractionDigits:dp});
U.compact=(v,dp=1)=>{if(v==null||v!==v)return '—';const a=Math.abs(v);if(a>=1e9)return(v/1e9).toFixed(dp)+'B';if(a>=1e6)return(v/1e6).toFixed(dp)+'M';if(a>=1e4)return(v/1e3).toFixed(dp>0?1:0)+'K';if(a>=1e3)return(v/1e3).toFixed(dp)+'K';return a<10&&v%1?v.toFixed(dp):Math.round(v).toString()};
U.pct=(f,dp=1)=>f==null||f!==f?'—':(f*100).toFixed(dp)+'%';          // fraction -> percent text
U.pc=(v,dp=1)=>v==null||v!==v?'—':Number(v).toFixed(dp)+'%';          // percent number -> text
U.f=(v,dp=3)=>v==null||v!==v?'—':Number(v).toFixed(dp);
U.ms=v=>{if(v==null||v!==v)return '—';if(v>=1000)return(v/1000).toFixed(v>=10000?1:2)+' s';return(v>=100?Math.round(v):v>=10?v.toFixed(1):v.toFixed(1))+' ms'};
U.usd=(v,dp)=>{if(v==null||v!==v)return '—';const a=Math.abs(v);if(dp!=null)return '$'+Number(v).toLocaleString('en-US',{minimumFractionDigits:dp,maximumFractionDigits:dp});if(a>=1000)return '$'+Math.round(v).toLocaleString('en-US');if(a>=10)return '$'+v.toFixed(2);if(a>=0.01)return '$'+v.toFixed(3);return '$'+v.toFixed(5)};
U.dur=sec=>{if(sec==null||sec!==sec)return '—';sec=Math.round(sec);if(sec<60)return sec+'s';const m=Math.floor(sec/60);if(m<60)return m+'m '+(sec%60? (sec%60)+'s':'').trim();const h=Math.floor(m/60);if(h<48)return h+'h '+(m%60)+'m';return Math.floor(h/24)+'d '+(h%24)+'h'};
U.bytes=b=>{if(b==null)return '—';const u=['B','KB','MB','GB','TB'];let i=0;while(b>=1024&&i<u.length-1){b/=1024;i++}return b.toFixed(b>=100||i===0?0:1)+' '+u[i]};
U.signed=(v,dp=1)=>v==null||v!==v?'—':(v>0?'+':v<0?'−':'')+Math.abs(v).toFixed(dp);

/* dates (UTC) */
const d2=n=>String(n).padStart(2,'0');
U.date=ts=>{const d=new Date(ts);return d.getUTCDate()+' '+MON[d.getUTCMonth()]};
U.dateY=ts=>{const d=new Date(ts);return d.getUTCDate()+' '+MON[d.getUTCMonth()]+' '+d.getUTCFullYear()};
U.time=ts=>{const d=new Date(ts);return d2(d.getUTCHours())+':'+d2(d.getUTCMinutes())};
U.dt=ts=>U.date(ts)+', '+U.time(ts);
U.dtY=ts=>U.dateY(ts)+', '+U.time(ts)+' UTC';
U.dow=ts=>DOW[new Date(ts).getUTCDay()];
U.iso=ts=>new Date(ts).toISOString();
U.rel=(ts,now)=>{now=now||U.NOW;const s=Math.round((now-ts)/1000);if(s<0)return 'in '+U.dur(-s);if(s<45)return 'just now';if(s<3600)return Math.round(s/60)+'m ago';if(s<86400)return Math.round(s/3600)+'h ago';if(s<86400*45)return Math.round(s/86400)+'d ago';return U.date(ts)};
U.ts=(y,m,d,h=0,mi=0)=>Date.UTC(y,m-1,d,h,mi);
U.parseTs=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2})(?::(\d{2}))?)?/.exec(s);return Date.UTC(+m[1],+m[2]-1,+m[3],+(m[4]||0),+(m[5]||0))};

/* comparison helper: cur vs prev -> {abs, pct, dir:'up'|'down'|'flat'} */
U.delta=(cur,prev)=>{if(cur==null||prev==null||prev===0||cur!==cur||prev!==prev)return{abs:null,pct:null,dir:'flat'};const abs=cur-prev,pct=abs/Math.abs(prev)*100;return{abs,pct,dir:Math.abs(pct)<0.05?'flat':abs>0?'up':'down'}};

U.initials=n=>String(n).split(/[\s.\-_]+/).filter(Boolean).slice(0,2).map(s=>s[0].toUpperCase()).join('');

/* CSV */
U.csv=(rows,cols)=>{const q=v=>{const s=v==null?'':String(v);return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s};return [cols.map(c=>q(c.label||c.key)).join(',')].concat(rows.map(r=>cols.map(c=>q(typeof c.value==='function'?c.value(r):r[c.key])).join(','))).join('\n')};

/* JSON highlight for ink code panels */
U.json=(o,indent=2)=>{const s=typeof o==='string'?o:JSON.stringify(o,null,indent);return U.esc(s).replace(/(&quot;[^&]*?&quot;)(\s*:)?|\b(true|false|null)\b|(-?\d+\.?\d*(?:e[+-]?\d+)?)/gi,(m,str,colon,bool,num)=>{if(str)return colon?'<span class="k">'+str+'</span>'+colon:'<span class="s">'+str+'</span>';if(bool)return '<span class="n">'+bool+'</span>';return '<span class="n">'+num+'</span>'})};
})();
