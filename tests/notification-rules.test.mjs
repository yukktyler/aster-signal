import test from "node:test";
import assert from "node:assert/strict";
import { notificationAllowed, summarizeDelivery } from "../src/notification-rules.mjs";

test("global administrator switch blocks every push category",()=>{
 assert.equal(notificationAllowed({push_enabled:1,new_signal:1,target_updates:1},"NEW_SIGNAL",false),false);
});
test("new signal respects the new signal preference",()=>{
 assert.equal(notificationAllowed({push_enabled:1,new_signal:0,target_updates:1},"NEW_SIGNAL"),false);
 assert.equal(notificationAllowed({push_enabled:1,new_signal:1,target_updates:0},"NEW_SIGNAL"),true);
});
test("target events respect target update preference",()=>{
 assert.equal(notificationAllowed({push_enabled:1,new_signal:1,target_updates:0},"TP1_HIT"),false);
 assert.equal(notificationAllowed({push_enabled:1,new_signal:0,target_updates:1},"TP1_HIT"),true);
});
test("global user preference disables all push messages",()=>{
 assert.equal(notificationAllowed({push_enabled:0,new_signal:1,target_updates:1},"NEW_SIGNAL"),false);
});
test("missing preferences default to enabled",()=>{
 assert.equal(notificationAllowed(null,"TP2_HIT"),true);
});
test("delivery summaries count sent, failed and skipped outcomes",()=>{
 assert.deepEqual(summarizeDelivery([{status:"SENT",total:3},{status:"FAILED",total:2},{status:"SKIPPED",total:4}]),{SENT:3,FAILED:2,SKIPPED:4,total:9});
});

test("TP1 through TP5, stop-loss and expiry share the target update preference",()=>{
 for(const event of ["TP1_HIT","TP2_HIT","TP3_HIT","TP4_HIT","TP5_HIT","STOP_LOSS","EXPIRED"]){
  assert.equal(notificationAllowed({push_enabled:1,new_signal:1,target_updates:0},event),false,event);
  assert.equal(notificationAllowed({push_enabled:1,new_signal:0,target_updates:1},event),true,event);
 }
});
