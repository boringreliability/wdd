import test from "node:test";
import assert from "node:assert/strict";
import {authorizeDelivery, readPolicy} from "./commands/delivery-policy.js";

const opt = {merge_policy:"after_acceptance"};
const grant = {version:1, policy:"after_acceptance", repository:"team/repo", main:"main",
  epicBranch:"epic", source:"fix", target:"epic", action:"correction"};
for(const [name, trusted, proposed, mandate, request] of [
  ["source only",{},opt,grant,grant],
  ["manual despite overrides",{merge_policy:"manual",flag:true},opt,grant,grant],
  ["policy changed",opt,{},grant,grant],
  ["version mismatch",opt,opt,{...grant,version:2},grant],
  ["wrong repo",opt,opt,grant,{...grant,repository:"other/repo"}],
  ["wrong source",opt,opt,grant,{...grant,source:"fork"}],
  ["wrong action",opt,opt,grant,{...grant,action:"release"}],
  ["invalid mandate",opt,opt,null,grant],
  ["correction to main",opt,opt,{...grant,target:"main"},{...grant,target:"main"}],
  ["alias main",opt,opt,{...grant,epicBranch:"main",target:"main"},{...grant,epicBranch:"main",target:"main"}],
  ["release from fix",opt,opt,{...grant,action:"release",target:"main"},{...grant,action:"release",target:"main"}],
] as const) test(name,()=>{
  let writes=0;
  assert.throws(()=>{ authorizeDelivery(trusted,proposed,mandate,request); writes++; },/policy|authority|scope/i);
  assert.equal(writes,0);
});

test("corrupt config fails closed",()=>{
  for (const bad of [null,[],false,"manual",{merge_policy:""},{merge_policy:null}])
    assert.throws(()=>readPolicy(bad),/policy/);
});
