import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { initProject } from "./commands/init.js";
import { createWard } from "./commands/ward-create.js";
import { updateWardStatus } from "./commands/ward-status.js";
import { completeWard } from "./commands/ward-complete.js";
import { validateProject } from "./commands/validate.js";

async function setup(t: import("node:test").TestContext, recorded = false) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "delegated-"));
  const root = path.join(temp, "project");
  fs.mkdirSync(root);
  const old = { ...process.env };
  t.after(() => {
    process.env = old;
    fs.rmSync(temp, { recursive: true, force: true });
  });
  const put = (p: string, value: unknown) =>
    fs.writeFileSync(
      path.resolve(root, p),
      typeof value === "string" ? value : JSON.stringify(value),
    );
  const read = (p: string) => fs.readFileSync(path.resolve(root, p), "utf8");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  const commit = () => {
    git("add", ".");
    git("commit", "-qm", "test");
  };
  git("init", "-q");
  git("config", "user.email", "pilot@example.org");
  git("config", "user.name", "Pilot");
  await initProject(root, { name: "test" });
  const ward = await createWard(root, { name: "demo", epic: "demo" });
  put(ward, read(ward).replace('status: "planned"', "status: planned\nreview_mode: delegated"));
  put(".wdd/epics/demo.md", "---\nepic: demo\nreview_mode: delegated\n---\nGoal");
  const keys: Record<string, string> = {};
  if (!recorded) for (const id of ["owner", "writer", "peer", "qa"]) {
    const pair = generateKeyPairSync("ed25519");
    keys[id] = pair.publicKey.export({ format: "der", type: "spki" }).toString("base64");
    put("../" + id, pair.privateKey.export({ format: "pem", type: "pkcs8" }));
  }
  if (!recorded) process.env.WDD_REVIEW_TRUST = path.join(temp, "trust.json");
  else { delete process.env.WDD_REVIEW_TRUST; delete process.env.WDD_REVIEW_KEY; }
  if (!recorded) put("../trust.json", {
    owner: keys.owner,
    agents: { writer: keys.writer, peer: keys.peer, qa: keys.qa },
  });
  const cmd = (name: string) => [process.execPath, "runner.cjs", name];
  const policy = {
    ...(recorded ? { approval: { mode: "recorded", owner: "dennis" } } : {}),
    integration: cmd("integration"),
    wards: {
      "demo-001": {
        author: "writer",
        red: "peer",
        gold: "qa",
        tests: ["spec"],
        files: ["app"],
        failure: "missing behavior",
        checks: {
          test: cmd("test"),
          regression: cmd("regression"),
          negative: cmd("negative"),
          smoke: cmd("smoke"),
        },
      },
    },
  };
  const config = ".wdd/epics/demo.review.json";
  put(config, policy);
  put(
    "runner.cjs",
    `
    const fs = require("node:fs");
    const fail = !fs.existsSync("app");
    const skip = !fail && fs.readFileSync("app","utf8")==="skip" && process.argv[2]==="smoke";
    console.log(JSON.stringify({passed: fail ? 0 : 1, failed: +fail, skipped: +skip,
      detail: fail ? "missing behavior" : "fixture executed"}));
    process.exitCode = +fail;
  `,
  );
  commit();
  const id = "demo-001";
  const status = (s: string) => updateWardStatus(root, "1", s);
  const invoke = async (actor: string, ...args: string[]) => {
    if (!recorded) process.env.WDD_REVIEW_KEY = path.join(temp, actor);
    const { reviewCommand } = await import("./commands/review.js");
    return reviewCommand(root, args);
  };
  const approve = () => invoke("owner", "approve", "demo", ...(recorded ? ["--as", "dennis"] : []));
  const run = (phase: string) => invoke("writer", "run", id, phase);
  const sign = (actor: string, phase: string) =>
    recorded ? invoke(actor, "record", id, phase, "--as", actor, "checked expected behavior")
      : invoke(actor, "sign", id, phase, "checked expected behavior");
  const red = async () => {
    await approve();
    await status("red");
    put("spec", "assert");
    commit();
    await run("red");
    await sign("peer", "red");
    await status("approved");
  };
  const gold = async (value = "ok") => {
    await red();
    put("app", value);
    await status("gold");
    commit();
  };
  return {
    root,
    put,
    read,
    ward,
    status,
    invoke,
    approve,
    run,
    sign,
    commit,
    red,
    gold,
    config,
    policy,
    keys,
  };
}

