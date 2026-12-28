import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {resolve} from "node:path";
import {setup,api,journal} from "./delivery-recovery-test.test.js";

test("failed real integration blocks other epics and corrections until the same result passes",async t=>{
  const f=await setup(t),a=await api();
  assert.throws(()=>f.run(stage=>{if(stage==="submitted")f.fail();}),/post|blocked/);
  const merged=f.tip(),blocked=a.status(f.root);assert.equal(blocked.phase,"blocked");assert.equal(blocked.actual,merged);
  assert.match(blocked.reason,/integration/);assert.match(blocked.recovery,/recheck/);
  for(const input of [f.input,{...f.input,epic:"other"},{...f.input,grant:{...f.grant,action:"correction",source:"fix",target:"epic"}}])
    assert.throws(()=>a.deliver(input,"run"),/blocked/);
  assert.throws(()=>a.deliver(f.input,"resume"),/blocked/);
  assert.throws(()=>a.deliver(f.input,"recheck"),/blocked|post/);
  f.restore();
  assert.equal(f.tip(),merged);assert.equal(a.status(f.root).phase,"blocked");
  const ok=a.deliver(f.input,"recheck");
  assert.equal(ok.phase,"verified");assert.equal(ok.id,blocked.id);assert.equal(ok.actual,merged);
  assert.equal(f.tip(),merged);assert.equal(f.runs(),"xxxx");
  assert.ok(Number(f.git("rev-list","--count",journal))>=5);
});
test("deleted, corrupt and rewound journal cannot unlock pending attempt",async t=>{
  const f=await setup(t),a=await api();const empty=f.git("rev-parse",journal);
  assert.throws(()=>f.run(s=>{if(s==="intent")throw Error("stop");}),/stop/);
  const pending=f.git("rev-parse",journal);
  for(const revision of ["",empty,f.head]){
    if(revision)f.git("update-ref",journal,revision);else f.git("update-ref","-d",journal);
    assert.throws(()=>a.deliver(f.input,"run"),/journal/);
    assert.throws(()=>a.deliver(f.input,"resume"),/journal/);
    assert.throws(()=>a.initialize(f.root),/journal|already/);
    assert.equal(f.tip(),f.target);f.git("update-ref",journal,pending);
  }
  assert.equal(a.status(f.root).phase,"intent");
});
test("concurrent process in sibling worktree cannot submit, dead worker releases its lock",async t=>{
  const f=await setup(t),a=await api(),dir=resolve(f.root,"../sibling");
  f.git("worktree","add","-q","--detach",dir,f.head);
  const input={...f.input,root:dir};
  const worker=(crash:boolean)=>spawnSync(process.execPath,["--input-type=module","-e",`
    import {deliver} from "./dist/commands/delivery.js";
    try{deliver(${JSON.stringify(input)},"resume",s=>{if(${crash} && s==="intent")process.exit(41);});}
    catch(e){if(/locked|busy/.test(e.message))process.exit(42);throw e;}`],{encoding:"utf8"});
  let competing=false;
  assert.throws(()=>f.run(s=>{
    if(s==="intent"){
      const child=worker(false);assert.equal(child.status,42,child.stderr);competing=true;throw Error("crash");
    }
  }),/crash/);
  assert.ok(competing);assert.equal(f.tip(),f.target);
  const dead=worker(true);assert.equal(dead.status,41,dead.stderr);
  assert.equal(f.tip(),f.target);
  const done=a.deliver(input,"resume");assert.equal(done.phase,"verified");assert.equal(f.tip(),done.actual);
  assert.equal(f.git("rev-list","--count",f.target+"..main","--first-parent"),"1");
});
test("pending outcome on rewritten destination cannot be assumed safe",async t=>{
  const f=await setup(t),a=await api();
  assert.throws(()=>f.run(s=>{if(s==="intent")throw Error("crash");}),/crash/);
  const other=f.git("rev-parse",f.target+"^");f.git("update-ref","refs/heads/main",other,f.target);
  assert.throws(()=>a.deliver(f.input,"resume"),/unknown|history|blocked/);
  assert.throws(()=>a.deliver({...f.input,epic:"other"},"run"),/pending|blocked/);
  assert.equal(f.tip(),other);
});
test("no unattended delivery with distributed authority or absent journal",async t=>{
  const f=await setup(t),a=await api();f.git("remote","add","other","https://example.invalid/team/project");
  assert.throws(()=>a.deliver(f.input,"run"),/remote|shared|local/);assert.equal(f.tip(),f.target);
  const clone=resolve(f.root,"../clone");f.git("clone","-q",f.root,clone);
  assert.throws(()=>a.status(clone),/journal/);
});
