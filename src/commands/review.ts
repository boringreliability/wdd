import { authorizeDelivery, type DeliveryGrant } from "./delivery-policy.js";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { parseFrontmatter } from "../frontmatter.js";
import { normalizeWardId, parseWardId, resolveWardFile } from "../utils/ward-id.js";
import {
  categories, compareTests, executeCheck, rejectionCategories, resolveRetry,
  type Check, type Comparison, type Rejection, type Retry, type RetryPolicy,
} from "./review-retry.js";

type Plan = {
  retry?: RetryPolicy;
  author: string;
  red: string;
  gold: string;
  tests: string[];
  files: string[];
  failure: string;
  checks: Record<string, string[]>;
};
type Policy = {
  delivery?: DeliveryGrant;
  approval?: { mode: "recorded"; owner: string; reviewers?: Record<string, string[]> };
  integration: string[];
  wards: Record<string, Plan>;
};
type Phase = "red" | "gold" | "integration";
type Run = {
  delivery?: { grant: DeliveryGrant; tree: string };
  id: string;
  phase: Phase;
  round: number;
  commit: string;
  mandate: string;
  red?: string;
  retry?: Retry;
  comparison?: Comparison;
  time: string;
  node: string;
  platform: string;
  checks: Check[];
};
type Mandate = { epic: string; base: string; policy: string; roster: string };
type Trust = { owner: string; agents: Record<string, string> };

function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error("Delegated review: " + message);
}
const text = (value: unknown) => typeof value === "string" && value.trim().length > 0;
const digest = (data: string) => createHash("sha256").update(data).digest("hex");
const read = (file: string) => fs.readFileSync(file, "utf8");
const doc = (file: string) => parseFrontmatter(read(file));
const json = (file: string) => JSON.parse(read(file));
const write = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
};
function git(root: string, ...args: string[]) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}
function external(root: string, name: string) {
  const file = process.env[name];
  requireThat(
    file && path.isAbsolute(file),
    "set " + name + " to an absolute path outside the project",
  );
  const actual = fs.existsSync(file)
    ? fs.realpathSync(file)
    : path.join(fs.realpathSync(path.dirname(file)), path.basename(file));
  requireThat(
    path.relative(fs.realpathSync(root), actual).startsWith(".." + path.sep),
    name + " must be outside the project",
  );
  return file;
}
function publicKey(value: string) {
  const key = createPublicKey({ key: Buffer.from(value, "base64"), type: "spki", format: "der" });
  requireThat(
    key.asymmetricKeyType === "ed25519" &&
      key.export({ type: "spki", format: "der" }).toString("base64") === value,
    "expected a canonical Ed25519 public key",
  );
  return key;
}
function attest(root: string, file: string, key: string, note?: string) {
  const signature = file + ".sig";
  const payload = (reason: string) =>
    Buffer.from(JSON.stringify(["wdd-review-v1", path.basename(file), digest(read(file)), reason]));
  if (note !== undefined) {
    requireThat(text(note), "a review note is required");
    const privateKey = read(external(root, "WDD_REVIEW_KEY"));
    requireThat(
      createPublicKey(privateKey).equals(publicKey(key)),
      "wrong signing key for this role",
    );
    write(signature, { note, signature: sign(null, payload(note), privateKey).toString("base64") });
  }
  requireThat(fs.existsSync(signature), "missing signature for " + path.basename(file));
  const signed = json(signature);
  requireThat(
    text(signed.note) &&
      verify(null, payload(signed.note), publicKey(key), Buffer.from(signed.signature, "base64")),
    "invalid signature for " + path.basename(file),
  );
}

function slugFor(root: string, file: string) {
  const ward = doc(file).frontmatter;
  const slug = path.basename(path.dirname(file));
  if (
    slug === "wards" &&
    path.dirname(file) === path.join(root, ".wdd", "wards") &&
    ward.review_mode !== "delegated"
  )
    return;
  const prefix = path.join(root, ".wdd", "epics", slug);
  const epic = fs.existsSync(prefix + ".md") ? doc(prefix + ".md").frontmatter : {};
  if (
    ward.review_mode !== "delegated" &&
    epic.review_mode !== "delegated" &&
    !fs.existsSync(prefix + ".review.json") &&
    !fs.existsSync(path.join(root, ".wdd", "reviews", slug, "mandate.json"))
  )
    return;
  requireThat(
    ward.epic === slug &&
      epic.epic === slug &&
      epic.review_mode === "delegated" &&
      (ward.review_mode === undefined || ward.review_mode === "delegated"),
    "missing or conflicting delegated epic policy",
  );
  return slug;
}

function checkCommand(argv: string[], name: string) {
  requireThat(
    Array.isArray(argv) && argv.length > 0 && argv.every(text),
    "missing command for " + name,
  );
}

function checkResult(check: Check, failure?: string) {
  const label = check.name;
  let result;
  try {
    result = JSON.parse(check.stdout);
  } catch {
    throw new Error(label + " must print a JSON result. " + check.stderr.slice(-500));
  }
  const { passed, failed, skipped, detail } = result;
  requireThat(
    [passed, failed, skipped].every((n) => Number.isSafeInteger(n) && n >= 0) &&
      skipped === 0 &&
      text(detail),
    label + " has missing or skipped evidence",
  );
  requireThat(
    failure
      ? check.exit === 1 && failed > 0 && detail.includes(failure)
      : check.exit === 0 && failed === 0 && passed > 0,
    label + " unexpected result: " + detail,
  );
}

