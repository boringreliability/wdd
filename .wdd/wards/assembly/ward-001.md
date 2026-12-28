---
ward: 1
name: "Verify the combined PR tree, parents and recorded evidence"
epic: "assembly"
review_mode: "delegated"
status: "complete"
dependencies: []
layer: "typescript"
estimated_tests: 10
completed: "2026-12-28"
review_round: 1
---

# assembly-001 · Verify the accepted composition of PR #3

## Red

In isolated Git repositories demonstrate why checking the two previous
review directories alone is insufficient. Use the actual Git comparison
of those directories against their accepted revisions as the explicit
pre-implementation baseline. Show that it succeeds even after committing
a real unauthorized product change, and assert that the combined check
must reject that revision. Include an unchanged positive control. Use the
same fixtures and assertions with the new verifier once implemented.
Only a behavioral assertion marked RED_ASSEMBLY counts. Missing files,
imports, Git errors, empty tests, build failures or timeouts never count.
No baseline fallback in the actual verifier or in full integration.

## Implementation and evidence

Implement only tools/assembly/verify.mjs and its three declared tests.
This is a local integration check outside the shipped product. Read the
actual Git checkout, without network, credentials or provider writes.
Do not trust caller-supplied success flags, fixture metadata or a moving ref.
Pin the source, tree and both ordered parents to the values in the epic.
Require both original single-parent acceptance deltas and exact subjects,
actors, revisions and SHA-256 evidence bindings for all 29 delivery and
4 reintegration receipts. Retain every original review blob and Git mode,
including rejections and invalidation records. Check ancestry and reject
edits even if later reverted. Verify the source tree equals the second
parent tree. Check descendants against the narrow epic allowlist, including
product, configuration, tests and original plans outside it. Reject staged
or unstaged drift in protected inputs. Never edit the original evidence.

On success the command run from the project root must emit one JSON object
with head and tree (full Git IDs), source (the pinned PR commit), delivery
and reintegration (verified receipt counts). Fail closed on missing inputs
or invalid history. Full regression and integration invoke it directly
and independently compare its output with Git before running all tests.

## Verification

Exercise good and changed content, wrong ancestry or parent order, missing
or changed receipts, historical edit followed by restoration, out-of-scope
additions and dirty inputs. Isolate negative fixtures and prove the relevant
failure cause. Smoke-test the real command against the approved lineage.
No live models, real keys, remote writes or network in tests. Preserve the
external controller, prior acceptances, review identities and all retries.
