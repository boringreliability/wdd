---
ward: 4
name: "Durable recovery and failed post-checks"
epic: "delivery"
review_mode: "delegated"
status: "complete"
dependencies: ["delivery-003"]
layer: "typescript"
estimated_tests: 10
completed: "2026-12-28"
review_round: 3
---

# delivery-004 · Durable recovery and failed post-checks

Use a durable project-wide journal, separate from the accepted product tree.
Serialize attempts across processes and worktrees. Require a shared authority
for distributed writers, otherwise deny unattended delivery. Store immutable
attempt IDs, repository and PR identity, accepted revision, verified base and
tree, state transitions, merge SHA and results. Persist intent before submitting.
Keep secrets out of logs. Missing, corrupt or inconsistent state cannot unlock
a pending delivery.

On restart, reconcile actual PR state and Git ancestry before any retry.
A timeout after submission is not proof of failure. Never submit twice for
an already integrated change. Unknown outcome blocks competing deliveries.
Resume the first missing verification step. Verify actual parents, tree,
history and evidence, then repeat integration on the merged commit. A later
target tip never substitutes for the actual merge commit.

On failure, persist and report a project-wide block with affected commit,
diagnostics and recovery path. All automatic integrations remain blocked,
including other epics and corrections. Permit diagnosis and re-verification.
Clear only after a recorded successful recheck of the same result or explicit
owner-directed recovery with verified corrected state. Never automatically
revert, reset or rewrite history.

Inject crashes before and after submission, lost replies, concurrent workers,
a merge by another actor, restarted checkout, stale lock, unavailable journal,
failed post-check and subsequent delivery attempts. Verify no duplicate merge,
no lost history, durable block and safe resumption after a verified recovery.

## Scope and evidence

Only the paths assigned to delivery-004 in the approved review plan may change,
plus ordinary WDD records. Require a genuine failing behavior assertion
marked `RED_DELIVERY_RECOVERY`. No skipped checks, live merges or model calls in tests.
Preserve all earlier review artifacts. Follow the shared epic constraints.