function checkComparison(comparison: Comparison | undefined, plan: Plan, current: Check) {
  requireThat(comparison?.before && comparison.after, "missing coverage evidence");
  const { before, after } = comparison;
  for (const trial of [before, after]) {
    requireThat(trial.name === "test" && JSON.stringify(trial.argv) === JSON.stringify(plan.checks.test),
      "wrong coverage command");
  }
  checkResult(before, before.exit === 0 ? undefined : plan.failure);
  checkResult(after, plan.failure);
  const old = JSON.parse(before.stdout);
  const revised = JSON.parse(after.stdout);
  const passing = JSON.parse(current.stdout);
  requireThat(revised.failed > old.failed && passing.passed >= old.passed + old.failed &&
    revised.failed + revised.passed === passing.passed,
    "changed tests must expose additional failures on the coverage target");
}

function wardSpec(source: string) {
  const { frontmatter, body } = parseFrontmatter(source);
  delete frontmatter.status;
  delete frontmatter.completed;
  delete frontmatter.review_round;
  return JSON.stringify([frontmatter, body]);
}

// Appending a report gives each new owner decision a distinct signed subject.
// Old projects and first integrations retain the original filename.
export function integrationFiles(folder:string, slug:string) {
  const pattern=new RegExp("^"+slug+"(?:[.]([1-9][0-9]*))?[.]integration[.]json$");
  const names=fs.existsSync(folder)?fs.readdirSync(folder).filter(n=>pattern.test(n)):[];
  const base=slug+".integration.json";
  const ordered=names.map((_,i)=>i?slug+"."+i+".integration.json":base);
  requireThat(ordered.every(n=>names.includes(n)),"missing integration history");
  return { latest:ordered.at(-1)??base, next:names.length?slug+"."+names.length+".integration.json":base };
}

class Review {
  readonly root: string;
  readonly slug: string;
  readonly policy: Policy;
  readonly folder: string;
  readonly mandateFile: string;
  readonly trust?: Trust;
  readonly owner?: string;
  readonly delivery?: DeliveryGrant;
  readonly policyHash: string;
  readonly specs = new Map<string, string>();

  constructor(root: string, slug: string, planOnly = false) {
    requireThat(/^[a-z0-9][a-z0-9-]*$/.test(slug), "invalid epic id");
    this.root = root;
    this.slug = slug;
    this.folder = path.join(root, ".wdd", "reviews", slug);
    this.mandateFile = path.join(this.folder, "mandate.json");
    const prefix = path.join(root, ".wdd", "epics", slug);
    this.policy = json(prefix + ".review.json");
    if (this.policy.delivery !== undefined) {
      const project = json(path.join(root, ".wdd", "config.json"));
      this.delivery = authorizeDelivery(project, project, this.policy.delivery, this.policy.delivery);
    }
    // A missing approval setting always selects the original signed protocol.
    if (this.policy.approval !== undefined) {
      const a = this.policy.approval;
      requireThat(a?.mode === "recorded" && text(a.owner), "unknown approval mode or missing owner");
      this.owner = a.owner;
    }
    checkCommand(this.policy.integration, "integration");
    const used = new Set<string>();
    for (const [id, p] of Object.entries(this.policy.wards)) {
      requireThat(parseWardId(id)?.epic === slug, "use scoped ward ids");
      const file = resolveWardFile(root, id);
      requireThat(slugFor(root, file) === slug, "ward outside delegated epic");
      const local = doc(file).frontmatter;
      requireThat(local.ward === parseWardId(id)?.num, "ward id mismatch");
      this.specs.set(id, path.relative(root, file).split(path.sep).join("/"));
      const roles = [p.author, p.red, p.gold];
      requireThat(roles.every(text) && new Set(roles).size === 3, "three distinct agents required");
      if (this.owner) {
        const reviewers = this.policy.approval?.reviewers;
        if (reviewers !== undefined) {
          requireThat(reviewers && typeof reviewers === "object", "missing reviewer commands");
          for (const id of [p.red, p.gold]) checkCommand(reviewers[id], "reviewer " + id);
        }
        const ids = [...roles, this.owner];
        requireThat(ids.every(id => /^[a-z0-9][a-z0-9_.-]*$/.test(id)) &&
          new Set(ids).size === 4, "four distinct lowercase role names required");
      }
      if (p.retry !== undefined) {
        const target = p.retry?.coverageTarget;
        requireThat(target === "base" || (typeof target === "string" && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(target)),
          "coverageTarget must be base or a full mutation commit");
        if (target !== "base") git(root, "cat-file", "-e", target + "^{commit}");
      }
      requireThat(text(p.failure), "specify the expected Red failure");
      for (const name of ["test", "negative", "regression", "smoke"])
        checkCommand(p.checks[name], name);
      for (const [name, argv] of Object.entries(p.checks)) checkCommand(argv, name);
      for (const group of [p.files, p.tests]) {
        requireThat(
          Array.isArray(group) && group.length > 0,
          "declare implementation and test files",
        );
        for (const f of group) {
          requireThat(
            text(f) &&
              !used.has(f) &&
              !f.startsWith(".wdd/") &&
              !f.startsWith(".git/") &&
              !f.startsWith("/") &&
              !f.includes("\\") &&
              !f.includes(":") &&
              f.split("/").every((part) => part && part !== "." && part !== ".."),
            "invalid or overlapping scope: " + f,
          );
          used.add(f);
        }
      }
    }
    requireThat(this.specs.size, "empty epic");
    this.policyHash = digest(
      JSON.stringify([
        read(prefix + ".md"),
        this.policy,
        [...this.specs.values()].map((f) => wardSpec(read(path.join(root, f)))),
      ]),
    );
    if (planOnly || this.owner) return;
    const trust: Trust = json(external(root, "WDD_REVIEW_TRUST"));
    this.trust = trust;
    const keys = [trust.owner, ...Object.values(trust.agents)];
    requireThat(keys.length === new Set(keys).size, "distinct signing keys required");
    keys.forEach(publicKey);
    for (const p of Object.values(this.policy.wards)) {
      for (const who of [p.author, p.red, p.gold])
        requireThat(Object.hasOwn(trust.agents, who), "unknown agent " + who);
    }
  }

