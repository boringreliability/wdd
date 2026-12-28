import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdirSync} from "node:fs";
import {fixture,route,config} from "./delivery-acceptance-test.test.js";
import {verifyDelivery} from "./commands/delivery-acceptance.js";

export const load=()=>import("./commands/delivery-integration.js");
export async function project(t:TestContext,correction=false,shared=false){
  const grant=correction?{...route,action:"correction",source:"fix",target:"epic"}:route;
  const f=await fixture(t,false,grant);
  if(correction)f.git("switch","-qc","fix");
  if(shared){
    const plan=".wdd/epics/demo.review.json",policy=JSON.parse(f.read(plan));
    policy.wards["demo-001"].files.push("shared","sibling");
    f.put(plan,policy);f.put("shared","one\na\nb\nc\nd\ne\ntwo\n");f.put("sibling","old");
    f.git("update-ref","refs/heads/"+grant.target,f.commit(),f.git("rev-parse",grant.target));
    f.put("shared","source\na\nb\nc\nd\ne\ntwo\n");
  }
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
    if(file?.startsWith(".wdd/reviews/"))mkdirSync(f.root+"/.wdd/reviews/demo",{recursive:true});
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
    const moved=f.move("main",".wdd/unrelated.md","other epic");
    let fresh;
    try{fresh=await f.plan();}catch(e){
      if(!String(e).includes("accepted delivery changed"))throw e;
      assert.fail("RED_DELIVERY_INTEGRATION unrelated epic incorrectly required reacceptance");
    }
    assert.equal(fresh.target,moved);assert.equal(fresh.source,f.head);
    assert.deepEqual(fresh.accepted,original.accepted);
    assert.equal(f.git("show",fresh.merge+":.wdd/unrelated.md"),"other epic");
    assert.equal(f.runs(),"xx");
  });
}

if(process.argv[1]?.endsWith("delivery-integration-test.test.ts")){
  for(const correction of [true,false])test("clean destination edits must reintegrate: "+(correction?
      "epic sibling ward and metadata":"main config and shared file"),async t=>{
    const f=await project(t,correction,true),branch=f.grant.target;
    const initial=await f.plan();
    if(correction){
      f.move(branch,"sibling","other ward");
      f.move(branch,".wdd/wards/demo/ward-009.md","sibling metadata");
      f.move(branch,".wdd/reviews/demo/sibling.json","{}");
      f.move(branch,".wdd/epics/demo.md",f.read(".wdd/epics/demo.md")+"\nOther work");
    }else{
      f.move(branch,".wdd/config.json",JSON.stringify({...config,display:"updated"}));
      f.move(branch,"shared","one\na\nb\nc\nd\ne\ntarget\n");
    }
    const target=f.git("rev-parse",branch),tree=f.git("merge-tree","--write-tree",target,f.head);
    assert.notEqual(tree,initial.tree);
    let next;
    try{next=await f.plan();}catch(e){
      if(!String(e).includes("accepted delivery changed"))throw e;
      assert.fail("RED_DELIVERY_INTEGRATION clean merge of target changes requires retest, not reacceptance");
    }
    assert.equal(next.tree,tree);assert.equal(next.target,target);
    assert.deepEqual(next.accepted,initial.accepted);assert.equal(f.runs(),"xx");
    const result=(file:string)=>f.git("show",next.merge+":"+file);
    if(correction){
      assert.equal(result("sibling"),"other ward");assert.equal(result(".wdd/wards/demo/ward-009.md"),"sibling metadata");
      assert.match(result(".wdd/epics/demo.md"),/Other work/);assert.equal(result(".wdd/reviews/demo/sibling.json"),"{}");
    }else{
      assert.equal(result("shared"),"source\na\nb\nc\nd\ne\ntarget");
      assert.equal(JSON.parse(result(".wdd/config.json")).display,"updated");
      f.move(branch,".wdd/config.json",JSON.stringify({merge_policy:"manual"}));
      await assert.rejects(f.plan(),/policy/);
    }
  });
}
