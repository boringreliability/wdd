import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {fixture,route,config} from "./delivery-acceptance-test.test.js";
import {verifyDelivery} from "./commands/delivery-acceptance.js";

export const load=()=>import("./commands/delivery-integration.js");
export async function project(t:TestContext,correction=false){
  const grant=correction?{...route,action:"correction",source:"fix",target:"epic"}:route;
  const f=await fixture(t,false,grant);
  if(correction)f.git("switch","-qc","fix");
  f.git("config","wdd.repository",route.repository);
  f.git("config","wdd.localPR","7");
  f.put("check.cjs",f.read("check.cjs").replace("const ok=",`
    const fs=require('fs');
    if(fs.existsSync('target-only'))fs.appendFileSync(${JSON.stringify(f.root+"/../runs")},fs.readFileSync("target-only"));
    const ok=!fs.existsSync('bad-target')&&`));
  f.commit();
  if(correction)await f.integrate();else {await f.integrate();await f.owner("accept");}
  const head=f.commit();
  const move=(branch:string,file?:string,value="x")=>{
    const old=f.git("rev-parse","refs/heads/"+branch);
    f.git("switch","-q","--detach",old);
    if(file){f.put(file,value);f.commit();}
    else f.git("commit","-qm","same tree","--allow-empty");
    const sha=f.git("rev-parse","HEAD");
    f.git("update-ref","refs/heads/"+branch,sha,old);
    f.git("switch","-q",grant.source);
    return sha;
  };
  const target=move(grant.target,"target-only");
  const input={root:f.root,epic:"demo",pr:7,grant,provider:"local" as const};
  const plan=async()=> (await load()).prepare(input);
  const runs=()=>f.read("../runs");
  return {...f,head,grant,move,target,input,plan,runs};
}

if(process.argv[1]?.endsWith("delivery-integration-test.test.ts")){
  test("accepted source tree omits target-only file: require actual merge tree and isolated runner",async t=>{
    const f=await project(t);
    const tree=f.git("merge-tree","--write-tree",f.target,f.head);
    const accepted=verifyDelivery(f.root,"demo",f.head,config,route);
    assert.notEqual(tree,accepted.tree);
    // Compare the existing release gate's real result with the same gate extended by preparation.
    const result=existsSync("src/commands/delivery-integration.ts")?await f.plan():accepted;
    assert.equal(result.tree,tree,"RED_DELIVERY_INTEGRATION source acceptance is not merge evidence");
    assert.equal(f.runs(),"x");assert.equal(result.source,f.head);assert.equal(result.target,f.target);
    assert.equal(result.check.passed,1);assert.equal(result.verdict,"pass");
    assert.equal(f.git("rev-parse","main"),f.target);
  });
  test("unchanged owner acceptance cannot identify a new destination with identical tree",async t=>{
    const f=await project(t);
    const inspect=()=>existsSync("src/commands/delivery-integration.ts")?f.plan():
      verifyDelivery(f.root,"demo",f.head,config,route);
    const first=await inspect();const next=f.move("main");
    const fresh=await inspect();
    assert.equal(first.tree,fresh.tree);
    assert.notEqual(first.target,fresh.target,"RED_DELIVERY_INTEGRATION missing destination refresh");
    assert.equal(fresh.target,next);assert.equal(fresh.source,f.head);assert.equal(f.runs(),"xx");
  });
}

if(process.argv[1]?.endsWith("delivery-integration-test.test.ts")){
  test("unrelated destination .wdd metadata must refresh integration without renewed acceptance",async t=>{
    const f=await project(t);const original=await f.plan();
    const moved=f.move("main",".wdd/epics/unrelated.md","other epic");
    let fresh;
    try{fresh=await f.plan();}catch(e){
      if(!String(e).includes("accepted delivery changed"))throw e;
      assert.fail("RED_DELIVERY_INTEGRATION unrelated epic incorrectly required reacceptance");
    }
    assert.equal(fresh.target,moved);assert.equal(fresh.source,f.head);
    assert.deepEqual(fresh.accepted,original.accepted);
    assert.equal(f.git("show",fresh.merge+":.wdd/epics/unrelated.md"),"other epic");
    assert.equal(f.runs(),"xx");
  });
}
