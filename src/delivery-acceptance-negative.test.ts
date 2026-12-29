import {reviewCommand} from "./commands/review.js";
import test from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import fs from "node:fs";
import {fixture,route,config,report,second} from "./delivery-acceptance-test.test.js";
import {verifyDelivery} from "./commands/delivery-acceptance.js";

test("receipt-only commit, exact route and current head are mandatory",async t=>{
  const f=await fixture(t);const head=await f.accept();
  const check=()=>verifyDelivery(f.root,"demo",head,config,route);
  for(const changed of [{target:"dev"},{repository:"team/other"},{source:"replacement"}])
    assert.throws(()=>verifyDelivery(f.root,"demo",head,config,{...route,...changed}),/authority/);
  assert.throws(()=>verifyDelivery(f.root,"other",head,config,route),/binding/);
  assert.throws(()=>verifyDelivery(f.root,"demo",head,{},route),/policy/);
  assert.throws(()=>verifyDelivery(f.root,"demo",head.slice(0,7),config,route),/revision/);
  const receipt=report+".approval.json";
  const original=f.read(receipt);
  f.put(receipt,original+" "); assert.throws(check,/dirty|edited/); f.put(receipt,original);
  f.put(report+".sig","{}");assert.throws(check,/dirty|untracked/);fs.unlinkSync(join(f.root,report+".sig"));
  check();
  await assert.rejects(f.owner("accept"));
  assert.equal(f.read(receipt),original);
  f.put("app","changed");f.commit();f.put("app","ok");const reverted=f.commit();
  assert.throws(check,/revision/);
  assert.throws(()=>verifyDelivery(f.root,"demo",reverted,config,route),/parent|history/);
  assert.equal(f.git("show",head+":"+receipt),original.trim());
});

test("reject additional changes even inside the acceptance commit",async t=>{
  const f=await fixture(t);await f.integrate();await f.owner("accept");
  const p=(s:string)=>join(f.root,s);
  const receipt=report+".approval.json";
  const saved=f.read(receipt),evidence=f.read(report);
  const mutations=[
    ()=>f.put(report+".sig","{}"),
    ()=>f.put(".wdd/PROGRESS.md","metadata"),
    ()=>f.put(".wdd/reviews/demo/extra","surprise"),
    ()=>fs.unlinkSync(p("spec")),
    ()=>fs.renameSync(p("spec"),p("new")),
    ()=>fs.chmodSync(p("app"),0o755),
    ()=>fs.symlinkSync("app",p("link")),
    ()=>f.put(receipt,saved.replace("dennis","peer")),
    ()=>f.put(report,evidence+" "),
    ()=>fs.chmodSync(p(receipt),0o755),
  ];
  f.git("add","-A");const baseline=f.git("write-tree");
  const parent=f.git("rev-parse","HEAD");
  const check=(head:string)=>verifyDelivery(f.root,"demo",head,config,route);
  const control=f.commit();
  check(control);
  const twin=f.git("commit-tree",parent+"^{tree}","-p",parent+"^","-m","replacement");
  const replacement=f.git("commit-tree",baseline,"-p",twin,"-m","same accepted tree");
  f.git("switch","--detach","-q",replacement);
  assert.throws(()=>check(replacement),/parent|history|ancestor|revision/i);
  f.git("switch","--detach","-q",control);
  check(control);
  for(const change of mutations){
    f.git("switch","--detach","-q",parent);
    f.git("read-tree","--reset","-u",baseline);
    change(); const head=f.commit();
    assert.throws(()=>check(head),/accept|receipt|approval|evidence|delivery|unexpected|report|signature|mode|JSON/i);
    f.git("switch","--detach","-q",control);check(control);
  }
});

for(const signed of [true,false]) test("legacy history verifies without delivery authority "+signed,async t=>{
  const f=await fixture(t,signed,null);
  const head=await f.accept();
  await reviewCommand(f.root,["verify","demo",...signed?[]:["--recorded"]]);
  assert.throws(()=>verifyDelivery(f.root,"demo",head,config,route),/binding|authority/);
});

test("signed evidence cannot be edited or mixed with recorded",async t=>{
  const f=await fixture(t,true);
  await f.integrate();await f.owner("accept");
  const parent=f.git("rev-parse","HEAD");
  const valid=f.commit();
  const check=(head:string)=>verifyDelivery(f.root,"demo",head,config,route);
  check(valid);
  for(const file of [report,report+".sig",report+".approval.json"]){
    f.git("switch","--detach","-q",parent);
    f.git("read-tree","--reset","-u",valid);
    if(file===report) f.put(file,f.read(file)+" ");
    else f.put(file,{note:"fake",signature:"AAAA"});
    assert.throws(()=>check(f.commit()),/signature|mode|receipt|accept|delivery|unexpected/i);
    f.git("switch","--detach","-q",valid);check(valid);
  }
});

test("a revised delivery requires new integration and acceptance, preserving the first",async t=>{
  const f=await fixture(t);
  const first=await f.accept();
  const old=[f.read(report),f.read(report+".approval.json")];
  const {head,revised}=await second(f);
  assert.equal(verifyDelivery(f.root,"second",head,config,route).integration,revised);
  assert.deepEqual([f.read(report),f.read(report+".approval.json")],old);
  f.git("merge-base","--is-ancestor",first,head);
});

test("mode, rename and edit in separate commits remain violations even after restore",async t=>{
  const f=await fixture(t,true);
  const old=await f.accept();
  fs.chmodSync(join(f.root,report),0o755);f.commit();
  f.git("mv",report,report+".moved");f.commit();
  f.git("mv",report+".moved",report);f.put(report,"{}");f.commit();
  f.git("restore","--source",old,"--staged","--worktree","--",report);f.commit();
  const {head}=await second(f);
  try { verifyDelivery(f.root,"second",head,config,route); }
  catch(e) { assert.match(String(e),/immutable|historical evidence/);return; }
  assert.fail("RED_DELIVERY_ACCEPTANCE restored signed evidence mutation was accepted");
});
