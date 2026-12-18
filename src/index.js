const VERSION = "1.0.0";
const SYMBOLS = ["XAUUSD", "BTCUSD", "NAS100"];
const MARKET_SYMBOLS = { XAUUSD: "XAU/USD", BTCUSD: "BTC/USD", NAS100: "NDX" };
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
const body = async r => { try{return await r.json()}catch{return {}} };
const audit = (env,actor,action,details="") => env.DB.prepare("INSERT INTO aster_audit(id,actor_id,action,details) VALUES(?,?,?,?)").bind(id(),actor,action,String(details).slice(0,1000)).run();
async function passwordHash(password){
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
 const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:310000,hash:"SHA-256"},key,256);
 return "pbkdf2$310000$"+b64(salt)+"$"+b64(bits);
}
async function verifyPassword(password,stored){
 try{const [kind,it,salt,hash]=stored.split("$");if(kind!=="pbkdf2"||Number(it)!==310000)return false;
 const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
 const bits=await crypto.subtle.deriveBits({name:"PBKDF2",salt:unb64(salt),iterations:Number(it),hash:"SHA-256"},key,256);
 const a=new Uint8Array(bits),b=unb64(hash);return a.length===b.length&&a.every((v,i)=>v===b[i]);
 }catch{return false}
}
async function currentUser(req,env){
 const raw=cookie(req,"aster_session");if(!raw)return null;
 const row=await env.DB.prepare("SELECT u.id,u.email,u.role,u.status,u.membership_status,u.membership_expires_at FROM aster_sessions s JOIN aster_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?").bind(await digest(raw),now()).first();
 if(!row||row.status!=="active")return null;
 if(row.membership_expires_at&&row.membership_expires_at<now())row.membership_status="expired";
 return row;
}
const requireDb=env=>{if(!env.DB)throw new Error("Database binding is unavailable");};
const isAdmin=u=>u&&u.role==="admin";
async function marketSnapshot(env,symbol){
 if(!env.MARKET_DATA_API_KEY)throw new Error("Market data provider is not configured");
 const provider=MARKET_SYMBOLS[symbol];if(!provider)throw new Error("Unsupported symbol");
 const url=new URL("https://api.twelvedata.com/time_series");
 url.searchParams.set("symbol",provider);url.searchParams.set("interval","15min");url.searchParams.set("outputsize","120");url.searchParams.set("timezone","UTC");url.searchParams.set("apikey",env.MARKET_DATA_API_KEY);
 const res=await fetch(url,{signal:AbortSignal.timeout(12000)});const data=await res.json();
 if(!res.ok||data.status==="error"||!Array.isArray(data.values)||data.values.length<60)throw new Error(data.message||"Insufficient market candles");
 const candles=data.values.slice().reverse().map(v=>({time:v.datetime,open:+v.open,high:+v.high,low:+v.low,close:+v.close,volume:+(v.volume||0)}));
 if(candles.some(c=>![c.open,c.high,c.low,c.close].every(Number.isFinite)))throw new Error("Invalid candle values");
 const last=candles.at(-1),prev=candles.at(-2);const candleTime=Date.parse(last.time.replace(" ","T")+"Z");if(!Number.isFinite(candleTime)||Date.now()-candleTime>50*60*1000||candleTime>Date.now()+5*60*1000)throw new Error("Latest 15m candle is stale or has an invalid timestamp");
 return {symbol,provider,price:last.close,changePct:prev.close?(last.close-prev.close)/prev.close*100:0,candles,source:"Twelve Data",fetchedAt:now()};
}
const ema=(values,p)=>{const k=2/(p+1);let v=values.slice(0,p).reduce((a,b)=>a+b,0)/p;for(let i=p;i<values.length;i++)v=values[i]*k+v*(1-k);return v};
function rsi(values,p=14){let up=0,down=0;for(let i=values.length-p;i<values.length;i++){const d=values[i]-values[i-1];if(d>0)up+=d;else down-=d}const rs=(up/p)/((down||1e-9)/p);return 100-100/(1+rs)}
function analyze(snapshot){
 const c=snapshot.candles,cl=c.map(x=>x.close),last=c.at(-1),prev=c.at(-2);
 const fast=ema(cl,20),slow=ema(cl,50),momentum=rsi(cl),range=c.slice(-20,-1);
 const swingHigh=Math.max(...range.map(x=>x.high)),swingLow=Math.min(...range.map(x=>x.low));
 const bullSweep=last.low<swingLow&&last.close>swingLow,bearSweep=last.high>swingHigh&&last.close<swingHigh;
 const bullFvg=c.length>3&&c.at(-1).low>c.at(-3).high,bearFvg=c.length>3&&c.at(-1).high<c.at(-3).low;
 const trend=fast>slow?"BUY":fast<slow?"SELL":"WAIT";
 const direction=trend;
 const candleBull=last.close>last.open&&last.close>prev.high;
 const candleBear=last.close<last.open&&last.close<prev.low;
 const confirm=direction==="BUY"?candleBull||bullSweep:direction==="SELL"?candleBear||bearSweep:false;
 const fvg=direction==="BUY"?bullFvg:bearFvg;
 const rsiOk=direction==="BUY"?momentum>42&&momentum<72:momentum<58&&momentum>28;
 const score=(trend!=="WAIT"?25:0)+(confirm?25:0)+(fvg?10:0)+(rsiOk?15:0)+(Math.abs(fast-slow)/last.close>0.0005?10:0)+(direction==="BUY"&&last.close>(swingHigh+swingLow)/2?5:direction==="SELL"&&last.close<(swingHigh+swingLow)/2?5:0);
 if(direction==="WAIT"||score<65)return {valid:false,score,reason:"Trend, structure, timing or confirmation requirements were not met.",indicators:{ema20:fast,ema50:slow,rsi:momentum,swingHigh,swingLow,bullSweep,bearSweep,bullFvg,bearFvg}};
 const atr=c.slice(-14).reduce((s,x)=>s+(x.high-x.low),0)/14;
 const entry=last.close,dist=Math.max(atr*1.4,entry*0.001);
 const sl=direction==="BUY"?entry-dist:entry+dist;
 const risk=Math.abs(entry-sl);
 const targets=[1,1.8,2.6].map(r=>direction==="BUY"?entry+r*risk:entry-r*risk);
 return {valid:true,direction,score,grade:score>=85?"A":score>=75?"B+":"B",entry,sl,tp1:targets[0],tp2:targets[1],tp3:targets[2],reason:`15m trend ${trend}; EMA20/50 structure, RSI ${momentum.toFixed(1)}, ${confirm?"price-action confirmation":"no strong candle confirmation"}, ${fvg?"FVG present":"no fresh FVG"}.`,indicators:{ema20:fast,ema50:slow,rsi:momentum,swingHigh,swingLow,bullSweep,bearSweep,bullFvg,bearFvg,atr}};
}
async function aiReview(env,symbol,analysis){
 if(!env.OPENAI_API_KEY)return {approved:analysis.score>=70,reason:"Rule-based review; AI key not configured."};
 const prompt="Review this trading setup for obvious logical or risk errors. Do not invent market facts. Reply JSON only: {approved:boolean,reason:string}. Setup: "+JSON.stringify({symbol,...analysis});
 const res=await fetch("https://api.openai.com/v1/chat/completions",{method:"POST",headers:{"authorization":"Bearer "+env.OPENAI_API_KEY,"content-type":"application/json"},body:JSON.stringify({model:env.OPENAI_MODEL||"gpt-4o-mini",temperature:0,response_format:{type:"json_object"},messages:[{role:"system",content:"You are a cautious trading risk reviewer, not a signal generator."},{role:"user",content:prompt}]}),signal:AbortSignal.timeout(18000)});
 if(!res.ok)throw new Error("AI review service returned "+res.status);
 const d=await res.json();return JSON.parse(d.choices?.[0]?.message?.content||'{"approved":false,"reason":"No AI result"}');
}
async function saveSnapshot(env,s){
 await env.DB.prepare("INSERT INTO aster_market_cache(symbol,price,change_pct,source,fetched_at,candles_json) VALUES(?,?,?,?,?,?) ON CONFLICT(symbol) DO UPDATE SET price=excluded.price,change_pct=excluded.change_pct,source=excluded.source,fetched_at=excluded.fetched_at,candles_json=excluded.candles_json")
 .bind(s.symbol,s.price,s.changePct,s.source,s.fetchedAt,JSON.stringify(s.candles)).run();
}
async function runScan(env,source="manual"){
 const runId=id(),started=now();await env.DB.prepare("INSERT INTO aster_scan_runs(id,source,status,started_at) VALUES(?,?,?,?)").bind(runId,source,"RUNNING",started).run();
 const outcomes=[];
 try{
  for(const symbol of SYMBOLS){
   try{
    const snap=await marketSnapshot(env,symbol);await saveSnapshot(env,snap);
    const a=analyze(snap);if(!a.valid){outcomes.push({symbol,status:"WAIT",score:a.score,reason:a.reason});continue}
    const dupe=await env.DB.prepare("SELECT id FROM aster_signals WHERE symbol=? AND status IN ('ACTIVE','TP1 HIT','TP2 HIT') AND created_at>datetime('now','-8 hours') LIMIT 1").bind(symbol).first();
    if(dupe){outcomes.push({symbol,status:"SKIPPED_DUPLICATE"});continue}
    const review=await aiReview(env,symbol,a);if(!review.approved){outcomes.push({symbol,status:"REJECTED_BY_REVIEW",reason:review.reason});continue}
    const sid=id(),expiry=new Date(Date.now()+6*60*60*1000).toISOString();
    await env.DB.prepare("INSERT INTO aster_signals(id,symbol,direction,timeframe,entry,stop_loss,tp1,tp2,tp3,status,grade,confidence,rationale,analysis_json,entry_price,last_price,expires_at) VALUES(?,?,?,?,?,?,?,?,?,'ACTIVE',?,?,?,?,?,?,?)")
     .bind(sid,symbol,a.direction,"15m",a.entry,a.sl,a.tp1,a.tp2,a.tp3,a.grade,a.score,a.reason,JSON.stringify({indicators:a.indicators,review}),a.entry,snap.price,expiry).run();
    await env.DB.prepare("INSERT INTO aster_signal_events(id,signal_id,event_type,price) VALUES(?,?,?,?)").bind(id(),sid,"PUBLISHED",snap.price).run();
    outcomes.push({symbol,status:"PUBLISHED",signalId:sid,score:a.score});
    await sendTelegram(env,`ASTER SIGNAL · ${symbol} ${a.direction}\nEntry: ${a.entry}\nSL: ${a.sl}\nTP1: ${a.tp1}\nTP2: ${a.tp2}\nTP3: ${a.tp3}\nGrade: ${a.grade}`);
   }catch(e){outcomes.push({symbol,status:"ERROR",reason:e.message})}
  }
  const status=outcomes.some(x=>x.status==="PUBLISHED")?"COMPLETED":"NO_SETUP";
  await env.DB.prepare("UPDATE aster_scan_runs SET status=?,summary=?,finished_at=? WHERE id=?").bind(status,JSON.stringify(outcomes),now(),runId).run();
  return {runId,status,outcomes};
 }catch(e){await env.DB.prepare("UPDATE aster_scan_runs SET status='ERROR',summary=?,finished_at=? WHERE id=?").bind(e.message,now(),runId).run();throw e}
}
async function sendTelegram(env,text){if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID)return;try{await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({chat_id:env.TELEGRAM_CHAT_ID,text}),signal:AbortSignal.timeout(8000)})}catch(e){console.log("Telegram delivery failed",e.message)}}
async function trackSignals(env){
 const active=await env.DB.prepare("SELECT * FROM aster_signals WHERE status IN ('ACTIVE','TP1 HIT','TP2 HIT')").all();
 for(const s of active.results||[]){
  try{
   const snap=await marketSnapshot(env,s.symbol);await saveSnapshot(env,snap);const p=snap.price;
   const hit=(s.direction==="BUY"?p<=s.stop_loss:p>=s.stop_loss);
   const target=(n)=>s.direction==="BUY"?p>=s["tp"+n]:p<=s["tp"+n];
   let status=s.status,updates=[];
   if(hit){status="STOP LOSS";updates.push("STOP_LOSS")}
   else if(target(3)){status="TP3 HIT";if(!s.tp1_hit_at)updates.push("TP1_HIT");if(!s.tp2_hit_at)updates.push("TP2_HIT");if(!s.tp3_hit_at)updates.push("TP3_HIT")}
   else if(target(2)){status="TP2 HIT";if(!s.tp1_hit_at)updates.push("TP1_HIT");if(!s.tp2_hit_at)updates.push("TP2_HIT")}
   else if(target(1)&&!s.tp1_hit_at){status="TP1 HIT";updates.push("TP1_HIT")}
   if(new Date(s.expires_at)<new Date()&&status!=="TP3 HIT"&&status!=="STOP LOSS"){status="EXPIRED";updates.push("EXPIRED")}
   await env.DB.prepare("UPDATE aster_signals SET status=?,last_price=?,tp1_hit_at=CASE WHEN ?='TP1_HIT' THEN ? ELSE tp1_hit_at END,tp2_hit_at=CASE WHEN ?='TP2_HIT' THEN ? ELSE tp2_hit_at END,tp3_hit_at=CASE WHEN ?='TP3 HIT' THEN ? ELSE tp3_hit_at END,closed_at=CASE WHEN ? IN ('TP3 HIT','STOP LOSS','EXPIRED') THEN ? ELSE closed_at END WHERE id=?")
   .bind(status,p,updates.includes("TP1_HIT")?"TP1_HIT":"",now(),updates.includes("TP2_HIT")?"TP2_HIT":"",now(),status==="TP3 HIT"?"TP3 HIT":"",now(),status,now(),s.id).run();
   for(const ev of updates)await env.DB.prepare("INSERT INTO aster_signal_events(id,signal_id,event_type,price) VALUES(?,?,?,?)").bind(id(),s.id,ev,p).run();
  }catch(e){console.log("Tracker error",s.id,e.message)}
 }
}
async function api(req,env,ctx){
 const u=new URL(req.url),path=u.pathname,method=req.method;requireDb(env);
 const me=await currentUser(req,env);
 if(path==="/api/health"&&method==="GET"){
  let db="connected";try{await env.DB.prepare("SELECT 1").first()}catch{db="error"}
  return json({name:"ASTER SIGNAL",version:VERSION,status:"online",database:db,marketData:!!env.MARKET_DATA_API_KEY,ai:!!env.OPENAI_API_KEY,scanner:!!env.MARKET_DATA_API_KEY?"scheduled":"disabled_missing_provider",timestamp:now()});
 }
 if(path==="/api/auth/register"&&method==="POST"){
  const b=await body(req),email=String(b.email||"").trim().toLowerCase(),pw=String(b.password||"");
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||pw.length<10)return json({error:"Use a valid email and a password of at least 10 characters."},400);
  const count=await env.DB.prepare("SELECT COUNT(*) n FROM aster_users WHERE email=?").bind(email).first();if(count?.n)return json({error:"An account with this email already exists."},409);
  const uid=id(),expires=new Date(Date.now()+7*86400000).toISOString();
  await env.DB.prepare("INSERT INTO aster_users(id,email,password_hash,membership_status,membership_expires_at) VALUES(?,?,?,'trial',?)").bind(uid,email,await passwordHash(pw),expires).run();
  const token=b64(crypto.getRandomValues(new Uint8Array(32)));await env.DB.prepare("INSERT INTO aster_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(await digest(token),uid,new Date(Date.now()+7*86400000).toISOString()).run();
  await audit(env,uid,"REGISTER",email);return json({user:{id:uid,email,role:"user",membership_status:"trial",membership_expires_at:expires}},201,secureCookie(token,604800));
 }
 if(path==="/api/auth/login"&&method==="POST"){
  const b=await body(req),email=String(b.email||"").trim().toLowerCase(),pw=String(b.password||"");
  const tries=await env.DB.prepare("SELECT COUNT(*) n FROM aster_login_attempts WHERE email=? AND attempted_at>datetime('now','-15 minutes')").bind(email).first();
  if((tries?.n||0)>=8)return json({error:"Too many attempts. Try again later."},429);
  const user=await env.DB.prepare("SELECT * FROM aster_users WHERE email=?").bind(email).first();
  if(!user||user.status!=="active"||!(await verifyPassword(pw,user.password_hash))){
   await env.DB.prepare("INSERT INTO aster_login_attempts(email,attempted_at) VALUES(?,?)").bind(email,now()).run();return json({error:"Invalid email or password."},401);
  }
  await env.DB.prepare("DELETE FROM aster_login_attempts WHERE email=?").bind(email).run();
  const token=b64(crypto.getRandomValues(new Uint8Array(32)));await env.DB.prepare("INSERT INTO aster_sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(await digest(token),user.id,new Date(Date.now()+7*86400000).toISOString()).run();
  await audit(env,user.id,"LOGIN",email);return json({user:{id:user.id,email:user.email,role:user.role,membership_status:user.membership_status,membership_expires_at:user.membership_expires_at}},200,secureCookie(token,604800));
 }
 if(path==="/api/auth/logout"&&method==="POST"){const raw=cookie(req,"aster_session");if(raw)await env.DB.prepare("DELETE FROM aster_sessions WHERE token_hash=?").bind(await digest(raw)).run();return json({ok:true},200,clearCookie)}
 if(path==="/api/auth/me"&&method==="GET")return json({user:me});
 if(path==="/api/admin/bootstrap"&&method==="POST"){
  if(!env.ADMIN_BOOTSTRAP_KEY)return json({error:"Admin bootstrap is disabled until ADMIN_BOOTSTRAP_KEY is set."},503);
  const b=await body(req);if(b.key!==env.ADMIN_BOOTSTRAP_KEY)return json({error:"Invalid bootstrap key."},403);
  const admins=await env.DB.prepare("SELECT COUNT(*) n FROM aster_users WHERE role='admin'").first();if(admins?.n)return json({error:"An administrator already exists."},409);
  const email=String(b.email||"").trim().toLowerCase(),pw=String(b.password||"");if(!email||pw.length<12)return json({error:"Valid email and 12+ character password required."},400);
  const uid=id();await env.DB.prepare("INSERT INTO aster_users(id,email,password_hash,role,membership_status) VALUES(?,?,?,'admin','lifetime')").bind(uid,email,await passwordHash(pw)).run();
  await audit(env,uid,"ADMIN_BOOTSTRAP",email);return json({ok:true,message:"Admin created. Sign in normally."},201);
 }
 if(path.startsWith("/api/")&&!me&&!(path==="/api/markets"||path==="/api/signals"||path==="/api/performance"))return json({error:"Authentication required."},401);
 if(path==="/api/markets"&&method==="GET"){
  const rows=await env.DB.prepare("SELECT symbol,price,change_pct,source,fetched_at FROM aster_market_cache ORDER BY symbol").all();
  return json({markets:rows.results||[],providerConfigured:!!env.MARKET_DATA_API_KEY});
 }
 if(path==="/api/markets/candles"&&method==="GET"){
  const symbol=String(u.searchParams.get("symbol")||"XAUUSD").toUpperCase();if(!SYMBOLS.includes(symbol))return json({error:"Unsupported symbol."},400);
  const row=await env.DB.prepare("SELECT symbol,price,change_pct,source,fetched_at,candles_json FROM aster_market_cache WHERE symbol=?").bind(symbol).first();
  if(!row)return json({symbol,candles:[],error:"No cached market candles. Run a verified scan first."},404);
  let candles=[];try{candles=JSON.parse(row.candles_json||"[]")}catch{}
  return json({symbol,price:row.price,changePct:row.change_pct,source:row.source,fetchedAt:row.fetched_at,candles});
 }
 if(path==="/api/signals"&&method==="GET"){
  const status=u.searchParams.get("status"),sql="SELECT id,symbol,direction,timeframe,entry,stop_loss,tp1,tp2,tp3,status,grade,confidence,rationale,last_price,created_at,expires_at FROM aster_signals "+(status?"WHERE status=? ":"")+"ORDER BY created_at DESC LIMIT 100";
  const r=status?await env.DB.prepare(sql).bind(status).all():await env.DB.prepare(sql).all();return json({signals:r.results||[]});
 }
 if(path==="/api/scan"&&method==="POST"){
  if(!me)return json({error:"Sign in to scan."},401);
  if(!env.MARKET_DATA_API_KEY)return json({error:"Market data provider is not configured. Scanner remains safely disabled."},503);
  const recent=await env.DB.prepare("SELECT started_at FROM aster_scan_runs WHERE started_at>datetime('now','-4 minutes') ORDER BY started_at DESC LIMIT 1").first();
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
  const r=await env.DB.prepare("SELECT COUNT(*) total,SUM(status='TP1 HIT' OR status='TP2 HIT' OR status='TP3 HIT') tp1,SUM(status='TP2 HIT' OR status='TP3 HIT') tp2,SUM(status='TP3 HIT') tp3,SUM(status='STOP LOSS') stop_loss FROM aster_signals WHERE status IN ('TP1 HIT','TP2 HIT','TP3 HIT','STOP LOSS')").first();
  return json(r||{total:0,tp1:0,tp2:0,tp3:0,stop_loss:0});
 }
 if(path==="/api/admin/users"&&method==="GET"){
  if(!isAdmin(me))return json({error:"Admin only."},403);
  const r=await env.DB.prepare("SELECT id,email,role,status,membership_status,membership_expires_at,created_at FROM aster_users ORDER BY created_at DESC LIMIT 200").all();return json({users:r.results||[]});
 }
 if(path==="/api/admin/users"&&method==="PATCH"){
  if(!isAdmin(me))return json({error:"Admin only."},403);
  const b=await body(req);if(!b.id)return json({error:"User id required."},400);
  const sets=[],vals=[];for(const k of ["role","status","membership_status","membership_expires_at"]){if(b[k]!==undefined){sets.push(k+"=?");vals.push(b[k])}}
  if(!sets.length)return json({error:"No changes provided."},400);
  if(b.role!==undefined&&!["user","admin"].includes(b.role))return json({error:"Invalid role."},400);
  if(b.status!==undefined&&!["active","suspended"].includes(b.status))return json({error:"Invalid account status."},400);
  if(b.membership_status!==undefined&&!["trial","active","expired","lifetime","suspended"].includes(b.membership_status))return json({error:"Invalid membership status."},400);
  if(b.membership_expires_at!==undefined&&b.membership_expires_at!==null&&!Number.isFinite(Date.parse(b.membership_expires_at)))return json({error:"Invalid membership expiry date."},400);
  vals.push(b.id);await env.DB.prepare("UPDATE aster_users SET "+sets.join(",")+",updated_at=? WHERE id=?").bind(...vals.slice(0,-1),now(),vals.at(-1)).run();
  await audit(env,me.id,"USER_UPDATED",JSON.stringify(b));return json({ok:true});
 }
 if(path==="/api/admin/signals"&&method==="POST"){
  if(!isAdmin(me))return json({error:"Admin only."},403);
  const b=await body(req),symbol=String(b.symbol||"");if(!SYMBOLS.includes(symbol)||!["BUY","SELL"].includes(b.direction))return json({error:"Invalid symbol or direction."},400);
  const nums=["entry","stop_loss","tp1","tp2","tp3"].map(k=>Number(b[k]));if(nums.some(x=>!Number.isFinite(x)||x<=0))return json({error:"All prices must be positive numbers."},400);
  const [entry,sl,t1,t2,t3]=nums;if((b.direction==="BUY"&&!(sl<entry&&entry<t1&&t1<t2&&t2<t3))||(b.direction==="SELL"&&!(sl>entry&&entry>t1&&t1>t2&&t2>t3)))return json({error:"Price levels are inconsistent with direction."},400);
  const sid=id();await env.DB.prepare("INSERT INTO aster_signals(id,symbol,direction,timeframe,entry,stop_loss,tp1,tp2,tp3,status,grade,confidence,rationale,analysis_json,entry_price,last_price,expires_at) VALUES(?,?,?,?,?,?,?,?,?,'ACTIVE',?,?,?,?,?,?,?)").bind(sid,symbol,b.direction,String(b.timeframe||"15m"),entry,sl,t1,t2,t3,String(b.grade||"MANUAL"),Math.min(100,Math.max(0,Number(b.confidence)||0)),String(b.rationale||"Admin published").slice(0,1200),"{}",entry,entry,new Date(Date.now()+6*3600000).toISOString()).run();
  await audit(env,me.id,"SIGNAL_CREATED",sid);return json({ok:true,id:sid},201);
 }
 return json({error:"Not found."},404);
}
export default {
 async fetch(req,env,ctx){
  const url=new URL(req.url);
  if(url.pathname.startsWith("/api/")){
   if(!env.DB)return json({error:"Database binding unavailable."},503);
   if(!["GET","HEAD","OPTIONS"].includes(req.method)){
    const origin=req.headers.get("origin");if(origin&&origin!==url.origin)return json({error:"Cross-origin request blocked."},403);
   }
   try{return await api(req,env,ctx)}catch(e){console.error("API error",e);return json({error:e.message||"Internal server error."},500)}
  }
  return env.ASSETS.fetch(req);
 },
 async scheduled(event,env,ctx){
  if(!env.DB||!env.MARKET_DATA_API_KEY){console.log("Scanner skipped: database or market provider not configured.");return}
  ctx.waitUntil((async()=>{try{await trackSignals(env);const recent=await env.DB.prepare("SELECT started_at FROM aster_scan_runs WHERE started_at>datetime('now','-12 minutes') LIMIT 1").first();if(!recent)await runScan(env,"cron")}catch(e){console.error("Scheduled scanner failed",e)}})());
 }
};
