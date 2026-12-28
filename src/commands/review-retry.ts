import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";

export const rejectionCategories = [
  "implementation_defect", "insufficient_coverage", "insufficient_evidence",
  "specification_conflict", "scope_violation",
] as const;
export type Category = typeof rejectionCategories[number];

export function categories(value: unknown): Category[] {
  if (!Array.isArray(value) || !value.length || new Set(value).size !== value.length ||
      !value.every(c => rejectionCategories.includes(c))) {
    throw new Error("Expected distinct rejection categories: " + rejectionCategories.join(", "));
  }
  return [...value].sort();
}

export type RetryPolicy = { coverageTarget: "base" | string };
export type Check = { name: string; argv: string[]; exit: number | null; stdout: string; stderr: string };
export type Rejection = {
  round: number;
  phase: "red" | "gold";
  commit: string;
  reviewer: string;
  reason: string;
  categories?: Category[];
  digest: string;
};
export type Retry = { history: Rejection[]; coverage?: { rejected: string; target: string } };
export type Comparison = { before: Check; after: Check };

export function resolveRetry(history: Rejection[], policy: RetryPolicy | undefined, base: string): Retry {
  // A subsequent Red decision cannot turn an ordinary Gold rejection into a
  // coverage exception. Keep all objections since the most recent Gold.
  const ownerRequired = history.some(r => r.categories?.some(
    c => c === "scope_violation" || c === "specification_conflict"));
  if (ownerRequired) throw new Error("Scope or specification conflict requires a new owner mandate");
  const gold = history.map(r => r.phase).lastIndexOf("gold");
  if (policy && gold >= 0 && history.slice(gold).every(r =>
      r.categories?.length === 1 && r.categories[0] === "insufficient_coverage")) {
    return { history, coverage: {
      rejected: history[gold].commit,
      target: policy.coverageTarget === "base" ? base : policy.coverageTarget,
    }};
  }
  return { history };
}

export function executeCheck(root: string, name: string, argv: string[]): Check {
  const env = { ...process.env };
  delete env.WDD_REVIEW_KEY;
  delete env.WDD_REVIEW_TRUST;
  const result = spawnSync(argv[0], argv.slice(1), {
    cwd: root, env, encoding: "utf8", timeout: 300000, maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return { name, argv, exit: result.status, stdout: result.stdout, stderr: result.stderr };
}

// Only implementation paths come from the owner-selected target. The runner,
// review plan and environment of both comparisons come from the Red revision.
// Separate checkouts prevent build cache and generated files crossing runs.
export function compareTests(root: string, revision: string, coverage: NonNullable<Retry["coverage"]>,
  plan: { files: string[]; tests: string[]; checks: Record<string, string[]> }): Comparison {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" });
  const paths = (files: string[]) => files.map(f => ":(literal)" + f);
  function trial(previous: boolean) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "wdd-coverage-"));
    const work = path.join(temp, "checkout");
    try {
      git(root, "worktree", "add", "--quiet", "--detach", work, revision);
      const restore = (from: string, files: string[]) => {
        // Restored paths deleted at HEAD must be tracked for git diff to see them.
        git(work, "restore", "--source", from, "--staged", "--worktree", "--", ...paths(files));
        if (git(work, "diff", "--name-only", "--no-renames", from, "--", ...paths(files)))
          throw new Error("Could not reproduce coverage inputs");
      };
      restore(coverage.target, plan.files);
      if (previous) restore(coverage.rejected, plan.tests);
      const result = executeCheck(work, "test", plan.checks.test);
      if (git(work, "rev-parse", "HEAD").trim() !== revision ||
          git(work, "diff", "--name-only", coverage.target, "--", ...paths(plan.files)) ||
          git(work, "diff", "--name-only", previous ? coverage.rejected : revision, "--", ...paths(plan.tests)))
        throw new Error("Coverage inputs changed during execution");
      return result;
    } finally {
      if (fs.existsSync(path.join(work, ".git"))) git(root, "worktree", "remove", "--force", work);
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }
  return { before: trial(true), after: trial(false) };
}
