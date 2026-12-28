import {test} from "node:test";
import assert from "node:assert/strict";
import {project,load} from "./delivery-integration-test.test.js";
import {githubStatus} from "./commands/delivery-github.js";
import {route} from "./delivery-acceptance-test.test.js";

for(const branch of ["epic","main"])test("atomic ref race after final read: "+branch,async t=>{
  const f=await project(t),plan=await f.plan();
  const before=f.git("rev-parse","main");let moved="";
  assert.throws(()=>submit(plan,()=>{moved=f.move(branch);}),/race|transaction/);
  assert.ok(moved);
  assert.equal(f.git("rev-parse","main"),branch==="main"?moved:before);
  assert.equal(f.git("rev-parse","epic"),branch==="main"?f.head:moved);
});
import {coordinateMerge as submit} from "./commands/delivery-integration.js";

test("stale, forged and reused integrations cannot authorize writes",async t=>{
  const f=await project(t);const p=await f.plan();let count=0;
  const intent=()=>{count++;};
  assert.throws(()=>submit({...p},intent),/evidence/);
  const target=f.move("main");
  assert.throws(()=>submit(p,intent),/target|stale/);
  const next=await f.plan();assert.equal(next.target,target);
  assert.equal(f.runs(),"xx");assert.equal(count,0);
  const merged=submit(next,intent);
  assert.throws(()=>submit(next,intent),/evidence|stale/);
  assert.equal(count,1);assert.equal(f.git("rev-parse","main"),merged);
});
test("target failure, conflict, wrong route, source drift and remote bypass",async t=>{
  const f=await project(t);const {prepare}=await load();
  assert.throws(()=>prepare({...f.input,pr:8}),/identity|PR/);
  assert.throws(()=>prepare({...f.input,grant:{...route,target:"epic"}}),/authority|route|scope/);
  f.git("remote","add","origin","https://example.invalid/team/project");
  assert.throws(()=>prepare(f.input),/remote|local/);f.git("remote","remove","origin");
  f.move("main","bad-target");await assert.rejects(f.plan(),/integration failed/);
  f.move("main","app","conflict");await assert.rejects(f.plan(),/conflict/);
  f.move("epic");await assert.rejects(f.plan(),/history|parent|revision/);
});
test("source race before intent cannot write",async t=>{
  const f=await project(t);const p=await f.plan();f.move("epic");
  assert.throws(()=>submit(p,()=>assert.fail("no intent")),/source|stale/);
  assert.equal(f.git("rev-parse","main"),f.target);
});

const oid="a".repeat(40),base="b".repeat(40);
const page=(nodes:any[],more=false)=>({nodes,totalCount:more?2:1,pageInfo:{hasNextPage:more,endCursor:more?"next":null}});
const good=()=>({number:7,state:"OPEN",isDraft:false,baseRefName:"main",headRefName:"epic",
  headRefOid:oid,baseRefOid:base,headRepository:{nameWithOwner:route.repository},
  baseRepository:{nameWithOwner:route.repository},mergeable:"MERGEABLE",mergeStateStatus:"CLEAN",
  reviewDecision:"APPROVED",mergeQueueEntry:null,reviews:page([{state:"APPROVED"}]),
  reviewThreads:page([{isResolved:true}]),commits:{nodes:[{commit:{oid,statusCheckRollup:{
    state:"SUCCESS",contexts:page([{__typename:"CheckRun",status:"COMPLETED",conclusion:"SUCCESS"}])}}}]}});
const opts={grant:route,pr:7,source:oid,target:base};
test("read-only GitHub double denies incomplete decisions and non-green checks",()=>{
  for(const delta of [{isDraft:true},{number:8},{state:"CLOSED"},{headRefOid:base},{baseRefOid:oid},
    {headRepository:null},{mergeable:"UNKNOWN"},{mergeStateStatus:"BLOCKED"},{reviewDecision:null},
    {mergeQueueEntry:{}},{reviews:page([{state:"PENDING"}])},{reviewThreads:page([{isResolved:false}])},
    {reviews:page([],true)},{commits:null}]){
    let reads=0;
    assert.throws(()=>githubStatus(opts,(args:string[])=>{
      assert.equal(args[1],"graphql");reads++;return {data:{repository:{pullRequest:{...good(),...delta}}}};
    }),/GitHub/);assert.ok(reads>0);
  }
  for(const conclusion of ["FAILURE","SKIPPED",null]){
    const pr=good();Object.assign(pr.commits.nodes[0].commit.statusCheckRollup.contexts.nodes[0],{conclusion});
    assert.throws(()=>githubStatus(opts,()=>({data:{repository:{pullRequest:pr}}})),/GitHub/);
  }
});
test("later thread pages are checked and even green GitHub cannot submit without dual CAS",()=>{
  for(const resolved of [false,true]){
    const calls:string[][]=[];
    const read=(args:string[])=>{
      calls.push(args);const pr=good();
      pr.reviewThreads=page([{isResolved:calls.length===1||resolved}],calls.length===1);
      pr.reviewThreads.totalCount=2;return {data:{repository:{pullRequest:pr}}};
    };
    if(resolved)assert.equal(githubStatus(opts,read).atomic,false);
    else assert.throws(()=>githubStatus(opts,read),/GitHub/);
    assert.equal(calls.length,2);assert.ok(calls[1].join(" ").includes("next"));
    for(const args of calls){assert.deepEqual(args.slice(0,2),["api","graphql"]);assert.doesNotMatch(args.join(" "),/mutation|--admin/);}
  }
});
