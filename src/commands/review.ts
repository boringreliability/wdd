import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { parseFrontmatter } from "../frontmatter.js";
import { normalizeWardId, parseWardId, resolveWardFile } from "../utils/ward-id.js";

type Plan = {
  author: string;
  red: string;
  gold: string;
  tests: string[];
  files: string[];
  failure: string;
  checks: Record<string, string[]>;
};
type Policy = {
  approval?: { mode: "recorded"; owner: string; reviewers?: Record<string, string[]> };
  integration: string[];
  wards: Record<string, Plan>;
};
type Phase = "red" | "gold" | "integration";
type Check = { name: string; argv: string[]; exit: number | null; stdout: string; stderr: string };
type Run = {
  id: string;
  phase: Phase;
  round: number;
  commit: string;
  mandate: string;
  red?: string;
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

function wardSpec(source: string) {
  const { frontmatter, body } = parseFrontmatter(source);
  delete frontmatter.status;
  delete frontmatter.completed;
  delete frontmatter.review_round;
  return JSON.stringify([frontmatter, body]);
}

class Review {
  readonly root: string;
  readonly slug: string;
  readonly policy: Policy;
  readonly folder: string;
  readonly mandateFile: string;
  readonly trust?: Trust;
  readonly owner?: string;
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
    return file + (this.owner ? ".approval.json" : ".sig");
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
  filename(id: string, phase: Phase) {
    const round = this.round(id, phase);
    return path.join(this.folder, id + (round ? "." + round : "") + "." + phase + ".json");
  }
  commands(id: string, phase: Phase) {
    if (phase === "integration") return { integration: this.policy.integration };
    const checks = this.policy.wards[id].checks;
    return phase === "red" ? { test: checks.test } : checks;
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
    const packet = {
      id, phase, reviewer, commit: run.commit, evidence, round: run.round,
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
    this.clean();
    requireThat(this.head() === run.commit && digest(read(file)) === evidence,
      "commit or evidence changed during review");
    if (answer.decision === "reject") {
      write(rejected, { reviewer, commit: run.commit, evidence, time: new Date().toISOString(),
        reason: answer.reason });
      throw new Error(reviewer + " rejected " + phase + ": " + answer.reason);
    }
    this.check(id, phase, true, answer.reason, reviewer);
    console.log(reviewer + " approved " + phase + ": " + answer.reason);
  }
  check(id: string, phase: Phase, current: boolean, note?: string, actor?: string, pending = false): Run {
    const m = this.mandate();
    const file = this.filename(id, phase);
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
        requireThat(
          plan.files.some((f) => delta.includes(f)),
          "no implementation change since Red",
        );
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
      checkResult(result, phase === "red" ? this.policy.wards[id].failure : undefined);
    });
    const reviewer = phase === "integration" ? undefined : this.policy.wards[id][phase];
    if (this.owner) requireThat(!fs.existsSync(file + ".rejected.json"), "missing approval: rejected");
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
  run(id: string, phase: Phase) {
    this.clean();
    const m = this.mandate(),
      commit = this.head();
    this.scope(m.base, commit);
    requireThat(
      !fs.existsSync(this.approvalPath(this.filename(this.slug, "integration"))),
      "epic already accepted",
    );
    if (phase === "integration") this.allComplete(commit);
    else {
      requireThat(this.state(id).status === phase, "ward must be in " + phase);
      if (phase === "gold") this.check(id, "red", false);
    }
    const file = this.filename(id, phase);
    if (this.owner) {
      requireThat(!fs.existsSync(this.approvalPath(file)), "already approved for this round");
      requireThat(!fs.existsSync(file + ".rejected.json"), "review rejected, start a new Red round");
    }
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
    const env = { ...process.env };
    delete env.WDD_REVIEW_KEY;
    delete env.WDD_REVIEW_TRUST;
    for (const [name, argv] of Object.entries(this.commands(id, phase))) {
      const result = spawnSync(argv[0], argv.slice(1), {
        cwd: this.root,
        env,
        encoding: "utf8",
        timeout: 300000,
        maxBuffer: 8 * 1024 * 1024,
      });
      if (result.error) throw result.error;
      const check = {
        name,
        argv,
        exit: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
      };
      run.checks.push(check);
      this.clean();
      requireThat(commit === this.head(), "revision changed during review");
      write(file, run);
      checkResult(check, phase === "red" ? this.policy.wards[id].failure : undefined);
    }
    console.log("Inspect the evidence before approval:", file);
  }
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
