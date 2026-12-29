---
ward: 1
name: "Append correction reports without replacing committed evidence"
epic: "reintegration"
review_mode: "delegated"
status: "complete"
dependencies: []
layer: "typescript"
estimated_tests: 8
completed: "2026-12-28"
---

# reintegration-001 · Committed correction reports

## Red

In disposable Git repositories use the built CLI and real delegated
approvals to finish an authorized correction. Commit the first integration
report alone. Commit an allowed progress-only update and rerun integration
for the same epic. Prove the existing command refuses a fresh report with
`cannot overwrite committed evidence`. Only a genuine behavior assertion
marked RED_REINTEGRATION counts. A missing tool, setup error, timeout,
build failure or unrelated rejection is invalid evidence.

## Required behavior

Keep the first report at <epic>.integration.json. When prior correction
evidence is committed, append the next contiguous numbered report using
the existing naming convention, including a third round. Preserve older
reports, decisions, signatures, rejections and Git history byte for byte.
Never mint an owner receipt for a correction. The new report must bind
the current integration commit, tree, checked results, mandate and grant.
Allow the normal report-only child commit and verify the exact head.
Never reuse stale results or bypass mandate, scope, dependency, Red,
Gold, test, ancestry or immutability gates. Preserve safe retry of a
failed uncommitted check. No accidental overwrite of an accepted report.

## Verification

Exercise signed and recorded corrections. Check numbering, report-only
commits, current evidence and retention of every previous report. Include
missing or tampered historical evidence, invalid receipts or mixed modes,
failed integration, stale Gold, and unauthorized routes. Ensure release
delivery still requires separate owner acceptance and the existing signed
and recorded workflows and manual default still work.

Exercise a blocked correction and explicit owner-directed recovery with
a fresh report on the same epic and route through the built CLI. Verify
the repaired two-parent result, original ancestry and surviving evidence.
Reject unauthorized recovery. No provider writes, real keys, remote
services or live model calls in tests. No relaxation of recovery rules.
Only the approved implementation, documentation and tests may change.
