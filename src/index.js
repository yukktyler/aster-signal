import { trendBias, runHistoricalBacktest } from "./mtf-backtest.mjs";
import { accountChangeBlockReason } from "./security-rules.mjs";
import { sendWebPush } from "./push.mjs";
import { notificationAllowed } from "./notification-rules.mjs";
import { validatePassword, validateUsername, validatePushEndpoint, isSameOriginMutation, securityHeaders } from "./security-guards.mjs";
import { analyzeTradingSetup } from "./trading-engine.mjs";
import { evaluateSignalCandle } from "./signal-tracking.mjs";
import { validateCandles, classifyFreshness } from "./market-quality.mjs";
import { ENABLED_SYMBOLS, PROVIDER_SYMBOLS, publicInstrumentCatalog } from "./instrument-registry.mjs";
const VERSION = "1.2.0";
const SYMBOLS = ENABLED_SYMBOLS;
const MARKET_SYMBOLS = PROVIDER_SYMBOLS;
const json = (data, status=200, headers={}) => new Response(JSON.stringify(data), {status, headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store",...headers}});
const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const digest = async s => hex(await crypto.subtle.digest("SHA-256",enc.encode(s)));
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = s => Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const cookie = (r,n) => (r.headers.get("cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(n+"="))?.slice(n.length+1);
const secureCookie = (v,maxAge) => ({ "set-cookie": `aster_session=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}` });
const clearCookie = {"set-cookie":"aster_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0"};
const body = async r => {
 const length=Number(r.headers.get("content-length")||0);
 if(length>32768)throw Object.assign(new Error("Request body exceeds 32 KB."),{status:413});
 const raw=await r.text();if(raw.length>32768)throw Object.assign(new Error("Request body exceeds 32 KB."),{status:413});
 try{return JSON.parse(raw)}catch{return {}}
};
async function checkRateLimit(env,req,route,limit,windowSeconds){
 const ip=req.headers.get("cf-connecting-ip")||"unknown";
 const secret=env.RATE_LIMIT_SECRET||env.ADMIN_BOOTSTRAP_KEY||env.OWNER_SETUP_SECRET;
 let keyHash;
 if(secret){const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);keyHash=hex(await crypto.subtle.sign("HMAC",key,enc.encode(route+":"+ip)))}
 else keyHash=await digest("aster-rate-limit:"+route+":"+ip);
 const stamp=Math.floor(Date.now()/1000),updated=now();
 await env.DB.prepare("INSERT INTO aster_rate_limits(key_hash,route,window_started_at,attempts,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(key_hash,route) DO UPDATE SET attempts=CASE WHEN window_started_at+?<=? THEN 1 ELSE attempts+1 END,window_started_at=CASE WHEN window_started_at+?<=? THEN ? ELSE window_started_at END,updated_at=excluded.updated_at")
 .bind(keyHash,route,stamp,1,updated,windowSeconds,stamp,windowSeconds,stamp,stamp).run();
 const row=await env.DB.prepare("SELECT attempts FROM aster_rate_limits WHERE key_hash=? AND route=?").bind(keyHash,route).first();
 return Number(row?.attempts||0)<=limit;
}
const withSecurityHeaders=response=>new Response(response.body,{status:response.status,statusText:response.statusText,headers:securityHeaders(response.headers)});
const audit = (env,actor,action,details="") => env.DB.prepare("INSERT INTO aster_audit(id,actor_id,action,details) VALUES(?,?,?,?)").bind(id(),actor,action,String(details).slice(0,1000)).run();
// Cloudflare Workers WebCrypto currently caps PBKDF2 at 100,000 iterations.
const PBKDF2_ITERATIONS = 100000;
async function passwordHash(password){
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
 const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:PBKDF2_ITERATIONS,hash:"SHA-256"},key,256);
 return "pbkdf2$"+PBKDF2_ITERATIONS+"$"+b64(salt)+"$"+b64(bits);
}
async function verifyPassword(password,stored){
 try{
  const [kind,it,salt,hash]=String(stored||"").split("$");
  const iterations=Number(it);
  if(kind!=="pbkdf2"||iterations!==100000||!salt||!hash)return false;
  const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
  const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:unb64(salt),iterations,hash:"SHA-256"},key,256);
  const a=new Uint8Array(bits),b=unb64(hash);
  return a.length===b.length&&a.every((v,i)=>v===b[i]);
 }catch{return false}
}
async function currentUser(req,env){
 const raw=cookie(req,"aster_session");if(!raw)return null;
 const row=await env.DB.prepare("SELECT u.id,u.username,u.role,u.status,u.membership_status,u.membership_expires_at FROM aster_sessions s JOIN aster_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?").bind(await digest(raw),now()).first();
 if(!row||row.status!=="active")return null;
 if(row.membership_expires_at&&row.membership_expires_at<now())row.membership_status="expired";
 return row;
}
const requireDb=env=>{if(!env.DB)throw new Error("Database binding is unavailable");};
const isAdmin=u=>u&&u.role==="admin";
const membershipBlocked=u=>{
 if(!u||isAdmin(u))return false;
 const status=String(u.membership_status||"").toLowerCase();
 if(["suspended","expired"].includes(status))return true;
 if(!["trial","active","lifetime"].includes(status))return true;
 return !!(u.membership_expires_at&&Date.parse(u.membership_expires_at)<=Date.now());
};
async function marketSnapshot(env,symbol,interval="15min",outputsize=240){
 if(!env.MARKET_DATA_API_KEY)throw new Error("Market data provider is not configured");
 const provider=MARKET_SYMBOLS[symbol];if(!provider)throw new Error("Unsupported symbol");
 const url=new URL("https://api.twelvedata.com/time_series");
 url.searchParams.set("symbol",provider);url.searchParams.set("interval",interval);url.searchParams.set("outputsize",String(outputsize));url.searchParams.set("timezone","UTC");url.searchParams.set("apikey",env.MARKET_DATA_API_KEY);
 const res=await fetch(url,{signal:AbortSignal.timeout(12000)});const data=await res.json();
 if(!res.ok||data.status==="error"||!Array.isArray(data.values)||data.values.length<(interval==="15min"?210:55))throw new Error(data.message||"Insufficient market candles");
 const candles=data.values.slice().reverse().map(v=>({time:v.datetime,open:+v.open,high:+v.high,low:+v.low,close:+v.close,volume:+(v.volume||0)}));
 const intervalMs={"15min":15*60*1000,"30min":30*60*1000,"1h":60*60*1000,"4h":4*60*60*1000}[interval]||15*60*1000;
 const maxAgeMs={"15min":50*60*1000,"30min":90*60*1000,"1h":3*60*60*1000,"4h":12*60*60*1000}[interval]||50*60*1000;
 const quality=validateCandles(candles,{intervalMs,maxAgeMs,minCount:interval==="15min"?210:55});
 if(!quality.ok)throw new Error("Market data rejected: "+quality.reason+(quality.index!==undefined?" at candle "+quality.index:""));
 const last=candles.at(-1),prev=candles.at(-2);
 return {symbol,provider,price:last.close,changePct:prev.close?(last.close-prev.close)/prev.close*100:0,candles,source:"Twelve Data",fetchedAt:now(),quality};
}
async function aiReview(env,symbol,analysis){
 const diagnostics=analysis.diagnostics||[];
 const evidence={
  symbol,direction:analysis.direction,score:analysis.score,grade:analysis.grade,
  entry:analysis.entry,stopLoss:analysis.sl,targets:{tp1:analysis.tp1,tp2:analysis.tp2,tp3:analysis.tp3,tp4:analysis.tp4,tp5:analysis.tp5},
  timeframe:analysis.timeframe,multiTimeframe:analysis.multiTimeframe||{},
  indicators:analysis.indicators||{},ictSmc:analysis.ictSmc||null,
  confirmed:diagnostics.filter(x=>x.status==="PASS").map(x=>x.name),
  waiting:diagnostics.filter(x=>x.status!=="PASS").map(x=>x.name)
 };
 const ruleEligible=analysis.valid===true&&Number(analysis.score)>=70;
 if(!env.OPENAI_API_KEY)return {
  approved:ruleEligible,mode:"RULE_BASED",summary:analysis.reason||"No rule-based summary available.",
  trend:Object.entries(analysis.multiTimeframe||{}).map(([k,v])=>k+" "+v).join(" · ")||"Unavailable",confirmed:evidence.confirmed,
  conflicts:evidence.waiting,riskNotes:["AI provider is not configured; this is a deterministic rules-only review.","No broker execution is performed."],
  reason:ruleEligible?"Passed deterministic setup gates.":"Did not pass deterministic setup gates."
 };
 const prompt="Analyze this candidate using ONLY the supplied evidence. Never invent prices, candles, news, order flow, or confirmations. If a field is absent, say unavailable. You are a second opinion, not the signal generator. Do not alter any price levels. Return JSON with: approved (boolean), summary (one concise paragraph), trend (string), structure (string), liquidity (string), momentum (string), conflicts (array of strings), riskNotes (array of strings), reason (string). The server's deterministic validity and score are authoritative; approve only if serverEligible is true and the evidence has no material contradiction. Evidence: "+JSON.stringify({...evidence,serverEligible:ruleEligible});
 const res=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{"authorization":"Bearer "+env.OPENAI_API_KEY,"content-type":"application/json"},body:JSON.stringify({model:env.OPENAI_MODEL||"gpt-4o-mini",temperature:0,response_format:{type:"json_object"},messages:[{role:"system",content:"You are ASTER SIGNAL's evidence-grounded trading analyst. Be conservative, concise, and explicit about uncertainty. Never generate a trade or override deterministic server rules."},{role:"user",content:prompt}]}),signal:AbortSignal.timeout(18000)});
 if(!res.ok)throw new Error("AI review service returned "+res.status);
 const d=await res.json();let parsed;
 try{parsed=JSON.parse(d.choices?.[0]?.message?.content||"{}")}catch{throw new Error("AI review returned invalid JSON")}
 const clean=(value,max=500)=>typeof value==="string"?value.slice(0,max):"Unavailable";
 const list=value=>Array.isArray(value)?value.filter(x=>typeof x==="string").slice(0,6).map(x=>x.slice(0,240)):[];
 return {
  approved:ruleEligible&&parsed.approved===true,mode:"AI_EVIDENCE_REVIEW",
  summary:clean(parsed.summary),trend:clean(parsed.trend),structure:clean(parsed.structure),
  liquidity:clean(parsed.liquidity),momentum:clean(parsed.momentum),
  confirmed:evidence.confirmed,conflicts:list(parsed.conflicts),riskNotes:list(parsed.riskNotes),
  reason:clean(parsed.reason)
 };
}
async function saveSnapshot(env,s){
 await env.DB.prepare("INSERT INTO aster_market_cache(symbol,price,change_pct,source,fetched_at,candles_json) VALUES(?,?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET price=excluded.price,change_pct=excluded.change_pct,source=excluded.source,fetched_at=excluded.fetched_at,candles_json=excluded.candles_json")
 .bind(s.symbol,s.price,s.changePct,s.source,s.fetchedAt,JSON.stringify(s.candles)).run();
}
async function saveFrame(env,snapshot,interval){
 await env.DB.prepare("INSERT INTO aster_market_frames(symbol,interval,candles_json,price,source,fetched_at) VALUES(?,?,?,?,?,?) ON CONFLICT(symbol,interval) DO UPDATE SET candles_json=excluded.candles_json,price=excluded.price,source=excluded.source,fetched_at=excluded.fetched_at")
 .bind(snapshot.symbol,interval,JSON.stringify(snapshot.candles),snapshot.price,snapshot.source,snapshot.fetchedAt).run();
}
async function logDelivery(env,userId,eventType,channel,status,detail=""){
 await env.DB.prepare("INSERT INTO aster_delivery_logs(id,user_id,event_type,channel,status,detail,created_at) VALUES(?,?,?,?,?,?,?)")
 .bind(id(),userId||null,String(eventType).slice(0,80),channel,status,String(detail).slice(0,500),now()).run();
}
async function sendTelegramTracked(env,eventType,message,userId=null){
 try{const result=await sendTelegram(env,message);await logDelivery(env,userId,eventType,"TELEGRAM",result.skipped?"SKIPPED":"SENT",result.reason||"Telegram accepted message");return result}
 catch(e){await logDelivery(env,userId,eventType,"TELEGRAM","FAILED",e.message);throw e}
}
async function sendPushToUser(env,userId,title,message,tag,eventType="ALERT"){
 const setting=await env.DB.prepare("SELECT setting_value FROM aster_settings WHERE setting_key='push_enabled'").first();
 if(setting?.setting_value==="0"){await logDelivery(env,userId,eventType,"PUSH","SKIPPED","Push disabled globally by administrator");return {skipped:true,reason:"Push disabled globally"}}
 const pref=await env.DB.prepare("SELECT new_signal,target_updates,push_enabled FROM aster_notification_preferences WHERE user_id=?").bind(userId).first();
 if(!notificationAllowed(pref,eventType,true)){await logDelivery(env,userId,eventType,"PUSH","SKIPPED","User preference disabled this notification");return {skipped:true,reason:"User preference disabled"}}
 if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY){await logDelivery(env,userId,eventType,"PUSH","SKIPPED","VAPID is not configured");return {skipped:true,reason:"VAPID is not configured"}}
 const rows=await env.DB.prepare("SELECT id,endpoint,p256dh,auth FROM aster_push_subscriptions WHERE user_id=?").bind(userId).all();
 if(!(rows.results||[]).length){await logDelivery(env,userId,eventType,"PUSH","SKIPPED","No registered device");return {sent:0,failed:0,skipped:1}}
 const results=await Promise.all((rows.results||[]).map(async row=>{
  try{await sendWebPush({endpoint:row.endpoint,keys:{p256dh:row.p256dh,auth:row.auth}},{title,body:String(message).slice(0,180),tag,url:"/?page=notifications"},env);await logDelivery(env,userId,eventType,"PUSH","SENT","Push service accepted delivery");return {sent:true}}
  catch(e){if(e.status===404||e.status===410)await env.DB.prepare("DELETE FROM aster_push_subscriptions WHERE id=?").bind(row.id).run();await logDelivery(env,userId,eventType,"PUSH","FAILED",e.message);return {error:e.message}}
 }));
 return {sent:results.filter(x=>x?.sent).length,failed:results.filter(x=>x?.error).length};
}
async function notifyUsers(env,type,title,message){
 const users=await env.DB.prepare("SELECT id FROM aster_users WHERE status='active' AND membership_status IN ('trial','active','lifetime') AND (membership_expires_at IS NULL OR membership_expires_at>?)").bind(now()).all();
 const recipients=users.results||[];
 for(let offset=0;offset<recipients.length;offset+=8){
  const batch=recipients.slice(offset,offset+8);
  const outcomes=await Promise.allSettled(batch.map(async u=>{
   await env.DB.prepare("INSERT INTO aster_notifications(id,user_id,type,title,message,created_at) VALUES(?,?,?,?,?,?)").bind(id(),u.id,type,title,String(message).slice(0,800),now()).run();
   await logDelivery(env,u.id,type,"IN_APP","SENT","Saved to notification inbox");
   const delivery=await sendPushToUser(env,u.id,title,message,type+"-"+u.id,type);
   if(delivery.failed)console.error("Push delivery failed",u.id,delivery);
  }));
  for(const outcome of outcomes)if(outcome.status==="rejected")console.error("Notification recipient processing failed",outcome.reason?.message||"unknown error");
 }
}
async function runScan(env,source="manual"){
 const runId=id(),started=now();await env.DB.prepare("INSERT INTO aster_scan_runs(id,source,status,started_at) VALUES(?,?,?,?)").bind(runId,source,"RUNNING",started).run();
 const outcomes=[];
 try{
  for(const symbol of SYMBOLS){
   try{
    const snap=await marketSnapshot(env,symbol);await saveSnapshot(env,snap);
    const frames=await Promise.all([marketSnapshot(env,symbol,"30min",120),marketSnapshot(env,symbol,"1h",120),marketSnapshot(env,symbol,"4h",120)]);
    const m30=frames[0],h1=frames[1],h4=frames[2];await Promise.all([saveFrame(env,m30,"30m"),saveFrame(env,h1,"1h"),saveFrame(env,h4,"4h")]);
    const a=analyzeTradingSetup(snap);const m30Bias=trendBias(m30.candles),h1Bias=trendBias(h1.candles),h4Bias=trendBias(h4.candles);
    a.multiTimeframe={"15m":a.direction||"MIXED","30m":m30Bias,"1h":h1Bias,"4h":h4Bias};
    a.diagnostics=[...(a.diagnostics||[]),{name:"30m trend confirmation",status:m30Bias===a.direction?"PASS":"WAIT"},{name:"1h trend confirmation",status:h1Bias===a.direction?"PASS":"WAIT"},{name:"4h trend confirmation",status:h4Bias===a.direction?"PASS":"WAIT"}];
    if(a.valid&&[m30Bias,h1Bias,h4Bias].every(b=>b===a.direction)){a.score=Math.min(100,a.score+20);a.reason+=" Higher-timeframe 30m, 1h and 4h trend alignment confirmed."}else if(a.valid){a.valid=false;a.reason+=" Rejected: 30m/1h/4h trend confirmation is not fully aligned."}
    if(!a.valid){outcomes.push({symbol,status:"WAIT",score:a.score,reason:a.reason});continue}
    const dupe=await env.DB.prepare("SELECT id FROM aster_signals WHERE symbol=? AND closed_at IS NULL AND status IN ('ACTIVE','TP1 HIT','TP2 HIT','TP3 HIT','TP4 HIT') AND created_at>datetime('now','-8 hours') LIMIT 1").bind(symbol).first();
    if(dupe){outcomes.push({symbol,status:"SKIPPED_DUPLICATE"});continue}
    const review=await aiReview(env,symbol,a);if(!review.approved){outcomes.push({symbol,status:"REJECTED_BY_REVIEW",reason:review.reason});continue}
    const sid=id(),expiry=new Date(Date.now()+6*60*60*1000).toISOString();
    await env.DB.prepare("INSERT INTO aster_signals(id,symbol,direction,timeframe,entry,stop_loss,tp1,tp2,tp3,tp4,tp5,status,grade,confidence,rationale,analysis_json,entry_price,last_price,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'ACTIVE',?,?,?,?,?,?,?)")
     .bind(sid,symbol,a.direction,"15m",a.entry,a.sl,a.tp1,a.tp2,a.tp3,a.tp4,a.tp5,a.grade,a.score,a.reason,JSON.stringify({indicators:a.indicators,diagnostics:a.diagnostics,review,timeframe:a.timeframe,riskReward:a.riskReward,targetR:a.targetR,multiTimeframe:a.multiTimeframe}),a.entry,snap.price,expiry).run();
    await env.DB.prepare("INSERT INTO aster_signal_events(id,signal_id,event_type,price) VALUES(?,?,?,?)").bind(id(),sid,"PUBLISHED",snap.price).run();
    const deliveries=await Promise.allSettled([
     notifyUsers(env,"NEW_SIGNAL","New "+a.direction+" setup · "+symbol,"Entry "+a.entry+" · SL "+a.sl+" · TP1 "+a.tp1+" · TP2 "+a.tp2+" · TP3 "+a.tp3+" · TP4 "+a.tp4+" · TP5 "+a.tp5),
     sendTelegramTracked(env,"NEW_SIGNAL",`ASTER SIGNAL · ${symbol} ${a.direction}\nEntry: ${a.entry}\nSL: ${a.sl}\nTP1: ${a.tp1}\nTP2: ${a.tp2}\nTP3: ${a.tp3}\nTP4: ${a.tp4}\nTP5: ${a.tp5}\nGrade: ${a.grade}`)
    ]);
    const deliveryErrors=deliveries.filter(x=>x.status==="rejected").map(x=>x.reason?.message||"delivery failed");
    if(deliveryErrors.length)console.error("Signal published but notification delivery had errors",symbol,deliveryErrors);
    outcomes.push({symbol,status:"PUBLISHED",signalId:sid,score:a.score,multiTimeframe:a.multiTimeframe,notificationDelivery:deliveryErrors.length?"PARTIAL":"OK"});
   }catch(e){outcomes.push({symbol,status:"ERROR",reason:e.message})}
  }
  const status=outcomes.some(x=>x.status==="PUBLISHED")?"COMPLETED":outcomes.length>0&&outcomes.every(x=>x.status==="ERROR")?"ERROR":"NO_SETUP";
  await env.DB.prepare("UPDATE aster_scan_runs SET status=?,summary=?,finished_at=? WHERE id=?").bind(status,JSON.stringify(outcomes),now(),runId).run();
  return {runId,status,outcomes};
 }catch(e){await env.DB.prepare("UPDATE aster_scan_runs SET status='ERROR',summary=?,finished_at=? WHERE id=?").bind(e.message,now(),runId).run();throw e}
}
async function sendTelegram(env,text){
 if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)return {skipped:true,reason:"Telegram is not configured"};
 const res=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:env.TELEGRAM_CHAT_ID,text}),signal:AbortSignal.timeout(8000)});
 if(!res.ok){const detail=(await res.text()).slice(0,240);throw new Error("Telegram API "+res.status+": "+detail)}
 const data=await res.json();if(data.ok!==true)throw new Error("Telegram rejected the message");
 return {sent:true};
}
async function trackSignals(env){
 const active=await env.DB.prepare("SELECT * FROM aster_signals WHERE closed_at IS NULL AND status IN ('ACTIVE','TP1 HIT','TP2 HIT','TP3 HIT','TP4 HIT')").all();
 for(const s of active.results||[]){
  try{
   const snap=await marketSnapshot(env,s.symbol);await saveSnapshot(env,snap);const p=snap.price;
   const candle=snap.candles.at(-1);
   const outcome=evaluateSignalCandle(s,candle);
   let status=s.status,updates=[];
   const hitTargets=[1,2,3,4,5].filter(n=>s["tp"+n]!=null&&(s["tp"+n+"_hit_at"]||outcome.targetHits.includes(n)));
   if(outcome.stopTouched){status="STOP LOSS";updates.push("STOP_LOSS")}
   else if(hitTargets.length){
    const highest=Math.max(...hitTargets);
    for(let n=1;n<=highest;n++)if(!s["tp"+n+"_hit_at"])updates.push("TP"+n+"_HIT");
    status="TP"+highest+" HIT";
   }
   const terminal=status==="TP5 HIT"||status==="STOP LOSS"||status==="EXPIRED";
   if(new Date(s.expires_at)<new Date()&&!terminal){status="EXPIRED";updates.push("EXPIRED")}
   await env.DB.prepare("UPDATE aster_signals SET status=?,last_price=?,tp1_hit_at=CASE WHEN ? THEN COALESCE(tp1_hit_at,?) ELSE tp1_hit_at END,tp2_hit_at=CASE WHEN ? THEN COALESCE(tp2_hit_at,?) ELSE tp2_hit_at END,tp3_hit_at=CASE WHEN ? THEN COALESCE(tp3_hit_at,?) ELSE tp3_hit_at END,tp4_hit_at=CASE WHEN ? THEN COALESCE(tp4_hit_at,?) ELSE tp4_hit_at END,tp5_hit_at=CASE WHEN ? THEN COALESCE(tp5_hit_at,?) ELSE tp5_hit_at END,closed_at=CASE WHEN ? THEN COALESCE(closed_at,?) ELSE closed_at END WHERE id=?")
   .bind(status,p,updates.includes("TP1_HIT"),now(),updates.includes("TP2_HIT"),now(),updates.includes("TP3_HIT"),now(),updates.includes("TP4_HIT"),now(),updates.includes("TP5_HIT"),now(),terminal,now(),s.id).run();
   for(const ev of updates){await env.DB.prepare("INSERT INTO aster_signal_events(id,signal_id,event_type,price) VALUES(?,?,?,?)").bind(id(),s.id,ev,p).run();const title=s.symbol+" · "+ev.replaceAll("_"," ");const message="Price "+p+" · Signal "+s.id;await Promise.allSettled([notifyUsers(env,ev,title,message),sendTelegramTracked(env,ev,"ASTER SIGNAL · "+title+"\nPrice: "+p+"\nSignal: "+s.id)])}
  }catch(e){console.log("Tracker error",s.id,e.message)}
 }
}
async function api(req,env,ctx){
 const u=new URL(req.url),path=u.pathname,method=req.method;requireDb(env);
 const me=await currentUser(req,env);
 if(path==="/api/health"&&method==="GET"){
  let db="connected",schema="ready";
  try{
   await env.DB.prepare("SELECT 1 FROM aster_users LIMIT 1").first();
   await env.DB.prepare("SELECT username FROM aster_users LIMIT 1").first();
   await env.DB.prepare("SELECT 1 FROM aster_market_cache LIMIT 1").first();
   await env.DB.prepare("SELECT 1 FROM aster_scan_runs LIMIT 1").first();
  }catch(e){db="error";schema="missing_or_outdated_schema"}
  return json({name:"ASTER SIGNAL",version:VERSION,status:"online",database:db,schema,marketData:!!env.MARKET_DATA_API_KEY,marketFeedMode:"scheduled-cache",streaming:false,ai:!!env.OPENAI_API_KEY,telegram:!!(env.TELEGRAM_BOT_TOKEN&&env.TELEGRAM_CHAT_ID),push:!!(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY),scanner:db!=="connected"?"disabled_missing_schema":!env.MARKET_DATA_API_KEY?"disabled_missing_provider":"scheduled",timestamp:now()});
 }
 if(path==="/api/auth/register"&&method==="POST"){
  if(!await checkRateLimit(env,req,"register",5,3600))return json({error:"Too many registration attempts. Try again later."},429);
  const b=await body(req),usernameCheck=validateUsername(b.username),passwordCheck=validatePassword(b.password,{minimum:8,maximum:128});
  if(!usernameCheck.ok)return json({error:usernameCheck.reason},400);
  if(!passwordCheck.ok)return json({error:passwordCheck.reason},400);
  const {username}=usernameCheck,{password:pw}=passwordCheck;
  // Legacy schema compatibility only: reserved .invalid value is internal and cannot receive email.
  const internalEmail=username+"@accounts.aster.invalid";
  const duplicate=await env.DB.prepare("SELECT id FROM aster_users WHERE username=? COLLATE NOCASE OR email=?").bind(username,internalEmail).first();
  if(duplicate)return json({error:"That username is already taken."},409);
  const uid=id(),expires=new Date(Date.now()+7*86400000).toISOString();
  await env.DB.prepare("INSERT INTO aster_users(id,username,email,password_hash,membership_status,membership_expires_at) VALUES(?,?,?,?,\'trial\',?)").bind(uid,username,internalEmail,await passwordHash(pw),expires).run();
  const token=b64(crypto.getRandomValues(new Uint8Array(32)));await env.DB.prepare("INSERT INTO aster_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(await digest(token),uid,new Date(Date.now()+7*86400000).toISOString()).run();
  await audit(env,uid,"REGISTER",username);return json({user:{id:uid,username,role:"user",membership_status:"trial",membership_expires_at:expires}},201,secureCookie(token,604800));
 }
 if(path==="/api/auth/login"&&method==="POST"){
  if(!await checkRateLimit(env,req,"login",25,900))return json({error:"Too many login attempts from this network. Try again later."},429);
  const b=await body(req),identifierCheck=validateUsername(b.username);
  if(!identifierCheck.ok)return json({error:"Invalid username or password."},401);
  const identifier=identifierCheck.username,pw=String(b.password||"");
  const tries=await env.DB.prepare("SELECT COUNT(*) n FROM aster_login_attempts WHERE email=? AND attempted_at>datetime('now','-15 minutes')").bind(identifier).first();
  if((tries?.n||0)>=8)return json({error:"Too many attempts. Try again later."},429);
  const user=await env.DB.prepare("SELECT * FROM aster_users WHERE username=? COLLATE NOCASE").bind(identifier).first();
  if(!user||user.status!=="active"||!(await verifyPassword(pw,user.password_hash))){
   await env.DB.prepare("INSERT INTO aster_login_attempts(email,attempted_at) VALUES(?,?)").bind(identifier,now()).run();return json({error:"Invalid username or password."},401);
  }
  await env.DB.prepare("DELETE FROM aster_login_attempts WHERE email=?").bind(identifier).run();
  const token=b64(crypto.getRandomValues(new Uint8Array(32)));await env.DB.prepare("INSERT INTO aster_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(await digest(token),user.id,new Date(Date.now()+7*86400000).toISOString()).run();
  await audit(env,user.id,"LOGIN",user.username);return json({user:{id:user.id,username:user.username,role:user.role,membership_status:user.membership_status,membership_expires_at:user.membership_expires_at}},200,secureCookie(token,604800));
 }
 if(path==="/api/auth/logout"&&method==="POST"){const raw=cookie(req,"aster_session");if(raw)await env.DB.prepare("DELETE FROM aster_sessions WHERE token_hash=?").bind(await digest(raw)).run();return json({ok:true},200,clearCookie)}
 if(path==="/api/auth/me"&&method==="GET")return json({user:me});
 if(path==="/api/account/password"&&method==="POST"){
   if(!me)return json({error:"Authentication required."},401);
   if(!await checkRateLimit(env,req,"change-password",8,3600))return json({error:"Too many password changes. Try again later."},429);
   const b=await body(req),next=validatePassword(b.newPassword,{minimum:8,maximum:128});
   if(!next.ok)return json({error:next.reason},400);
   const user=await env.DB.prepare("SELECT password_hash FROM aster_users WHERE id=?").bind(me.id).first();
   if(!user||!(await verifyPassword(String(b.currentPassword||""),user.password_hash)))return json({error:"Current password is incorrect."},401);
   await env.DB.prepare("UPDATE aster_users SET password_hash=?,updated_at=? WHERE id=?").bind(await passwordHash(next.password),now(),me.id).run();
   const raw=cookie(req,"aster_session");if(raw)await env.DB.prepare("DELETE FROM aster_sessions WHERE user_id=? AND token_hash<>?").bind(me.id,await digest(raw)).run();
   await audit(env,me.id,"PASSWORD_CHANGED","self-service");
   return json({ok:true,message:"Password updated. Other sessions have been signed out."});
  }
if(path==="/api/account/username"&&method==="POST"){
  if(!me)return json({error:"Authentication required."},401);
  const b=await body(req),check=validateUsername(b.username);if(!check.ok)return json({error:check.reason},400);
  const exists=await env.DB.prepare("SELECT id FROM aster_users WHERE username=? COLLATE NOCASE AND id<>?").bind(check.username,me.id).first();
  if(exists)return json({error:"That username is already taken."},409);
  await env.DB.prepare("UPDATE aster_users SET username=?,updated_at=? WHERE id=?").bind(check.username,now(),me.id).run();
  await audit(env,me.id,"USERNAME_UPDATED",check.username);
  return json({ok:true,user:{...me,username:check.username}});
 }
 if(path==="/api/admin/status"&&method==="GET"){
  const admins=await env.DB.prepare("SELECT COUNT(*) AS total FROM aster_users WHERE role='admin'").first();
  return json({adminExists:Number(admins?.total||0)>0,bootstrapConfigured:!!(env.ADMIN_BOOTSTRAP_KEY||env.OWNER_SETUP_SECRET),recoveryConfigured:!!(env.ADMIN_RECOVERY_SECRET&&String(env.ADMIN_RECOVERY_SECRET).length>=32)});
 }
 if(path==="/api/admin/recover"&&method==="POST"){
  if(!env.ADMIN_RECOVERY_SECRET||String(env.ADMIN_RECOVERY_SECRET).length<32)return json({error:"Admin recovery is not configured."},503);
  if(!await checkRateLimit(env,req,"admin-recovery",5,3600))return json({error:"Too many recovery attempts. Try again later."},429);
  const b=await body(req),provided=String(b.recoverySecret||""),next=validatePassword(b.newPassword,{minimum:8,maximum:128});
  if(!next.ok)return json({error:next.reason},400);
  if(!provided||provided.length>512)return json({error:"Invalid recovery credentials."},401);
  const expected=await digest(env.ADMIN_RECOVERY_SECRET),actual=await digest(provided);
  if(expected.length!==actual.length||![...expected].every((v,i)=>v===actual[i]))return json({error:"Invalid recovery credentials."},401);
  const firstAdmin=await env.DB.prepare("SELECT id,username FROM aster_users WHERE role='admin' ORDER BY created_at ASC,id ASC LIMIT 1").first();
  if(!firstAdmin)return json({error:"No existing administrator account was found."},404);
  await env.DB.prepare("UPDATE aster_users SET password_hash=?,updated_at=? WHERE id=? AND role='admin'").bind(await passwordHash(next.password),now(),firstAdmin.id).run();
  await env.DB.prepare("DELETE FROM aster_sessions WHERE user_id=?").bind(firstAdmin.id).run();
  await audit(env,firstAdmin.id,"FIRST_ADMIN_RECOVERED","one-time recovery endpoint");
  return json({ok:true,message:"First Admin password updated. All existing sessions for this account were revoked.",username:firstAdmin.username});
 }
 if(path==="/api/admin/bootstrap"&&method==="POST"){
  const bootstrapKey=env.ADMIN_BOOTSTRAP_KEY||env.OWNER_SETUP_SECRET;
  if(!bootstrapKey)return json({error:"Admin bootstrap is disabled until an ADMIN_BOOTSTRAP_KEY or OWNER_SETUP_SECRET is configured."},503);
  if(!await checkRateLimit(env,req,"admin-bootstrap",5,3600))return json({error:"Too many bootstrap attempts. Try again later."},429);
  const b=await body(req);if(b.key!==bootstrapKey)return json({error:"Invalid bootstrap key."},403);
  const admins=await env.DB.prepare("SELECT COUNT(*) n FROM aster_users WHERE role='admin'").first();if(admins?.n)return json({error:"An administrator already exists."},409);
  const usernameCheck=validateUsername(b.username),passwordCheck=validatePassword(b.password,{minimum:8,maximum:128});
  if(!usernameCheck.ok)return json({error:usernameCheck.reason},400);if(!passwordCheck.ok)return json({error:passwordCheck.reason},400);
  const {username}=usernameCheck,{password:pw}=passwordCheck;
  const internalEmail=username+"@accounts.aster.invalid";
  const duplicate=await env.DB.prepare("SELECT id FROM aster_users WHERE username=? COLLATE NOCASE OR email=?").bind(username,internalEmail).first();if(duplicate)return json({error:"Username already exists."},409);
  const uid=id();await env.DB.prepare("INSERT INTO aster_users(id,username,email,password_hash,role,membership_status) VALUES(?,?,?,?,\'admin\',\'lifetime\')").bind(uid,username,internalEmail,await passwordHash(pw)).run();
  await audit(env,uid,"ADMIN_BOOTSTRAP",username);return json({ok:true,message:"Admin created. Sign in normally."},201);
 }
 const publicApiPaths=new Set(["/api/health","/api/auth/register","/api/auth/login","/api/auth/logout","/api/auth/me","/api/admin/bootstrap","/api/admin/status","/api/markets"]);
 if(path.startsWith("/api/")&&!me&&!publicApiPaths.has(path))return json({error:"Authentication required."},401);
 if(me&&path!=="/api/auth/me"&&path!=="/api/auth/logout"&&membershipBlocked(me))return json({error:"Your trial or membership has expired or is suspended. Contact an administrator to restore access."},403);
 if(path==="/api/markets"&&method==="GET"){
  const rows=await env.DB.prepare("SELECT symbol,price,change_pct,source,fetched_at,candles_json FROM aster_market_cache ORDER BY symbol").all();
  const markets=(rows.results||[]).map(row=>{
   let candles=[];try{candles=JSON.parse(row.candles_json||"[]")}catch{}
   const latestCandleAt=candles.at(-1)?.time||null;
   return {symbol:row.symbol,price:row.price,change_pct:row.change_pct,source:row.source,fetched_at:row.fetched_at,latestCandleAt,freshness:classifyFreshness(latestCandleAt||row.fetched_at)};
  });
  return json({markets,instruments:publicInstrumentCatalog(),providerConfigured:!!env.MARKET_DATA_API_KEY,serverTime:now(),refreshMode:"scheduled-cache"});
 }
 if(path==="/api/markets/candles"&&method==="GET"){
  const symbol=String(u.searchParams.get("symbol")||"XAUUSD").toUpperCase();if(!SYMBOLS.includes(symbol))return json({error:"Unsupported symbol."},400);
  const row=await env.DB.prepare("SELECT symbol,price,change_pct,source,fetched_at,candles_json FROM aster_market_cache WHERE symbol=?").bind(symbol).first();
  if(!row)return json({symbol,candles:[],error:"No cached market candles. Run a verified scan first."},404);
  let candles=[];try{candles=JSON.parse(row.candles_json||"[]")}catch{}
  const latestCandleAt=candles.at(-1)?.time||null;
  const freshness=classifyFreshness(latestCandleAt||row.fetched_at);
  return json({symbol,price:row.price,changePct:row.change_pct,source:row.source,fetchedAt:row.fetched_at,freshness,stale:freshness==="STALE"||freshness==="UNKNOWN",latestCandleAt,candles});
 }
 if(path==="/api/analysis"&&method==="GET"){
  const symbol=String(u.searchParams.get("symbol")||"XAUUSD").toUpperCase();if(!SYMBOLS.includes(symbol))return json({error:"Unsupported symbol."},400);
  const row=await env.DB.prepare("SELECT symbol,price,source,fetched_at,candles_json FROM aster_market_cache WHERE symbol=?").bind(symbol).first();if(!row)return json({symbol,available:false,error:"No cached market data yet."},404);
  let candles=[];try{candles=JSON.parse(row.candles_json||"[]")}catch{}
  const frames=await env.DB.prepare("SELECT interval,price,fetched_at,candles_json FROM aster_market_frames WHERE symbol=?").bind(symbol).all();
  const mtf={},frameDetails={};
  for(const f of frames.results||[]){let cs=[];try{cs=JSON.parse(f.candles_json||"[]")}catch{}const bias=trendBias(cs);mtf[f.interval]=bias;frameDetails[f.interval]={bias,source:"Twelve Data",fetchedAt:f.fetched_at,latestCandleAt:cs.at(-1)?.time||null,freshness:classifyFreshness(cs.at(-1)?.time||f.fetched_at)}}
  const latest=await env.DB.prepare("SELECT analysis_json,created_at FROM aster_signals WHERE symbol=? ORDER BY created_at DESC LIMIT 1").bind(symbol).first();
  let latestSignalReview=null;try{latestSignalReview=JSON.parse(latest?.analysis_json||"{}").review||null}catch{}
  const setup=analyzeTradingSetup({symbol,candles});
  return json({symbol,available:true,price:row.price,source:row.source,fetchedAt:row.fetched_at,freshness:classifyFreshness(candles.at(-1)?.time||row.fetched_at),multiTimeframe:{"15m":trendBias(candles),...mtf},frameDetails,latestSignalReview,latestSignalReviewAt:latest?.created_at||null,...setup});
 }
 if(path==="/api/backtest"&&method==="GET"){
  if(!me)return json({error:"Sign in to run a backtest."},401);const symbol=String(u.searchParams.get("symbol")||"XAUUSD").toUpperCase();if(!SYMBOLS.includes(symbol))return json({error:"Unsupported symbol."},400);
  const row=await env.DB.prepare("SELECT candles_json,fetched_at FROM aster_market_cache WHERE symbol=?").bind(symbol).first();if(!row)return json({error:"No cached 15m history is available."},404);let candles=[];try{candles=JSON.parse(row.candles_json||"[]")}catch{}if(candles.length<212)return json({error:"At least 212 historical candles are required.",availableCandles:candles.length},422);return json({symbol,source:"Cached 15m candles",fetchedAt:row.fetched_at,...runHistoricalBacktest(candles,analyzeTradingSetup)});
 }
 if(path==="/api/push/public-key"&&method==="GET"){
  if(!env.VAPID_PUBLIC_KEY)return json({error:"Push notifications are not configured on the server."},503);
  return json({publicKey:env.VAPID_PUBLIC_KEY});
 }
 if(path==="/api/push/status"&&method==="GET"){
  const r=await env.DB.prepare("SELECT COUNT(*) n FROM aster_push_subscriptions WHERE user_id=?").bind(me.id).first();
  return json({enabled:(r?.n||0)>0,configured:!!(env.VAPID_PUBLIC_KEY&&env.VAPID_PRIVATE_KEY)});
 }
 if(path==="/api/push/subscribe"&&method==="POST"){
  const b=await body(req),sub=b.subscription||{},endpoint=String(sub.endpoint||"");
  if(!await checkRateLimit(env,req,"push-subscribe",10,3600))return json({error:"Too many push subscription changes. Try again later."},429);
  const allowed=validatePushEndpoint(endpoint);
  const p256dh=String(sub.keys?.p256dh||""),auth=String(sub.keys?.auth||"");
  if(!allowed||endpoint.length>2048||p256dh.length<80||p256dh.length>100||auth.length<20||auth.length>32)return json({error:"Invalid or unsupported push subscription."},400);
  if(!env.VAPID_PUBLIC_KEY||!env.VAPID_PRIVATE_KEY)return json({error:"Push notifications are not configured on the server."},503);
  await env.DB.prepare("INSERT INTO aster_push_subscriptions(id,user_id,endpoint,p256dh,auth,created_at,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,updated_at=excluded.updated_at").bind(id(),me.id,endpoint,p256dh,auth,now(),now()).run();
  return json({ok:true,enabled:true});
 }
 if(path==="/api/push/test"&&method==="POST"){
  if(!await checkRateLimit(env,req,"push-test",5,600))return json({error:"Too many test notifications. Try again later."},429);
  const result=await sendPushToUser(env,me.id,"ASTER SIGNAL · Test notification","Push notifications are connected successfully.","aster-test-"+me.id,"TEST");
  if(result.skipped)return json({error:result.reason},503);
  if(!result.sent)return json({error:"No push notification was delivered.",delivery:result},502);
  return json({ok:true,delivery:result});
 }
 if(path==="/api/notifications/preferences"&&method==="GET"){
  const r=await env.DB.prepare("SELECT new_signal,target_updates,push_enabled FROM aster_notification_preferences WHERE user_id=?").bind(me.id).first();
  return json({preferences:r||{new_signal:1,target_updates:1,push_enabled:1}});
 }
 if(path==="/api/notifications/preferences"&&method==="POST"){
  const b=await body(req),keys=["new_signal","target_updates","push_enabled"];
  if(keys.some(k=>b[k]!==undefined&&![true,false,0,1].includes(b[k])))return json({error:"Preferences must be boolean values."},400);
  const current=await env.DB.prepare("SELECT new_signal,target_updates,push_enabled FROM aster_notification_preferences WHERE user_id=?").bind(me.id).first();
  const v=keys.map(k=>b[k]===undefined?Number(current?.[k]??1):(b[k]===true||b[k]===1?1:0));
  await env.DB.prepare("INSERT INTO aster_notification_preferences(user_id,new_signal,target_updates,push_enabled,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET new_signal=excluded.new_signal,target_updates=excluded.target_updates,push_enabled=excluded.push_enabled,updated_at=excluded.updated_at").bind(me.id,...v,now()).run();
  await audit(env,me.id,"NOTIFICATION_PREFERENCES_UPDATED",JSON.stringify(v));
  return json({ok:true,preferences:{new_signal:v[0],target_updates:v[1],push_enabled:v[2]}});
 }
 if(path==="/api/push/unsubscribe"&&method==="POST"){
  const b=await body(req),endpoint=String(b.endpoint||"");
  if(!endpoint)return json({error:"Push endpoint is required."},400);
  await env.DB.prepare("DELETE FROM aster_push_subscriptions WHERE endpoint=? AND user_id=?").bind(endpoint,me.id).run();
  return json({ok:true,enabled:false});
 }
 if(path==="/api/notifications"&&method==="GET"){
  if(!me)return json({error:"Authentication required."},401);const r=await env.DB.prepare("SELECT id,type,title,message,created_at,read_at FROM aster_notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100").bind(me.id).all();return json({notifications:r.results||[],unread:(r.results||[]).filter(x=>!x.read_at).length});
 }
 if(path==="/api/notifications/read"&&method==="POST"){
  if(!me)return json({error:"Authentication required."},401);const b=await body(req);if(b.all){await env.DB.prepare("UPDATE aster_notifications SET read_at=? WHERE user_id=? AND read_at IS NULL").bind(now(),me.id).run()}else if(b.id){await env.DB.prepare("UPDATE aster_notifications SET read_at=? WHERE id=? AND user_id=?").bind(now(),b.id,me.id).run()}else return json({error:"Notification id or all=true is required."},400);return json({ok:true});
 }
 if(path==="/api/signals"&&method==="GET"){
  const status=u.searchParams.get("status"),sql="SELECT id,symbol,direction,timeframe,entry,stop_loss,tp1,tp2,tp3,tp4,tp5,tp1_hit_at,tp2_hit_at,tp3_hit_at,tp4_hit_at,tp5_hit_at,status,grade,confidence,rationale,last_price,created_at,expires_at,closed_at FROM aster_signals "+(status?"WHERE status=? ":"")+"ORDER BY created_at DESC LIMIT 100";
  const r=status?await env.DB.prepare(sql).bind(status).all():await env.DB.prepare(sql).all();return json({signals:r.results||[]});
 }
 if(path==="/api/scan"&&method==="POST"){
  if(!me)return json({error:"Sign in to scan."},401);
  if(!await checkRateLimit(env,req,"manual-scan",5,3600))return json({error:"Scan limit reached for this network. Try again later."},429);
  if(membershipBlocked(me))return json({error:"Your trial or membership has expired or is suspended. Contact an administrator to restore access."},403);
  if(!env.MARKET_DATA_API_KEY)return json({error:"Market data provider is not configured. Scanner remains safely disabled."},503);
  const recent=await env.DB.prepare("SELECT started_at FROM aster_scan_runs WHERE julianday(started_at)>julianday('now','-4 minutes') ORDER BY started_at DESC LIMIT 1").first();
  if(recent)return json({error:"A scan ran recently. Please wait a few minutes."},429);
  const result=await runScan(env,"manual");return json(result);
 }
 if(path==="/api/events"&&method==="GET"){
  const signalId=String(u.searchParams.get("signal_id")||"");if(!signalId)return json({error:"signal_id is required."},400);
  const signal=await env.DB.prepare("SELECT id FROM aster_signals WHERE id=?").bind(signalId).first();if(!signal)return json({error:"Signal not found."},404);
  const events=await env.DB.prepare("SELECT event_type,price,created_at FROM aster_signal_events WHERE signal_id=? ORDER BY created_at ASC").bind(signalId).all();
  return json({events:events.results||[]});
 }
 if(path==="/api/scans"&&method==="GET"){
  if(!isAdmin(me))return json({error:"Admin only."},403);
  const runs=await env.DB.prepare("SELECT id,source,status,summary,started_at,finished_at FROM aster_scan_runs ORDER BY started_at DESC LIMIT 50").all();
  return json({runs:runs.results||[]});
 }
 if(path==="/api/performance"&&method==="GET"){
  const rows=await env.DB.prepare("SELECT id,symbol,direction,entry,stop_loss,tp1,tp2,tp3,tp4,tp5,last_price,status,analysis_json FROM aster_signals WHERE status IN ('TP5 HIT','STOP LOSS','EXPIRED') OR (status='TP3 HIT' AND closed_at IS NOT NULL)").all();const items=[];
  for(const s of rows.results||[]){
   const ev=await env.DB.prepare("SELECT event_type FROM aster_signal_events WHERE signal_id=? ORDER BY created_at ASC").bind(s.id).all();
   const types=(ev.results||[]).map(x=>x.event_type),hits=[1,2,3,4,5].map(n=>types.includes("TP"+n+"_HIT"));
   const risk=Math.abs(s.entry-s.stop_loss)||0;let r=0;
   let metadata={};try{metadata=JSON.parse(s.analysis_json||"{}")}catch{}
   if(!Array.isArray(metadata.targetR)){
    const hit1=hits[0],hit2=hits[1],hit3=hits[2];
    if(hit3)r=2.25;
    else if(types.includes("STOP_LOSS"))r=hit2?.25:hit1?-.5:-1;
    else if(types.includes("EXPIRED")&&risk>0){const locked=(hit1?.25:0)+(hit2?.5:0),remaining=1-(hit1?.25:0)-(hit2?.25:0),move=s.direction==="BUY"?(s.last_price-s.entry)/risk:(s.entry-s.last_price)/risk;r=locked+remaining*move}
   }else{
    let locked=0,remaining=1;
    for(let n=0;n<5;n++)if(hits[n]){locked+=.2*(n+1);remaining-=.2}
    if(types.includes("STOP_LOSS"))r=locked-remaining;
    else if(types.includes("EXPIRED")&&risk>0){const move=s.direction==="BUY"?(s.last_price-s.entry)/risk:(s.entry-s.last_price)/risk;r=locked+remaining*move}
    else if(s.status==="TP5 HIT")r=3;
   }
   items.push({id:s.id,symbol:s.symbol,status:s.status,r:+r.toFixed(3),tp1:hits[0],tp2:hits[1],tp3:hits[2],tp4:hits[3],tp5:hits[4]});
  }
  const total=items.length,wins=items.filter(x=>x.r>0).length,losses=items.filter(x=>x.r<0).length,totalR=items.reduce((n,x)=>n+x.r,0);
  return json({total,wins,losses,win_rate:total?+(wins/total*100).toFixed(1):0,total_r:+totalR.toFixed(2),average_r:total?+(totalR/total).toFixed(3):0,tp1:items.filter(x=>x.tp1).length,tp2:items.filter(x=>x.tp2).length,tp3:items.filter(x=>x.tp3).length,tp4:items.filter(x=>x.tp4).length,tp5:items.filter(x=>x.tp5).length,stop_loss:items.filter(x=>x.status==="STOP LOSS").length,closed:items});
 }
 if(path==="/api/admin/delivery"&&method==="GET"){
  if(!isAdmin(me))return json({error:"Admin only."},403);
  const [summary,recent,devices,setting]=await Promise.all([
   env.DB.prepare("SELECT channel,status,COUNT(*) AS total FROM aster_delivery_logs WHERE created_at>=datetime('now','-24 hours') GROUP BY channel,status ORDER BY channel,status").all(),
   env.DB.prepare("SELECT l.id,l.user_id,u.username,l.event_type,l.channel,l.status,l.detail,l.created_at FROM aster_delivery_logs l LEFT JOIN aster_users u ON u.id=l.user_id ORDER BY l.created_at DESC LIMIT 100").all(),
   env.DB.prepare("SELECT COUNT(*) AS total,COUNT(DISTINCT user_id) AS users FROM aster_push_subscriptions").first(),
   env.DB.prepare("SELECT setting_value FROM aster_settings WHERE setting_key='push_enabled'").first()
  ]);
  return json({summary:summary.results||[],recent:recent.results||[],devices:devices||{total:0,users:0},pushEnabled:setting?.setting_value!=="0"});
 }
 if(path==="/api/admin/delivery/settings"&&method==="POST"){
  if(!isAdmin(me))return json({error:"Admin only."},403);
  if(!await checkRateLimit(env,req,"admin-push-setting",20,900))return json({error:"Too many setting changes. Try again later."},429);
  const b=await body(req);if(typeof b.pushEnabled!=="boolean")return json({error:"pushEnabled must be true or false."},400);
  await env.DB.prepare("INSERT INTO aster_settings(setting_key,setting_value,updated_at) VALUES('push_enabled',?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=excluded.updated_at").bind(b.pushEnabled?"1":"0",now()).run();
  await audit(env,me.id,"GLOBAL_PUSH_SETTING_CHANGED",b.pushEnabled?"enabled":"disabled");
  return json({ok:true,pushEnabled:b.pushEnabled});
 }
 if(path==="/api/admin/users/password"&&method==="POST"){
   if(!isAdmin(me))return json({error:"Admin only."},403);
   if(!await checkRateLimit(env,req,"admin-password-reset",20,3600))return json({error:"Too many password resets. Try again later."},429);
   const b=await body(req),next=validatePassword(b.password,{minimum:8,maximum:128});
   if(!b.id)return json({error:"User id required."},400);
   if(!next.ok)return json({error:next.reason},400);
   const target=await env.DB.prepare("SELECT id,username FROM aster_users WHERE id=?").bind(b.id).first();
   if(!target)return json({error:"User not found."},404);
   await env.DB.prepare("UPDATE aster_users SET password_hash=?,updated_at=? WHERE id=?").bind(await passwordHash(next.password),now(),target.id).run();
   await env.DB.prepare("DELETE FROM aster_sessions WHERE user_id=?").bind(target.id).run();
   await audit(env,me.id,"ADMIN_PASSWORD_RESET",target.username);
   return json({ok:true,message:"Password reset. The user must sign in again."});
  }
if(path==="/api/admin/users"&&method==="POST"){
  if(!isAdmin(me))return json({error:"Admin only."},403);
  if(!await checkRateLimit(env,req,"admin-create-admin",10,3600))return json({error:"Too many admin creation attempts. Try again later."},429);
  const b=await body(req),usernameCheck=validateUsername(b.username),passwordCheck=validatePassword(b.password,{minimum:8,maximum:128});
  if(!usernameCheck.ok)return json({error:usernameCheck.reason},400);
  if(!passwordCheck.ok)return json({error:passwordCheck.reason},400);
  const {username}=usernameCheck,{password:pw}=passwordCheck;
  const internalEmail=username+"@accounts.aster.invalid";
  const duplicate=await env.DB.prepare("SELECT id FROM aster_users WHERE username=? COLLATE NOCASE OR email=?").bind(username,internalEmail).first();
  if(duplicate)return json({error:"That username is already taken."},409);
  const uid=id();
  await env.DB.prepare("INSERT INTO aster_users(id,username,email,password_hash,role,status,membership_status,membership_expires_at) VALUES(?,?,?,?, 'admin','active','lifetime',NULL)").bind(uid,username,internalEmail,await passwordHash(pw)).run();
  await audit(env,me.id,"ADMIN_CREATED",username);
  return json({ok:true,user:{id:uid,username,role:"admin",status:"active",membership_status:"lifetime"},message:"Admin account created successfully."},201);
 }
 if(path==="/api/admin/users"&&method==="GET"){
  if(!isAdmin(me))return json({error:"Admin only."},403);
  const r=await env.DB.prepare("SELECT id,username,role,status,membership_status,membership_expires_at,created_at FROM aster_users ORDER BY created_at DESC LIMIT 200").all();return json({users:r.results||[]});
 }
 if(path==="/api/admin/users"&&method==="PATCH"){
  if(!isAdmin(me))return json({error:"Admin only."},403);
  if(!await checkRateLimit(env,req,"admin-user-update",30,3600))return json({error:"Too many account changes. Try again later."},429);
  const b=await body(req);if(!b.id)return json({error:"User id required."},400);
  const sets=[],vals=[];for(const k of ["role","status","membership_status","membership_expires_at"]){if(b[k]!==undefined){sets.push(k+"=?");vals.push(b[k])}}
  if(!sets.length)return json({error:"No changes provided."},400);
  const target=await env.DB.prepare("SELECT id,role,status FROM aster_users WHERE id=?").bind(b.id).first();
  if(!target)return json({error:"User not found."},404);
  const adminCount=await env.DB.prepare("SELECT COUNT(*) n FROM aster_users WHERE role='admin' AND status='active'").first();
  const blocked=accountChangeBlockReason(me,target,b,adminCount?.n||0);
  if(blocked)return json({error:blocked},400);
  if(b.role!==undefined&&!["user","admin"].includes(b.role))return json({error:"Invalid role."},400);
  if(b.status!==undefined&&!["active","suspended"].includes(b.status))return json({error:"Invalid account status."},400);
  if(b.membership_status!==undefined&&!["trial","active","expired","lifetime","suspended"].includes(b.membership_status))return json({error:"Invalid membership status."},400);
  if(b.membership_expires_at!==undefined&&b.membership_expires_at!==null&&!Number.isFinite(Date.parse(b.membership_expires_at)))return json({error:"Invalid membership expiry date."},400);
  vals.push(b.id);await env.DB.prepare("UPDATE aster_users SET "+sets.join(",")+",updated_at=? WHERE id=?").bind(...vals.slice(0,-1),now(),vals.at(-1)).run();
  await audit(env,me.id,"USER_UPDATED",JSON.stringify(b));return json({ok:true});
 }
 if(path==="/api/admin/signals"&&method==="POST"){
  if(!isAdmin(me))return json({error:"Admin only."},403);
  if(!await checkRateLimit(env,req,"admin-publish-signal",20,3600))return json({error:"Too many manual signal publications. Try again later."},429);
  const b=await body(req),symbol=String(b.symbol||"");if(!SYMBOLS.includes(symbol)||!["BUY","SELL"].includes(b.direction))return json({error:"Invalid symbol or direction."},400);
  const nums=["entry","stop_loss","tp1","tp2","tp3","tp4","tp5"].map(k=>Number(b[k]));if(nums.some(x=>!Number.isFinite(x)||x<=0))return json({error:"Entry, SL and TP1-TP5 must all be positive numbers."},400);
  const [entry,sl,t1,t2,t3,t4,t5]=nums;if((b.direction==="BUY"&&!(sl<entry&&entry<t1&&t1<t2&&t2<t3&&t3<t4&&t4<t5))||(b.direction==="SELL"&&!(sl>entry&&entry>t1&&t1>t2&&t2>t3&&t3>t4&&t4>t5)))return json({error:"Price levels are inconsistent with direction."},400);
  const sid=id();await env.DB.prepare("INSERT INTO aster_signals(id,symbol,direction,timeframe,entry,stop_loss,tp1,tp2,tp3,tp4,tp5,status,grade,confidence,rationale,analysis_json,entry_price,last_price,expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'ACTIVE',?,?,?,?,?,?,?)").bind(sid,symbol,b.direction,String(b.timeframe||"15m"),entry,sl,t1,t2,t3,t4,t5,String(b.grade||"MANUAL"),Math.min(100,Math.max(0,Number(b.confidence)||0)),String(b.rationale||"Admin published").slice(0,1200),JSON.stringify({targetR:[1,2,3,4,5],source:"manual"}),entry,entry,new Date(Date.now()+6*3600000).toISOString()).run();
  await env.DB.prepare("INSERT INTO aster_signal_events(id,signal_id,event_type,price) VALUES(?,?,?,?)").bind(id(),sid,"PUBLISHED",entry).run();
  const delivery=await Promise.allSettled([
   notifyUsers(env,"NEW_SIGNAL","New "+b.direction+" setup - "+symbol,"Entry "+entry+" / SL "+sl+" / TP1 "+t1+" / TP2 "+t2+" / TP3 "+t3+" / TP4 "+t4+" / TP5 "+t5),
   sendTelegramTracked(env,"NEW_SIGNAL","ASTER SIGNAL - "+symbol+" "+b.direction+"\nEntry: "+entry+"\nSL: "+sl+"\nTP1: "+t1+"\nTP2: "+t2+"\nTP3: "+t3+"\nTP4: "+t4+"\nTP5: "+t5+"\nGrade: MANUAL")
  ]);
  await audit(env,me.id,"SIGNAL_CREATED",sid);
  return json({ok:true,id:sid,notificationDelivery:delivery.every(x=>x.status==="fulfilled")?"OK":"PARTIAL"},201);
 }
 return json({error:"Not found."},404);
}
export default {
 async fetch(req,env,ctx){
  const url=new URL(req.url);
  const routeAssets={"/admin":"/admin.html","/dashboard":"/index.html","/signup":"/index.html","/admin-recovery":"/admin-recovery.html"};
  const routeAsset=routeAssets[url.pathname];
  if(routeAsset&&(req.method==="GET"||req.method==="HEAD")){
   const assetUrl=new URL(routeAsset,url.origin);assetUrl.search=url.search;
   return withSecurityHeaders(await env.ASSETS.fetch(new Request(assetUrl,req)));
  }
  if(url.pathname.startsWith("/api/")){
   if(!env.DB)return withSecurityHeaders(json({error:"Database binding unavailable."},503));
   if(!["GET","HEAD","OPTIONS"].includes(req.method)){
    if(!isSameOriginMutation(req.headers.get("origin"),url.origin,req.headers.get("sec-fetch-site")))return withSecurityHeaders(json({error:"Cross-origin request blocked."},403));
    const contentType=req.headers.get("content-type")||"";
    if(!contentType.toLowerCase().startsWith("application/json"))return withSecurityHeaders(json({error:"Content-Type must be application/json."},415));
   }
   try{return withSecurityHeaders(await api(req,env,ctx))}catch(e){console.error("API error",e);return withSecurityHeaders(json({error:e.message||"Internal server error."},e.status||500))}
  }
  return withSecurityHeaders(await env.ASSETS.fetch(req));
 },
 async scheduled(event,env,ctx){
  if(!env.DB||!env.MARKET_DATA_API_KEY){console.log("Scanner skipped: database or market provider not configured.");return}
  ctx.waitUntil((async()=>{
   try{
    await trackSignals(env);
    const recent=await env.DB.prepare("SELECT started_at FROM aster_scan_runs WHERE julianday(started_at)>julianday('now','-12 minutes') ORDER BY started_at DESC LIMIT 1").first();
    if(!recent)await runScan(env,"cron");
    if(new Date().getUTCMinutes()===0){
     await Promise.all([
      env.DB.prepare("DELETE FROM aster_rate_limits WHERE julianday(updated_at)<julianday('now','-7 days')").run(),
      env.DB.prepare("DELETE FROM aster_login_attempts WHERE julianday(attempted_at)<julianday('now','-2 days')").run(),
      env.DB.prepare("DELETE FROM aster_sessions WHERE expires_at<=?").bind(now()).run()
     ]);
    }
   }catch(e){console.error("Scheduled scanner or maintenance failed",e)}
  })());
 }
};
