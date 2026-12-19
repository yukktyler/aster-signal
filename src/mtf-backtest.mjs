export function trendBias(candles){
 const c=candles||[],v=c.map(x=>x.close);if(c.length<55)return "UNAVAILABLE";
 const calc=(a,n)=>{let k=2/(n+1),x=a.slice(0,n).reduce((s,v)=>s+v,0)/n;for(let i=n;i<a.length;i++)x=a[i]*k+x*(1-k);return x};
 const fast=calc(v,20),slow=calc(v,50);return fast>slow?"BUY":fast<slow?"SELL":"NEUTRAL";
}
export function runHistoricalBacktest(candles,analyze){
 const rows=candles||[],trades=[];let i=210;
 while(i<rows.length-2){
  const setup=analyze({candles:rows.slice(0,i+1)});if(!setup||!setup.valid){i++;continue}
  const entry=Number(setup.entry),stop=Number(setup.sl),risk=Math.abs(entry-stop),buy=setup.direction==="BUY";
  const levels=[1,2,3,4,5].map(n=>Number(setup["tp"+n]));
  const ordered=setup.direction==="BUY"?stop<entry&&entry<levels[0]&&levels.every((x,n)=>n===0||levels[n-1]<x):setup.direction==="SELL"&&stop>entry&&entry>levels[0]&&levels.every((x,n)=>n===0||levels[n-1]>x);
  if(!Number.isFinite(risk)||risk<=0||!Number.isFinite(entry)||!ordered||levels.some(x=>!Number.isFinite(x))){i++;continue}
  let units=1,realized=0,exitIndex=Math.min(rows.length-1,i+24),outcome="TIME_EXIT",targetIndex=0;
  for(let j=i+1;j<=exitIndex&&units>0;j++){
   const c=rows[j],stopped=buy?c.low<=stop:c.high>=stop;
   if(stopped){realized-=units;units=0;outcome="STOP_LOSS";exitIndex=j;break}
   for(let n=targetIndex;n<5;n++){
    const hit=buy?c.high>=levels[n]:c.low<=levels[n];if(!hit)break;
    const portion=n===4?units:Math.min(units,.2);
    realized+=portion*Math.abs(levels[n]-entry)/risk;units-=portion;targetIndex=n+1;
    if(n===4){units=0;outcome="TP5";exitIndex=j;break}
   }
   if(outcome==="TP5")break;
  }
  if(units>0){const close=rows[exitIndex].close;realized+=units*(buy?(close-entry):(entry-close))/risk}
  trades.push({direction:setup.direction,resultR:+realized.toFixed(3),outcome,targetsHit:targetIndex,entryTime:rows[i].time,exitTime:rows[exitIndex].time});
  i=exitIndex+1;
 }
 const wins=trades.filter(t=>t.resultR>0).length,losses=trades.filter(t=>t.resultR<0).length,totalR=trades.reduce((s,t)=>s+t.resultR,0);
 let equity=0,peak=0,drawdown=0;for(const t of trades){equity+=t.resultR;peak=Math.max(peak,equity);drawdown=Math.max(drawdown,peak-equity)}
 return {trades:trades.length,wins,losses,breakeven:trades.length-wins-losses,winRate:trades.length?+(wins/trades.length*100).toFixed(1):0,totalR:+totalR.toFixed(2),averageR:trades.length?+(totalR/trades.length).toFixed(3):0,maxDrawdownR:+drawdown.toFixed(2),assumptions:{lookForwardBars:24,partialExits:"20% each at TP1, TP2, TP3, TP4 and TP5",sameCandleStopTarget:"Stop loss first",feesAndSlippage:"Not included",data:"Cached 15m candles only"},recent:trades.slice(-20)};
}
