import test from "node:test";
import assert from "node:assert/strict";
import {validateCredentials,validatePassword,validateUsername,validatePushEndpoint,isSameOriginMutation,securityHeaders} from "../src/security-guards.mjs";

test("normalizes valid email and accepts a strong password",()=>{
 const r=validateCredentials(" USER@example.com ","a-secure-password");
 assert.equal(r.ok,true);assert.equal(r.email,"user@example.com");
});
test("rejects malformed or oversized credentials",()=>{
 assert.equal(validateCredentials("not-an-email","long-enough-password").ok,false);
 assert.equal(validateCredentials("a@b.co","x".repeat(129)).ok,false);
 assert.equal(validateCredentials("a@b.co","1234567").ok,false);
 assert.equal(validateCredentials("a@b.co","12345678").ok,true);
});
test("accepts only exact HTTPS push service hosts",()=>{
 assert.equal(validatePushEndpoint("https://fcm.googleapis.com/fcm/send/test"),true);
 assert.equal(validatePushEndpoint("https://web.push.apple.com/test"),true);
 assert.equal(validatePushEndpoint("http://fcm.googleapis.com/test"),false);
 assert.equal(validatePushEndpoint("https://evil.fcm.googleapis.com/test"),false);
 assert.equal(validatePushEndpoint("https://fcm.googleapis.com:8443/test"),false);
 assert.equal(validatePushEndpoint("https://user@fcm.googleapis.com/test"),false);
});
test("blocks cross-origin mutations and permits same-origin requests",()=>{
 assert.equal(isSameOriginMutation("https://evil.example","https://app.example","cross-site"),false);
 assert.equal(isSameOriginMutation("https://evil.example","https://app.example","same-site"),false);
 assert.equal(isSameOriginMutation("https://app.example","https://app.example","same-origin"),true);
 assert.equal(isSameOriginMutation(null,"https://app.example","same-origin"),true);
});
test("adds baseline browser security headers",()=>{
 const h=securityHeaders(new Headers({"content-type":"text/html"}));
 assert.equal(h.get("X-Content-Type-Options"),"nosniff");
 assert.equal(h.get("X-Frame-Options"),"DENY");
 assert.equal(h.get("Referrer-Policy"),"strict-origin-when-cross-origin");
});

test("validates case-insensitive username format",()=>{
 assert.deepEqual(validateUsername("Trader_01"),{ok:true,username:"trader_01"});
 assert.equal(validateUsername("ab").ok,false);
 assert.equal(validateUsername("bad name").ok,false);
 assert.equal(validateUsername("name@example.com").ok,false);
});

test("validates username-only password credentials",()=>{
 assert.equal(validatePassword("12345678").ok,true);
 assert.equal(validatePassword("short").ok,false);
 assert.equal(validatePassword("x".repeat(129)).ok,false);
});
