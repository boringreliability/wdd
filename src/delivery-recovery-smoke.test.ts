import test from "node:test";
import assert from "node:assert/strict";
import {setup,api} from "./delivery-recovery-test.test.js";

test("reconcile another actor's exact merge under a later target tip",async t=>{
  const f=await setup(t),a=await api();
  assert.throws(()=>f.run(s=>{if(s==="intent")throw Error("interrupted");}),/interrupted/);
  const intent=a.status(f.root);
  const other=f.git("commit-tree",intent.tree,"-p",f.target,"-p",f.head,"-m","external merge");
  assert.notEqual(other,intent.merge);
  f.git("update-ref","refs/heads/main",other,f.target);
  const later=f.move("main","target-only","later");
  const result=a.deliver(f.input,"resume",s=>{if(s==="intent"||s==="submitted")assert.fail("duplicate submit");});
  assert.equal(result.actual,other);assert.equal(result.phase,"verified");
  assert.equal(f.runs(),"xx");assert.equal(f.tip(),later);
});
test("pre-submit restart refreshes correction against moved target",async t=>{
  const f=await setup(t,true),a=await api();
  assert.throws(()=>f.run(s=>{if(s==="intent")throw Error("before");}),/before/);
  const old=a.status(f.root);const target=f.move("epic","target-only","y");
  const result=a.deliver(f.input,"resume");assert.equal(result.phase,"verified");
  assert.notEqual(result.id,old.id);assert.equal(result.target,target);assert.equal(result.source,f.head);
  assert.equal(f.runs(),"xyy");assert.equal(f.git("show","-s","--format=%P",f.tip()),target+" "+f.head);
  assert.equal(f.git("show",f.tip()+":app"),"ok");
});
