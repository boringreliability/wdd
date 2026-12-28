import test from "node:test";
import assert from "node:assert/strict";
import {fixture,route,config,report} from "./delivery-acceptance-test.test.js";
import {verifyDelivery} from "./commands/delivery-acceptance.js";
import {createHash} from "node:crypto";

for(const signed of [false,true]) test("valid committed release, signed="+signed,async t=>{
  const f=await fixture(t,signed); const head=await f.accept();
  const bound=verifyDelivery(f.root,"demo",head,config,route);
  assert.equal(bound.head,head);
  assert.equal(bound.integration,f.git("rev-parse","HEAD^"));
  assert.equal(bound.tree,f.git("rev-parse","HEAD^^{tree}"));
  assert.equal(bound.mode,signed?"signed":"recorded");
  assert.equal(bound.report,createHash("sha256").update(f.read(report)).digest("hex"));
  assert.equal(bound.mandate,JSON.parse(f.read(report)).mandate);
  assert.deepEqual(bound.grant,route);
  assert.equal(f.git("status","--porcelain"),"");
});