  roster() {
    if (this.owner) {
      const roles = Object.entries(this.policy.wards).map(([id, p]) => [id, p.author, p.red, p.gold]);
      return digest(JSON.stringify([this.owner, roles]));
    }
    return digest(JSON.stringify([this.trust!.owner, ...Object.entries(this.trust!.agents).sort()]));
  }
  approvalPath(file: string) {
    if (!this.owner) return file + ".sig";
    return file + (file.endsWith(".rejected.json") ? ".receipt.json" : ".approval.json");
  }
  // These receipts catch stale or edited evidence. Names are self-declared.
  // Never use them as a substitute for authenticating a signed plan.
  decision(file: string, commit: string, reviewer?: string, note?: string, actor?: string) {
    if (!this.owner) {
      const key = reviewer ? this.trust!.agents[reviewer] : this.trust!.owner;
      return attest(this.root, file, key, note);
    }
    const expected = reviewer ?? this.owner;
    const receipt = this.approvalPath(file);
    const evidence = digest(read(file));
    requireThat(!fs.existsSync(file + ".sig"), "approval mode conflict with signed evidence");
    if (note !== undefined) {
      requireThat(actor === expected, "expected --as " + expected);
      requireThat(text(note), "a review note is required");
      requireThat(!fs.existsSync(receipt), "already recorded for this round");
      write(receipt, {
        mode: "recorded", actor, note, commit, evidence,
        subject: path.basename(file), time: new Date().toISOString(),
      });
    }
    requireThat(fs.existsSync(receipt), "missing approval for " + path.basename(file));
    const saved = json(receipt);
    requireThat(
      saved.mode === "recorded" && saved.actor === expected && text(saved.note) &&
      saved.commit === commit && saved.evidence === evidence &&
      saved.subject === path.basename(file) && text(saved.time) && Number.isFinite(Date.parse(saved.time)),
      "invalid approval for " + path.basename(file),
    );
  }
  head() {
    return git(this.root, "rev-parse", "HEAD").trim();
  }
  clean() {
    const changes = git(
      this.root,
      "status",
      "--porcelain",
      "-z",
      "--untracked-files=all",
      "--",
      ".",
      ":(exclude).wdd/reviews",
      ":(exclude).wdd/handoffs",
    );
    requireThat(
      !changes,
      "commit changes before collecting or approving evidence (clean checkout required)",
    );
  }
  ancestor(commit: string, tip: string) {
    requireThat(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit), "invalid revision");
    git(this.root, "merge-base", "--is-ancestor", commit, tip);
  }
  changed(start: string, end: string) {
    return git(this.root, "diff", "--name-only", "--no-renames", "-z", start, end, "--")
      .split("\0")
      .filter(Boolean);
  }
  approve(actor?: string) {
    this.clean();
    for (const id of this.specs.keys())
      requireThat(
        this.state(id).status === "planned",
        "approve the epic before starting its wards",
      );
    if (this.owner) {
      requireThat(actor === this.owner, "expected --as " + this.owner);
      requireThat(!fs.existsSync(this.approvalPath(this.mandateFile)) &&
        !fs.existsSync(this.mandateFile + ".sig"), "existing approval for this epic");
    } else {
      const key = read(external(this.root, "WDD_REVIEW_KEY"));
      requireThat(createPublicKey(key).equals(publicKey(this.trust!.owner)), "owner key required");
    }
    requireThat(
      !fs.existsSync(this.mandateFile),
      "existing mandate, use a new epic for revised scope",
    );
    const base = this.head();
    write(this.mandateFile, {
      ...(this.owner ? { mode: "recorded" } : {}),
      epic: this.slug,
      base,
      policy: this.policyHash,
      roster: this.roster(),
    });
    this.decision(this.mandateFile, base, undefined, "Approved epic and verification plan", actor);
  }
  mandate() {
    requireThat(fs.existsSync(this.mandateFile), "missing owner mandate for " + this.slug);
    const m: Mandate & { mode?: string } = json(this.mandateFile);
    requireThat(m.mode === this.policy.approval?.mode, "approval mode changed since mandate");
    this.decision(this.mandateFile, m.base);
    requireThat(
      m.epic === this.slug && m.policy === this.policyHash,
      "epic scope, ward or checks changed since approval",
    );
    requireThat(m.roster === this.roster(), "review identity list changed since approval");
    this.ancestor(m.base, this.head());
    return m;
  }
  state(id: string) {
    requireThat(this.specs.has(id), "ward outside approved scope: " + id);
    return doc(path.join(this.root, this.specs.get(id)!)).frontmatter;
  }
  scope(base: string, commit: string) {
    const allowed = new Set([
      ...this.specs.values(),
      ...Object.values(this.policy.wards).flatMap((p) => [...p.files, ...p.tests]),
    ]);
    const changes = this.changed(base, commit);
    for (const f of changes) {
      requireThat(
        allowed.has(f) ||
          f.startsWith(".wdd/reviews/" + this.slug + "/") ||
          f.startsWith(".wdd/handoffs/") ||
          f === ".wdd/PROGRESS.md" ||
          f.startsWith(".wdd/memory/snapshots/"),
        "out of scope: " + f,
      );
    }
    return changes;
  }
  round(id: string, phase: Phase) {
    const round = phase === "integration" ? 0 : (this.state(id).review_round ?? 0);
    requireThat(Number.isSafeInteger(round) && Number(round) >= 0, "invalid review round");
    return Number(round);
  }
  filename(id: string, phase: Phase, round = this.round(id, phase)) {
    if (phase==="integration" && this.delivery)
      return path.join(this.folder,integrationFiles(this.folder,id).latest);
    return path.join(this.folder, id + (round ? "." + round : "") + "." + phase + ".json");
  }
  commands(id: string, phase: Phase) {
    if (phase === "integration") return { integration: this.policy.integration };
    const checks = this.policy.wards[id].checks;
    return phase === "red" ? { test: checks.test } : checks;
  }
  // Author feedback is never a routing input. A typed rejection binds the
  // reviewer's classification to this exact report, revision and mandate.
  reject(id: string, phase: "red" | "gold", value: unknown, reason: string, actor?: string) {
    const reviewer = this.policy.wards[id][phase];
    requireThat(text(reason), "expected rejection reason");
    const list = categories(value);
    const file = this.filename(id, phase);
    const rejected = file + ".rejected.json";
    requireThat(!fs.existsSync(this.approvalPath(file)) && !fs.existsSync(rejected) &&
      !fs.existsSync(this.approvalPath(rejected)), "already decided for this round");
    const run = this.check(id, phase, true, undefined, undefined, true);
    if (this.owner) requireThat(actor === reviewer, "expected --as " + reviewer);
    else requireThat(createPublicKey(read(external(this.root, "WDD_REVIEW_KEY")))
      .equals(publicKey(this.trust!.agents[reviewer])), "wrong signing key for this role");
    write(rejected, { reviewer, commit: run.commit, evidence: digest(read(file)),
      time: new Date().toISOString(), reason, categories: list });
    this.decision(rejected, run.commit, reviewer, reason, actor);
  }

  retry(id: string, phase: Phase, commit: string, base: string): Retry | undefined {
    if (phase === "integration") return;
    const plan = this.policy.wards[id];
    const count = this.round(id, phase);
    if (!count) return;
    requireThat(count <= fs.readdirSync(this.folder).length || !plan.retry, "missing rejection history");
    const history: Rejection[] = [];
    let prior = base;
    for (let round = 0; round < count; round++) {
      const decisions = (["red", "gold"] as const).filter(stage =>
        fs.existsSync(this.filename(id, stage, round) + ".rejected.json"));
      // Old workflows could reopen without a reviewer decision. These
      // transitions can never authorize an exception.
      if (!plan.retry && !decisions.length) continue;
      requireThat(decisions.length === 1, "expected one reviewer rejection per retry");
      const stage = decisions[0];
      const file = this.filename(id, stage, round);
      const rejected = file + ".rejected.json";
      const decision = json(rejected);
      if (!plan.retry && decision.categories === undefined &&
          !fs.existsSync(this.approvalPath(rejected))) continue;
      const run: Run = json(file);
      const reviewer = plan[stage];
      requireThat(run.id === id && run.phase === stage && run.round === round &&
        run.mandate === digest(read(this.mandateFile)) && run.commit === decision.commit &&
        decision.reviewer === reviewer && text(decision.reason) &&
        decision.evidence === digest(read(file)) && !fs.existsSync(this.approvalPath(file)),
        "invalid rejection history");
      this.ancestor(prior, run.commit);
      prior = run.commit;
      const list = decision.categories === undefined ? undefined : categories(decision.categories);
      if (list || fs.existsSync(this.approvalPath(rejected))) {
        this.decision(rejected, run.commit, reviewer);
        requireThat(list, "missing rejection categories");
      } else requireThat(this.owner, "unsigned rejection");
      if (stage === "gold") {
        const red = this.filename(id, "red", round);
        requireThat(run.red === digest(read(red)), "changed rejected round Red");
        this.decision(red, json(red).commit, plan.red);
      }
      history.push({round, phase: stage, commit: run.commit, reviewer,
        reason: decision.reason, categories: list, digest: digest(read(rejected))});
    }
    if (!history.length) return;
    this.ancestor(prior, commit);
    const retry = resolveRetry(history, plan.retry, base);
    const gold = [...history].reverse().find(r => r.phase === "gold");
    if (gold && phase === "red" && (plan.retry || gold.categories)) {
      const delta = this.changed(gold.commit, commit);
      requireThat(plan.tests.some(f => delta.includes(f)), "retry needs changed tests");
      requireThat(!plan.files.some(f => delta.includes(f)), "changed rejected implementation");
    }
    if (retry.coverage) {
      const { rejected, target } = retry.coverage;
      const paths = plan.files.map(f => ":(literal)" + f);
      requireThat(!git(this.root, "diff", "--name-only", "--no-renames", rejected, commit, "--", ...paths),
        "coverage retry changed implementation");
      requireThat(!git(this.root, "log", "-1", "--full-history", "--format=%H",
        rejected + ".." + commit, "--", ...paths), "coverage retry changed implementation");
      const targetChanges = this.changed(target, rejected);
      requireThat(plan.files.some(f => targetChanges.includes(f)),
        "coverage target must differ from rejected implementation");
      const last = history[history.length - 1];
      const revised = this.changed(last.commit, commit);
      requireThat(plan.tests.some(f => revised.includes(f)),
        "coverage retry needs newly revised tests");
    }
    return retry;
  }

  request(id: string, phase: "red" | "gold") {
    const plan = this.policy.wards[id];
    const reviewer = plan[phase];
    const cmd = this.policy.approval?.reviewers?.[reviewer];
    requireThat(cmd, "no reviewer command for " + reviewer);
    const file = this.filename(id, phase);
    const rejected = file + ".rejected.json";
    requireThat(!fs.existsSync(rejected), "review rejected, start a new Red round");
    requireThat(!fs.existsSync(this.approvalPath(file)), "already approved for this round");
    const evidence = digest(read(file));
    const run = this.check(id, phase, true, undefined, undefined, true);
    const base = this.mandate().base;
    const comparison: Comparison | undefined = run.retry?.coverage
      ? (phase === "red" ? run : json(this.filename(id, "red"))).comparison : undefined;
    const packet = {
      id, phase, reviewer, commit: run.commit, evidence, round: run.round,
      rejectionCategories,
      ...(run.retry ? { retry: run.retry } : {}),
      ...(run.retry?.coverage ? {
        revisedTests: git(this.root, "diff", "--no-ext-diff", "--no-textconv",
          run.retry.coverage.rejected, run.commit, "--", ...plan.tests.map(f => ":(literal)" + f)),
        comparison: Object.fromEntries(Object.entries(comparison!).map(([key, check]) =>
          [key, { exit: check.exit, result: JSON.parse(check.stdout) }])),
      } : {}),
      spec: read(path.join(this.root, this.specs.get(id)!)),
      plan,
      diff: git(this.root, "diff", "--no-ext-diff", "--no-textconv", "--no-renames",
        base, run.commit, "--", ...[...plan.tests, ...plan.files].map(f => ":(literal)" + f)),
      checks: run.checks.map(({name, exit, stdout}) => ({name, exit, result: JSON.parse(stdout)})),
    };
    const env = { ...process.env };
    delete env.WDD_REVIEW_KEY;
    delete env.WDD_REVIEW_TRUST;
    const result = spawnSync(cmd[0], cmd.slice(1), {
      cwd: this.root, encoding: "utf8", input: JSON.stringify(packet), env,
      timeout: 660000, maxBuffer: 1024 * 1024,
    });
    if (result.error) throw result.error;
    requireThat(result.status === 0, "reviewer command failed: " + reviewer + " " + result.stderr.slice(-500));
    let answer;
    try {
      answer = JSON.parse(result.stdout);
    } catch {
      throw new Error("Expected a JSON review decision from " + reviewer);
    }
    requireThat(answer && ["approve", "reject"].includes(answer.decision) && text(answer.reason),
      "invalid decision from " + reviewer);
    requireThat(!("category" in answer) && (answer.decision === "reject" || !("categories" in answer)),
      "invalid decision categories");
    if ("categories" in answer) requireThat(Object.keys(answer).every(k =>
      ["decision", "reason", "categories"].includes(k)), "unexpected structured decision field");
    this.clean();
    requireThat(this.head() === run.commit && digest(read(file)) === evidence,
      "commit or evidence changed during review");
    if (answer.decision === "reject") {
      if (answer.categories !== undefined) {
        this.reject(id, phase, answer.categories, answer.reason, reviewer);
      } else write(rejected, { reviewer, commit: run.commit, evidence, time: new Date().toISOString(),
        reason: answer.reason });
      throw new Error(reviewer + " rejected " + phase + ": " + answer.reason);
    }
    this.check(id, phase, true, answer.reason, reviewer);
    console.log(reviewer + " approved " + phase + ": " + answer.reason);
  }
  check(id: string, phase: Phase, current: boolean, note?: string, actor?: string, pending = false,
    file = this.filename(id, phase)): Run {
    const m = this.mandate();
    requireThat(fs.existsSync(file), "missing " + phase + " evidence for " + id);
    const run: Run = json(file);
    requireThat(
      text(run.node) &&
        text(run.platform) &&
        text(run.time) &&
        Number.isFinite(Date.parse(run.time)),
      "missing run metadata",
    );
    requireThat(
      run.id === id &&
        run.phase === phase &&
        run.round === this.round(id, phase) &&
        run.mandate === digest(read(this.mandateFile)),
      "wrong review context",
    );
    this.ancestor(run.commit, this.head());
    this.ancestor(m.base, run.commit);
    const changes = this.scope(m.base, run.commit);
    if (current) {
      this.clean();
      requireThat(this.head() === run.commit, "stale " + phase + " evidence");
    }
    const retry = this.retry(id, phase, run.commit, m.base);
    requireThat(JSON.stringify(retry) === JSON.stringify(run.retry), "changed retry evidence");
    if (phase === "integration" && this.delivery) {
      requireThat(run.delivery?.tree === git(this.root, "rev-parse", run.commit + "^{tree}").trim()
        && JSON.stringify(run.delivery.grant) === JSON.stringify(this.delivery),
        "invalid delivery binding");
    }
    if (phase === "integration") this.allComplete(run.commit);
    else {
      const plan = this.policy.wards[id];
      if (phase === "red") {
        requireThat(
          plan.tests.some((f) => changes.includes(f)),
          "Red must add or change a test",
        );
        if (!this.state(id).review_round)
          requireThat(
            !plan.files.some((f) => changes.includes(f)),
            "implementation already present at Red",
          );
      } else {
        const red = this.check(id, "red", false);
        requireThat(run.red === digest(read(this.filename(id, "red"))), "changed Red evidence");
        this.ancestor(red.commit, run.commit);
        const delta = this.changed(red.commit, run.commit);
        requireThat(!plan.tests.some((f) => delta.includes(f)), "reviewed tests changed");
        const changed = plan.files.some(f => delta.includes(f));
        if (retry?.coverage) requireThat(!changed, "coverage retry changed implementation");
        else requireThat(changed, "no implementation change since Red");
      }
    }
    const commands = Object.entries(this.commands(id, phase));
    requireThat(run.checks.length === commands.length, "missing checks");
    commands.forEach(([name, argv], i) => {
      const result = run.checks[i];
      requireThat(
        result.name === name && JSON.stringify(result.argv) === JSON.stringify(argv),
        "wrong command for " + name,
      );
      checkResult(result, phase === "red" && !retry?.coverage ? this.policy.wards[id].failure : undefined);
    });
    if (phase === "red" && retry?.coverage)
      checkComparison(run.comparison, this.policy.wards[id], run.checks[0]);
    else requireThat(run.comparison === undefined, "unexpected comparison");
    const reviewer = phase === "integration" ? undefined : this.policy.wards[id][phase];
    requireThat(!fs.existsSync(file + ".rejected.json"), "missing approval: rejected");
    if (!pending) this.decision(file, run.commit, reviewer, note, actor);
    return run;
  }
  allComplete(commit: string) {
    for (const [id, p] of Object.entries(this.policy.wards)) {
      requireThat(this.state(id).status === "complete", id + " is incomplete");
      const gold = this.check(id, "gold", false);
      this.ancestor(gold.commit, commit);
      const delta = this.changed(gold.commit, commit);
      requireThat(
        ![...p.files, ...p.tests].some((f) => delta.includes(f)),
        id + " stale Gold evidence",
      );
    }
  }
  // Correction reports have no owner receipt. Only a report-only child
  // commit seals a slot. Check the same chain on append and on delivery.
  correctionHistory(commit: string) {
    const dir = path.relative(this.root, this.folder);
    const prefix = this.slug + ".";
    const subject = (name: string) => name.startsWith(prefix) && name.includes(".integration.json");
    const protectedPaths = ["*.integration.json*", "*.sig", "*.approval.json", "*.receipt.json"]
      .map(pattern => ":(glob)" + dir + "/" + pattern);
    const history = (...args: string[]) => git(this.root, "log", "--full-history", "--no-renames", ...args);
    requireThat(!history("--diff-merges=separate", "--diff-filter=DMT", "--format=%H",
      "--name-only", commit, "--", ...protectedPaths), "immutable correction history changed");
    requireThat(!git(this.root, "diff", "--cached", "--name-only", commit, "--", dir) &&
      !git(this.root, "diff", "--name-only", commit, "--", dir),
      "staged or modified correction evidence");

    const names = git(this.root, "ls-tree", "-z", "--name-only", commit + ":" + dir)
      .split("\0").filter(subject);
    const slot = (i: number) => prefix + (i ? i + "." : "") + "integration.json";
    let previous: string | undefined;
    for (let i = 0; i < names.length; i++) {
      const name = slot(i), file = path.join(this.folder, name), relative = dir + "/" + name;
      requireThat(names.includes(name), "invalid correction history or receipt");
      const stat = fs.lstatSync(file, { throwIfNoEntry: false });
      requireThat(stat?.isFile() && !(stat.mode & 0o111) &&
        git(this.root, "ls-tree", commit, "--", relative).startsWith("100644 blob ") &&
        fs.readFileSync(file).equals(Buffer.from(git(this.root, "show", commit + ":" + relative))),
        "missing or edited correction evidence");
      const report = this.check(this.slug, "integration", false, undefined, undefined, true, file);
      const child = history("--no-merges", "--diff-filter=A", "--format=%H", commit, "--", relative).trim();
      requireThat(/^[a-f0-9]+$/.test(child) &&
        git(this.root, "show", "-s", "--format=%P", child).trim() === report.commit &&
        git(this.root, "diff-tree", "-r", "--no-renames", "--no-commit-id", "--name-status",
          "-z", report.commit, child) === "A\0" + relative + "\0", "invalid correction report commit");
      if (previous) this.ancestor(previous, report.commit);
      previous = child;
    }
    const next = slot(names.length);
    requireThat(fs.readdirSync(this.folder).filter(subject).every(n => names.includes(n) || n === next),
      "unexpected correction evidence or receipt");
    return path.join(this.folder, next);
  }

  correctionSlot(commit: string) {
    const file = this.correctionHistory(commit);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat) {
      requireThat(stat.isFile() && stat.nlink === 1, "invalid pending correction report");
      const prior: Run = json(file);
      requireThat(prior.id === this.slug && prior.phase === "integration" && prior.commit === commit &&
        prior.mandate === digest(read(this.mandateFile)) && prior.checks.length === 1 &&
        prior.checks[0].name === "integration" &&
        JSON.stringify(prior.checks[0].argv) === JSON.stringify(this.policy.integration) &&
        JSON.stringify(prior.delivery?.grant) === JSON.stringify(this.delivery) &&
        prior.delivery?.tree === git(this.root, "rev-parse", commit + "^{tree}").trim(),
        "unexpected pending correction report");
      let failed = false;
      try { checkResult(prior.checks[0]); } catch { failed = true; }
      requireThat(failed, "commit successful correction evidence first");
    }
    return file;
  }

  run(id: string, phase: Phase) {
    this.clean();
    const m = this.mandate(),
      commit = this.head();
    this.scope(m.base, commit);
    const previous=this.filename(this.slug,"integration");
    let file=this.filename(id,phase);
    const correction = phase === "integration" && this.delivery?.action === "correction";
    if (correction) file = this.correctionSlot(commit);
    else if(fs.existsSync(this.approvalPath(previous))){
      requireThat(phase==="integration" && this.delivery?.action==="release","epic already accepted");
      const prior=this.check(this.slug,"integration",false);
      requireThat(prior.commit!==commit,"epic already accepted at this revision");
      for(const saved of [previous,this.approvalPath(previous)]){
        const relative=path.relative(this.root,saved);
        requireThat(git(this.root,"show",commit+":"+relative)===read(saved),"commit prior acceptance first");
      }
      file=path.join(this.folder,integrationFiles(this.folder,this.slug).next);
    }
    if(this.delivery && phase==="integration"){
      requireThat(!fs.existsSync(file+".sig") && !fs.existsSync(file+".approval.json"),
        "existing integration receipt");
      requireThat(!git(this.root,"ls-tree",commit,"--",path.relative(this.root,file)),
        "cannot overwrite committed evidence");
    }
    if (phase === "integration") this.allComplete(commit);
    else {
      requireThat(this.state(id).status === phase, "ward must be in " + phase);
      if (phase === "gold") this.check(id, "red", false);
    }
    requireThat(!fs.existsSync(this.approvalPath(file)), "already approved for this round");
    requireThat(!fs.existsSync(file + ".rejected.json"), "review rejected, start a new Red round");
    const run: Run = {
      id,
      phase,
      round: this.round(id, phase),
      commit,
      mandate: digest(read(this.mandateFile)),
      time: new Date().toISOString(),
      node: process.version,
      platform: process.platform + "-" + process.arch,
      checks: [],
    };
    if (phase === "gold") run.red = digest(read(this.filename(id, "red")));
    if (phase === "integration" && this.delivery) {
      run.delivery = { grant: this.delivery, tree: git(this.root, "rev-parse", commit + "^{tree}").trim() };
    }
    run.retry = this.retry(id, phase, commit, m.base);
    for (const [name, argv] of Object.entries(this.commands(id, phase))) {
      const check = executeCheck(this.root, name, argv);
      run.checks.push(check);
      this.clean();
      requireThat(commit === this.head(), "revision changed during review");
      if (correction) requireThat(this.correctionSlot(commit) === file, "changed correction evidence");
      write(file, run);
      checkResult(check, phase === "red" && !run.retry?.coverage ? this.policy.wards[id].failure : undefined);
    }
    if (phase === "red" && run.retry?.coverage) {
      const plan = this.policy.wards[id];
      run.comparison = compareTests(this.root, commit, run.retry.coverage, plan);
      this.clean();
      requireThat(commit === this.head(), "revision changed during comparison");
      write(file, run);
      checkComparison(run.comparison, plan, run.checks[0]);
    }
    console.log("Inspect the evidence before approval:", file);
  }
}

