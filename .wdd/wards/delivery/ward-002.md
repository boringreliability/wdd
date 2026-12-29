---
ward: 2
name: "Accepted content and immutable evidence"
epic: "delivery"
review_mode: "delegated"
status: "complete"
dependencies: ["delivery-001"]
layer: "typescript"
estimated_tests: 10
completed: "2026-12-28"
review_round: 3
---

# delivery-002 · Accepted content and immutable evidence

Reuse WDD's existing checks of mandate, roles, approved Red/Gold, integration
and the owner decision. Bind an automatic release to the accepted integration
commit and its Git tree, mandate and report digests, repository, epic, target
and policy. Verify against committed objects and the actual PR head. Preserve
signed verification and the explicit identity limitation of recorded mode.
Historical review verification alone is insufficient authority to merge.

Allow only the exact verified integration report and its matching signature
or recorded owner receipt to be added by the acceptance commit. No blanket
path exemptions for progress, handoffs or review folders. Compare tree entries
including path, mode, object type and content. Detect history replacement,
unrelated commits and changes followed by a revert. Never rewrite a receipt.
If the accepted delivery changes, require fresh integration and a new owner
decision with preserved earlier evidence. Legacy evidence remains verifiable.
Missing binding cannot silently authorize automatic delivery.

Test both protocols, edited report/receipt, mixed modes, replay against a
different target or epic, extra files, deletions, renames, executable bits,
symlinks, metadata edits and changed-then-restored content. Include a valid
receipt-only commit. Prove a new acceptance cannot erase the old one.

## Scope and evidence

Only the paths assigned to delivery-002 in the approved review plan may change,
plus ordinary WDD records. Require a genuine failing behavior assertion
marked `RED_DELIVERY_ACCEPTANCE`. No skipped checks, live merges or model calls in tests.
Preserve all earlier review artifacts. Follow the shared epic constraints.
