import {test, type TestContext} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import {execFileSync} from "node:child_process";
import {generateKeyPairSync} from "node:crypto";
import {initProject} from "./commands/init.js";
import {createWard} from "./commands/ward-create.js";
import {updateWardStatus} from "./commands/ward-status.js";
import {completeWard} from "./commands/ward-complete.js";
import {reviewCommand} from "./commands/review.js";

export const route = {version:1,policy:"after_acceptance",repository:"team/project",
  action:"release",main:"main",epicBranch:"epic",source:"epic",target:"main"} as const;
export const config = {merge_policy:"after_acceptance"};
export const report = ".wdd/reviews/demo/demo.integration.json";

// Real WDD approvals in a disposable project. Keys exist only inside this fixture.
export async function fixture(t:TestContext, signed=false, delivery:unknown=route) {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),"accepted-"));
  const root=path.join(temp,"project");
  fs.mkdirSync(root);
  const old={...process.env};
  t.after(()=>{process.env=old; fs.rmSync(temp,{recursive:true,force:true});});
  const put=(f:string,v:unknown)=>fs.writeFileSync(path.resolve(root,f),typeof v==="string"?v:JSON.stringify(v));
  const read=(f:string)=>fs.readFileSync(path.join(root,f),"utf8");
  const git=(...args:string[])=>execFileSync("git",args,{cwd:root,encoding:"utf8"}).trim();
  const commit=()=>{git("add","-A");git("commit","-qm","fixture");return git("rev-parse","HEAD");};
  git("init","-q","-b","main");git("config","user.email","test@example.org");git("config","user.name","Test");
  await initProject(root,{name:"test"});
  put(".wdd/config.json",config);
  commit(); git("switch","-qc","epic");
  const ward=await createWard(root,{name:"demo",epic:"demo"});
  put(ward,fs.readFileSync(ward,"utf8").replace('status: "planned"',"status: planned\nreview_mode: delegated"));
  put(".wdd/epics/demo.md","---\nepic: demo\nreview_mode: delegated\n---\nGoal");
  const agents:Record<string,string>={};
  if(signed){
    for(const id of ["owner","writer","peer","qa"]){
      const keys=generateKeyPairSync("ed25519");
      agents[id]=keys.publicKey.export({format:"der",type:"spki"}).toString("base64");
      put("../"+id,keys.privateKey.export({format:"pem",type:"pkcs8"}));
    }
    const {owner,...others}=agents;
    put("../trust",{owner,agents:others});process.env.WDD_REVIEW_TRUST=path.join(temp,"trust");
  }
  put("check.cjs",`const ok=require('fs').existsSync('app');
    console.log(JSON.stringify({passed:+ok,failed:+!ok,skipped:0,detail:ok?'present':'missing'}));process.exitCode=+!ok;`);
  const cmd=[process.execPath,"check.cjs"];
  put(".wdd/epics/demo.review.json",{delivery:delivery===null?undefined:delivery,
    ...(!signed?{approval:{mode:"recorded",owner:"dennis"}}:{}),
    integration:cmd,wards:{"demo-001":{author:"writer",red:"peer",gold:"qa",files:["app"],tests:["spec"],
      failure:"missing",checks:{test:cmd,negative:cmd,smoke:cmd,regression:cmd}}}});
  commit();
  const invoke=(actor:string,...args:string[])=>{
    if(signed)process.env.WDD_REVIEW_KEY=path.join(temp,actor);
    return reviewCommand(root,args);
  };
  const owner=(action:string)=>invoke("owner",action,"demo",...signed?[]:["--as","dennis"]);
  const gate=async(phase:string,actor:string)=>{
    await invoke("writer","run","demo-001",phase);
    await invoke(actor,...signed?["sign","demo-001",phase,"checked"]:["record","demo-001",phase,"--as",actor,"checked"]);
  };
  const integrate=async()=>{
    await owner("approve");
    await updateWardStatus(root,"1","red");put("spec","assert");commit();
    await gate("red","peer");await updateWardStatus(root,"1","approved");
    await updateWardStatus(root,"1","gold");put("app","ok");commit();
    await gate("gold","qa");await completeWard(root,"demo-001");commit();
    await invoke("writer","run","demo","integration");
  };
  const accept=async()=>{await integrate();await owner("accept");return commit();};
  return {root,put,read,git,commit,owner,integrate,accept,invoke,signed};
}

