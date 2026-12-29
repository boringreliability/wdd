---
ward: 5
name: "CLI, documentation and end-to-end compatibility"
epic: "delivery"
review_mode: "delegated"
status: "complete"
dependencies: ["delivery-004"]
layer: "typescript"
estimated_tests: 10
completed: "2026-12-28"
review_round: 1
---

# delivery-005 · CLI, documentation and end-to-end compatibility

Expose status, plan, run, resume and recheck through one guarded CLI.
Read-only commands cannot merge or release a block. Return machine-readable
outcomes and nonzero blocked/failed results. Show what changed, who can act
and how to resume. Never infer permission from a flag or a prior successful run.

Document configuration, two owner decisions, normal autonomous repair,
correction branches, one epic PR, content binding, destination refresh,
provider requirements, blocked states, recovery, limits of recorded identity,
and no rollback without separate authorization. Keep adapters consistent.
No changes to project settings, existing approvals or live repository rules.

Use the built CLI in disposable repositories. Exercise manual default, signed
and recorded after_acceptance, denied self-approval, correction integration,
final acceptance, target movement, interrupted submit, failed post-check and
recovery. Verify original commits and evidence remain reachable. Run legacy
regressions including signed workflows and structured rejection retries.
Confirm no hidden provider writes, model requests or external billing in tests.

## Scope and evidence

Only the paths assigned to delivery-005 in the approved review plan may change,
plus ordinary WDD records. Require a genuine failing behavior assertion
marked `RED_DELIVERY_CLI`. No skipped checks, live merges or model calls in tests.
Preserve all earlier review artifacts. Follow the shared epic constraints.
