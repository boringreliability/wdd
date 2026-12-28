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
  for(const change of mutations){
    change(); const head=f.commit();
    assert.throws(()=>verifyDelivery(f.root,"demo",head,config,route));
    f.git("switch","--detach","-q","HEAD^");
    f.git("read-tree","--reset","-u",baseline);
  }
});
