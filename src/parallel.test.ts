import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { initProject } from "./commands/init.js";
import { createWard } from "./commands/ward-create.js";
import { assembleSession } from "./commands/session.js";
import { completeWard } from "./commands/ward-complete.js";
import { updateWardStatus } from "./commands/ward-status.js";
import { validateProject } from "./commands/validate.js";

async function setup(t: import("node:test").TestContext) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "parallel-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const root = path.join(temp, "repo");
  await initProject(root, { name: "Test" });
  for (const epic of ["app", "ops"]) await createWard(root, { epic, name: epic + " task" });
  return root;
}

test("parallel handoffs replace only their own slot and never edit shared context", async (t) => {
  const root = await setup(t);
  const { handoff } = await import("./commands/handoff.js");
  const context = path.join(root, ".wdd", "CONTEXT.md");
  const before = fs.readFileSync(context, "utf8");
  handoff(root, "app-001", "opus", "superseded");
  handoff(root, "app-001", "codex", "keep this");
  handoff(root, "app-001", "opus", "current");
  handoff(root, "ops-001", "carbon", "unrelated");
  const out = assembleSession(root, { ward: "app-001" });
  assert.match(out, /keep this/);
  assert.match(out, /opus.*current/);
  assert.doesNotMatch(out, /superseded|unrelated|CURRENT WARD: ops/);
  assert.match(assembleSession(root, { ward: "ops-001" }), /CURRENT WARD: ops-001/);
  assert.throws(() => handoff(root, "app-001", "../evil", "x"));
  assert.throws(() => handoff(root, "app-001", "opus", "x".repeat(1500)));
  assert.equal(fs.readFileSync(context, "utf8"), before);
  assert.equal(validateProject(root).valid, true);
});

test("parallel completion leaves shared progress untouched and drops stale handoffs", async (t) => {
  const root = await setup(t);
  const { handoff } = await import("./commands/handoff.js");
  const progress = path.join(root, ".wdd/PROGRESS.md");
  const before = fs.readFileSync(progress, "utf8");
  for (const phase of ["red", "approved", "gold"]) await updateWardStatus(root, "app-001", phase);
  handoff(root, "app-001", "codex", "only while active");
  await completeWard(root, "app-001", true);
  const output = assembleSession(root);
  assert.doesNotMatch(output, /only while active/);
  assert.match(output, /1 of 2 Wards complete/);
  assert.equal(fs.readFileSync(progress, "utf8"), before);
});

test("sibling worktree notes appear only on request, with source and epic filter", async (t) => {
  const root = await setup(t);
  const { handoff } = await import("./commands/handoff.js");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
  git("init", "-q");
  git("add", ".");
  git("-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "init");
  const other = path.join(root, "..", "peer");
  git("worktree", "add", "-q", "-b", "feature", other);
  handoff(other, "ops-001", "carbon", "peer detail");
  assert.doesNotMatch(assembleSession(root), /peer detail/);
  assert.doesNotMatch(assembleSession(root, { epic: "app", worktrees: true }), /peer detail/);
  assert.match(
    assembleSession(root, { epic: "ops", worktrees: true }),
    /feature.*ops-001.*carbon.*peer detail/,
  );
});
