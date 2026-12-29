---
name: ward
description: "Continue working on the current WDD Ward. Checks ward status and follows checkpoint discipline with mandatory human approval gates."
---

# /ward — Continue Current Ward

## Delegated Review and parallel work

Start with `wdd session --ward <id>`. Treat CONTEXT.md as read-only.
Use `wdd handoff <id> --agent <name> --note "next action"` for one current
note. Use separate worktrees. Never interpret a handoff as approval.

For a delegated epic, wait for the owner mandate. Stay inside its scope.
Commit the failing tests in Red. Run `wdd review run <id> red`. In a recorded
plan with reviewer commands, use `wdd review request <id> red` for the
assigned agent's decision. With manual recorded reviewers, the assigned
agent uses `wdd review record <id> red --as <agent> "reason"`. Signed plans
still require `wdd review sign <id> red "reason"` from the reviewer.
Only after approval, advance to approved and gold, implement and commit.
Repeat collection and review for gold with a different reviewer. Never
approve your own work, impersonate another role or override a rejection.
Run `wdd complete <id> --parallel` after verification. Leave epic approval
and acceptance to the owner. Repair ordinary failures and collect missing
evidence autonomously within the mandate. Follow reviewer classifications.
Escalate scope changes, architectural decisions and stalled correction loops.

Check wdd delivery status. Manual is the default. Under after_acceptance
only use the approved route through wdd delivery plan and wdd delivery run.
Integrate reviewed corrections only into their epic. Require the owner's
acceptance for the combined release. Recheck a moved target and require
fresh acceptance for a changed release. On interruption inspect status
before resume. A failed post-check blocks all deliveries. Diagnose before
recheck. Reserve recover for the owner. Never bypass blocked providers,
rewrite history or roll back without separate authorization.

## Default human review

Use the following steps for non-delegated wards:

## planned — Start Red phase
1. Run `wdd ward status <id> red`
2. Write tests per the ward spec's Tests table
3. Present tests to user
4. ⏸️ **STOP — Wait for explicit approval. Do NOT proceed.**

## red — Tests written, awaiting approval
1. Present the tests if not yet shown
2. ⏸️ **STOP — Wait for explicit approval. Do NOT proceed.**

## approved — Start Gold phase
1. Run `wdd ward status <id> gold`
2. Implement until all tests pass
3. Read the `## Manual Smoke Test` section from the ward file
4. **Spin up the solution** (build, npm link, dev server, etc.) per the Setup subsection
5. **Provide the exact Steps as copy-pasteable commands to the user** and wait for them to run
6. Present implementation results AND smoke test outcome to user
7. ⏸️ **STOP — Wait for explicit approval of BOTH automated tests AND smoke test. Do NOT proceed.**

## gold — Implementation done, awaiting approval
1. Run the tests. If failing, fix implementation (not tests).
2. Run the Manual Smoke Test from the ward file if not already done in approved-phase
3. Present results to user — automated tests + smoke test outcome
4. ⏸️ **STOP — Wait for explicit approval. Do NOT proceed.**
5. When approved: run `wdd complete <id>` and follow its output

**The Manual Smoke Test is mandatory before Gold approval. Automated tests prove functions work — the smoke test proves the human can use the result.**

## complete — Ward is done
- Tell user this ward is complete
- Suggest creating the next ward with /ward-new

## blocked — Ward is blocked
- Show what the ward depends on
- Suggest resolving the blocker

**In default mode NEVER skip a checkpoint. NEVER proceed without the user saying "approved" or "godkendt".**