test("delegated status cannot advance without the epic owner's mandate", async (t) => {
  const f = await setup(t);
  await assert.rejects(f.status("red"), /mandate/);
  await assert.rejects(f.invoke("writer", "approve", "demo"), /key/);
});
test("Red requires independent approval and Gold freezes reviewed tests", async (t) => {
  const f = await setup(t);
  await f.approve();
  await f.status("red");
  f.put("spec", "assert");
  f.commit();
  await f.run("red");
  await assert.rejects(f.status("approved"), /signature/);
  await assert.rejects(f.sign("writer", "red"), /key/);
  await f.sign("peer", "red");
  await f.status("approved");
  f.put("spec", "weakened");
  f.commit();
  await assert.rejects(f.status("gold"), /test/i);
});
test("both completion paths reject absent Gold without side effects", async (t) => {
  const f = await setup(t);
  await f.gold();
  const original = f.read(f.ward);
  await assert.rejects(f.status("complete"), /gold/i);
  await assert.rejects(completeWard(f.root, "demo-001"), /gold/i);
  assert.equal(f.read(f.ward), original);
  assert.deepEqual(fs.readdirSync(path.join(f.root, ".wdd/memory/snapshots")), []);
});
test("exit zero with a required smoke skip blocks approval", async (t) => {
  const f = await setup(t);
  await f.gold("skip");
  await assert.rejects(f.run("gold"), /smoke/);
});
test("mandatory smoke and distinct reviewers cannot be waived", async (t) => {
  const f = await setup(t);
  Reflect.deleteProperty(f.policy.wards["demo-001"].checks, "smoke");
  f.put(f.config, f.policy);
  f.commit();
  await assert.rejects(f.approve(), /smoke/);
  f.policy.wards["demo-001"].checks.smoke = ["run"];
  f.policy.wards["demo-001"].gold = "writer";
  f.put(f.config, f.policy);
  f.commit();
  await assert.rejects(f.approve(), /distinct/);
});
test("out of scope, stale code and changed evidence fail closed", async (t) => {
  const f = await setup(t);
  await f.gold();
  await f.run("gold");
  await f.sign("qa", "gold");
  f.put("app", "different");
  await assert.rejects(f.status("complete"), /clean/);
  f.commit();
  await assert.rejects(f.status("complete"), /stale/i);
  f.put("extra", "outside");
  f.commit();
  await assert.rejects(f.run("gold"), /scope/);
});
test("tampering with a signed report or hand editing complete fails validation", async (t) => {
  const f = await setup(t);
  await f.gold();
  await f.run("gold");
  await f.sign("qa", "gold");
  const report = ".wdd/reviews/demo/demo-001.gold.json";
  f.put(report, f.read(report).replace("fixture executed", "forged"));
  await assert.rejects(f.status("complete"), /signature/);
  f.put(f.ward, f.read(f.ward).replace('status: "gold"', "status: complete"));
  assert.equal(validateProject(f.root).valid, false);
});
test("two signed reviews, verified completion, integration and human acceptance", async (t) => {
  const f = await setup(t);
  await f.gold();
  await f.run("gold");
  await assert.rejects(f.sign("peer", "gold"), /key/);
  await f.sign("qa", "gold");
  await completeWard(f.root, "demo-001");
  f.commit();
  await f.invoke("writer", "run", "demo", "integration");
  await assert.rejects(f.invoke("peer", "accept", "demo"), /key/);
  await f.invoke("owner", "accept", "demo");
  f.commit();
  await f.invoke("writer", "verify", "demo");
  assert.deepEqual(validateProject(f.root).errors, []);
});
test("an owner-approved scope cannot be silently extended", async (t) => {
  const f = await setup(t);
  await f.approve();
  f.policy.wards["demo-001"].files.push("extra");
  f.put(f.config, f.policy);
  await assert.rejects(f.status("red"), /changed since approval/);
});
test("a rejection preserves feedback and retires old evidence", async (t) => {
  const f = await setup(t);
  await f.gold();
  await updateWardStatus(f.root, "demo-001", "red", "case missing");
  f.commit();
  assert.match(f.read(".wdd/reviews/demo/demo-001.red.json.rejection.json"), /case missing/);
  await assert.rejects(f.status("approved"), /missing red/);
});
test("reusing a key across reviewer identities is rejected", async (t) => {
  const f = await setup(t);
  f.put("../trust.json", {
    owner: f.keys.owner,
    agents: { writer: f.keys.writer, peer: f.keys.writer, qa: f.keys.qa },
  });
  await assert.rejects(f.approve(), /distinct/);
});
test("the scheduler waits for an owner mandate and detects a replaced reviewer key", async (t) => {
  const { buildDependencyGraph, findReadyWards } = await import("./commands/graph.js");
  const f = await setup(t);
  const ready = () => findReadyWards(buildDependencyGraph(f.root)).map((w) => w.id);
  assert.deepEqual(ready(), []);
  await f.approve();
  assert.deepEqual(ready(), ["demo-001"]);
  f.put("../trust.json", {
    owner: f.keys.owner,
    agents: { writer: f.keys.peer, peer: f.keys.writer, qa: f.keys.qa },
  });
  assert.deepEqual(ready(), []);
  await assert.rejects(f.status("red"), /identity list/);
});

