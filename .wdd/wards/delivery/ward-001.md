---
ward: 1
name: "Project policy and authority"
epic: "delivery"
review_mode: "delegated"
status: "complete"
dependencies: []
layer: "typescript"
estimated_tests: 10
completed: "2026-12-28"
---

# delivery-001 · Project policy and authority

Read the project policy and validate its exact schema. Missing means manual.
Reject null, booleans, unexpected values and misspellings. An invalid policy
must not silently allow a write. Keep legacy projects usable without migration.
Separate review mode from delivery mode. A CLI argument, environment override,
PR text or untrusted branch cannot grant authority. Require a trusted project
setting and matching mandate covering repository, target and action. Bind
the policy version and scope to the mandate for opted-in flows. A change of
authority requires renewed authorization.

Test both modes, missing and corrupt config, changed policy after mandate,
a contributor opting in on the source branch, wrong repository and a correction
targeting main. Assert zero provider mutations in all denied cases. Manual
status and validation must remain read-only. Do not write defaults on upgrade.

## Scope and evidence

Only the paths assigned to delivery-001 in the approved review plan may change,
plus ordinary WDD records. Require a genuine failing behavior assertion
marked `RED_DELIVERY_POLICY`. No skipped checks, live merges or model calls in tests.
Preserve all earlier review artifacts. Follow the shared epic constraints.
