import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync,unlinkSync} from "node:fs";
import {resolve} from "node:path";
import {correction,name,grant} from "./reintegration-test.test.js";
import {cli} from "./delivery-cli-test.test.js";
import {verifyDelivery} from "./commands/delivery-acceptance.js";
import {config,route} from "./delivery-acceptance-test.test.js";

test("failed uncommitted integration can retry without consuming the next number",async t=>{
  const f=await correction(t);const old=f.read(name(0));f.progress("retry");
  f.put("../fail","fail");
  const failed=f.run();assert.equal(failed.status,1);assert.match(failed.stderr,/integration unexpected result/);
  assert.equal(JSON.parse(f.read(name(1))).checks[0].exit,1);
  unlinkSync(resolve(f.root,"../fail"));
  const ok=f.run();assert.equal(ok.status,0,ok.stderr);f.commitReport(1);
  assert.equal(f.read(name(0)),old);assert.ok(!existsSync(f.file(2)));
});
for(const signed of [true,false])test("deny correction owner acceptance and stray receipts, signed="+signed,async t=>{
  const f=await correction(t,signed);
  f.progress("updated");const r=f.run();assert.equal(r.status,0,r.stderr);
  f.ownerKey();
  const bad=cli(f.root,"epic","accept","demo",...signed?[]:["--as","dennis"]);
  assert.equal(bad.status,1);assert.match(bad.stderr,/correction/);assert.equal(f.receipt(1),false);
  const head=f.commitReport(1);
  for(const suffix of [".sig",".approval.json"]){
    f.put(name(0)+suffix,"{}");
    const denied=f.run();assert.equal(denied.status,1);assert.match(denied.stderr,/receipt|history|evidence/);
    assert.ok(!existsSync(f.file(2)));unlinkSync(f.file(0)+suffix);
  }
  assert.throws(()=>verifyDelivery(f.root,"demo",head,config,route),/authority/);
  assert.throws(()=>verifyDelivery(f.root,"demo",head,config,{...grant,target:"main"}),/authority/);
  f.verify(head);
});
for(const mutation of ["delete","edit","restore","receipt","gap","failed"])test("cannot append after "+mutation+" in committed history",async t=>{
  const f=await correction(t);const old=f.read(name(0));
  if(mutation==="delete")unlinkSync(f.file(0));
  if(mutation==="edit"||mutation==="restore")f.put(name(0),old+" ");
  if(mutation==="receipt")f.put(name(0)+".sig","{}");
  if(mutation==="gap")f.put(name(2),old);
  if(mutation==="failed"){
    f.put("../fail","fail");assert.equal(f.run().status,1);unlinkSync(resolve(f.root,"../fail"));
  }
  f.commit();
  if(mutation==="restore"){f.put(name(0),old);f.commit();}
  const head=f.progress("next");
  const result=f.run();assert.equal(result.status,1);
  assert.match(result.stderr,/history|evidence|receipt|unexpected result|report/);
  assert.equal(f.git("status","--porcelain"),"");assert.equal(f.git("rev-parse","HEAD"),head);
});
test("immutable committed inputs include dirty or staged report edits",async t=>{
  const f=await correction(t);const old=f.read(name(0));
  f.put(name(0),old+" ");
  assert.equal(f.run().status,1);assert.equal(f.read(name(0)),old+" ");
  f.git("add",name(0));f.put(name(0),old);
  assert.equal(f.run().status,1);assert.ok(!existsSync(f.file(1)));
});
test("scope and stale Gold remain binding",async t=>{
  const f=await correction(t);
  f.put("app","changed");f.commit();
  const stale=f.run();assert.equal(stale.status,1);assert.match(stale.stderr,/stale Gold/);
  f.put("outside","out of plan");f.commit();
  const scope=f.run();assert.equal(scope.status,1);assert.match(scope.stderr,/out of scope/);
  assert.ok(!existsSync(f.file(1)));
});
