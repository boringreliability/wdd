import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {existsSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
import {fixture,route,config,report} from "./delivery-acceptance-test.test.js";
import {cli,client} from "./delivery-cli-test.test.js";
import {verifyDelivery} from "./commands/delivery-acceptance.js";

export const grant={...route,action:"correction",source:"fix",target:"epic"} as const;
export const name=(n:number)=>n?report.replace(".integration.",`.${n}.integration.`):report;
export const hash=(s:string)=>createHash("sha256").update(s).digest("hex");

// Keep the native environment object for subprocesses across fixture cleanups.
const nativeEnv=process.env;
export function isolated(t:TestContext,signed=false,delivery:unknown=route){
  process.env=nativeEnv;
  const saved={...nativeEnv};
  t.after(()=>{
    for(const k of ["WDD_REVIEW_TRUST","WDD_REVIEW_KEY"]){
      if(saved[k]===undefined)delete nativeEnv[k];else nativeEnv[k]=saved[k];
    }
  });
  return fixture(t,signed,delivery);
}

export async function correction(t:TestContext,signed=false){
  // Existing isolated fixture creates real Git commits, an owner mandate,
  // independent peer and QA decisions, and disposable external signing keys.
  const f=await isolated(t,signed,grant);
  f.git("switch","-qc","fix");
  f.git("config","wdd.repository",grant.repository);f.git("config","wdd.localPR","7");
  f.put("check.cjs",f.read("check.cjs").replace("const ok=",
    "const ok=!require('fs').existsSync('../fail') && "));
  f.commit();
  await f.integrate();
  const run=()=>cli(f.root,"review","run","demo","integration");
  const file=(n:number)=>resolve(f.root,name(n));
  const owner=()=>{if(signed)process.env.WDD_REVIEW_KEY=resolve(f.root,"../owner");};
  const receipt=(n:number)=>[".approval.json",".sig"].some(s=>existsSync(file(n)+s));
  const progress=(value:string)=>{f.put(".wdd/PROGRESS.md",value);return f.commit();};
  const verify=(head:string)=>verifyDelivery(f.root,"demo",head,config,grant);
  const commitReport=(n:number)=>{
    const parent=f.git("rev-parse","HEAD"),body=readFileSync(file(n),"utf8"),data=JSON.parse(body);
    assert.equal(data.commit,parent);assert.deepEqual(data.delivery.grant,grant);
    assert.equal(data.delivery.tree,f.git("rev-parse",parent+"^{tree}"));
    assert.equal(data.mandate,hash(f.read(".wdd/reviews/demo/mandate.json")));
    assert.equal(data.checks[0].exit,0);assert.equal(JSON.parse(data.checks[0].stdout).passed,1);
    assert.equal(receipt(n),false);
    const head=f.commit();
    assert.equal(f.git("diff","--name-status",parent,head),"A\t"+name(n));
    const bound=verify(head);assert.equal(bound.integration,parent);
    assert.equal(bound.mode,signed?"signed":"recorded");assert.equal(bound.report,hash(body));
    return head;
  };
  const first=commitReport(0);
  return {...f,first,run,file,ownerKey:owner,receipt,progress,verify,commitReport,delivery:client(f.root)};
}

if(process.argv[1]?.endsWith("reintegration-test.test.ts")){
  for(const signed of [false,true])test("append correction after progress without 'cannot overwrite committed evidence', signed="+signed,async t=>{
    const f=await correction(t,signed);
    const old=f.read(report);
    f.progress("new progress");
    const result=f.run();
    if(result.status!==0){
      assert.equal(result.status,1);
      assert.match(result.stderr,/cannot overwrite committed evidence/);
      assert.fail("RED_REINTEGRATION expected fresh numbered correction report, got "+result.stderr.trim());
    }
    const second=f.commitReport(1),saved=f.read(name(1));
    f.progress("third revision");
    const third=f.run();assert.equal(third.status,0,third.stderr);
    const head=f.commitReport(2);
    f.git("merge-base","--is-ancestor",f.first,second);
    f.git("merge-base","--is-ancestor",second,head);
    assert.equal(f.read(report),old);assert.equal(f.read(name(1)),saved);
    assert.equal(f.git("status","--porcelain"),"");
  });
}
