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
  ensure(firstParent(root,target,tip),"unknown target history, pending delivery blocked");
  if(tip===target){
    const log=git(root,"reflog","show","--format=%H","refs/heads/"+event.accepted.grant.target);
    ensure(!log.split("\n").includes(event.merge),"unknown submitted merge history");
    return;
  }
  const rows=git(root,"log","--first-parent","--format=%H %P",target+".."+tip).split("\n");
  const matches=rows.filter(row=>row.split(" ").slice(2).includes(source));
  if(!matches.length){
    ensure(git(root,"merge-base",source,tip)!==source,"unknown integration, pending delivery blocked");
    return;
  }
  ensure(matches.length===1,"ambiguous history, pending delivery blocked");
  return matches[0].split(" ")[0];
}

function isolated(root:string,source:string,epic:string,target:string,grant:Input["grant"]){
  const dir=mkdtempSync(join(tmpdir(),"wdd-accepted-"));
  try{
    git(root,"clone","--quiet","--no-local","--no-checkout","--",root,dir);
    git(dir,"checkout","--quiet","--detach",source);
    const trusted=JSON.parse(git(root,"show",target+":.wdd/config.json"));
    return verifyDelivery(dir,epic,source,trusted,grant);
  }finally{rmSync(dir,{recursive:true,force:true});}
}

// Every previously verified result remains an obligation, independent of
// which branch the next attempt targets. Never discard an earlier target.
function firstParent(root:string,base:string,tip:string){
  return git(root,"rev-list","--first-parent",tip).split("\n").includes(base);
}
function missing(root:string,history:Attempt[]){
  return history.find(event=>{
    try{
      const ref="refs/heads/"+event.accepted.grant.target;
      return !event.actual || !firstParent(root,event.actual,ref);
    }catch{return true;}
  });
}

export function deliver(input:Input,action:"run"|"resume"|"recheck",
  hook?:(stage:"intent"|"submitted"|"merged"|"recheck")=>void):Attempt {
  const {root,epic,pr,grant}=input;
  ensure(input.provider==="local","shared authority and atomic dual-ref protection required for GitHub");
  ensure(["run","resume","recheck"].includes(action),"unknown action");
  ensure(!git(root,"remote"),"shared authority required for remote");
  return serialized(root,(state,save,history)=>{
    function block(event:Attempt,suspended?:Attempt):never{
      save({...event,suspended,phase:"blocked",reason:"unknown or lost target history",
        recovery:"restore history and recheck, or request verified owner recovery"});
      throw Error("Delivery blocked: unknown target history");
    }
    const lost=missing(root,history);
    if(lost && state.phase!=="blocked"){
      block(lost,state.phase==="intent" || state.phase==="merged"?state:undefined);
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
        ensure(isDeepStrictEqual(isolated(root,event.source,event.epic,event.authority??event.target,event.accepted.grant),
          event.accepted),"changed accepted evidence");
        reason="post-merge integration failed";
        post=integrationCheck(root,actual,epic);
        ensure(reconcile(root,refs(input).target,merged)===actual && !missing(root,history),"merge disappeared");
      }catch{
        save({...merged,phase:"blocked",reason,recovery:"diagnose and recheck this merge"});
        throw Error("Delivery blocked at "+actual+": "+reason+"; recheck required");
      }
      const result:Attempt={...merged,phase:"verified",post};
      save(result);return result;
    }

    if(state.phase==="blocked"){
      ensure(action==="recheck" && same(input,state),"project blocked, recheck required");
      if(state.actual)return post(state,state.actual);
      const current=refs(input);
      const landed=reconcile(root,current.target,state);
      if(landed)return post(state,landed);

      // A recheck never submits. Restore the outstanding obligation.
      const pending:Attempt={...state,phase:"intent",reason:undefined,recovery:undefined};
      save(pending);return pending;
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
      else ensure(plan.accepted.report!==state.accepted.report &&
        git(root,"merge-base",state.source,plan.source)===state.source,"fresh descendant acceptance required");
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
// moves a branch. For example, an indirect merge T + (S + extra) and
// two consecutive merges of S both leave the intended result ambiguous.
// In either case keep the entire external history as the first parent
// of the repair. Its second parent is a newly accepted descendant of S.
// Recheck may only identify S as an integrated parent, never as first parent.
// Recovery records an explicit, revision-specific owner decision
// only after checking a new accepted source and the actual repaired commit.
export function recover(input:Input,request:Directive):Attempt{
  const {root,epic,pr,grant}=input;
  ensure(input.provider==="local","local recovery only");
  ensure(!git(root,"remote"),"shared authority required for remote");
  return serialized(root,(state,save,history)=>{
    ensure(state.phase==="blocked" && same(input,state)
      && request.attempt===state.id,"wrong blocked attempt");
    ensure(!missing(root,history),"restore verified history first");
    const {source,target:actual}=refs(input);
    ensure(actual===request.revision,"wrong recovery revision");
    ensure(source!==state.source && actual!==state.actual,"fresh corrected result required");
    // Bind repairs of ambiguous external integrations to the owner's
    // exact revision. Preserve the earlier target and any known submission.
    const logged=git(root,"reflog","show","--format=%H","refs/heads/"+grant.target).split("\n");
    const prior=state.actual??(logged.includes(state.merge)?state.merge:state.target);
    ensure(git(root,"merge-base",state.source,source)===state.source,"corrected history required");
    const directive=ownerDecision(root,state,request,source);
    // Keep the original trusted policy snapshot distinct from the actual
    // first parent, which may have lost its configuration during the incident.
    const authority=state.authority??state.target;
    const accepted=isolated(root,source,epic,authority,grant);
    const planPath=":.wdd/epics/"+epic+".review.json";
    if(accepted.mode==="recorded")
      ensure(JSON.parse(git(root,"show",source+planPath)).approval.owner===request.actor,"changed owner");
    ensure(accepted.mode===state.accepted.mode && accepted.report!==state.accepted.report,
      "fresh corrected acceptance required");
    const target=git(root,"rev-parse",actual+"^1");
    const tree=git(root,"rev-parse",source+"^{tree}");
    assertMerge(root,actual,target,source,tree);
    for(const old of [prior,state.target])
      ensure(git(root,"merge-base",old,target)===old,"lost recovery ancestry");
    const protectedPaths=["*.integration.json","*.approval.json","*.receipt.json","*.sig"]
      .map(p=>":(glob).wdd/reviews/**/"+p);
    for(const baseline of [state.target,prior,target,state.source])
      ensure(!git(root,"diff","--name-only","--no-renames","--diff-filter=DMT",baseline,actual,"--",...protectedPaths),
      "lost historical evidence");
    const post=integrationCheck(root,actual,epic);
    const live=refs(input);
    ensure(live.target===actual && live.source===source && !missing(root,history),"recovery revision changed");
    const fixed:Attempt={authority,id:randomUUID(),phase:"verified",suspended:state.suspended,recovered:state.id,repository:grant.repository,
      pr,epic,source,target,tree,accepted,check:post,post,actual,merge:actual,verdict:"pass",directive};
    save(fixed);return fixed;
  });
}
