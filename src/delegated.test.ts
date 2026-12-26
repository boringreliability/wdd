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

async function setup(t: import("node:test").TestContext) {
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
  for (const id of ["owner", "writer", "peer", "qa"]) {
    const pair = generateKeyPairSync("ed25519");
    keys[id] = pair.publicKey.export({ format: "der", type: "spki" }).toString("base64");
    put("../" + id, pair.privateKey.export({ format: "pem", type: "pkcs8" }));
  }
  process.env.WDD_REVIEW_TRUST = path.join(temp, "trust.json");
  put("../trust.json", {
    owner: keys.owner,
    agents: { writer: keys.writer, peer: keys.peer, qa: keys.qa },
  });
  const cmd = (name: string) => [process.execPath, "runner.cjs", name];
  const policy = {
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
    process.env.WDD_REVIEW_KEY = path.join(temp, actor);
    const { reviewCommand } = await import("./commands/review.js");
    return reviewCommand(root, args);
  };
  const approve = () => invoke("owner", "approve", "demo");
  const run = (phase: string) => invoke("writer", "run", id, phase);
  const sign = (actor: string, phase: string) =>
    invoke(actor, "sign", id, phase, "checked expected behavior");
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
