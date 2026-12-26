# Delegated Review

An owner approves the scope of an epic once. A designated author writes
tests and implements the ward. Two other agents decide whether Red and
Gold meet that scope. The owner accepts the integrated result. The ordinary
human workflow remains the default. This is a local Git protocol. It
only invokes reviewer adapters on explicit request. It cannot approve pull requests, merge branches or publish a release.

## Recorded decisions on a shared computer

Use this option when you trust the people and programs sharing the checkout
and want separate review decisions without managing identity keys. It works
under one account. The receipts identify a declared role, evidence digest,
revision, time and rationale. Someone who can rewrite the records can
impersonate any participant, including the owner. Use signed reviews when
you need authenticated provenance.

Keep `review_mode: delegated`. Add this top-level field alongside `wards`
and `integration` in the plan below, before owner approval.

~~~json
{
  "approval": {
    "mode": "recorded",
    "owner": "dennis",
    "reviewers": {
      "peer": ["python3", "reviewer.py", "peer"],
      "qa": ["python3", "reviewer.py", "qa"]
    }
  }
}
~~~

Supply your own trusted adapters. Each invocation receives one JSON object on
stdin with id, phase, reviewer, commit, evidence digest, round, spec, plan,
scoped Git diff and checks (name, exit and decoded JSON). It must exit zero
and write a JSON decision such as
`{"decision":"approve","reason":"The CLI failed on the missing executable."}`
or `{"decision":"reject","reason":"The test never invokes the public CLI."}`.
Reject malformed, incomplete or suspicious material. Adapters run from the
checkout with host permissions. Inspect commands, diff, test details and
provider data handling before authorizing them. WDD strips its two signing
variables but does not sandbox commands or redact project data.

~~~sh
# Owner approves the exact committed plan. Commit the new mandate and receipt.
wdd epic approve demo --as dennis
# Author starts Red, writes tests and commits them.
wdd ward status demo-001 red
# After committing the failing tests and status
wdd review run demo-001 red
wdd review request demo-001 red
# Only after approval on that commit
wdd ward status demo-001 approved
wdd ward status demo-001 gold
# Implement. Commit code, lifecycle changes and Red records.
wdd review run demo-001 gold
wdd review request demo-001 gold
wdd complete demo-001 --parallel
# Commit completion, integrate and commit regenerated progress.
wdd review run demo integration
# The owner inspects the final result.
wdd epic accept demo --as dennis
# Commit acceptance, then check internal consistency.
wdd review verify demo --recorded
~~~

Stop on a nonzero exit. A rejection saves the reason and closes that round.
Use `wdd ward status demo-001 red --feedback "reason"` to start another round.
A failed command or malformed response leaves approval pending. The reviewer
can retry against unchanged evidence. A request never advances ward status
by itself. WDD enforces distinct lowercase role names within each ward.

For agents operating their own terminals, omit the entire `reviewers` field.
The designated reviewer inspects the evidence and runs
`wdd review record demo-001 red --as peer "reason"` or
`wdd review record demo-001 gold --as qa "reason"`. Configured adapters
disable this manual route. Never run owner commands on the owner's behalf.

## Signed decisions

Omitting `approval` preserves the signed protocol. Missing keys cannot
activate recorded mode. Keep existing signed mandates and verification jobs
unchanged. Use a new epic to change the approval method after a mandate.

### Trust and setup

Use a trusted WDD build and full Git history. Set `WDD_REVIEW_TRUST` to an
absolute path outside the checkout containing the trusted public keys. Each
role independently creates a key, keeping the private file in its own
protected account. The command refuses to overwrite an existing key and
prints only the public key.

~~~sh
WDD_REVIEW_KEY="$HOME/.wdd-review.pem" wdd review keygen
~~~

The owner assembles the registry from the public outputs and protects it
against changes. All participants and the integration checker use the same
registry. Use different keys for each participant.

~~~json
{
  "owner": "<owner public key>",
  "agents": {
    "writer": "<writer public key>",
    "peer": "<red reviewer public key>",
    "qa": "<gold reviewer public key>"
  }
}
~~~

Set `WDD_REVIEW_KEY` only for the role performing a signing operation.
The owner signs the roster, starting commit, epic text, plan and ward
specifications. Reassigning reviewers, widening scope or weakening checks
requires a new mandate. A signature identifies a key holder. The process
still depends on the owner assigning real independent reviewers. Running
all agents under one account with access to one another's keys defeats
that separation.

