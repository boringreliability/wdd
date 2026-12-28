import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { authorizeDelivery } from "./delivery-policy.js";
import { reviewedIntegration, integrationFiles } from "./review.js";

function ensure(value: unknown, detail: string): asserts value {
  if (!value) throw Error("Delivery acceptance: " + detail);
}

// Verify a checkout of the exact PR head. No symbolic branch lookup and no
// progress, handoff or review-directory exemptions for the acceptance commit.
export function verifyDelivery(
  root: string, epic: string, head: string, trusted: unknown, request: unknown,
) {
  const git = (...args: string[]) => execFileSync("git", ["--no-replace-objects", ...args],
    { cwd: root, stdio: "pipe", maxBuffer: 32 * 1024 * 1024 });
  const str = (...args: string[]) => git(...args).toString().trim();
  ensure(/^[a-z0-9][a-z0-9-]*$/.test(epic), "invalid epic");
  ensure(str("rev-parse", "HEAD") === head, "source revision changed");
  ensure(!str("replace", "-l") && str("rev-parse", "--is-shallow-repository") === "false",
    "full original history required");
  ensure(!str("status", "--porcelain", "--untracked-files=all"), "dirty delivery");
  ensure(!str("ls-files", "--others", "--", ".wdd"), "unexpected untracked evidence");

  // Check byte equality even if local Git filters or index flags suppress diffs.
  const entries = git("ls-tree", "-r", "-z", head, "--", ".wdd").toString().split("\0");
  const files = new Map<string, Buffer>();
  for (const entry of entries.filter(Boolean)) {
    const [meta, file] = entry.split("\t");
    ensure(/^100(644|755) blob /.test(meta) && file && !file.includes("\ufffd"), "invalid evidence mode");
    const path = join(root, file);
    ensure(lstatSync(path).isFile(), "invalid evidence type");
    const bytes = readFileSync(path);
    const oid = createHash(head.length === 64 ? "sha256" : "sha1")
      .update("blob " + bytes.length + "\0").update(bytes).digest("hex");
    ensure(oid === meta.split(" ")[2], "edited evidence");
    files.set(file, bytes);
  }
  const plan = JSON.parse(files.get(".wdd/epics/" + epic + ".review.json")?.toString() || "{}");
  ensure(plan.delivery, "missing delivery binding");
  const config = JSON.parse(files.get(".wdd/config.json")?.toString() || "null");
  const grant = authorizeDelivery(trusted, config, plan.delivery, request);
  // Include each merge parent. A final-tree comparison misses edit/revert
  // sequences. Disable rename detection so moving evidence is a deletion.
  const protectedPaths=["*.integration.json","*.approval.json","*.receipt.json","*.sig"]
    .map(pattern=>":(glob).wdd/reviews/**/"+pattern);
  ensure(!str("log","--full-history","--diff-merges=separate","--no-renames",
    "--diff-filter=DMT","--format=%H","--name-only",head,"--",...protectedPaths),
    "immutable historical evidence changed");
  const folder=".wdd/reviews/"+epic;
  const name=folder+"/"+integrationFiles(join(root,folder),epic).latest;
  const evidence = files.get(name);
  ensure(evidence, "missing report");
  const integration = JSON.parse(evidence.toString()).commit;
  ensure(str("show", "-s", "--format=%P", head) === integration, "expected sole integration parent");
  const expected = [name];
  if (grant.action === "release") {
    expected.push(name + (plan.approval ? ".approval.json" : ".sig"));
  }
  const changes = git("diff-tree", "-r", "--no-renames", "--no-commit-id", "--name-status",
    "-z", integration, head).toString().split("\0");
  ensure(changes.length === expected.length * 2 + 1 &&
    expected.every((file, i) => changes[i * 2] === "A" && changes[i * 2 + 1] === file &&
      str("ls-tree", head, "--", file).startsWith("100644 blob ")), "unexpected acceptance delta");
  ensure(!files.has(name + (plan.approval ? ".sig" : ".approval.json")), "mixed receipt modes");
  if (grant.action === "correction")
    ensure(!files.has(name + ".sig") && !files.has(name + ".approval.json"), "unexpected receipt");
  const { run, mode } = reviewedIntegration(root, epic);
  ensure(run.delivery && run.commit === integration && head === str("rev-parse", "HEAD"),
    "stale integration revision");
  return Object.freeze({ epic, head, mode, grant, integration: run.commit, tree: run.delivery.tree,
    report: createHash("sha256").update(evidence).digest("hex"), mandate: run.mandate });
}

export type AcceptedDelivery = ReturnType<typeof verifyDelivery>;
