const avg=a=>a.reduce((x,y)=>x+y,0)/a.length,ok=Number.isFinite;
function ema(a,n){if(a.length<n)return null;let v=avg(a.slice(0,n)),k=2/(n+1);for(let i=n;i<a.length;i++)v=a[i]*k+v*(1-k);return v}
function rsi(a,n=14){if(a.length<=n)return null;let g=0,l=0;for(let i=a.length-n;i<a.length;i++){let d=a[i]-a[i-1];if(d>0)g+=d;else l-=d}return l===0?100:100-100/(1+(g/n)/(l/n))}
function atr(a,n=14){if(a.length<=n)return null;return avg(a.slice(-n).map((c,j)=>{let p=a[a.length-n+j-1];return Math.max(c.high-c.low,Math.abs(c.high-p.close),Math.abs(c.low-p.close))}))}
function pivots(a){let h=[],l=[];for(let i=2;i<a.length-2;i++){let c=a[i],b=a.slice(i-2,i),d=a.slice(i+1,i+3);if(b.every(x=>c.high>x.high)&&d.every(x=>c.high>=x.high))h.push(c.high);if(b.every(x=>c.low<x.low)&&d.every(x=>c.low<=x.low))l.push(c.low)}return{h:h.at(-1),l:l.at(-1)}}
export function analyzeTradingSetup(s){
 const c=s?.candles||[],v=c.map(x=>x.close);if(c.length<60||c.some(x=>![x.open,x.high,x.low,x.close].every(ok)))return{valid:false,grade:"WAIT",score:0,reason:"At least 60 valid candles are required.",timeframe:"15m",diagnostics:[]};
 const z=c.at(-1),p=c.at(-2),e20=ema(v,20),e50=ema(v,50),e200=ema(v,200),mom=rsi(v),vol=atr(c),r=c.slice(-21,-1),hi=Math.max(...r.map(x=>x.high)),lo=Math.min(...r.map(x=>x.low)),pv=pivots(c.slice(-45)),sh=pv.h||hi,sl=pv.l||lo,mid=(hi+lo)/2;
 const bullSweep=z.low<sl&&z.close>sl,bearSweep=z.high>sh&&z.close<sh,bullBos=z.close>sh,bearBos=z.close<sl;
 const bullFvg=z.low>c.at(-3).high,bearFvg=z.high<c.at(-3).low,loc=z.close>mid?"PREMIUM":z.close<mid?"DISCOUNT":"EQUILIBRIUM",span=hi-lo;
 const oteBuy=span>0&&z.close>=lo+span*.62&&z.close<=lo+span*.79,oteSell=span>0&&z.close<=hi-span*.62&&z.close>=hi-span*.79;
 const trend=e20>e50&&e50>e200?"BUY":e20<e50&&e50<e200?"SELL":"MIXED";
 const candidates=["BUY","SELL"].map(side=>{let b=side==="BUY",tests=[
 ["Trend alignment",trend===side,15],["Structure break (BOS)",b?bullBos:bearBos,15],
 ["Liquidity sweep",b?bullSweep:bearSweep,15],["Fair Value Gap",b?bullFvg:bearFvg,10],
 ["OTE pullback",b?oteBuy:oteSell,10],["Order-block context",c.slice(-8,-1).some(x=>b?x.close<x.open:x.close>x.open),5],
 ["Candle confirmation",b?z.close>z.open&&z.close>p.high:z.close<z.open&&z.close<p.low,10],
 ["RSI momentum",b?mom>=45&&mom<=70:mom>=30&&mom<=55,5]];
 return{side,tests,score:tests.reduce((n,x)=>n+(x[1]?x[2]:0),0)}});
 candidates.sort((a,b)=>b.score-a.score);let best=candidates[0],b=best.side==="BUY",checks=best.tests.map(x=>({name:x[0],status:x[1]?"PASS":"WAIT"})),summary=best.tests.filter(x=>x[1]).map(x=>x[0]).join(", "),missing=best.tests.filter(x=>!x[1]).map(x=>x[0]).join(", ");
 const direction=best.side,score=best.score,diagnostics=checks,indicators={ema20:e20,ema50:e50,ema200:e200,rsi:mom,atr:vol,swingHigh:sh,swingLow:sl,location:loc,trend,bullSweep,bearSweep,bullFvg,bearFvg,bullBos,bearBos,oteBuy,oteSell};
 if(score<70||!best.tests[1][1]||!best.tests[6][1]||!vol)return{valid:false,direction,score,grade:score>=55?"WAIT":"REJECT",reason:"15m only. Confirmed: "+(summary||"none")+". Missing: "+(missing||"valid volatility")+".",timeframe:"15m",diagnostics,indicators};
 const entry=z.close,stop=b?Math.min(sl,z.low)-vol*.15:Math.max(sh,z.high)+vol*.15,min=b?entry-vol*1.1:entry+vol*1.1,stopLoss=b?Math.min(stop,min):Math.max(stop,min),risk=Math.abs(entry-stopLoss);
 if(!ok(risk)||risk<=0||risk/entry>.025)return{valid:false,direction,score,grade:"REJECT",reason:"Invalid stop distance or risk exceeds 2.5% of entry.",timeframe:"15m",diagnostics,indicators};
 let t=[1,2,3].map(n=>b?entry+n*risk:entry-n*risk);
 return{valid:true,direction,score,grade:score>=85?"A+":score>=78?"A":"B",entry,sl:stopLoss,tp1:t[0],tp2:t[1],tp3:t[2],riskReward:3,reason:"15m only · "+trend+" · "+loc+" · confirmed: "+summary+".",timeframe:"15m",diagnostics,indicators};
}