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

import {revise} from "./delivery-recovery-test.test.js";
test("unknown history permanently records the affected attempt and remedy",async t=>{
  const f=await setup(t),a=await api();
  assert.throws(()=>f.run(s=>{if(s==="intent")throw Error("stop");}),/stop/);
  const old=a.status(f.root);f.git("update-ref","refs/heads/main",f.target+"^",f.target);
  assert.throws(()=>a.deliver(f.input,"resume"),/history|blocked/);
  const blocked=a.status(f.root);assert.equal(blocked.phase,"blocked");assert.equal(blocked.id,old.id);
  assert.match(blocked.reason,/history/);assert.ok(blocked.recovery);
});
test("wrong external tree and missing acceptance data require a verified owner-directed repair",async t=>{
  const f=await setup(t),a=await api();
  assert.throws(()=>f.run(s=>{if(s==="intent")throw Error("lost");}),/lost/);
  const bad=f.git("commit-tree",f.target+"^{tree}","-p",f.target,"-p",f.head,"-m","wrong merge");
  f.git("update-ref","refs/heads/main",bad,f.target);
  assert.throws(()=>a.deliver(f.input,"resume"),/blocked/);
  const blocked=a.status(f.root);assert.equal(blocked.actual,bad);assert.equal(blocked.phase,"blocked");
  assert.throws(()=>a.deliver(f.input,"recheck"),/blocked/);
  const directive={attempt:blocked.id,revision:bad,actor:"dennis"};
  assert.throws(()=>a.recover(f.input,directive),/corrected|fresh/);
  const source=await revise(f,"approved remediation");
  // A new explicit owner decision covers this exact descendant tree. No ref change by WDD.
  const fixed=f.git("commit-tree",source+"^{tree}","-p",bad,"-p",source,"-m","manual repair");
  f.git("update-ref","refs/heads/main",fixed,bad);
  const request={...directive,revision:fixed};
  for(const delta of [{actor:"writer"},{attempt:"old"},{revision:bad}])
    assert.throws(()=>a.recover(f.input,{...request,...delta}),/owner|attempt|revision/);
  f.fail();assert.throws(()=>a.recover(f.input,request),/integration|verification/);f.restore();
  assert.equal(a.status(f.root).phase,"blocked");
  const done=a.recover(f.input,request);
  assert.equal(done.phase,"verified");assert.equal(done.actual,fixed);assert.equal(done.source,source);
  assert.equal(done.recovered,blocked.id);assert.equal(done.post.passed,1);assert.equal(f.tip(),fixed);
  assert.throws(()=>a.recover(f.input,request),/blocked|attempt/);
  f.git("merge-base","--is-ancestor",bad,fixed);
  await revise(f,"after owner recovery");
  assert.equal(a.deliver(f.input,"run").target,fixed);
});
test("wrong external parents persist a block",async t=>{
  const f=await setup(t),a=await api();
  assert.throws(()=>f.run(s=>{if(s==="intent")throw Error("pause");}),/pause/);
  const moved=f.move("main");
  const other=f.git("commit-tree",a.status(f.root).tree,"-p",moved,"-p",f.head,"-m","different parent");
  f.git("update-ref","refs/heads/main",other,moved);
  assert.throws(()=>a.deliver(f.input,"resume"),/blocked/);
  assert.equal(a.status(f.root).phase,"blocked");assert.equal(a.status(f.root).actual,other);
});
test("crashes during merged and recheck preserve barriers and allow subsequent deliveries",async t=>{
  const f=await setup(t),a=await api();

  assert.throws(()=>f.run(s=>{if(s==="merged")throw Error("crash");}),/crash/);
  const merged=f.tip();assert.equal(a.status(f.root).phase,"merged");
  f.fail();assert.throws(()=>a.deliver(f.input,"resume"),/blocked/);
  f.restore();
  assert.throws(()=>a.deliver(f.input,"recheck",s=>{if(s==="recheck")throw Error("crash");}),/crash/);
  assert.equal(a.status(f.root).phase,"blocked");
  const verified=a.deliver(f.input,"recheck");assert.equal(verified.actual,merged);
  const head=await revise(f,"next accepted revision");
  const second=a.deliver(f.input,"run");assert.equal(second.target,merged);
  assert.equal(second.phase,"verified");assert.equal(second.source,head);
  const third=await revise(f,"third accepted revision");
  const last=a.deliver(f.input,"run");assert.equal(last.target,second.actual);assert.equal(last.source,third);


});