test("recorded epic completes without keys and keeps both owner decisions", async (t) => {
  const f = await setup(t, true);
  await assert.rejects(f.status("red"), /mandate/);
  await assert.rejects(f.invoke("writer", "approve", "demo", "--as", "writer"), /dennis/);
  await f.gold();
  await f.run("gold");
  await assert.rejects(completeWard(f.root, "demo-001"), /missing approval/);
  await assert.rejects(f.sign("peer", "gold"), /qa/);
  await f.sign("qa", "gold");
  await completeWard(f.root, "demo-001");
  f.commit();
  await f.invoke("writer", "run", "demo", "integration");
  await assert.rejects(f.invoke("qa", "accept", "demo", "--as", "qa"), /dennis/);
  await f.invoke("owner", "accept", "demo", "--as", "dennis");
  f.commit();
  await assert.rejects(f.invoke("writer", "verify", "demo"), /--recorded/);
  await f.invoke("writer", "verify", "demo", "--recorded");
  assert.deepEqual(validateProject(f.root).errors, []);
  await assert.rejects(f.invoke("writer", "run", "demo", "integration"), /accepted/);
  assert.equal(fs.readdirSync(path.join(f.root, ".wdd/reviews/demo")).some(x => x.endsWith(".sig")), false);
});

test("recorded approvals require the assigned reviewer, reason and unchanged evidence", async (t) => {
  const f = await setup(t, true);
  await f.approve();
  await f.status("red");
  f.put("spec", "assert");
  f.commit();
  await f.run("red");
  await assert.rejects(f.status("approved"), /missing approval/);
  await assert.rejects(f.sign("writer", "red"), /peer/);
  await assert.rejects(f.invoke("peer", "record", "demo-001", "red", "--as", "peer", " "), /note/);
  await assert.rejects(f.invoke("peer", "sign", "demo-001", "red", "reason"), /record/);
  await f.sign("peer", "red");
  const file = ".wdd/reviews/demo/demo-001.red.json";
  const record = JSON.parse(f.read(file + ".approval.json"));
  assert.equal(record.actor, "peer");
  assert.equal(record.commit, JSON.parse(f.read(file)).commit);
  await assert.rejects(f.sign("peer", "red"), /already/);
  f.put(file, f.read(file).replace("missing behavior", "missing behavior altered"));
  await assert.rejects(f.status("approved"), /invalid approval/);
});

test("signed plans never fall back to recorded approvals, even without keys", async (t) => {
  const f = await setup(t);
  await f.approve();
  await assert.rejects(f.invoke("peer", "record", "demo-001", "red", "--as", "peer", "ok"), /sign/);
  delete process.env.WDD_REVIEW_TRUST;
  await assert.rejects(f.status("red"), /WDD_REVIEW_TRUST/);
  f.put(f.config, { ...f.policy, approval: { mode: "recorded", owner: "dennis" } });
  await assert.rejects(f.status("red"), /mode|approval/);
});

test("recorded plan rejects overlapping roles, mode typos and scope drift", async (t) => {
  const f = await setup(t, true);
  for (const approval of [{mode:"record",owner:"dennis"}, {mode:"recorded",owner:"peer"}]) {
    f.put(f.config, { ...f.policy, approval });
    f.commit();
    await assert.rejects(f.approve(), /mode|distinct/);
  }
  f.put(f.config, f.policy);
  f.commit();
  await f.approve();
  f.policy.wards["demo-001"].gold = "another";
  f.put(f.config, f.policy);
  await assert.rejects(f.status("red"), /changed since approval/);
});

