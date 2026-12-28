import {createPublicKey,randomUUID,sign,verify} from "node:crypto";
import {mkdtempSync,rmSync,readFileSync,realpathSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,relative,isAbsolute,sep} from "node:path";
import {isDeepStrictEqual} from "node:util";
import {serialized,type Attempt} from "./delivery-state.js";
import {git,prepare,refs,assertMerge,integrationCheck,coordinateMerge,type Input} from "./delivery-integration.js";
import {verifyDelivery} from "./delivery-acceptance.js";
export {initialize,status} from "./delivery-state.js";

function ensure(ok:unknown,why:string):asserts ok {if(!ok)throw Error("Delivery: "+why);}
function same(input:Input,previous:Attempt){
  return previous.epic===input.epic && previous.pr===input.pr &&
    isDeepStrictEqual(previous.accepted.grant,input.grant);
}

// Reconcile against first-parent history, never infer failure from a timeout.
// Even an externally created merge must have the verified parents and tree.
function reconcile(root:string,tip:string,event:Attempt){
  const {source,target}=event;
  ensure(git(root,"merge-base",target,tip)===target,"unknown target history, pending delivery blocked");
  if(tip===target)return;
  const rows=git(root,"log","--first-parent","--format=%H %P",target+".."+tip).split("\n");
  const matches=rows.filter(row=>row.split(" ").slice(1).includes(source));
  if(!matches.length){
    ensure(git(root,"merge-base",source,tip)!==source,"unknown integration, pending delivery blocked");
    return;
  }
  ensure(matches.length===1,"ambiguous history, pending delivery blocked");
  return matches[0].split(" ")[0];
}

function checkAcceptance(root:string,a:Attempt){
  const dir=mkdtempSync(join(tmpdir(),"wdd-accepted-"));
  try{
    git(root,"clone","--quiet","--no-local","--no-checkout","--",root,dir);
    git(dir,"checkout","--quiet","--detach",a.source);
    const trusted=JSON.parse(git(root,"show",a.target+":.wdd/config.json"));
    const verified=verifyDelivery(dir,a.epic,a.source,trusted,a.accepted.grant);
    ensure(isDeepStrictEqual(verified,a.accepted),"changed accepted evidence");
  }finally{rmSync(dir,{recursive:true,force:true});}
}

// Every previously verified result remains an obligation, independent of
// which branch the next attempt targets. Never discard an earlier target.
function missing(root:string,history:Attempt[]){
  return history.find(event=>{
    try{
      const ref="refs/heads/"+event.accepted.grant.target;
      return !event.actual || git(root,"merge-base",event.actual,ref)!==event.actual;
    }catch{return true;}
  });
}

export function deliver(input:Input,action:"run"|"resume"|"recheck",
  hook?:(stage:"intent"|"submitted"|"merged"|"recheck")=>void):Attempt {
  const {root,epic,pr,grant}=input;
  ensure(input.provider==="local","shared authority and atomic dual-ref protection required for GitHub");
  ensure(["run","resume","recheck"].includes(action),"unknown action");
  return serialized(root,(state,save,history)=>{
    function block(event:Attempt):never{
      save({...event,phase:"blocked",reason:"unknown or lost target history",
        recovery:"restore history and recheck, or request verified owner recovery"});
      throw Error("Delivery blocked: unknown target history");
    }
    const lost=missing(root,history);
    if(lost && state.phase!=="blocked"){
      block(state.phase==="intent" || state.phase==="merged"?state:lost);
    }
    ensure(!lost,"project blocked, restore verified history first");
    function post(event:Attempt,actual:string){
      const merged:Attempt={...event,phase:"merged",actual,reason:undefined,recovery:undefined};
      // During recheck a crash must leave the project blocked until success.
      if(event.phase!=="blocked")save(merged);
      hook?.(event.phase==="blocked"?"recheck":"merged");
      let reason="merge ancestry, parents or tree mismatch";
      let post;
      try{
        const {target}=refs(input);
        ensure(reconcile(root,target,merged)===actual,"merge history changed");
        assertMerge(root,actual,event.target,event.source,event.tree);
        reason="accepted evidence verification failed";
        checkAcceptance(root,event);
        reason="post-merge integration failed";
        post=integrationCheck(root,actual,epic);
        ensure(reconcile(root,refs(input).target,merged)===actual,"merge disappeared");
      }catch{
        save({...merged,phase:"blocked",reason,recovery:"diagnose and recheck this merge"});
        throw Error("Delivery blocked at "+actual+": "+reason+"; recheck required");
      }
      const result:Attempt={...merged,phase:"verified",post};
      save(result);return result;
    }

    if(state.phase==="blocked"){
      ensure(action==="recheck" && same(input,state) && state.actual,"project blocked, recheck required");
      return post(state,state.actual);
    }
    ensure(action!=="recheck","no failed post-check");
    if(state.phase==="intent" || state.phase==="merged"){
      ensure(action==="resume" && same(input,state),"pending delivery, resume original attempt");
      if(state.actual)return post(state,state.actual);
      let current;
      try{current=refs(input);}catch{return block(state);}
      let actual;
      try{actual=reconcile(root,current.target,state);}catch{return block(state);}
      if(actual)return post(state,actual);
      // The old transaction provably did not land. The replacement below
      // must independently satisfy every acceptance gate on its own OID.
    }else if(action==="resume"){
      ensure(state.phase==="verified" && same(input,state) && state.actual,"no matching delivery");
      const current=refs(input);
      let observed;
      try{observed=reconcile(root,current.target,state);}catch{return block(state);}
      if(observed!==state.actual)return block(state);
      ensure(current.source===state.source,
        "verified delivery no longer current");
      return state;
    }

    // Only a proven unmerged local transaction can reach a retry. Always
    // rebuild against live refs; a refreshed candidate has its own intent.
    const plan=prepare(input);
    if(state.phase==="intent"){
      // Reconcile once more on the exact refreshed target to close the gap
      // between the initial read and a changed source's new submission.
      let landed;
      try{landed=reconcile(root,plan.target,state);}catch{return block(state);}
      if(landed)return post(state,landed);
      if(plan.source===state.source)ensure(isDeepStrictEqual(plan.accepted,state.accepted),"changed acceptance");
      else ensure(plan.accepted.report!==state.accepted.report,"fresh acceptance required");
    }
    const {source,target,tree,merge,accepted,check,verdict}=plan;
    const event:Attempt={phase:"intent",id:randomUUID(),repository:grant.repository,pr,epic,
      source,target,tree,merge,accepted,check,verdict};
    coordinateMerge(plan,()=>{
      save(event);
      hook?.("intent");
    });
    hook?.("submitted");
    return post(event,merge);
  });
}

