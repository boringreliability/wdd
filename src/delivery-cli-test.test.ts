import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {resolve} from "node:path";
import {fixture} from "./delivery-acceptance-test.test.js";
import {project} from "./delivery-integration-test.test.js";
import {initialize} from "./commands/delivery.js";

export function cli(root:string,...args:string[]){
  const r=spawnSync(process.execPath,[resolve("dist/cli.js"),...args],{cwd:root,encoding:"utf8",timeout:60000});
  if(r.error)throw r.error;
  assert.equal(r.signal,null);
  return r;
}
export function client(root:string){
  return (ok:boolean,...args:string[])=>{
    const r=cli(root,"delivery",...args);
    assert.equal(r.status,ok?0:1,r.stdout+" "+r.stderr);
    const out=JSON.parse(r.stdout);
    assert.equal(out.ok,ok);assert.ok(out.phase && out.actor && out.next);
    return out;
  };
}

if(process.argv[1]?.endsWith("delivery-cli-test.test.ts")){
  test("built delivery status reports the default manual policy without creating a journal",async t=>{
    const f=await fixture(t,false,null);f.put(".wdd/config.json",{});f.commit();
    const before=f.git("show-ref");
    const r=cli(f.root,"delivery","status");
    assert.equal(r.status,0,"RED_DELIVERY_CLI cannot inspect manual status: "+r.stderr);
    const out=JSON.parse(r.stdout);assert.equal(out.policy,"manual");assert.equal(out.phase,"manual");
    assert.equal(out.ok,true);assert.equal(f.git("show-ref"),before);assert.equal(f.git("status","--porcelain"),"");
  });
  test("built plan verifies approved head and refreshes target without changing any refs",async t=>{
    const f=await project(t);initialize(f.root);const before=f.git("show-ref");
    const r=cli(f.root,"delivery","plan","demo","7");
    assert.equal(r.status,0,"RED_DELIVERY_CLI accepted plan unavailable: "+r.stderr);
    const plan=JSON.parse(r.stdout);
    assert.equal(plan.source,f.head);assert.equal(plan.target,f.target);
    assert.equal(plan.tree,f.git("merge-tree","--write-tree",f.target,f.head));
    assert.equal(f.git("show-ref"),before);
    const moved=f.move("main");const c=client(f.root);
    const done=c(true,"run","demo","7");
    assert.equal(done.phase,"verified");assert.equal(done.target,moved);
    assert.equal(done.actual,f.git("rev-parse","main"));assert.equal(f.runs(),"xxx");
    assert.equal(f.git("show","-s","--format=%P",done.actual),moved+" "+f.head);
    assert.equal(f.git("rev-parse",done.actual+"^{tree}"),plan.tree);
  });
}

export function command(root:string,...args:string[]){
  const r=cli(root,...args);assert.equal(r.status,0,r.stderr+" "+args.join(" "));
}
export function fresh(f:Awaited<ReturnType<typeof project>>){
  f.put(".wdd/PROGRESS.md","fresh progress");f.commit();
  command(f.root,"review","run","demo","integration");
  command(f.root,"epic","accept","demo","--as","dennis");return f.commit();
}
if(process.argv[1]?.endsWith("delivery-cli-test.test.ts")){
  test("denied rerun cannot report last successful phase and old merge",async t=>{
    const f=await project(t),c=client(f.root);c(true,"init");
    const previous=c(true,"run","demo","7");assert.equal(previous.phase,"verified");
    for(const args of [["run","demo","7"],["plan","demo","7"],["init"],["run","demo","7","--force"]]){
      const failure=c(false,...args);
      assert.notEqual(failure.phase,"verified","RED_DELIVERY_CLI denied action reports success phase");
      assert.ok(failure.reason);assert.ok(!failure.actual && !failure.id);
      assert.equal(c(true,"status").actual,previous.actual);
    }
  });
  test("plan after a verified delivery must identify only the newly accepted candidate",async t=>{
    const f=await project(t),c=client(f.root);c(true,"init");
    const previous=c(true,"run","demo","7");const source=fresh(f);
    f.git("config","wdd.localPR","8");
    const next=c(true,"plan","demo","8");
    assert.equal(next.source,source);assert.equal(next.target,previous.actual);
    assert.equal(next.actual,undefined,"RED_DELIVERY_CLI plan contains stale merge result");
    assert.equal(next.pr,8);assert.equal(next.epic,"demo");assert.equal(next.action,"release");
    for(const k of ["id","post","recovered"])assert.ok(!(k in next));
    assert.equal(next.mandate,JSON.parse(f.read(".wdd/reviews/demo/demo.1.integration.json")).mandate);
  });
}
