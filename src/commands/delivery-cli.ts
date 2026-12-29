import {readFileSync} from "node:fs";
import {join} from "node:path";
import {readPolicy,type MergePolicy} from "./delivery-policy.js";
import {initialize,status,deliver,recover} from "./delivery.js";
import {prepare,git,type Input} from "./delivery-integration.js";

type State=ReturnType<typeof status>;
function summary(state?:State){
  if(!state || state.phase==="idle")return {phase:state?.phase??"unavailable"};
  const {phase,id,repository,pr,epic,source,target,tree,actual,check,post,accepted,recovered}=state;
  return {phase,id,repository,pr,epic,source,target,tree,actual,check,post,recovered,
    mode:accepted.mode,action:accepted.grant.action,report:accepted.report,mandate:accepted.mandate};
}
function guidance(state?:State){
  if(!state || state.phase==="idle")return {actor:"author",next:"verify setup and plan delivery"};
  const args=state.epic+" "+state.pr;
  if(state.phase==="blocked")return {actor:"operator",
    next:"diagnose, then delivery recheck "+args+" or ask the owner for verified recovery"};
  if(state.phase==="intent" || state.phase==="merged")
    return {actor:"operator",next:"delivery resume "+args};
  return {actor:"author",next:"retain the verified merge and plan the next delivery"};
}

// Only emit known fields. Never include raw provider output, child process
// errors, environment variables, untrusted CLI arguments or key paths.
export function deliveryCLI(root:string,args:string[]){
  const [action,epic,number,attempt,revision,flag,actor]=args;
  let policy:MergePolicy|undefined;
  let state:State|undefined;
  let reason="invalid project policy or command";
  function reply(ok:boolean,fields:Record<string,unknown>={}){
    // Keep active obligations visible, never decorate a failed request
    // or a new candidate with the previous delivery's success.
    const active=state && state.phase!=="idle" && state.phase!=="verified";
    const view=(!ok && !active) || action==="plan" && !active ? undefined : state;
    const output:Record<string,unknown>={ok,policy,...summary(view),...guidance(view),...fields};
    if(!ok){
      if(!output.reason)output.reason=active?"outstanding delivery requires attention":reason;
      if(output.phase==="unavailable"){
        output.phase="denied";output.actor="operator";
        output.next="inspect delivery status, policy and current refs";
      }
    }
    console.log(JSON.stringify(output));
    if(!ok)process.exitCode=1;
  }
  try{
    const read=(file:string)=>JSON.parse(readFileSync(join(root,".wdd",file),"utf8"));
    policy=readPolicy(read("config.json"));
    if(policy==="manual")return reply(action==="status" && args.length===1,
      {phase:"manual",reason:"automatic delivery disabled",actor:"owner",next:"use the existing manual review process"});
    const remote=!!git(root,"remote");
    if(action==="init" && args.length===1){
      reason="local journal setup unavailable or already initialized";
      if(remote || readPolicy(JSON.parse(git(root,"show","HEAD:.wdd/config.json")))!==policy)
        throw Error();
      initialize(root);state=status(root);return reply(true);
    }
    const query=action==="status" && args.length===1;
    const recovery=action==="recover" && (args.length===5 || args.length===7 && flag==="--as" && /^[a-z0-9][a-z0-9_.-]*$/.test(actor)) &&
      /^[a-f0-9-]{36}$/.test(attempt) && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(revision);
    if(!query && (!(recovery || args.length===3 && ["plan","run","resume","recheck"].includes(action)) ||
        !/^[a-z0-9][a-z0-9-]*$/.test(epic) || !/^[1-9][0-9]*$/.test(number) ||
        !Number.isSafeInteger(Number(number))))throw Error();
    if(remote && action!=="plan"){
      return reply(false,{phase:"blocked",reason:"remote lacks shared authority and atomic dual-ref protection",
        actor:"owner",next:"use supervised provider review without bypass"});
    }
    if(!remote){
      reason="journal missing, locked or inconsistent";
      state=status(root);
      if(query)return reply(state.phase==="idle" || state.phase==="verified",
        {reason:state.phase==="blocked"?state.reason:undefined});
      if(action==="plan" && state.phase!=="idle" && state.phase!=="verified")
        return reply(false,{reason:"outstanding delivery must be resolved first"});
    }
    reason="missing or invalid approved route";
    const grant=read("epics/"+epic+".review.json").delivery;
    const input:Input={root,epic,pr:Number(number),grant,provider:remote?"github":"local"};
    if(action==="plan"){
      reason="cannot verify accepted source, destination, provider checks or merge tree";
      const {source,target,tree,accepted,check}=prepare(input);
      return reply(!remote,{phase:remote?"blocked":"planned",source,target,tree,mode:accepted.mode,check,
        epic,pr:input.pr,repository:accepted.grant.repository,action:accepted.grant.action,mandate:accepted.mandate,
        report:accepted.report,reason:remote?"GitHub cannot atomically guard both refs":undefined,
        actor:remote?"owner":"operator",next:remote?"use supervised provider review":"delivery run "+epic+" "+number});
    }
    reason="delivery denied, check policy, authority, acceptance and current refs";
    if(recovery)state=recover(input,{attempt,revision,actor});
    else if(action==="run" || action==="resume" || action==="recheck")state=deliver(input,action);
    else throw Error();
    if(state.phase==="verified" && state.suspended)state=status(root);
    return reply(state.phase==="verified");
  }catch{
    if(policy==="after_acceptance"){
      try{state=status(root);}catch{state=undefined;}
    }
    reply(false,{reason:state?.phase==="blocked"?state.reason:reason});
  }
}
