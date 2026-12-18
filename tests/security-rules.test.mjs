import test from "node:test";
import assert from "node:assert/strict";
import { accountChangeBlockReason } from "../src/security-rules.mjs";

const admin={id:"admin-1",role:"admin",status:"active"};
const user={id:"user-1",role:"user",status:"active"};

test("blocks an administrator from removing their own admin access",()=>{
  assert.match(accountChangeBlockReason(admin,admin,{role:"user"},1),/cannot remove administrator/);
});

test("blocks suspending the only active administrator",()=>{
  assert.match(accountChangeBlockReason(user,admin,{status:"suspended"},1),/at least one active administrator/i);
});

test("allows demoting an administrator when another active administrator remains",()=>{
  assert.equal(accountChangeBlockReason(user,admin,{role:"user"},2),null);
});

test("allows ordinary membership updates for a user",()=>{
  assert.equal(accountChangeBlockReason(admin,user,{membership_status:"expired"},1),null);
});

test("allows suspending a non-admin user",()=>{
  assert.equal(accountChangeBlockReason(admin,user,{status:"suspended"},1),null);
});

test("rejects a missing target record",()=>{
  assert.equal(accountChangeBlockReason(admin,null,{status:"suspended"},1),"User not found.");
});
