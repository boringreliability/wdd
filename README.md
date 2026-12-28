# wdd — Ward-Driven Development

A control system for AI-assisted software construction. WDD enforces a
test-first, file-based workflow where every unit of work — a **Ward** — moves
through explicit **Red → Gold → Complete** states. Human review is the default.
[Delegated Review](DELEGATED-REVIEW.md) lets the owner approve an epic and
assign independent Red and Gold reviewers. Signed evidence is the default for
delegation. Teams sharing one account can opt into recorded reviews without
keys. Both modes require passing smoke checks and owner acceptance of the epic.
Recorded names carry no identity guarantee.

Delivery defaults to `manual`. Projects can opt into [guarded delivery](DELEGATED-REVIEW.md#guarded-delivery)
with `"merge_policy": "after_acceptance"` in `.wdd/config.json`. Use
`wdd delivery status` to inspect the policy. Local delivery uses Node 24,
a repository shared by all workers and a durable journal. The GitHub adapter
can inspect a PR. Unattended GitHub writes are blocked because the standard
merge operation cannot lock both branch tips.

It is designed for pair-coding with LLMs (Claude, Cursor, Copilot): the
filesystem is the contract, the CLI is the referee.

## Install

```bash
npm install -g @boringreliability/wdd
```

The binary is `wdd`:

```bash
wdd --help
```

Or run without global install:

```bash
npx @boringreliability/wdd init --name "my-project"
```

> ⚠️ **Do NOT use `npx wdd`** — there is an unrelated package called `wdd` on
> npm (a test package that squatted the name). Always use the scoped form
> `npx @boringreliability/wdd`. The binary name `wdd` only resolves to this
> package after global install.

## Quick start

```bash
mkdir my-project && cd my-project
wdd init --name "my-project"
wdd epic create "Core" --slug core
wdd ward create "First feature" --epic core --tests 3
wdd ward status core-001 red
wdd ward status core-001 approved
wdd ward status core-001 gold
wdd complete core-001
```

State lives in `.wdd/`. Every transition writes a markdown file you can read,
diff, and grep.

Ward IDs are scoped by epic slug. The first Ward in `core` is `core-001`, and
the first Ward in another epic can also be `001` without conflicting on a
parallel branch.

## Working in parallel

Keep `.wdd/CONTEXT.md` read-only during ward work. It holds durable constraints.
Store decisions in memory/decisions and leave test evidence in reviews.
Each agent replaces its own latest note for an open ward. A note is
limited to 600 characters and disappears from sessions when the ward closes.

~~~sh
wdd session --ward core-001
wdd handoff core-001 --agent codex --note "Reproduce the boundary case before changing arithmetic"
wdd session --epic core --worktrees
wdd complete core-001 --parallel
~~~

Handoffs live under `.wdd/handoffs/<ward>/<agent>.json`. Use one agent ID
per writer. Only request `--worktrees` for trusted linked Git worktrees.
It includes their notes, including uncommitted notes, with branch labels.
Notes carry no authority. The current checkout owns status and decisions.
Session and status read progress from wards. The integrator runs
`wdd progress` once after merging. Delegated completion automatically
defers that shared write.

For an existing context diary, save the original under memory/snapshots
and retain only durable rules under `## Active Constraints`. Upgrades leave
existing user files untouched. Refresh generated agent instructions with
`wdd bootstrap` after reviewing any local customizations.

## Commands

| Command | Purpose |
|---------|---------|
| `wdd init` | Initialize WDD in a project |
| `wdd ward create <name>` | Create a new Ward (test-first spec) |
| `wdd ward status <id> <state>` | Move Ward through state machine |
| `wdd ward reopen <id>` | Reopen a completed Ward as revision |
| `wdd complete <id>` | Step-by-step Ward completion |
| `wdd epic create <name>` | Create a new Epic (group of Wards) |
| `wdd session [--epic slug] [--ward id] [--worktrees]` | Assemble a working view |
| `wdd handoff <id> --agent <name> --note <text>` | Replace one agent’s latest note |
| `wdd epic approve/accept <slug>` | Sign the mandate or integrated result |
| `wdd delivery` | Inspect policy, plan and run guarded merges, resume or recheck |
| `wdd review` | Collect evidence, request agent decisions, record or sign reviews and check acceptance |
| `wdd status` | Progress dashboard |
| `wdd progress` | Regenerate `PROGRESS.md` |
| `wdd validate` | Check structure and invariants |
| `wdd graph` | Print dependency tree of all Wards |
| `wdd ready` | List Wards whose dependencies are complete |
| `wdd search <query>` | Search project memory (CONTEXT, BACKLOG, Wards) |
| `wdd bootstrap claude\|cursor\|copilot` | Install AI adapter skills/rules/prompts |
| `wdd api` | List exports from `src/` to prevent reinvention |
| `wdd upgrade` | Migrate older `.wdd/` schema to current version |
| `wdd configure` | Detect scan paths/extensions for `wdd api` |
| `wdd eval` | Validate skill evals |

Run any command with `--help` for full usage.

## AI adapters

After `wdd init`, install the adapter for your AI of choice:

```bash
wdd bootstrap claude    # Adds .claude/skills/wdd/, /ward, /ward-new
wdd bootstrap cursor    # Adds .cursor/rules/wdd.mdc
wdd bootstrap copilot   # Adds .github/copilot-instructions.md + prompts + agent
```

The adapters teach the AI the Red/Gold workflow, the file conventions, and
the manual-smoke-test discipline. Same methodology, three different ways to
embed it in the AI:

| Adapter | Activation | Files written |
|---------|------------|---------------|
| Claude Code | `/wdd`, `/ward`, `/ward-new` skills | `.claude/skills/{wdd,ward,ward-new}/SKILL.md` + evals |
| Cursor | Always-on rule (`alwaysApply: true`) | `.cursor/rules/wdd.mdc` |
| GitHub Copilot | Auto-loaded instructions + `/wdd`, `/ward`, `/ward-new` prompts + `wdd` agent | `.github/copilot-instructions.md`, `.github/prompts/*.prompt.md`, `.github/agents/wdd.agent.md` |

## Principles

- **File-based** — all state in markdown and JSON; no database
- **Zero runtime dependencies** — Node.js built-ins only
- **Human-readable protocol, machine-checkable invariants** — `wdd validate`
- **Git-native** — every state change is a file change
- **Convention over configuration**

## Requirements

- Node.js >= 18

## Methodology

For the full WDD specification, see
[WDD-FRAMEWORK-SPEC.md](https://github.com/boringreliability/wdd/blob/main/WDD-FRAMEWORK-SPEC.md)
in the repository.

## License

MIT — see [LICENSE](./LICENSE).
