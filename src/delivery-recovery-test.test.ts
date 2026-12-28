import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {existsSync,writeFileSync,chmodSync,mkdirSync,unlinkSync} from "node:fs";
import {join,resolve} from "node:path";
import {project} from "./delivery-integration-test.test.js";
import {prepare,coordinateMerge} from "./commands/delivery-integration.js";

export const api=()=>import("./commands/delivery.js");
export const journal="refs/wdd/delivery";
export async function setup(t:TestContext,correction=false){
  const f=await project(t,correction);
  const extended=existsSync("src/commands/delivery.ts")?await api():null;
  if(extended)extended.initialize(f.root);
  const run=(hook?:(stage:string)=>void)=>{
    if(extended)return extended.deliver(f.input,"run",hook);
    // Previous guarded merge performs the write. Observe its real durability and post checks.
    const plan=prepare(f.input);
    const merge=coordinateMerge(plan,()=>{hook?.("intent");});
    hook?.("submitted");
    return {merge};
  };
  const path=resolve(f.root,"../hooks/post-checkout");
  const fail=()=>{
    mkdirSync(resolve(f.root,"../hooks"),{recursive:true});
    f.git("config","core.hooksPath",resolve(f.root,"../hooks"));
    writeFileSync(path,"#!/bin/sh\ntouch bad-target\n");chmodSync(path,0o755);
  };
  const restore=()=>unlinkSync(path);
  return {...f,run,fail,restore,tip:()=>f.git("rev-parse",f.grant.target)};
}

if(process.argv[1]?.endsWith("delivery-recovery-test.test.ts")){
  test("lost reply after real ref transaction must leave durable intent and resume once",async t=>{
    const f=await setup(t);let before="";
    assert.throws(()=>f.run(stage=>{
      if(stage==="intent")before=f.tip();
      if(stage==="submitted")throw Error("lost reply");
    }),/lost reply/);
    const merged=f.tip();
    assert.equal(before,f.target);assert.equal(f.git("show","-s","--format=%P",merged),f.target+" "+f.head);
    assert.ok(f.git("for-each-ref","--format=%(objectname)",journal),
      "RED_DELIVERY_RECOVERY missing journal after committed merge");
    const a=await api(),intent=a.status(f.root);
    assert.equal(intent.phase,"intent");assert.equal(intent.merge,merged);
    assert.equal(intent.source,f.head);assert.equal(intent.target,f.target);
    assert.equal(intent.tree,f.git("rev-parse",merged+"^{tree}"));assert.equal(intent.pr,7);
    assert.equal(intent.repository,f.grant.repository);assert.ok(intent.id);assert.equal(intent.check.passed,1);
    const result=a.deliver(f.input,"resume",()=>assert.fail("no resubmit"));
    assert.equal(result.phase,"verified");assert.equal(result.actual,merged);assert.equal(result.id,intent.id);
    assert.equal(f.tip(),merged);assert.equal(f.runs(),"xx");assert.equal(result.post.passed,1);
    assert.equal(a.deliver(f.input,"resume").actual,merged);assert.equal(f.runs(),"xx");
  });
  test("actual merged commit must be retested after submission",async t=>{
    const f=await setup(t);const result=f.run();
    assert.equal(f.tip(),result.merge);
    assert.equal(f.runs(),"xx","RED_DELIVERY_RECOVERY missing post-merge integration");
    assert.equal((await api()).status(f.root).phase,"verified");
  });
}