type Directive={attempt:string;revision:string;actor?:string};
function ownerDecision(root:string,blocked:Attempt,request:Directive,source:string){
  const subject=JSON.stringify(["wdd-recovery-v1",blocked.repository,blocked.epic,blocked.pr,
    blocked.id,blocked.actual??blocked.target,request.revision,source]);
  if(blocked.accepted.mode==="recorded"){
    const plan=JSON.parse(git(root,"show",blocked.source+":.wdd/epics/"+blocked.epic+".review.json"));
    ensure(request.actor && request.actor===plan.approval.owner,"expected recorded owner");
    return {actor:request.actor,subject};
  }
  ensure(request.actor===undefined,"signed owner required");
  function external(name:string){
    const value=process.env[name];
    ensure(value && isAbsolute(value) && relative(realpathSync(root),realpathSync(value)).startsWith(".."+sep),
      "external owner credentials required");
    return readFileSync(value);
  }
  const key=createPublicKey({type:"spki",format:"der",
    key:Buffer.from(JSON.parse(external("WDD_REVIEW_TRUST").toString()).owner,"base64")});
  const signature=sign(null,Buffer.from(subject),external("WDD_REVIEW_KEY"));
  ensure(verify(null,Buffer.from(subject),key,signature),"expected owner key");
  return {subject,signature:signature.toString("base64")};
}

// A human has already integrated a corrective delivery. This operation never
// moves a branch. It records an explicit, revision-specific owner decision
// only after checking a new accepted source and the actual repaired commit.
export function recover(input:Input,request:Directive):Attempt{
  const {root,epic,pr,grant}=input;
  ensure(input.provider==="local","local recovery only");
  return serialized(root,(state,save,history)=>{
    ensure(state.phase==="blocked" && same(input,state) && request.attempt===state.id,"wrong blocked attempt");
    ensure(!missing(root,history),"restore verified history first");
    const {source,target:actual}=refs(input);
    ensure(actual===request.revision,"wrong recovery revision");
    ensure(source!==state.source && actual!==state.actual,"fresh corrected result required");
    const prior=state.actual??state.target;
    ensure(git(root,"merge-base",prior,actual)===prior &&
      git(root,"merge-base",state.source,source)===state.source,"corrected history required");
    checkAcceptance(root,state);
    const directive=ownerDecision(root,state,request,source);
    const trusted=JSON.parse(git(root,"show",state.target+":.wdd/config.json"));
    const accepted=verifyDelivery(root,epic,source,trusted,grant);
    const planPath=":.wdd/epics/"+epic+".review.json";
    if(accepted.mode==="recorded")
      ensure(JSON.parse(git(root,"show",source+planPath)).approval.owner===request.actor,"changed owner");
    ensure(accepted.mode===state.accepted.mode && accepted.report!==state.accepted.report,
      "fresh corrected acceptance required");
    const target=git(root,"rev-parse",actual+"^1");
    const tree=git(root,"rev-parse",source+"^{tree}");
    assertMerge(root,actual,target,source,tree);
    ensure(git(root,"merge-base",prior,target)===prior,"lost recovery ancestry");
    const protectedPaths=["*.integration.json","*.approval.json","*.receipt.json","*.sig"]
      .map(p=>":(glob).wdd/reviews/**/"+p);
    ensure(!git(root,"diff","--name-only","--no-renames","--diff-filter=DMT",target,actual,"--",...protectedPaths),
      "lost historical evidence");
    const post=integrationCheck(root,actual,epic);
    const live=refs(input);
    ensure(live.target===actual && live.source===source && !missing(root,history),"recovery revision changed");
    const fixed:Attempt={id:randomUUID(),phase:"verified",recovered:state.id,repository:grant.repository,
      pr,epic,source,target,tree,accepted,check:post,post,actual,merge:actual,verdict:"pass",directive};
    save(fixed);return fixed;
  });
}