test("recorded Gold rejects changed tests, missing checks, stale commits and skips", async (t) => {
  const f = await setup(t, true);
  await f.gold("skip");
  await assert.rejects(f.run("gold"), /smoke/);
  await assert.rejects(f.sign("qa", "gold"), /smoke/);
  f.put("app", "ok");
  f.commit();
  await f.run("gold");
  f.put("app", "change");
  f.commit();
  await assert.rejects(f.sign("qa", "gold"), /stale/);
  f.put("spec", "weakened");
  f.commit();
  await f.run("gold");
  await assert.rejects(f.sign("qa", "gold"), /reviewed tests/);
});

test("configured reviewers decide via stdin, without author-supplied approvals", async (t) => {
  const f = await setup(t, true);
  const cmd = [process.execPath, "agent.cjs"];
  f.put(f.config, { ...f.policy, approval: {mode:"recorded",owner:"dennis",
    reviewers: {peer:[...cmd,"peer"],qa:[...cmd,"qa"]}} });
  f.put("agent.cjs", `
    const packet=JSON.parse(require("fs").readFileSync(0,"utf8"));
    if (packet.reviewer!==process.argv[2] || !packet.diff.includes("assert") ||
        !packet.spec.includes("demo") || !packet.checks.length) process.exit(1);
    const v=process.env.FIXTURE_DECISION || "approve";
    if (v==="edit") require("fs").appendFileSync(".wdd/reviews/demo/demo-001.red.json"," ");
    console.log(JSON.stringify({decision:v==="edit"?"approve":v,reason:"checked expected behavior"}));
  `);
  f.commit();
  await f.approve();
  await f.status("red");
  f.put("spec", "assert");
  f.commit();
  await f.run("red");
  const request = (phase: string) => f.invoke("writer","request","demo-001",phase);
  await assert.rejects(f.sign("peer","red"), /request/);
  process.env.FIXTURE_DECISION="maybe";
  await assert.rejects(request("red"), /decision/);
  process.env.FIXTURE_DECISION="edit";
  await assert.rejects(request("red"), /changed/);
  await assert.rejects(f.status("approved"), /missing approval/);
  delete process.env.FIXTURE_DECISION;
  await request("red");
  await f.status("approved");
  await f.status("gold");
  f.put("app","ok");
  f.commit();
  await f.run("gold");
  process.env.FIXTURE_DECISION="reject";
  await assert.rejects(request("gold"), /checked expected behavior/);
  await assert.rejects(f.status("complete"), /missing approval/);
  delete process.env.FIXTURE_DECISION;
  await assert.rejects(request("gold"), /rejected/);
  await updateWardStatus(f.root,"demo-001","red","reviewer rejected Gold");
  f.put("spec","assert again");
  f.put("app","missing");
  f.commit();
  await assert.rejects(f.status("approved"), /missing red/);
});

const demoId = "demo-001";
const reports = ".wdd/reviews/demo/demo-001";
async function retryFixture(t: import("node:test").TestContext, recorded = true,
                            adapter = false, mutation = false) {
  const f = await setup(t, recorded);
  f.put("app", "original");
  f.put("runner.cjs", `
    const fs = require("node:fs");
    const app = fs.readFileSync("app", "utf8");
    const spec = fs.readFileSync("spec", "utf8");
    const count = spec === "expanded" ? 2 : 1;
    const failed = app === "original" ? count : app === "mutant" && count === 2 ? 1 : 0;
    console.log(JSON.stringify({passed:count-failed,failed,skipped:0,
      detail:failed ? "missing behavior" : "passed"}));
    process.exitCode = +!!failed;
  `);
  if (adapter) {
    Object.assign(f.policy.approval!, {reviewers:{
      qa:[process.execPath,"agent.cjs"],peer:[process.execPath,"agent.cjs"]}});
    f.put("agent.cjs", `
      const p=JSON.parse(require('fs').readFileSync(0,'utf8'));
      if (p.round && (!p.comparison || !p.revisedTests.includes("expanded") ||
          p.retry.history[0].reason !== "gap" || p.comparison.after.result.failed !== 2))
        throw Error("missing retry context");
      console.log(process.env.ANSWER || JSON.stringify({decision:"approve",reason:"checked"}));
    `);
  }
  let target = "base";
  if (mutation) {
    f.put("app","mutant");
    f.commit();
    target = execFileSync("git",["rev-parse","HEAD"],{cwd:f.root,encoding:"utf8"}).trim();
    f.put("app","original");
  }
  Object.assign(f.policy.wards[demoId], {retry:{coverageTarget:target}});
  f.put(f.config, f.policy);
  f.commit();
  const request = (phase: string) => f.invoke("writer","request",demoId,phase);
  if (adapter) {
    await f.approve();
    await f.status("red");
    f.put("spec","assert");
    f.commit();
    await f.run("red");
    await request("red");
    await f.status("approved");
    await f.status("gold");
    f.put("app","ok");
    f.commit();
  } else await f.gold();
  await f.run("gold");
  const reject = (list: string, who = "qa") => f.invoke(who,"reject",demoId,"gold",
    list,...(recorded ? ["--as",who] : []),"gap");
  const reopen = async (test = "expanded") => {
    await updateWardStatus(f.root,demoId,"red","insufficient_coverage");
    f.put("spec",test);
    f.commit();
  };
  return {...f,reject,reopen,request};
}