// Only the delivery verifier calls this after proving a clean committed snapshot.
// Corrections need a verified integration and all delegated gates, while the
// final release also needs the owner's decision on the integration report.
export function reviewedIntegration(root: string, slug: string) {
  const review = new Review(root, slug);
  requireThat(review.delivery, "missing delivery binding");
  if (review.delivery.action === "correction") review.correctionHistory(review.head());
  const run = review.check(slug, "integration", false, undefined, undefined,
    review.delivery.action === "correction");
  return { run, grant: review.delivery, mode: review.owner ? "recorded" : "signed" } as const;
}

export async function reviewCommand(root: string, args: string[]) {
  const [action, id, phase, note, actor, reason] = args;
  if (action === "keygen") {
    const file = external(root, "WDD_REVIEW_KEY");
    const keys = generateKeyPairSync("ed25519");
    fs.writeFileSync(file, keys.privateKey.export({ type: "pkcs8", format: "pem" }), {
      mode: 0o600,
      flag: "wx",
    });
    console.log(keys.publicKey.export({ type: "spki", format: "der" }).toString("base64"));
    return;
  }
  requireThat(text(id), "expected ward id or epic slug");
  if (action === "verify") {
    const review = new Review(root, id);
    requireThat(review.owner ? phase === "--recorded" && args.length === 3 : args.length === 2,
      review.owner ? "use verify <epic> --recorded for unauthenticated approvals" : "expected signed verification");
    requireThat(review.delivery?.action !== "correction", "no owner acceptance for correction");
    const accepted = review.check(id, "integration", false);
    review.clean();
    const delta = review.changed(accepted.commit, review.head());
    requireThat(
      delta.every(
        (f) =>
          f.startsWith(".wdd/reviews/" + id + "/") ||
          f.startsWith(".wdd/handoffs/") ||
          f === ".wdd/PROGRESS.md",
      ),
      "changes since epic acceptance",
    );
    console.log(review.owner ? "Checked recorded acceptance (identity unverified) at" :
      "Verified owner acceptance at", accepted.commit);
    return;
  }
  if (action === "approve" || action === "accept") {
    const review = new Review(root, id);
    requireThat(review.owner ? phase === "--as" && note === review.owner && args.length === 4 :
      args.length === 2, review.owner ? "expected --as " + review.owner : "use signed owner credentials");
    requireThat(action !== "accept" || review.delivery?.action !== "correction", "no owner receipt for correction");
    if (action === "approve") review.approve(note);
    else review.check(id, "integration", true, "Accepted integrated epic", note);
  } else {
    requireThat(
      phase === "red" || phase === "gold" || phase === "integration",
      "expected red, gold or integration",
    );
    const review = new Review(root, phase === "integration" ? id : (parseWardId(id)?.epic ?? ""));
    if (action === "run") return review.run(id, phase);
    requireThat(phase !== "integration", "only the epic owner can accept integration");
    if (review.policy.approval?.reviewers) {
      requireThat(review.state(id).status === phase, "ward must be in " + phase);
      requireThat(action === "request" && args.length === 3, "use review request <ward> red|gold");
      return review.request(id, phase);
    }
    if (action === "reject") {
      requireThat(review.state(id).status === phase, "ward must be in " + phase);
      requireThat(review.owner ? args.length === 7 && args[4] === "--as" : args.length === 5,
        "use review reject <ward> <phase> <categories> [--as <reviewer>] <reason>");
      return review.reject(id, phase, note.split(","), args[args.length - 1], review.owner ? args[5] : undefined);
    }
    if (review.owner) {
      requireThat(action === "record" && note === "--as" && args.length === 6 && text(reason),
        "use review record <ward> red|gold --as <agent> <note>");
    } else {
      requireThat(action === "sign" && args.length === 4 && text(note),
        "use review sign <ward> red|gold <note>");
    }
    requireThat(review.state(id).status === phase, "ward must be in " + phase);
    review.check(id, phase, true, review.owner ? reason : note, actor);
  }
  console.log("Recorded", action, id, phase === "--as" ? note : (phase ?? ""));
}