if (process.argv[1]?.endsWith("delivery-acceptance-test.test.ts")) {
  test("integration report binds tree and authorized route before owner signs",async t=>{
    const f=await fixture(t); await f.integrate();
    const evidence=JSON.parse(f.read(report));
    assert.deepEqual(evidence.delivery,{grant:route,tree:f.git("rev-parse","HEAD^{tree}")},
      "RED_DELIVERY_ACCEPTANCE integration must carry tree and grant");
    assert.equal(evidence.commit,f.git("rev-parse","HEAD"));
  });
  test("an invalid target cannot enter an owner mandate",async t=>{
    const f=await fixture(t,false,{...route,target:"other"});
    await assert.rejects(f.owner("approve"),/scope|authority/,"RED_DELIVERY_ACCEPTANCE invalid route");
  });
}

export async function second(f:Awaited<ReturnType<typeof fixture>>){
  const {verifyDelivery}=await import("./commands/delivery-acceptance.js");
  const ward=await createWard(f.root,{name:"revision",epic:"second"});
  fs.writeFileSync(ward,fs.readFileSync(ward,"utf8").replace('status: "planned"',"status: planned\nreview_mode: delegated"));
  f.put(".wdd/epics/second.md","---\nepic: second\nreview_mode: delegated\n---\nRevision");
  f.put(".wdd/epics/second.review.json",f.read(".wdd/epics/demo.review.json").replace("demo-001","second-001"));
  f.put("check.cjs",f.read("check.cjs").replace("existsSync('app')","readFileSync('app','utf8')==='updated'"));
  f.commit();
  const review=(...args:string[])=>f.invoke("writer",...args);
  const owner=(action:string)=>f.invoke("owner",action,"second",...f.signed?[]:["--as","dennis"]);
  const decide=(actor:string,phase:string,note:string)=>f.invoke(actor,...f.signed?
    ["sign","second-001",phase,note]:["record","second-001",phase,"--as",actor,note]);
  const status=(s:string)=>updateWardStatus(f.root,"second-001",s);
  await owner("approve");
  await status("red"); f.put("spec","updated requirement"); f.commit();
  await review("run","second-001","red");
  await decide("peer","red","new test");
  await status("approved");await status("gold");f.put("app","updated");f.commit();
  await review("run","second-001","gold");
  await decide("qa","gold","verified revision");
  await completeWard(f.root,"second-001");const revised=f.commit();
  assert.throws(()=>verifyDelivery(f.root,"demo",revised,config,route));
  await assert.rejects(owner("accept"));
  await review("run","second","integration");
  assert.throws(()=>verifyDelivery(f.root,"second",revised,config,route));
  await owner("accept");
  return {head:f.commit(),revised};
}

if (process.argv[1]?.endsWith("delivery-acceptance-test.test.ts")) {
  test("a new mandate must not hide a prior receipt deletion",async t=>{
    const f=await fixture(t); await f.accept();
    fs.unlinkSync(path.join(f.root,report+".approval.json")); f.commit();
    const {head}=await second(f);
    const {verifyDelivery}=await import("./commands/delivery-acceptance.js");
    assert.throws(()=>verifyDelivery(f.root,"second",head,config,route),
      /immutable|historical evidence/,"RED_DELIVERY_ACCEPTANCE prior approval erased");
  });
  test("same epic can re-integrate allowed progress without overwriting its first acceptance",async t=>{
    const f=await fixture(t); const original=await f.accept();
    const old=[f.read(report),f.read(report+".approval.json")];
    f.put(".wdd/PROGRESS.md","revised progress");const revised=f.commit();
    try { await reviewCommand(f.root,["run","demo","integration"]); }
    catch (e) {
      if (!String(e).includes("epic already accepted")) throw e;
      assert.fail("RED_DELIVERY_ACCEPTANCE fresh integration blocked on unchanged approved code");
    }
    await f.owner("accept"); const head=f.commit();
    const {verifyDelivery}=await import("./commands/delivery-acceptance.js");
    assert.equal(verifyDelivery(f.root,"demo",head,config,route).integration,revised);
    assert.deepEqual([f.read(report),f.read(report+".approval.json")],old);
    f.git("merge-base","--is-ancestor",original,head);
  });
}