import {fixture,route} from "./delivery-acceptance-test.test.js";
import fs from "node:fs";
test("signed owner repair after trust outage uses committed evidence and never logs credentials",async t=>{
  const f=await fixture(t,true),a=await api();
  f.git("config","wdd.repository",route.repository);f.git("config","wdd.localPR","7");
  await f.accept();a.initialize(f.root);
  const input={root:f.root,epic:"demo",pr:7,grant:route,provider:"local"};
  const trust=process.env.WDD_REVIEW_TRUST!,key=process.env.WDD_REVIEW_KEY!;
  const secret=fs.readFileSync(key,"utf8").split("\n")[1];
  assert.throws(()=>a.deliver(input,"run",s=>{if(s==="submitted")delete process.env.WDD_REVIEW_TRUST;}),/accepted evidence/);
  const b=a.status(f.root);assert.equal(b.phase,"blocked");
  process.env.WDD_REVIEW_TRUST=trust;
  const source=await revise(f,"signed correction");
  const fixed=f.git("commit-tree",source+"^{tree}","-p",b.actual,"-p",source,"-m","repair");
  f.git("update-ref","refs/heads/main",fixed,b.actual);
  f.git("switch","-q","--detach",fixed);
  const d={attempt:b.id,revision:fixed};
  process.env.WDD_REVIEW_KEY=resolve(f.root,"../writer");
  assert.throws(()=>a.recover(input,d),/owner/);
  process.env.WDD_REVIEW_KEY=key;
  f.git("remote","add","external","https://example.invalid/team/project");
  assert.throws(()=>a.recover(input,d),/local|remote/);f.git("remote","remove","external");
  const done=a.recover(input,d);assert.equal(done.phase,"verified");assert.ok(done.directive.signature);
  const logs=f.git("log","--format=%B",journal)+JSON.stringify(a.status(f.root));
  for(const value of [secret,key,trust,"PRIVATE KEY"])assert.ok(!logs.includes(value));
});
test("second-parent-only history cannot satisfy project ancestry",async t=>{
  const f=await setup(t),a=await api();const ok=f.run();
  const fake=f.git("commit-tree",f.target+"^{tree}","-p",f.target,"-p",ok.actual,"-m","ours");
  f.git("update-ref","refs/heads/main",fake,ok.actual);
  assert.throws(()=>a.deliver(f.input,"run"),/blocked/);assert.equal(a.status(f.root).actual,ok.actual);
});
test("resume cannot substitute an older accepted revision",async t=>{
  const f=await setup(t),a=await api();await revise(f,"second");
  assert.throws(()=>f.run(s=>{if(s==="intent")throw Error("interrupt");}),/interrupt/);
  f.git("switch","-q","--detach",f.head);f.git("update-ref","refs/heads/epic",f.head);
  assert.throws(()=>a.deliver(f.input,"resume"),/ancestry|descendant/);assert.equal(f.tip(),f.target);
});

for(const lost of [true,false])test("manual repair after missing target config, lost evidence="+lost,async t=>{
  const f=await setup(t),a=await api();
  const base=lost?f.move("main",".wdd/reviews/demo/prior.sig","keep"):f.target;
  assert.throws(()=>f.run(s=>{if(s==="intent")throw Error("stop");}),/stop/);
  const bad=f.git("commit-tree",f.head+":.wdd","-p",base,"-p",f.head,"-m","no config");
  f.git("update-ref","refs/heads/main",bad,base);
  assert.throws(()=>a.deliver(f.input,"resume"),/blocked/);
  const source=await revise(f,"repair");
  const fixed=f.git("commit-tree",source+"^{tree}","-p",bad,"-p",source,"-m","repair");
  f.git("update-ref","refs/heads/main",fixed,bad);
  const run=()=>a.recover(f.input,{attempt:a.status(f.root).id,revision:fixed,actor:"dennis"});
  if(lost){assert.throws(run,/historical evidence/);return;}
  assert.equal(run().actual,fixed);
  f.git("update-ref","refs/heads/main",bad,fixed);
  assert.throws(()=>f.run(),/blocked/);
  f.git("update-ref","refs/heads/main",fixed,bad);
  assert.equal(a.deliver(f.input,"recheck").actual,fixed);
});