for (const recorded of [true,false]) {
  test("coverage reruns both independent gates through acceptance: " +
      (recorded ? "recorded baseline" : "signed mutation"), async t => {
    const f = await retryFixture(t,recorded,false,!recorded);
    await assert.rejects(f.reject("insufficient_coverage","writer"),/expected --as|wrong signing/);
    await assert.rejects(f.reject("unknown"),/categories/);
    await f.reject("insufficient_coverage");
    await assert.rejects(f.sign("qa","gold"), /rejected/);
    await f.reopen();
    await f.run("red");
    const red = JSON.parse(f.read(reports+".1.red.json"));
    assert.equal(JSON.parse(red.comparison.before.stdout).failed, recorded ? 1 : 0);
    assert.equal(JSON.parse(red.comparison.after.stdout).failed, recorded ? 2 : 1);
    await assert.rejects(f.status("approved"),/missing approval|signature/);
    await assert.rejects(f.sign("writer","red"),/expected --as|wrong signing/);
    await f.sign("peer","red");
    await f.status("approved");
    await f.status("gold");
    f.commit();
    await f.run("gold");
    await assert.rejects(f.status("complete"),/missing approval|signature/);
    await f.sign("qa","gold");
    await completeWard(f.root,demoId);
    f.commit();
    await f.invoke("writer","run","demo","integration");
    await f.invoke("owner","accept","demo",...(recorded ? ["--as","dennis"] : []));
    f.commit();
    const verify = () => f.invoke("writer","verify","demo",...(recorded ? ["--recorded"] : []));
    await verify();
    const decision = reports+".gold.json.rejected.json";
    f.put(decision,f.read(decision).replace("insufficient_coverage","implementation_defect"));
    await assert.rejects(verify(),/signature|invalid approval/);
  });
}

test("adapter owns classification and receives old and new results in both rounds", async t => {
  const f = await retryFixture(t,true,true);
  await assert.rejects(f.reject("insufficient_coverage"),/request/);
  process.env.ANSWER = JSON.stringify({decision:"reject",categories:[],reason:"gap"});
  await assert.rejects(f.request("gold"),/categories/);
  process.env.ANSWER = JSON.stringify({decision:"reject",categories:["insufficient_coverage"],reason:"gap"});
  await assert.rejects(f.request("gold"),/rejected gold/);
  delete process.env.ANSWER;
  await f.reopen();
  await f.run("red");
  await f.request("red");
  await f.status("approved");
  await f.status("gold");
  f.commit();
  await f.run("gold");
  await f.request("gold");
  await completeWard(f.root,demoId);
});

test("coverage requires additional failures and unchanged implementation", async t => {
  const f = await retryFixture(t);
  await f.reject("insufficient_coverage");
  await f.reopen("cosmetic change");
  await assert.rejects(f.run("red"),/additional failures/);
  f.put("spec","expanded");
  f.put("app","different");
  f.commit();
  await assert.rejects(f.run("red"),/changed rejected implementation/);
  f.put("app","ok");
  f.commit();
  await assert.rejects(f.run("red"),/coverage retry changed/);
});

test("coverage freezes implementation after renewed Red", async t => {
  const f = await retryFixture(t);
  await f.reject("insufficient_coverage");
  await f.reopen();
  await f.run("red");
  await f.sign("peer","red");
  await f.status("approved");
  await f.status("gold");
  f.put("app","different");
  f.commit();
  await assert.rejects(f.run("gold"),/coverage retry changed/);
});

test("mixed defects cannot be downgraded by author feedback", async t => {
  const f = await retryFixture(t);
  await f.reject("insufficient_coverage,implementation_defect");
  await f.reopen();
  await assert.rejects(f.run("red"),/unexpected result/);
});

