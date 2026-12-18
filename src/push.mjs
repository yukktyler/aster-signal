const enc=new TextEncoder();
const b64u=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const unb64u=s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
async function hmac(key,data){const k=await crypto.subtle.importKey("raw",key,{name:"HMAC",hash:"SHA-256"},false,["sign"]);return new Uint8Array(await crypto.subtle.sign("HMAC",k,data))}
async function expand(prk,info,length){let out=new Uint8Array(),prev=new Uint8Array(),i=1;while(out.length<length){const input=new Uint8Array(prev.length+info.length+1);input.set(prev);input.set(info,prev.length);input[input.length-1]=i++;prev=await hmac(prk,input);const joined=new Uint8Array(out.length+prev.length);joined.set(out);joined.set(prev,out.length);out=joined}return out.slice(0,length)}
async function vapidToken(endpoint,env){
 const pub=unb64u(env.VAPID_PUBLIC_KEY),priv=unb64u(env.VAPID_PRIVATE_KEY);
 if(pub.length!==65||priv.length!==32)throw new Error("VAPID keys must be an uncompressed P-256 public key and 32-byte private key.");
 const jwk={kty:"EC",crv:"P-256",x:b64u(pub.slice(1,33)),y:b64u(pub.slice(33,65)),d:b64u(priv),ext:true,key_ops:["sign"]};
 const key=await crypto.subtle.importKey("jwk",jwk,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
 const aud=new URL(endpoint).origin,header=b64u(enc.encode(JSON.stringify({typ:"JWT",alg:"ES256"})));
 const payload=b64u(enc.encode(JSON.stringify({aud,exp:Math.floor(Date.now()/1000)+43200,sub:env.VAPID_SUBJECT||"mailto:admin@aster-signal.app"})));
 const input=header+"."+payload;
 const sig=await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,enc.encode(input));
 return "vapid t="+input+"."+b64u(sig)+", k="+env.VAPID_PUBLIC_KEY;
}
export async function sendWebPush(subscription,payload,env){
 const endpoint=subscription.endpoint,uaPub=unb64u(subscription.keys.p256dh),auth=unb64u(subscription.keys.auth);
 if(uaPub.length!==65||auth.length!==16)throw new Error("Invalid push subscription keys.");
 const pair=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
 const asPub=new Uint8Array(await crypto.subtle.exportKey("raw",pair.publicKey));
 const uaKey=await crypto.subtle.importKey("raw",uaPub,{name:"ECDH",namedCurve:"P-256"},false,[]);
 const shared=new Uint8Array(await crypto.subtle.deriveBits({name:"ECDH",public:uaKey},pair.privateKey,256));
 const prkKey=await hmac(auth,shared);
 const prefix=enc.encode("WebPush: info\0"),info=new Uint8Array(prefix.length+uaPub.length+asPub.length);
 info.set(prefix);info.set(uaPub,prefix.length);info.set(asPub,prefix.length+uaPub.length);
 const ikm=await expand(prkKey,info,32),salt=crypto.getRandomValues(new Uint8Array(16));
 const prk=await hmac(salt,ikm),cek=await expand(prk,enc.encode("Content-Encoding: aes128gcm\0"),16),nonce=await expand(prk,enc.encode("Content-Encoding: nonce\0"),12);
 const plain=enc.encode(JSON.stringify(payload)),padded=new Uint8Array(plain.length+1);padded.set(plain);padded[plain.length]=2;
 const aes=await crypto.subtle.importKey("raw",cek,{name:"AES-GCM"},false,["encrypt"]);
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,tagLength:128},aes,padded));
 const body=new Uint8Array(16+4+1+asPub.length+cipher.length);body.set(salt,0);new DataView(body.buffer).setUint32(16,4096);body[20]=asPub.length;body.set(asPub,21);body.set(cipher,21+asPub.length);
 const authorization=await vapidToken(endpoint,env);
 const response=await fetch(endpoint,{method:"POST",headers:{Authorization:authorization,"Content-Encoding":"aes128gcm","Content-Type":"application/octet-stream","TTL":"86400","Urgency":"high"},body,signal:AbortSignal.timeout(10000)});
 if(response.status===404||response.status===410)throw Object.assign(new Error("Push subscription expired."),{status:response.status});
 if(!response.ok)throw Object.assign(new Error("Push service returned "+response.status),{status:response.status});
 return {sent:true};
}
