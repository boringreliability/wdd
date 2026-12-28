import {execFileSync,spawnSync} from "node:child_process";
import {mkdtempSync,existsSync,rmSync} from "node:fs";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {verifyDelivery} from "./delivery-acceptance.js";
import {authorizeDelivery,type DeliveryGrant} from "./delivery-policy.js";
import {githubStatus} from "./delivery-github.js";

export type Input={root:string;epic:string;pr:number;grant:DeliveryGrant;provider:"local"|"github"};
function requireOK(ok:unknown,msg:string):asserts ok {if(!ok)throw Error("Delivery: "+msg);}
export function git(root:string,...args:string[]){
  try{return execFileSync("git",["--no-replace-objects",...args],{cwd:root,encoding:"utf8",stdio:"pipe",
    maxBuffer:32*1024*1024}).trim();}
  catch{throw Error("Delivery: Git verification failed ("+args[0]+")");}
}
const branch=(s:string)=>"refs/heads/"+s;
export function refs(input:Input){
  const {root,pr,grant:g,provider}=input;
  requireOK(git(root,"rev-parse","--is-shallow-repository")==="false" && !git(root,"replace","-l") &&
    !process.env.GIT_GRAFT_FILE && !existsSync(resolve(root,git(root,"rev-parse","--git-path","info/grafts"))),
    "original full history required without grafts or shallow clones");
  requireOK(["local","github"].includes(provider) && Number.isSafeInteger(pr) && pr>0,"invalid provider or PR");
  requireOK(/^[a-z0-9][a-z0-9-]*$/.test(input.epic),"invalid epic");
  const config={merge_policy:"after_acceptance"};
  authorizeDelivery(config,config,g,g); // syntax and route only, authority comes from both commits
  let prefix="refs/heads/";
  if(provider==="local"){
    requireOK(!git(root,"remote"),"local authority cannot cover remotes");
    requireOK(git(root,"config","--local","--get-all","wdd.repository")===g.repository &&
      git(root,"config","--local","--get-all","wdd.localPR")===String(pr),"local PR identity mismatch");
    requireOK(!git(root,"worktree","list","--porcelain").split("\n").includes("branch "+branch(g.target)),
      "target checked out");
  }else{
    const url=git(root,"remote","get-url","origin");
    requireOK(["https://github.com/","git@github.com:"].some(pre=>[pre+g.repository,pre+g.repository+".git"].includes(url)),
      "GitHub repository mismatch");
    prefix="refs/remotes/origin/";
  }
  const ref=(s:string)=>git(root,"rev-parse","--verify",prefix+s+"^{commit}");
  return {source:ref(g.source),target:ref(g.target)};
}

function inspect(input:Input){
  const {root,grant,epic,pr}=input;
  const {source,target}=refs(input);
  const trusted=JSON.parse(git(root,"show",target+":.wdd/config.json"));
  const accepted=verifyDelivery(root,epic,source,trusted,grant);
  requireOK(git(root,"merge-base",source,target)!==source,"source already integrated");
  if(input.provider==="github")githubStatus({grant,pr,source,target});
  return {source,target,accepted};
}

export function assertMerge(root:string,commit:string,target:string,source:string,tree:string){
  requireOK(git(root,"show","-s","--format=%P %T",commit)===target+" "+source+" "+tree,
    "unexpected merge parents or tree");
}
export function integrationCheck(root:string,commit:string,epic:string){
  const plan=JSON.parse(git(root,"show",commit+":.wdd/epics/"+epic+".review.json"));
  const [cmd,...args]=plan.integration;
  const dir=mkdtempSync(join(tmpdir(),"wdd-delivery-")),work=join(dir,"test");
  try{
    git(root,"worktree","add","--quiet","--detach",work,commit);
    const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>
      ["PATH","HOME","TMPDIR","LANG","LC_ALL","SystemRoot"].includes(k)));
    const run=spawnSync(cmd,args,{cwd:work,env,encoding:"utf8",timeout:300000,maxBuffer:8388608});
    requireOK(!run.error && run.status===0,"integration failed");
    let result;
    try{result=JSON.parse(run.stdout);}catch{throw Error("integration failed: invalid output");}
    requireOK(Number.isSafeInteger(result?.passed) && result.passed>0 && result.failed===0 &&
      result.skipped===0 && typeof result.detail==="string" && result.detail.trim() &&
      git(work,"rev-parse","HEAD")===commit && !git(work,"status","--porcelain","--untracked-files=all"),
      "integration failed or inputs changed");
    return Object.freeze({passed:result.passed,failed:0,skipped:0});
  }finally{
    if(existsSync(join(work,".git")))git(root,"worktree","remove","--force",work);
    rmSync(dir,{recursive:true,force:true});
  }
}

