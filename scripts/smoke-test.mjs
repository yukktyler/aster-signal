#!/usr/bin/env node
// Read-only production smoke test for an already deployed ASTER SIGNAL Worker.
const base=String(process.argv[2]||"").replace(/\/+$/,"");
if(!base||!/^https:\/\//i.test(base)){
 console.error("Usage: node scripts/smoke-test.mjs https://YOUR-ASTER-WORKER-URL");
 process.exit(2);
}
const checks=[];
async function request(path,options={}){
 const response=await fetch(base+path,{redirect:"manual",signal:AbortSignal.timeout(12000),...options});
 return response;
}
async function check(name,fn){
 try{const detail=await fn();checks.push({name,ok:true,detail});console.log("PASS  "+name+(detail?" — "+detail:""))}
 catch(e){checks.push({name,ok:false,detail:e.message});console.error("FAIL  "+name+" — "+e.message)}
}
await check("Worker health and D1 connection",async()=>{
 const r=await request("/api/health");if(!r.ok)throw Error("HTTP "+r.status);
 const d=await r.json();if(d.status!=="online"||d.database!=="connected"||d.schema!=="ready")throw Error(JSON.stringify({status:d.status,database:d.database,schema:d.schema}));
 return "version "+d.version+", core schema ready";
});
await check("Market API responds safely",async()=>{
 const r=await request("/api/markets");if(!r.ok)throw Error("HTTP "+r.status);
 const d=await r.json();if(!Array.isArray(d.markets))throw Error("markets array missing");
 return d.markets.length+" cached symbols";
});
await check("Protected API rejects anonymous access",async()=>{
 const r=await request("/api/admin/delivery");if(r.status!==401)throw Error("Expected HTTP 401, received "+r.status);
 return "HTTP 401 as expected";
});
await check("Manifest and all declared app icons",async()=>{
 const r=await request("/manifest.webmanifest");if(!r.ok)throw Error("manifest HTTP "+r.status);
 const manifest=await r.json();if(!Array.isArray(manifest.icons)||!manifest.icons.length)throw Error("manifest icons missing");
 const paths=[...new Set(manifest.icons.map(x=>x.src).filter(x=>typeof x==="string"&&x.startsWith("/")))];
 for(const path of paths){const icon=await request(path);if(!icon.ok)throw Error(path+" HTTP "+icon.status)}
 return paths.length+" declared icon(s) served";
});
for(const path of ["/","/manifest.webmanifest","/sw.js","/aster-mark.svg","/aster-mask.svg","/aster-icon-192.png","/apple-touch-icon.png"]){
 await check("Static asset "+path,async()=>{
  const r=await request(path);if(!r.ok)throw Error("HTTP "+r.status);
  const body=await r.text();if(!body.length)throw Error("empty response");
  if(path==="/"&&!body.toLowerCase().includes("aster"))throw Error("unexpected document content");
  return r.headers.get("content-type")||"served";
 });
}
await check("Baseline security headers",async()=>{
 const r=await request("/api/health");
 const required=["x-content-type-options","x-frame-options","referrer-policy","permissions-policy","cross-origin-resource-policy"];
 const missing=required.filter(k=>!r.headers.get(k));if(missing.length)throw Error("Missing: "+missing.join(", "));
 return "5 headers present";
});
const failed=checks.filter(x=>!x.ok).length;
console.log("\nASTER SIGNAL smoke test: "+(checks.length-failed)+"/"+checks.length+" passed");
if(failed)process.exitCode=1;
