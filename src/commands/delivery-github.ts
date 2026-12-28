import {execFileSync} from "node:child_process";
import {delimiter,isAbsolute,join} from "node:path";
import {accessSync,constants} from "node:fs";
import type {DeliveryGrant} from "./delivery-policy.js";

type Snapshot={grant:DeliveryGrant;pr:number;source:string;target:string};
type Reader=(args:string[])=>any;
const query=`query($owner:String!,$repo:String!,$pr:Int!,$branch:String!,$r:String,$t:String,$c:String,$l:String){
 repository(owner:$owner,name:$repo){mergeCommitAllowed mergeQueue(branch:$branch){id} pullRequest(number:$pr){
 number state isDraft baseRefName headRefName headRefOid baseRefOid
 headRepository{nameWithOwner} baseRepository{nameWithOwner}
 mergeable mergeStateStatus reviewDecision mergeQueueEntry{id}
 reviewRequests(first:1){totalCount}
 latestOpinionatedReviews(first:100,after:$l){totalCount pageInfo{hasNextPage endCursor} nodes{state}}
 reviews(first:100,after:$r){totalCount pageInfo{hasNextPage endCursor} nodes{state}}
 reviewThreads(first:100,after:$t){totalCount pageInfo{hasNextPage endCursor} nodes{isResolved}}
 commits(last:1){nodes{commit{oid statusCheckRollup{state contexts(first:100,after:$c){
 totalCount pageInfo{hasNextPage endCursor} nodes{__typename
 ... on CheckRun{status conclusion} ... on StatusContext{state}}}}}}}
 }}}`;

function check(ok:unknown):asserts ok {if(!ok)throw Error("GitHub status incomplete, stale or blocked");}
const read:Reader=args=>{
  // Resolve the CLI from this process's explicit PATH, including isolated runners.
  const cli=(process.env.PATH??"").split(delimiter).filter(isAbsolute).map(dir=>join(dir,
    process.platform==="win32"?"gh.exe":"gh")).find(file=>{
      try{accessSync(file,constants.X_OK);return true;}catch{return false;}
    });
  check(cli);
  try{return JSON.parse(execFileSync(cli,args,{encoding:"utf8",stdio:"pipe",timeout:30000,maxBuffer:8388608}));}
  catch{throw Error("GitHub status unavailable");}
};

// Never infer a dual-ref lease from a clean rollup. Standard GitHub PR merge
// only accepts a source precondition. Do not send a mutation or a direct push.
export function githubStatus({grant:g,pr,source,target}:Snapshot,request:Reader=read){
  const [owner,repo]=g.repository.split("/");
  const cursors=["r","t","c","l"].map(key=>({key,after:"",seen:new Set<string>(),count:0,total:-1,done:false}));
  let approved=false;
  while(cursors.some(c=>!c.done)){
    const args=["api","graphql","--hostname","github.com","-f","query="+query,"-f","owner="+owner,
      "-f","repo="+repo,"-f","branch="+g.target,"-F","pr="+pr,...cursors.flatMap(c=>c.after?["-f",c.key+"="+c.after]:[])];
    const answer=request(args);
    const p=answer?.data?.repository?.pullRequest;
    check(!answer?.errors && answer?.data?.repository?.mergeQueue===null &&
      answer.data.repository.mergeCommitAllowed===true && p?.reviewRequests?.totalCount===0 &&
      p && p.number===pr && p.state==="OPEN" && p.isDraft===false &&
      p.headRepository?.nameWithOwner===g.repository && p.baseRepository?.nameWithOwner===g.repository &&
      p.headRefName===g.source && p.baseRefName===g.target && p.headRefOid===source && p.baseRefOid===target &&
      p.mergeable==="MERGEABLE" && p.mergeStateStatus==="CLEAN" && p.mergeQueueEntry===null &&
      p.reviewDecision==="APPROVED");
    const commit=p.commits?.nodes?.[0],roll=commit?.commit?.statusCheckRollup;
    check(commit?.commit?.oid===source && roll?.state==="SUCCESS");
    const pages=[p.reviews,p.reviewThreads,roll.contexts,p.latestOpinionatedReviews];
    for(const [i,c] of cursors.entries()){
      const page=pages[i],meta=page?.pageInfo;
      check(Array.isArray(page?.nodes) && Number.isSafeInteger(page.totalCount) &&
        page.totalCount>=0 && typeof meta?.hasNextPage==="boolean");
      if(c.total===-1)c.total=page.totalCount;
      check(c.total===page.totalCount);
      if(c.done)continue;
      for(const row of page.nodes){
        if(i===0){
          // An older objection can be superseded. The latest opinion per reviewer is decisive.
          check(["APPROVED","COMMENTED","DISMISSED","CHANGES_REQUESTED"].includes(row?.state));
        }else if(i===3){
          check(["APPROVED","DISMISSED"].includes(row?.state));
          if(row.state==="APPROVED")approved=true;
        }else if(i===1)check(row?.isResolved===true);
        else check(row?.__typename==="CheckRun" ? row.status==="COMPLETED" && row.conclusion==="SUCCESS" :
          row?.__typename==="StatusContext" && row.state==="SUCCESS");
      }
      c.count+=page.nodes.length;
      if(meta.hasNextPage){
        check(page.nodes.length && c.count<c.total && typeof meta.endCursor==="string" &&
          meta.endCursor && !c.seen.has(meta.endCursor));
        c.after=meta.endCursor;c.seen.add(c.after);
      }else{
        check(c.count===c.total);c.done=true;
      }
    }
  }
  check(approved && cursors[2].count>0);
  return {atomic:false as const,reason:"GitHub cannot atomically guard both source and target or attest all required checks"};
}