const fresh=new WeakSet<object>();
export function prepare(request:Input){
  const input=Object.freeze({...request,grant:Object.freeze({...request.grant})});
  const {root,epic}=input;
  const {source,target,accepted}=inspect(input);
  let tree;
  try{tree=git(root,"merge-tree","--write-tree",target,source);}
  catch{throw Error("Delivery conflict: edits require fresh owner acceptance");}
  requireOK(/^[a-f0-9]{40,64}$/.test(tree),"merge conflict");
  const plan=JSON.parse(git(root,"show",source+":.wdd/epics/"+epic+".review.json"));
  const paths=Object.values<any>(plan.wards).flatMap(w=>[...w.files,...w.tests]);
  // Preserve all source-side changes since the common ancestor, including deletions,
  // plus this epic's unchanged inputs. Other epics may contribute their own files.
  const base=git(root,"merge-base","--all",target,source);
  requireOK(!base.includes("\n"),"ambiguous history");
  const delivered=execFileSync("git",["diff","--name-only","--no-renames","-z",base,source,"--"],
    {cwd:root,encoding:"utf8",stdio:"pipe"}).split("\0").filter(Boolean);
  requireOK(delivered.every(f=>!f.includes("\ufffd")),"unsupported path encoding");
  paths.push(...delivered,".wdd/config.json",".wdd/epics/"+epic+".md",".wdd/epics/"+epic+".review.json",
    ".wdd/wards/"+epic,".wdd/reviews/"+epic);
  requireOK(!git(root,"diff","--name-only","--no-renames",source,tree,"--",
    ...paths.map(f=>":(literal)"+f)),"accepted delivery changed, renew acceptance");
  const merge=git(root,"commit-tree",tree,"-p",target,"-p",source,"-m","Merge "+epic+" PR #"+input.pr);
  assertMerge(root,merge,target,source,tree);
  const check=integrationCheck(root,merge,epic);
  const result=Object.freeze({input,source,target,tree,merge,accepted,check,verdict:"pass" as const});
  fresh.add(result);
  return result;
}
export type Prepared=ReturnType<typeof prepare>;

// Internal coordinator boundary. Only an in-process, single-use plan can submit.
// The coordinator persists the exact intent before the atomic transaction.
export function coordinateMerge(plan:Prepared,persist:(merge:string)=>void){
  requireOK(fresh.delete(plan),"invalid or reused integration evidence");
  const {input,source,target,tree,merge}=plan;
  const {root,grant}=input;
  requireOK(input.provider==="local","GitHub cannot atomically guard both refs");
  const now=refs(input);
  requireOK(now.target===target && now.source===source,"stale source or target");
  inspect(input);
  assertMerge(root,merge,target,source,tree);
  const result:unknown=persist(merge);
  requireOK(result===undefined,"synchronous durable intent required");
  const transaction=["start","verify "+branch(grant.source)+" "+source,
    "update "+branch(grant.target)+" "+merge+" "+target,"prepare","commit",""].join("\n");
  try{execFileSync("git",["update-ref","--stdin"],{cwd:root,stdio:"pipe",input:transaction});}
  catch{throw Error("Delivery ref race or transaction failure");}
  return merge;
}