Use a separate, disposable execution environment without secrets for
`review run`. The command runs repository code and provides no sandbox.
Inspect raw reports for sensitive output before sharing. Only sign after
reading the diff, reports and test code. Rerun checks on the same commit
if provenance is uncertain. An external verifier must use a trusted
registry, CLI and expected epic ID. A local status file alone cannot
protect a branch from someone who can replace the checker.

## Plan

Set `review_mode: delegated` and `epic: demo` in the frontmatter of
`.wdd/epics/demo.md`. Use scoped wards in `.wdd/wards/demo/`. Add the
following shape in `.wdd/epics/demo.review.json`. Replace the illustrative
commands with a project runner committed before owner approval.

~~~json
{
  "integration": ["python3", "verify.py", "integration"],
  "wards": {
    "demo-001": {
      "author": "writer",
      "red": "peer",
      "gold": "qa",
      "tests": ["tests/test_feature.py"],
      "files": ["feature.py"],
      "failure": "missing behavior",
      "checks": {
        "test": ["python3", "verify.py", "test"],
        "negative": ["python3", "verify.py", "negative"],
        "regression": ["python3", "verify.py", "regression"],
        "smoke": ["python3", "verify.py", "smoke"],
        "mutation": ["python3", "verify.py", "mutation"]
      }
    }
  }
}
~~~

Use exact, disjoint paths. Work on one epic per integration branch. WDD
allows the union of its declared test and implementation paths, ward
lifecycle edits, review files, handoffs, progress and snapshots. Reviewers
check who changed each path and whether the change belongs to the ward.
Use separate worktrees for parallel wards. Preserve reviewed commits with
ordinary merges. Rebasing or squashing can invalidate the ancestry check.

Each command is an argument array run directly without a shell. Write one
JSON object to stdout and diagnostic output to stderr. For example,

~~~json
{"passed": 2, "failed": 0, "skipped": 0, "detail": "two public CLI journeys"}
~~~

Red runs only `test`. It must exit 1, report a failure, skip nothing and
include the expected failure marker in its detail. The reviewer must
confirm the failure is meaningful. Gold requires test, negative, regression
and smoke. Every additional entry, including mutation when specified, is
also mandatory. Integration runs the epic command. Every passing check must
exit zero, exercise at least one case, and report zero skips and failures.
A smoke check should run the public entry point and verify its observable
output. A count cannot establish the quality of a test.

## Run one signed epic

Commands below are split between roles. Use the same reviewed revision
for collection, signing and transition. Transfer reports and signatures
between isolated roles without committing in the middle of those three
steps. Keep code, test and ward changes committed before each collection.
Only review records and handoff notes may be dirty at the gates.

~~~sh
# Owner inspects the clean baseline and signs. Commit the mandate.
wdd epic approve demo

# Writer
wdd ward status demo-001 red
# Write and commit failing tests and Red status.
wdd review run demo-001 red

# Red reviewer inspects the failure, then signs.
wdd review sign demo-001 red "Failure reproduced on missing behavior"
wdd ward status demo-001 approved

# Writer
wdd ward status demo-001 gold
# Implement and commit, including the signed Red records. Leave tests intact.
wdd review run demo-001 gold

# Gold reviewer inspects the implementation, tests and smoke output.
wdd review sign demo-001 gold "Checked outcomes and scope against the contract"
wdd complete demo-001 --parallel
# Commit the ward, reports and snapshot. Integrate all ward branches.

# Integrator regenerates progress once and commits it before collection.
wdd progress
# Commit regenerated progress.
wdd review run demo integration

# Owner inspects the integrated result and signs it.
wdd epic accept demo
# Commit the signed integration report. Verify from a trusted checkout.
wdd review verify demo
wdd validate
~~~

Evidence and detached signatures live in `.wdd/reviews/demo/`. Both
`complete` and `ward status … complete` enforce the same checks before
writing status. Use `complete` for snapshots. Validation rechecks historical
evidence. The separate `review verify` command requires signed integration
and rejects subsequent code changes. Run it at the integration boundary.

If a reviewer rejects Gold, run `wdd ward status demo-001 red --feedback "reason"`.
The next round uses separate evidence paths. For a failed check, fix the
implementation and rerun before signing. For changed intent, a completed
ward requiring a fix or a changed roster, stop and open a new epic.
