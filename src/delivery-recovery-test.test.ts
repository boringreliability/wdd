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
    const result=a.deliver(f.input,"resume",s=>{if(s==="intent"||s==="submitted")assert.fail("no resubmit");});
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

import {reviewCommand} from "./commands/review.js";
export async function revise(f:Awaited<ReturnType<typeof setup>>,note:string){
  f.put(".wdd/PROGRESS.md",note);f.commit();
  await reviewCommand(f.root,["run","demo","integration"]);await f.owner("accept");return f.commit();
}
if(process.argv[1]?.endsWith("delivery-recovery-test.test.ts")){
  test("verified merge lost on main must persist a project block even for an unrelated correction",async t=>{
    const f=await setup(t),a=await api();const done=f.run();
    f.git("update-ref","refs/heads/main",f.target,done.actual);
    const correction={...f.input,epic:"other",grant:{...f.grant,source:"fix",target:"epic",action:"correction"}};
    assert.throws(()=>a.deliver(correction,"run"));
    const state=a.status(f.root);
    assert.equal(state.phase,"blocked","RED_DELIVERY_RECOVERY verified main loss not persisted across targets");
    assert.equal(state.actual,done.actual);assert.match(state.reason,/history/);assert.ok(state.recovery);
    assert.throws(()=>a.deliver(f.input,"run"),/blocked/);assert.equal(f.tip(),f.target);
  });
  test("interrupted unmerged intent must allow freshly accepted source through the gate",async t=>{
    const f=await setup(t),a=await api();
    assert.throws(()=>f.run(s=>{if(s==="intent")throw Error("interrupt");}),/interrupt/);
    const old=a.status(f.root),fresh=await revise(f,"new delivery");
    let result;
    try{result=a.deliver(f.input,"resume");}catch(e){
      if(!String(e).includes("pending source changed"))throw e;
      assert.fail("RED_DELIVERY_RECOVERY fresh verified source is permanently blocked");
    }
    assert.equal(result.phase,"verified");assert.equal(result.source,fresh);assert.notEqual(result.id,old.id);
    assert.equal(f.git("show","-s","--format=%P",result.actual),f.target+" "+fresh);
    assert.equal(f.git("rev-list","--count",f.target+"..main","--first-parent"),"1");
  });
}

if(process.argv[1]?.endsWith("delivery-recovery-test.test.ts")){
  for(const window of ["intent","submitted"])test("restore blocked "+window+" without duplicate submission",async t=>{
    const f=await setup(t),a=await api();
    assert.throws(()=>f.run(s=>{if(s===window)throw Error("interrupt");}),/interrupt/);
    const tip=f.tip();
    f.git("update-ref","refs/heads/main",f.target+"^",tip);
    assert.throws(()=>a.deliver(f.input,"resume"),/blocked/);
    assert.equal(a.status(f.root).phase,"blocked");
    f.git("update-ref","refs/heads/main",tip);
    let result;
    try{result=a.deliver(f.input,"recheck");}catch(e){
      if(!String(e).includes("project blocked, recheck required"))throw e;
      assert.fail("RED_DELIVERY_RECOVERY restored intent cannot be reconciled");
    }
    if(window==="intent"){
      assert.equal(result.phase,"intent");assert.equal(f.tip(),tip);
      result=a.deliver(f.input,"resume");
    }else assert.equal(result.actual,tip);
    assert.equal(result.phase,"verified");
    assert.equal(f.git("rev-list","--count",f.target+"..main","--first-parent"),"1");
  });
}

if(process.argv[1]?.endsWith("delivery-recovery-test.test.ts"))test("first parent after external fast-forward is not a merged source",async t=>{
  const f=await setup(t),a=await api();
  f.git("update-ref","refs/heads/main",f.target+"^",f.target);
  assert.throws(()=>f.run(s=>{if(s==="intent")throw Error("stop");}),/stop/);
  const old=a.status(f.root);
  f.git("update-ref","refs/heads/main",f.head,old.target);
  assert.throws(()=>a.deliver(f.input,"resume"),/blocked/);
  const source=await revise(f,"owner repair");
  const fixed=f.git("commit-tree",source+"^{tree}","-p",f.head,"-p",source,"-m","repair");
  f.git("update-ref","refs/heads/main",fixed,f.head);
  assert.throws(()=>a.deliver(f.input,"recheck"),/blocked|unknown/);
  assert.equal(a.status(f.root).actual,undefined,"RED_DELIVERY_RECOVERY misidentified repair as original merge");
  const request={attempt:old.id,revision:fixed,actor:"dennis"};
  assert.throws(()=>a.recover({...f.input,epic:"other"},request),/attempt|epic/);
  const done=a.recover(f.input,request);
  assert.equal(done.actual,fixed);assert.equal(done.phase,"verified");assert.equal(f.tip(),fixed);
});