test("unclassified adapter decisions never opt into coverage", async t => {
  const f = await retryFixture(t,true,true);
  process.env.ANSWER = JSON.stringify({decision:"reject",reason:"insufficient_coverage"});
  await assert.rejects(f.request("gold"),/rejected gold/);
  delete process.env.ANSWER;
  await f.reopen();
  await assert.rejects(f.run("red"),/unexpected result/);
});

test("combined owner conflicts cannot be retried under the existing mandate", async t => {
  const f = await retryFixture(t);
  await f.reject("scope_violation,specification_conflict,insufficient_coverage");
  await f.reopen();
  await assert.rejects(f.run("red"),/owner mandate/);
});

test("every mixed category keeps the stricter route, including later Red objections", async () => {
  const { resolveRetry, categories, rejectionCategories } = await import("./commands/review-retry.js");
  const rejection = (list: string[]) => ({
    round:0, phase:"gold" as const, reviewer:"qa", commit:"rejected", reason:"fixture",
    categories:categories(list), digest:"evidence",
  });
  const policy = {coverageTarget:"base"};
  const coverage = rejection(["insufficient_coverage"]);
  assert.equal(resolveRetry([coverage],undefined,"base").coverage,undefined);
  assert.equal(resolveRetry([{...coverage,phase:"red"}],policy,"base").coverage,undefined);
  for (const kind of rejectionCategories.filter(k => k !== "insufficient_coverage")) {
    for (const history of [
      [rejection([kind,"insufficient_coverage"])],
      [rejection(["insufficient_coverage",kind])],
      [coverage,{...rejection([kind]),round:1,phase:"red" as const}],
    ]) {
      const result = () => resolveRetry(history,policy,"base");
      if (kind === "scope_violation" || kind === "specification_conflict")
        assert.throws(result,/owner mandate/);
      else assert.equal(result().coverage,undefined);
    }
  }
  for (const bad of [null, [], "insufficient_coverage", ["bad"], ["insufficient_coverage","insufficient_coverage"]])
    assert.throws(() => categories(bad),/categories/);
});

test("author feedback cannot replace an assigned Gold rejection", async t => {
  const f = await retryFixture(t);
  await f.reopen();
  await assert.rejects(f.run("red"),/reviewer rejection/);
});

test("edited comparison evidence cannot authorize a coverage round", async t => {
  const f = await retryFixture(t);
  await f.reject("insufficient_coverage");
  await f.reopen();
  await f.run("red");
  const file = reports+".1.red.json";
  const report = JSON.parse(f.read(file));
  report.comparison.after.exit = 0;
  f.put(file,report);
  await assert.rejects(f.sign("peer","red"),/unexpected result/);
});

test("coverage restores deleted implementation and test files in the disposable index", async t => {
  const { compareTests } = await import("./commands/review-retry.js");
  const f = await setup(t, true);
  const git = (...args: string[]) =>
    execFileSync("git", args, {cwd: f.root, encoding: "utf8"}).trim();
  f.put("removed.txt", "original");
  f.put("runner.cjs", `
    const fs = require("node:fs");
    const {execFileSync} = require("node:child_process");
    const items = ["removed.txt", "old-test", "new-test"];
    const read = name => fs.existsSync(name) ? fs.readFileSync(name,"utf8") : null;
    const tracked = execFileSync("git", ["ls-files", "--", ...items], {encoding:"utf8"});
    console.log(JSON.stringify({contents:items.map(read), tracked:tracked.trim().split("\\n")}));
  `);
  f.commit();
  const target = git("rev-parse","HEAD");
  git("rm","-q","removed.txt");
  f.put("old-test","old");
  f.commit();
  const rejected = git("rev-parse","HEAD");
  git("rm","-q","old-test");
  f.put("new-test","new");
  f.commit();
  const revision = git("rev-parse","HEAD");
  const worktrees = git("worktree","list","--porcelain");
  const {before,after} = compareTests(f.root,revision,{target,rejected},{
    files:["removed.txt"], tests:["old-test","new-test"], checks:{test:[process.execPath,"runner.cjs"]},
  });
  assert.equal(before.exit,0);
  assert.equal(after.exit,0);
  assert.deepEqual(JSON.parse(before.stdout),{
    contents:["original","old",null], tracked:["old-test","removed.txt"],
  });
  assert.deepEqual(JSON.parse(after.stdout),{
    contents:["original",null,"new"], tracked:["new-test","removed.txt"],
  });
  assert.equal(git("status","--porcelain"),"");
  assert.equal(git("worktree","list","--porcelain"),worktrees);
  assert.equal(git("rev-parse","HEAD"),revision);
});
