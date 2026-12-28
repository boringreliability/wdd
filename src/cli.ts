#!/usr/bin/env node

import { handoff } from "./commands/handoff.js";
import { reviewCommand } from "./commands/review.js";
import { initProject } from "./commands/init.js";
import { createWard } from "./commands/ward-create.js";
import { updateWardStatus } from "./commands/ward-status.js";
import { reopenWard } from "./commands/ward-reopen.js";
import { completeWard } from "./commands/ward-complete.js";
import { assembleSession } from "./commands/session.js";
import { validateProject } from "./commands/validate.js";
import { printStatus, runProgress } from "./commands/status-progress.js";
import { searchMemory } from "./commands/search.js";
import { createEpic } from "./commands/epic-create.js";
import { bootstrapAdapter } from "./commands/bootstrap.js";
import { validateEvals } from "./commands/eval.js";
import {
  inventoryExports,
  formatInventory,
  type ExportEntry,
} from "./commands/api.js";
import { upgradeProject } from "./commands/upgrade.js";
import {
  buildDependencyGraph,
  renderGraph,
  renderReadyList,
} from "./commands/graph.js";
import { clockFromEnv } from "./utils/clock.js";
import {
  detectScanConfig,
  writeScanConfig,
  formatScanConfig,
} from "./commands/configure.js";

const args = process.argv.slice(2);
const command = args[0];

function getFlag(name: string): string | undefined {
  const idx = args.indexOf(`--${name}`);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function hasFlag(name: string): boolean {
  return args.includes(`--${name}`);
}

/**
 * Collect non-flag arguments starting at `startIndex`.
 *
 * A `--flag` is treated as taking the following token as its value only when
 * that token is itself not another flag (i.e., does not start with `--`).
 * Boolean flags like `--force` therefore don't accidentally swallow the next
 * positional argument.
 */
function getPositional(startIndex: number): string[] {
  const result: string[] = [];
  for (let i = startIndex; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith("--")) {
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        i++;
      }
      continue;
    }
    result.push(arg);
  }
  return result;
}

function printHelp(): void {
  console.log(`wdd — Ward-Driven Development CLI

Usage: wdd <command> [options]

Commands:
  init                Initialize WDD in a project
  ward create         Create a new Ward
  ward status         Update Ward status (IDs look like core-001)
  ward reopen         Reopen a completed Ward
  complete            Complete a Ward [--parallel]
  epic create         Create a new Epic
  epic approve|accept <slug> [--as <owner>]  Approve scope or accept integration
  delivery status|init  Inspect policy and journal or initialize local authority
  delivery plan|run|resume|recheck <epic> <pr>  Guarded delivery with JSON output
  delivery recover <epic> <pr> <attempt> <revision> [--as <owner>]
  review verify <slug> [--recorded]  Verify signed or inspect recorded acceptance
  review keygen       Create an external signing key, print its public key
  review run <ward> red|gold  Record mandatory checks for independent review
  review request <ward> red|gold  Ask the configured reviewer for a decision
  review record <ward> red|gold --as <agent> <note>  Record a keyless manual decision
  review reject <ward> red|gold <categories> [--as <reviewer>] <reason>
                      Assigned reviewer only. Use comma-separated categories.
  review sign <ward> red|gold <note>  Sign the recorded evidence
  review run <slug> integration  Collect evidence for human acceptance
  session             Assemble context [--epic <slug>] [--ward <id>] [--worktrees]
  handoff <id> --agent <name> --note <text>  Replace your current note
  status              Show progress dashboard
  progress            Regenerate PROGRESS.md
  validate            Check structure and invariants
  search              Search project memory
  bootstrap           Install AI adapter (claude|cursor|copilot)
  eval                Validate skill evals
  api                 List exports from src/ (--file, --kind filters)
  upgrade             Migrate .wdd/ schema to current version (--dry-run)
  configure           Detect scan paths/extensions; write to config (--write)
  graph               Print dependency tree of all wards
  ready               List wards whose dependencies are complete

Options:
  --help              Show this help message
`);
}

