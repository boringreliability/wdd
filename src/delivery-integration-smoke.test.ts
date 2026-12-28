import {test} from "node:test";
import assert from "node:assert/strict";
import {project,load} from "./delivery-integration-test.test.js";

for(const correction of [false,true])test("isolated two-parent guarded merge correction="+correction,async t=>{
  const f=await project(t,correction);const api=await load();
  if(correction)assert.throws(()=>api.prepare({...f.input,grant:{...f.grant,target:"main"}}),/scope|authority|route/);
  const plan=await f.plan();let intended="";
  const merged=api.coordinateMerge(plan,(oid:string)=>{
    assert.equal(f.git("rev-parse",f.grant.target),f.target);intended=oid;
  });
  assert.equal(merged,intended);
  assert.equal(f.git("rev-parse",f.grant.target),merged);
  assert.equal(f.git("show","-s","--format=%P",merged),f.target+" "+f.head);
  assert.equal(f.git("rev-parse",merged+"^{tree}"),plan.tree);
  assert.equal(f.git("show",merged+":target-only"),"x");
  assert.equal(f.git("show",merged+":app"),"ok");
  assert.equal(f.git("status","--porcelain"),"");
});
