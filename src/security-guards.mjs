const PUSH_HOSTS=new Set(["fcm.googleapis.com","updates.push.services.mozilla.com","push.services.mozilla.com","web.push.apple.com","notify.windows.com"]);
export function validateCredentials(email,password,{minimum=10,maximum=128}={}){
 const e=String(email||"").trim().toLowerCase(),p=String(password||"");
 if(e.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))return {ok:false,reason:"Use a valid email address."};
 if(p.length<minimum||p.length>maximum)return {ok:false,reason:\`Password must be between \${minimum} and \${maximum} characters.\`};
 return {ok:true,email:e,password:p};
}
export function validatePushEndpoint(value){
 try{
  const u=new URL(String(value||""));
  return u.protocol==="https:"&&u.port===""&&!u.username&&!u.password&&!u.hash&&PUSH_HOSTS.has(u.hostname)&&u.href.length<=2048;
 }catch{return false}
}
export function isSameOriginMutation(origin,requestOrigin,fetchSite){
 if(fetchSite==="cross-site")return false;
 if(origin&&origin!==requestOrigin)return false;
 return true;
}
export function securityHeaders(headers){
 const out=new Headers(headers);
 out.set("X-Content-Type-Options","nosniff");
 out.set("X-Frame-Options","DENY");
 out.set("Referrer-Policy","strict-origin-when-cross-origin");
 out.set("Permissions-Policy","camera=(), microphone=(), geolocation=()");
 out.set("Cross-Origin-Resource-Policy","same-origin");
 return out;
}