async function handleWard(): Promise<void> {
  const sub = args[1];

  switch (sub) {
    case "create": {
      const positional = getPositional(2);
      const name = positional[0];
      if (!name) {
        throw new Error("Usage: wdd ward create <name> --epic <slug> [--layer <layer>] [--tests <N>]");
      }
      const epic = getFlag("epic");
      if (!epic) {
        throw new Error("--epic is required for ward create");
      }
      const layer = getFlag("layer");
      const tests = getFlag("tests");
      await createWard(process.cwd(), {
        name,
        epic,
        layer: layer ?? undefined,
        tests: tests ? parseInt(tests, 10) : undefined,
      });
      break;
    }
    case "status": {
      const positional = getPositional(2);
      const wardId = positional[0];
      const newStatus = positional[1];
      if (!wardId || !newStatus) {
        throw new Error("Usage: wdd ward status <epic-slug>-NNN <new-status> [--feedback <text>]");
      }
      const feedback = getFlag("feedback");
      await updateWardStatus(process.cwd(), wardId, newStatus, feedback);
      break;
    }
    case "reopen": {
      const positional = getPositional(2);
      const wardId = positional[0];
      if (!wardId) {
        throw new Error("Usage: wdd ward reopen <epic-slug>-NNN --reason <text>");
      }
      const reason = getFlag("reason");
      if (!reason) {
        throw new Error("--reason is required for ward reopen");
      }
      await reopenWard(process.cwd(), wardId, reason);
      break;
    }
    default:
      console.error(`Unknown ward subcommand: ${sub}`);
      console.error('Run "wdd --help" for usage.');
      process.exit(1);
  }
}

