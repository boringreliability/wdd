import {randomUUID} from "node:crypto";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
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

export function deliver(input:Input,action:"run"|"resume"|"recheck",
  hook?:(stage:"intent"|"submitted")=>void):Attempt {
  const {root,epic,pr,grant}=input;
  ensure(input.provider==="local","shared authority and atomic dual-ref protection required for GitHub");
  ensure(["run","resume","recheck"].includes(action),"unknown action");
  return serialized(root,(state,save)=>{
    function post(event:Attempt,actual:string){
      const merged:Attempt={...event,phase:"merged",actual,reason:undefined,recovery:undefined};
      // During recheck a crash must leave the project blocked until success.
      if(event.phase!=="blocked")save(merged);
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
      const current=refs(input);
      const actual=reconcile(root,current.target,state);
      if(actual)return post(state,actual);
      ensure(current.source===state.source,"pending source changed, renew acceptance");
    }else if(action==="resume"){
      ensure(state.phase==="verified" && same(input,state) && state.actual,"no matching delivery");
      const current=refs(input);
      ensure(reconcile(root,current.target,state)===state.actual && current.source===state.source,
        "verified delivery no longer current");
      return state;
    }

    // Only a proven unmerged local transaction can reach a retry. Always
    // rebuild against live refs; a refreshed candidate has its own intent.
    if(state.phase==="verified" && state.actual && state.accepted.grant.target===grant.target){
      const current=refs(input);
      ensure(git(root,"merge-base",state.actual,current.target)===state.actual,
        "previously verified merge missing from target history");
    }
    const plan=prepare(input);
    if(state.phase==="intent")ensure(isDeepStrictEqual(plan.accepted,state.accepted),"source changed during resume");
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
