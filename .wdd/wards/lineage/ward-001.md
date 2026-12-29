---
ward: 1
name: "Verify exact assembly merge ancestry without losing evidence checks"
epic: "lineage"
review_mode: "delegated"
status: "complete"
dependencies: []
layer: "typescript"
estimated_tests: 12
completed: "2026-12-29"
review_round: 1
---

# lineage-001 · Assembly verification across the approved merge

## Red

In isolated local Git checkouts run the actual verifier under test against
both the accepted tip c01e024 and the exact merged commit f01412c. Prove
the ordered parent IDs and tree equality first. The accepted tip must pass.
Only an assertion marked RED_LINEAGE after the precise error
"unexpected parent in assembly lineage" on the genuine merge counts.
Never mark setup errors, missing objects, process failures or timeouts.
Preserve the tests before implementing the fix.

## Required behavior

Preserve the output contract and all checks for the original assembly,
including the exact receipt failure causes. Verify the pinned PR #3
merge f01412c6b5f78b1f471d3354ccf3a97e3911a3db with exactly two ordered
parents 9776daede52cd1c479491242fa176f70c31ce939 and
c01e0247f432e47ffd51d5001c34ef4641a3bd1c and the accepted second parent's
tree 839913461091d2c0b510403a229e4174d9e8134f. Verify the complete
accepted side back to its mandate. Bind the assembly acceptance to
daa87dcb81302526f3e86d6ae31ff738f2fd0027 and preserve all 39 historical
receipts and review files. A matching tree alone grants no authority.

Validate every edge from the pinned merge through the correction plan,
mandate, tests, implementation and WDD evidence. Scope changes by phase.
Permit only tools/assembly/verify.mjs, the three declared tools/lineage
tests and the exact administrative changes specified in the epic. Freeze
the plan and runner at the owner-approved base. Preserve previous checks
on staged and working files, modes, unauthorized changes, edits later
restored and history substitution. Keep verification local and read-only.
No reliance on mutable branch names, environment success flags or caller
claims. Never just skip merges or walk only one side of arbitrary merges.

## Negative controls and recovery

Use real temporary Git repositories. Isolate reversed, missing, additional
and substituted parents, a different merge with identical content, altered
tree, unapproved tip, hidden edits/reverts, changed receipts or modes,
dirty index and worktree. Require specific causes and positive controls.
Keep the original 376 tests and their assertions unchanged.

Also simulate the eventual delivery of this correction in disposable Git
objects only. This second permitted merge shape must require the pinned
f01412c destination, an independently verifiable accepted lineage tip as
second parent, and exactly that tip's tree. Check its owner receipt,
report-only acceptance delta, mandate, integration revision, tree and
review history. Reject an unaccepted correction, altered evidence or
extra merge resolution. Do not grant general delivery authority. Never
register real owner decisions in tests or write to project refs.

Run the original assembly command on the candidate and the repaired
verifier on the pinned original merge. Prove the reported head and tree
match the checkout and preserve the signed and recorded workflows.
No live services, model calls, external credentials or genuine keys in tests.
