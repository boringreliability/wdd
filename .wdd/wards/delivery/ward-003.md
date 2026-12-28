---
ward: 3
name: "Destination verification and guarded merge"
epic: "delivery"
review_mode: "delegated"
status: "complete"
dependencies: ["delivery-002"]
layer: "typescript"
estimated_tests: 10
completed: "2026-12-28"
review_round: 2
---

# delivery-003 · Destination verification and guarded merge

Support local Git and a GitHub adapter using existing authenticated tooling.
Require the approved repo, PR, source and destination, full ancestry, clean
mergeability, all required checks and reviews, resolved objections, and no
pending reviews or bypass. On incomplete status, conflicts or an unsupported
queue, stop safely. Check all pages. No admin overrides or credential logging.

Test the actual prospective merge tree in isolation. Record source and target
OIDs, tree, checks and verdict. Refresh status immediately before execution.
A target-only update invalidates integration evidence even for an identical
tree. Rebuild and retest against the new target without changing owner
acceptance. Conflicts requiring edits to the accepted delivery require renewed
acceptance. Source drift always re-enters the acceptance gate.

Only permit a two-parent merge commit with the verified source and destination.
Require provider-side protection against concurrent changes, or a controlled
serialization mechanism covering both refs. A final read alone is insufficient.
If atomic guarantees are unavailable, block unattended merge and explain why.
Never push directly to circumvent PR rules. Expose a guarded merge operation
only to the delivery coordinator.

Exercise approved corrections into their epic, disallowed targets, unresolved
comments, failed/skipped/pending required checks, drafts, pagination, a source
or target race at submission, stale evidence, and a valid two-parent merge.
Verify the expected Git tree and both original parents.

## Scope and evidence

Only the paths assigned to delivery-003 in the approved review plan may change,
plus ordinary WDD records. Require a genuine failing behavior assertion
marked `RED_DELIVERY_INTEGRATION`. No skipped checks, live merges or model calls in tests.
Preserve all earlier review artifacts. Follow the shared epic constraints.