async function main(): Promise<void> {
  if (!command || command === "--help" || command === "-h") {
    printHelp();
    process.exit(0);
  }

  switch (command) {
    case "init": {
      const name = getFlag("name") ?? "my-project";
      const force = hasFlag("force");
      await initProject(process.cwd(), { name, force });
      break;
    }
    case "ward": {
      await handleWard();
      break;
    }
    case "delivery": {
      const {deliveryCLI}=await import("./commands/delivery-cli.js");
      deliveryCLI(process.cwd(),args.slice(1));
      break;
    }
    case "review": {
      if (["approve","accept"].includes(args[1])) throw new Error("Use wdd epic approve|accept <slug>");
      await reviewCommand(process.cwd(),args.slice(1));
      break;
    }
    case "epic": {
      if (["approve","accept"].includes(args[1])) {
        await reviewCommand(process.cwd(),args.slice(1));
        break;
      }
      const sub = args[1];
      switch (sub) {
        case "create": {
          const positional = getPositional(2);
          const name = positional[0];
          if (!name) {
            throw new Error("Usage: wdd epic create <name> --slug <slug>");
          }
          const slug = getFlag("slug");
          if (!slug) {
            throw new Error("--slug is required for epic create");
          }
          await createEpic(process.cwd(), { name, slug });
          break;
        }
        default:
          console.error(`Unknown epic subcommand: ${sub}`);
          console.error('Run "wdd --help" for usage.');
          process.exit(1);
      }
      break;
    }
    case "bootstrap": {
      const adapter = args[1];
      if (!adapter) {
        throw new Error("Usage: wdd bootstrap <claude|cursor|copilot>");
      }
      await bootstrapAdapter(process.cwd(), adapter);
      break;
    }
    case "eval": {
      const result = validateEvals(process.cwd());
      for (const err of result.errors) console.error(`  ERROR: ${err}`);
      if (result.valid) {
        console.log(`Evals valid: ${result.skills.length} skill(s) checked.`);
      } else {
        console.error(`Eval validation failed: ${result.errors.length} error(s).`);
        process.exit(1);
      }
      break;
    }
    case "handoff": {
      handoff(process.cwd(),args[1],getFlag("agent") ?? "",getFlag("note") ?? "");
      break;
    }
    case "session": {
      const output = assembleSession(process.cwd(), {
        clock: clockFromEnv(),
        epic: getFlag("epic"),
        ward: getFlag("ward"),
        worktrees: hasFlag("worktrees"),
      });
      process.stdout.write(output);
      break;
    }
    case "validate": {
      const result = validateProject(process.cwd(), { clock: clockFromEnv() });
      for (const err of result.errors) console.error(`  ERROR: ${err}`);
      for (const warn of result.warnings) console.log(`  WARN: ${warn}`);
      if (result.valid) {
        if (result.warnings.length > 0) {
          console.log(`Validation passed with ${result.warnings.length} warning(s).`);
        } else {
          console.log("Validation passed.");
        }
      } else {
        console.error(`Validation failed: ${result.errors.length} error(s).`);
        process.exit(1);
      }
      break;
    }
    case "graph": {
      const graph = buildDependencyGraph(process.cwd());
      console.log(renderGraph(graph));
      break;
    }
    case "ready": {
      const graph = buildDependencyGraph(process.cwd());
      console.log(renderReadyList(graph));
      break;
    }
    case "status": {
      const output = printStatus(process.cwd());
      process.stdout.write(output);
      break;
    }
    case "progress": {
      runProgress(process.cwd());
      break;
    }
    case "search": {
      const positional = getPositional(1);
      const query = positional[0] ?? "";
      const tag = getFlag("tag");
      if (!query && !tag) {
        throw new Error("Usage: wdd search <query> [--tag <tag>]");
      }
      const results = searchMemory(process.cwd(), query, tag ? { tag } : undefined);
      if (results.length === 0) {
        console.log("No results found.");
      } else {
        for (const r of results) {
          console.log(`  ${r.type}: ${r.file}`);
          if (r.matchLine) console.log(`    → ${r.matchLine}`);
        }
        console.log(`\n${results.length} result(s) found.`);
      }
      break;
    }
    case "complete": {
      const positional = getPositional(1);
      const wardId = positional[0];
      if (!wardId) {
        throw new Error("Usage: wdd complete <epic-slug>-NNN");
      }
      await completeWard(process.cwd(), wardId,hasFlag("parallel"));
      break;
    }
    case "api": {
      const file = getFlag("file");
      const kind = getFlag("kind") as ExportEntry["kind"] | undefined;
      const inventory = inventoryExports(process.cwd(), {
        file,
        kind,
      });
      console.log(formatInventory(inventory));
      break;
    }
    case "configure": {
      const write = hasFlag("write");
      const detected = detectScanConfig(process.cwd());
      console.log(formatScanConfig(detected));
      if (write) {
        writeScanConfig(process.cwd(), detected);
        console.log("\nWritten to .wdd/config.json");
      } else {
        console.log("\nTo apply: wdd configure --write");
      }
      break;
    }
    case "upgrade": {
      const dryRun = hasFlag("dry-run");
      const result = upgradeProject(process.cwd(), { dryRun });

      if (result.migrations.length === 0) {
        console.log(`Already on schema version ${result.toVersion}.`);
        break;
      }

      const suffix = dryRun ? " (dry-run)" : "";
      console.log(`Upgrading from ${result.fromVersion} to ${result.toVersion}${suffix}\n`);

      let totalSteps = 0;
      for (const m of result.migrations) {
        console.log(`Migration ${m.version}:`);
        for (const step of m.steps) {
          console.log(`  ${step.action.padEnd(11)} ${step.path}  — ${step.description}`);
          totalSteps++;
        }
        console.log("");
      }

      console.log(
        `${totalSteps} change${totalSteps === 1 ? "" : "s"} ${dryRun ? "would be applied" : "applied"}.`
      );
      break;
    }
    default:
      console.error(`Unknown command: ${command}`);
      console.error('Run "wdd --help" for usage.');
      process.exit(1);
  }
}

main().catch((err: Error) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