export function reviewGate(root: string, file: string, target: string, validate = false) {
  const slug = slugFor(root, file);
  if (!slug) return false;
  const { frontmatter: fm } = doc(file);
  const local = path.basename(file).slice(5, -3);
  const id = slug + "-" + local;
  if (validate && (target === "planned" || target === "blocked")) {
    // A proposed epic must be readable before owner keys are provisioned.
    new Review(root, slug, true).state(id);
    return true;
  }
  requireThat(
    fs.existsSync(path.join(root, ".wdd", "reviews", slug, "mandate.json")),
    "missing owner mandate for " + slug,
  );
  const r = new Review(root, slug);
  r.state(id);
  const m = r.mandate();
  if (!validate)
    requireThat(!fs.existsSync(r.approvalPath(r.filename(slug, "integration"))), "epic already accepted");
  if (target === "blocked" || target === "planned") return true;
  for (const token of fm.dependencies as unknown[]) {
    const dep = resolveWardFile(root, normalizeWardId(token, slug));
    requireThat(doc(dep).frontmatter.status === "complete", "incomplete dependency " + token);
    if (!validate && isDelegated(root, dep)) reviewGate(root, dep, "complete", true);
  }
  if (target === "approved" || target === "gold") {
    const red = r.check(id, "red", target === "approved" && !validate);
    const delta = r.changed(red.commit, r.head());
    const dirty = git(root, "diff", "--name-only", "--no-renames", "-z", "HEAD").split("\0");
    delta.push(...dirty);
    requireThat(!r.policy.wards[id].tests.some((f) => delta.includes(f)), "reviewed tests changed");
  }
  if (target === "complete") {
    const gold = r.check(id, "gold", !validate);
    if (validate) {
      const final = r.filename(slug, "integration");
      if (fs.existsSync(r.approvalPath(final))) r.check(slug, "integration", false);
      else {
        r.scope(m.base, r.head());
        const plan = r.policy.wards[id];
        const delta = r.changed(gold.commit, r.head());
        requireThat(
          ![...plan.files, ...plan.tests].some((f) => delta.includes(f)),
          "stale Gold evidence",
        );
      }
    }
  }
  return true;
}

export function recordRejection(root: string, file: string, feedback: string) {
  const slug = slugFor(root, file);
  if (!slug) return;
  const r = new Review(root, slug);
  const id = slug + "-" + path.basename(file).slice(5, -3);
  write(r.filename(id, "red") + ".rejection.json", {
    feedback,
    time: new Date().toISOString(),
    commit: r.head(),
  });
}

export function isDelegated(root: string, file: string) {
  return Boolean(slugFor(root, file));
}
