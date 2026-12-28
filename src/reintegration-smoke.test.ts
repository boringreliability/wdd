import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdirSync,writeFileSync,unlinkSync} from "node:fs";
import {resolve} from "node:path";
import {correction,name,isolated} from "./reintegration-test.test.js";
import {config,route,report} from "./delivery-acceptance-test.test.js";
import {verifyDelivery} from "./commands/delivery-acceptance.js";
import {cli,client} from "./delivery-cli-test.test.js";

for(const signed of [true,false]){
  test("built CLI recovers a blocked correction on the same epic and route, signed="+signed,async t=>{
    const f=await correction(t,signed),c=f.delivery;
    const target=f.git("rev-parse","epic"),old=f.read(report),main=f.git("rev-parse","main");
    c(true,"init");
    const hooks=resolve(f.root,"../hooks");mkdirSync(hooks);
    f.git("config","core.hooksPath",hooks);
    writeFileSync(hooks+"/reference-transaction",'#!/bin/sh\nif [ "$1" = prepared ] && grep -q " refs/heads/epic$"; then exit 1; fi\nexit 0\n',{mode:0o755});
    const pending=c(false,"run","demo","7");assert.equal(pending.phase,"intent");
    unlinkSync(hooks+"/reference-transaction");
    const bad=f.git("commit-tree",target+"^{tree}","-p",target,"-p",f.first,"-m","external wrong tree");
    f.git("update-ref","refs/heads/epic",bad,target);
    const blocked=c(false,"resume","demo","7");assert.equal(blocked.phase,"blocked");assert.equal(blocked.actual,bad);
    f.progress("reviewed repair");const fresh=f.run();assert.equal(fresh.status,0,fresh.stderr);
    const source=f.commitReport(1);
    const fixed=f.git("commit-tree",source+"^{tree}","-p",bad,"-p",source,"-m","owner repair");
    f.git("update-ref","refs/heads/epic",fixed,bad);
    const cmd=["recover","demo","7",blocked.id,fixed];
    if(signed)process.env.WDD_REVIEW_KEY=resolve(f.root,"../writer");
    assert.equal(c(false,...cmd,...signed?[]:["--as","writer"]).phase,"blocked");
    f.ownerKey();
    const done=c(true,...cmd,...signed?[]:["--as","dennis"]);
    assert.equal(done.phase,"verified");assert.equal(done.recovered,blocked.id);assert.equal(done.post.passed,1);
    assert.equal(done.actual,fixed);assert.equal(done.action,"correction");
    assert.equal(f.git("show","-s","--format=%P",fixed),bad+" "+source);
    assert.equal(f.git("rev-parse","epic"),fixed);assert.equal(f.git("rev-parse","main"),main);
    f.git("merge-base","--is-ancestor",f.first,fixed);
    assert.equal(f.read(report),old);
    for(const n of [0,1]){
      assert.equal(f.receipt(n),false);
      assert.equal(f.git("show",fixed+":"+name(n)),f.read(name(n)).trim());
    }
  });
  test("release still requires independent owner acceptance, signed="+signed,async t=>{
    const f=await isolated(t,signed);await f.accept();
    const old=f.read(report),receipt=report+(signed?".sig":".approval.json"),saved=f.read(receipt);
    f.put(".wdd/PROGRESS.md","release update");f.commit();
    const r=cli(f.root,"review","run","demo","integration");assert.equal(r.status,0,r.stderr);
    assert.throws(()=>verifyDelivery(f.root,"demo",f.git("rev-parse","HEAD"),config,route));
    await f.owner("accept");const head=f.commit();
    assert.equal(verifyDelivery(f.root,"demo",head,config,route).integration,f.git("rev-parse","HEAD^"));
    assert.equal(f.read(report),old);assert.equal(f.read(receipt),saved);
  });
}
test("manual remains default",async t=>{
  const f=await isolated(t,false,null);f.put(".wdd/config.json",{});f.commit();
  assert.equal(client(f.root)(true,"status").phase,"manual");
});
