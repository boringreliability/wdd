import {reviewCommand} from "./commands/review.js";
import {createWard} from "./commands/ward-create.js";
import {completeWard} from "./commands/ward-complete.js";
import {updateWardStatus} from "./commands/ward-status.js";
import test from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import fs from "node:fs";
import {fixture,route,config,report} from "./delivery-acceptance-test.test.js";
import {verifyDelivery} from "./commands/delivery-acceptance.js";

test("receipt-only commit, exact route and current head are mandatory",async t=>{
  const f=await fixture(t);const head=await f.accept();
  const check=()=>verifyDelivery(f.root,"demo",head,config,route);
  for(const changed of [{target:"dev"},{repository:"team/other"},{source:"replacement"}])
    assert.throws(()=>verifyDelivery(f.root,"demo",head,config,{...route,...changed}));
  assert.throws(()=>verifyDelivery(f.root,"other",head,config,route));
  assert.throws(()=>verifyDelivery(f.root,"demo",head,{},route));
  assert.throws(()=>verifyDelivery(f.root,"demo",head.slice(0,7),config,route));
  const receipt=report+".approval.json";
  const original=f.read(receipt);
  f.put(receipt,original+" "); assert.throws(check); f.put(receipt,original);
  f.put(report+".sig","{}");assert.throws(check);fs.unlinkSync(join(f.root,report+".sig"));
  check();
  await assert.rejects(f.owner("accept"));
  assert.equal(f.read(receipt),original);
  f.put("app","changed");f.commit();f.put("app","ok");const reverted=f.commit();
  assert.throws(check);
  assert.throws(()=>verifyDelivery(f.root,"demo",reverted,config,route));
  assert.equal(f.git("show",head+":"+receipt),original.trim());
});

test("reject additional changes even inside the acceptance commit",async t=>{
  const f=await fixture(t);await f.integrate();await f.owner("accept");
  const p=(s:string)=>join(f.root,s);
  const receipt=report+".approval.json";
  const saved=f.read(receipt),evidence=f.read(report);
  const mutations=[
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
  const ward=await createWard(f.root,{name:"revision",epic:"second"});
  fs.writeFileSync(ward,fs.readFileSync(ward,"utf8").replace('status: "planned"',"status: planned\nreview_mode: delegated"));
  f.put(".wdd/epics/second.md","---\nepic: second\nreview_mode: delegated\n---\nRevision");
  f.put(".wdd/epics/second.review.json",f.read(".wdd/epics/demo.review.json").replace("demo-001","second-001"));
  f.put("check.cjs",f.read("check.cjs").replace("existsSync('app')","readFileSync('app','utf8')==='updated'"));
  f.commit();
  const review=(...args:string[])=>reviewCommand(f.root,args);
  const status=(s:string)=>updateWardStatus(f.root,"second-001",s);
  await review("approve","second","--as","dennis");
  await status("red"); f.put("spec","updated requirement"); f.commit();
  await review("run","second-001","red");
  await review("record","second-001","red","--as","peer","new test");
  await status("approved");await status("gold");f.put("app","updated");f.commit();
  await review("run","second-001","gold");
  await review("record","second-001","gold","--as","qa","verified revision");
  await completeWard(f.root,"second-001");const revised=f.commit();
  assert.throws(()=>verifyDelivery(f.root,"demo",revised,config,route));
  await assert.rejects(review("accept","second","--as","dennis"));
  await review("run","second","integration");
  assert.throws(()=>verifyDelivery(f.root,"second",revised,config,route));
  await review("accept","second","--as","dennis");
  const head=f.commit();
  assert.equal(verifyDelivery(f.root,"second",head,config,route).integration,revised);
  assert.deepEqual([f.read(report),f.read(report+".approval.json")],old);
  f.git("merge-base","--is-ancestor",first,head);
});
