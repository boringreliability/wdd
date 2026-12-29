import test from "node:test";
import assert from "node:assert/strict";
import {authorizeDelivery,readPolicy} from "./commands/delivery-policy.js";

test("manual default independent of reviewer mode and environment",()=>{
  process.env.WDD_MERGE_POLICY="after_acceptance";
  try {
    assert.equal(readPolicy({}),"manual");
    assert.equal(readPolicy({merge_policy:"manual",approval:{mode:"recorded"}}),"manual");
  } finally {delete process.env.WDD_MERGE_POLICY;}
});
test("matching project and versioned mandate permit only their intended route",()=>{
  const opt={merge_policy:"after_acceptance"};
  for(const [action,source,target] of [["correction","fix","epic"],["release","epic","main"]]){
    const grant={version:1, policy:"after_acceptance",repository:"team/repo",main:"main",epicBranch:"epic",source,target,action};
    assert.deepEqual(authorizeDelivery(opt,opt,grant,{...grant}),grant);
  }
});
