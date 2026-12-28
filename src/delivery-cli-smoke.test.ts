import test from "node:test";
import assert from "node:assert/strict";
import {client,cli} from "./delivery-cli-test.test.js";
import {fixture,report} from "./delivery-acceptance-test.test.js";
import {project} from "./delivery-integration-test.test.js";

for(const signed of [true,false])test("built CLI after acceptance signed="+signed,async t=>{
  const f=await fixture(t,signed);f.git("config","wdd.repository","team/project");f.git("config","wdd.localPR","7");
  await f.integrate();const c=client(f.root);c(true,"init");
  const target=f.git("rev-parse","main");
  c(false,"run","demo","7");assert.equal(f.git("rev-parse","main"),target);
  if(signed)process.env.WDD_REVIEW_KEY=process.env.WDD_REVIEW_KEY!.replace(/writer$/,"owner");
  const result=cli(f.root,"epic","accept","demo",...signed?[]:["--as","dennis"]);
  assert.equal(result.status,0,result.stderr);const source=f.commit();
  const receipt=report+(signed?".sig":".approval.json");
  const saved=f.git("rev-parse",source+":"+receipt);
  const done=c(true,"run","demo","7");assert.equal(done.phase,"verified");
  assert.equal(done.mode,signed?"signed":"recorded");
  assert.equal(f.git("show","-s","--format=%P",done.actual),target+" "+source);
  assert.equal(f.git("rev-parse",done.actual+":"+receipt),saved);
  f.git("merge-base","--is-ancestor",source,done.actual);
  assert.equal(cli(f.root,"review","verify","demo",...signed?[]:["--recorded"]).status,0);
});
test("correction only advances the epic ref",async t=>{
  const f=await project(t,true);const main=f.git("rev-parse","main"),c=client(f.root);
  c(true,"init");c(false,"run","demo","8");
  const done=c(true,"run","demo","7");
  assert.equal(done.actual,f.git("rev-parse","epic"));
  assert.equal(f.git("rev-parse","main"),main);
  assert.equal(f.git("show","-s","--format=%P",done.actual),f.target+" "+f.head);
});
