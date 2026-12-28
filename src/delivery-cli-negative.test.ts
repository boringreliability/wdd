import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {resolve} from "node:path";
import {client,cli} from "./delivery-cli-test.test.js";
import {fixture,report} from "./delivery-acceptance-test.test.js";
import {project} from "./delivery-integration-test.test.js";

test("manual and invalid policies, force flags and invented owner acceptance cannot authorize",async t=>{
  const f=await fixture(t);const c=client(f.root);const before=f.git("show-ref");
  for(const policy of [{},{merge_policy:"manual"},{merge_policy:"invalid"}]){
    f.put(".wdd/config.json",policy);
    for(const action of ["plan","run","resume","recheck","init"])c(false,action,"demo","7");
  }
  f.git("restore",".wdd/config.json");
  for(const flag of ["--force","--as","--admin","--after-acceptance"])c(false,"run","demo","7",flag);
  assert.equal(f.git("show-ref"),before);
  f.git("config","wdd.repository","team/project");f.git("config","wdd.localPR","7");
  await f.integrate();
  const self=cli(f.root,"epic","accept","demo","--as","writer");
  assert.equal(self.status,1);assert.match(self.stderr,/dennis/);
  assert.ok(!fs.existsSync(resolve(f.root,report+".approval.json")));
  c(true,"init");const base=f.git("rev-parse","main");c(false,"run","demo","7");
  assert.equal(f.git("rev-parse","main"),base);assert.equal(c(true,"status").phase,"idle");
});
function hooks(root:string){
  const dir=resolve(root,"../cli-hooks");fs.mkdirSync(dir);
  const write=(file:string,body:string)=>fs.writeFileSync(resolve(dir,file),"#!/bin/sh\n"+body+"\n",{mode:0o755});
  return {dir,write};
}
test("interrupted ref transaction leaves resumable intent and one merge",async t=>{
  const f=await project(t);const c=client(f.root);c(true,"init");
  const h=hooks(f.root);f.git("config","core.hooksPath",h.dir);
  h.write("reference-transaction",'if [ "$1" = prepared ] && grep -q " refs/heads/main$"; then exit 1; fi\nexit 0');
  const error=c(false,"run","demo","7");assert.equal(error.phase,"intent");assert.match(error.next,/resume/);
  assert.equal(f.git("rev-parse","main"),f.target);
  fs.unlinkSync(resolve(h.dir,"reference-transaction"));
  const done=c(true,"resume","demo","7");assert.equal(done.phase,"verified");
  assert.equal(f.git("rev-list","--count",f.target+"..main","--first-parent"),"1");
  assert.equal(c(true,"resume","demo","7").actual,done.actual);
  c(false,"run","demo","7");
});
test("post failure persists, no status, plan, run or resume bypass, explicit recheck succeeds",async t=>{
  const f=await project(t),c=client(f.root);c(true,"init");
  const h=hooks(f.root);f.git("config","core.hooksPath",h.dir);
  h.write("post-checkout",'if [ -f "'+h.dir+'/landed" ]; then touch bad-target; fi');
  h.write("reference-transaction",'if [ "$1" = committed ] && grep -q " refs/heads/main$"; then touch "'+h.dir+'/landed"; fi\nexit 0');
  const block=c(false,"run","demo","7");assert.equal(block.phase,"blocked");assert.match(block.next,/recheck/);
  const actual=f.git("rev-parse","main");assert.equal(block.actual,actual);
  const refs=f.git("show-ref");
  fs.unlinkSync(resolve(h.dir,"landed"));
  for(const command of ["status","plan","run","resume"]){
    const denied=c(false,command,...command==="status"?[]:["demo","7"]);
    assert.equal(denied.phase,"blocked");assert.equal(f.git("show-ref"),refs);
  }
  c(false,"recover","demo","7",block.id,actual,"--as","writer");
  const ok=c(true,"recheck","demo","7");assert.equal(ok.phase,"verified");
  assert.equal(ok.actual,actual);assert.equal(f.git("rev-parse","main"),actual);
});
test("no hidden provider or model invocation for local delivery or remote denial",async t=>{
  const f=await project(t);const c=client(f.root);const h=hooks(f.root);
  const old=process.env.PATH;
  try{
    for(const name of ["gh","agy","claude","codex"])h.write(name,'touch "'+h.dir+'/called"\nexit 1');
    process.env.PATH=h.dir+":"+old;
    c(true,"init");c(true,"plan","demo","7");
    f.git("remote","add","origin","https://github.com/team/project.git");
    const denied=c(false,"run","demo","7");assert.match(denied.reason,/atomic|shared|remote/);
    assert.equal(f.git("rev-parse","main"),f.target);
    assert.ok(!fs.existsSync(resolve(h.dir,"called")));
  }finally{process.env.PATH=old;}
});

import {fresh} from "./delivery-cli-test.test.js";
test("owner can recover a separately repaired exact merge through CLI only",async t=>{
  const f=await project(t),c=client(f.root);c(true,"init");
  const h=hooks(f.root);f.git("config","core.hooksPath",h.dir);
  h.write("reference-transaction",'if [ "$1" = prepared ] && grep -q " refs/heads/main$"; then exit 1; fi\nexit 0');
  const attempt=c(false,"run","demo","7");fs.unlinkSync(resolve(h.dir,"reference-transaction"));
  const pending=c(false,"status");assert.equal(pending.phase,"intent");assert.ok(pending.reason);
  f.git("update-ref","refs/heads/main",f.target+"^",f.target);
  assert.equal(c(false,"resume","demo","7").phase,"blocked");
  f.git("update-ref","refs/heads/main",f.target);
  const retry=c(false,"recheck","demo","7");assert.equal(retry.phase,"intent");assert.ok(retry.reason);
  const bad=f.git("commit-tree",f.target+"^{tree}","-p",f.target,"-p",f.head,"-m","external");
  f.git("update-ref","refs/heads/main",bad,f.target);
  assert.equal(c(false,"resume","demo","7").phase,"blocked");
  const source=fresh(f);
  const fixed=f.git("commit-tree",source+"^{tree}","-p",bad,"-p",source,"-m","repair");
  f.git("update-ref","refs/heads/main",fixed,bad);
  const cmd=["recover","demo","7",attempt.id,fixed,"--as"];
  for(const name of ["","--admin","writer"," dennis"])assert.equal(c(false,...cmd,name).phase,"blocked");
  const done=c(true,...cmd,"dennis");assert.equal(done.phase,"verified");
  assert.equal(done.actual,fixed);assert.equal(done.recovered,attempt.id);
  assert.equal(f.git("rev-parse","main"),fixed);f.git("merge-base","--is-ancestor",bad,fixed);
  assert.equal(f.git("rev-parse",fixed+":"+report),f.git("rev-parse",f.head+":"+report));
});
