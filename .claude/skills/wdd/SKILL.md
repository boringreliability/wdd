---
name: wdd
description: "Ward-Driven Development: get project context and orient yourself. Use at session start or when you need to understand project state."
---

# WDD — Session Context

You are working on **wdd**, a project managed with Ward-Driven Development (WDD).
All project state lives in the `.wdd/` directory as markdown files with YAML frontmatter.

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

## Ward Lifecycle — Checkpoint Discipline

Every ordinary, non-delegated Ward follows this sequence. **You MUST STOP at each checkpoint.**

```
planned → red (write tests)
    ⏸️ STOP — Present tests to human. Wait for "approved".
    NEVER proceed without explicit human approval.

red → approved → gold (implement until tests pass)
    ⏸️ STOP — Present implementation to human. Wait for "approved"/"godkendt".
    NEVER proceed without explicit human approval.

gold → complete (via wdd complete)
```

**Rules:**
- NEVER skip from Red to Gold without human approving the tests
- NEVER skip from Gold to Complete without human approving the implementation
- NEVER start the next Ward before the current one is approved as complete
- If tests fail during Gold, fix them — do NOT change the test expectations

## CLI Commands

| Command | Purpose |
|---------|---------|
| `wdd session` | Get full project context (start here) |
| `wdd status` | Show progress dashboard |
| `wdd ward create "Name" --epic <slug>` | Create a new Ward |
| `wdd ward status <id> <status>` | Update Ward status |
| `wdd complete <id>` | Complete a Ward (snapshot + progress) |
| `wdd validate` | Check structural integrity |
| `wdd progress` | Regenerate PROGRESS.md |
| `wdd ward reopen <id> --reason "text"` | Reopen a completed Ward |
| `wdd epic create "Name" --slug <slug>` | Create a new Epic |
| `wdd search <query> [--tag <tag>]` | Search project memory |
| `wdd bootstrap claude\|cursor` | Install AI adapter |
| `wdd init --name "project"` | Initialize WDD in a new project |
| `wdd api [--file <pattern>] [--kind <function\|interface\|type\|const\|class>]` | List exports from src/ — check this before writing new utilities to avoid reinvention |
| `wdd configure [--write]` | Detect repo scan paths/extensions (for non-TS or non-`src/` projects). Run with `--write` to apply detected config |
| `wdd upgrade [--dry-run]` | Migrate `.wdd/` schema to current version |

## Manual Smoke Test Protocol (MANDATORY before Gold approval)

Automated tests prove functions work in isolation. Manual smoke tests prove a human
can use the result. Before requesting Gold-phase approval from the human, you MUST:

1. Read the `## Manual Smoke Test` section from the active ward file
2. Spin up the solution as the **Setup** subsection describes (build, npm link, dev server, etc.)
3. Provide the exact **Steps** as copy-pasteable commands to the human
4. Wait for the human to run them and report results
5. Only after they confirm the smoke test passed may you ask for Gold approval

Do not claim Gold complete based on automated tests alone. The human must have *used* the thing.

## After Completing a Ward

1. Run `wdd complete <id>`. For parallel branches add `--parallel` and regenerate progress once after integration.
2. Follow the commit reminder in the output
3. CONTEXT.md is active constraints / invariants only — never a log of completed Wards. Working memory is generated by `wdd session`.
4. Run `wdd validate` to check CONTEXT.md size limits

## File Protocol

- `.wdd/epics/<slug>.md` — Epic specs; epics are slug-named, not globally numbered
- `.wdd/wards/<epic-slug>/ward-NNN.md` — Ward specs; canonical IDs are `<epic-slug>-NNN`, e.g. `drive-polish-001`
- `.wdd/CONTEXT.md` — Active constraints / invariants only (max 200 lines). Not a diary.
- `.wdd/PROJECT.md` — Project identity and principles (rarely changes)
- `.wdd/PROGRESS.md` — Auto-generated, never hand-edit
- `.wdd/memory/` — Decisions, learnings, snapshots


## What To Do

1. Run `wdd session` and read the full output carefully
2. Run `wdd validate` to check project health
3. Summarize for the user:
   - Current state of the project
   - Which Ward is active and its status
   - Any blockers or warnings from validate
4. Ask the user what they want to work on
