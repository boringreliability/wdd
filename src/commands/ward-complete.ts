import { isDelegated } from "./review.js";
import fs from "node:fs";
import path from "node:path";
import { updateWardStatus } from "./ward-status.js";
import { parseFrontmatter } from "../frontmatter.js";
import { extractSection } from "../utils/section.js";
import {
  type Status,
  STATUS_SYMBOLS,
  isStatus,
  statusLabel,
} from "../utils/status.js";
import {
  formatFrontmatterDisplayWardId,
  formatWardId,
  frontmatterEpicForWard,
  listWardFiles,
  resolveWardFile,
  parseWardId,
  type WardFileEntry,
} from "../utils/ward-id.js";
import { readProjectName } from "../utils/config.js";

export interface CompleteResult {
  steps: string[];
}

export async function completeWard(
  projectDir: string,
  wardId: number | string,
  parallel = false
): Promise<CompleteResult> {
  const parsed = parseWardId(wardId);
  if (!parsed) {
    throw new Error(`Invalid ward id: ${wardId}`);
  }

  const padded = formatWardId(parsed.num, parsed.revision);
  const wardPath = resolveWardFile(projectDir, wardId);

  const { frontmatter, body } = parseFrontmatter(fs.readFileSync(wardPath, "utf-8"));

  if (frontmatter.status !== "gold") {
    throw new Error(
      `Ward ${wardId} is in ${frontmatter.status} status. Only gold Wards can be completed.`
    );
  }

  const steps: string[] = [];

  const delegated = isDelegated(projectDir,wardPath);
  await updateWardStatus(projectDir, wardId, "complete");
  steps.push(`Ward ${wardId}: gold → complete`);

  const contextPath = path.join(projectDir, ".wdd", "CONTEXT.md");
  if (fs.existsSync(contextPath)) {
    const snapshotDir = path.join(projectDir, ".wdd", "memory", "snapshots");
    fs.mkdirSync(snapshotDir, { recursive: true });
    const epic = parsed.epic ?? (path.dirname(wardPath)===path.join(projectDir,".wdd","wards") ? null : path.basename(path.dirname(wardPath)));
    const snapshotBase = epic ? `${epic}-${padded}` : padded;
    const snapshotPath = path.join(snapshotDir, `ward-${snapshotBase}-complete.md`);
    fs.writeFileSync(snapshotPath, fs.readFileSync(contextPath, "utf-8"));
    steps.push(`Snapshot CONTEXT.md → memory/snapshots/ward-${snapshotBase}-complete.md`);
  } else {
    steps.push("Snapshot skipped — CONTEXT.md not found");
  }

  if (parallel || delegated) {
    steps.push("Parallel completion. Integrator runs wdd progress after merge.");
  } else {
    const progressPath = path.join(projectDir, ".wdd", "PROGRESS.md");
    fs.writeFileSync(progressPath, regenerateProgress(projectDir));
    steps.push("Regenerated PROGRESS.md");
  }

  const wardName = frontmatter.name as string;
  steps.push(parallel || delegated ? "Commit only this ward, its review records and snapshot." :
    `→ Remember to commit: git add .wdd/ && git commit -m "Ward ${wardId} complete: ${wardName}"`);

  steps.push(
    `Working memory is generated — do not append a diary to CONTEXT.md.\n` +
      `Keep Active Constraints read-only during ward work. Propose changes to the owner.\n` +
      `Run: wdd validate`
  );

  const smokeTest = extractSection(body, "Manual Smoke Test");
  if (smokeTest && !delegated) {
    const indented = smokeTest.split("\n").map((l) => `    ${l}`).join("\n");
    steps.push(`📋 Manual Smoke Test (replay before declaring complete next time):\n${indented}`);
  }

  for (const step of steps) {
    console.log(`  ${step}`);
  }
  console.log(`\nWard ${wardId} complete.`);

  return { steps };
}

interface WardInfo {
  id: string;
  name: string;
  tests: number;
  status: Status;
  completed: string | null;
}

function readWardInfo(file: WardFileEntry): WardInfo {
  const { frontmatter } = parseFrontmatter(fs.readFileSync(file.filePath, "utf-8"));
  const num = frontmatter.ward as number;
  const rawStatus = frontmatter.status as string;
  const epic = frontmatterEpicForWard(frontmatter, file);

  return {
    id: formatFrontmatterDisplayWardId(num, frontmatter.revision, epic),
    name: (frontmatter.name as string) ?? "",
    tests: (frontmatter.estimated_tests as number) ?? 0,
    status: isStatus(rawStatus) ? rawStatus : "planned",
    completed: (frontmatter.completed as string) ?? null,
  };
}

export function regenerateProgress(projectDir: string): string {
  const wardsDir = path.join(projectDir, ".wdd", "wards");
  if (!fs.existsSync(wardsDir)) {
    return "# Progress\n\nNo wards found.\n";
  }

  const wards = listWardFiles(wardsDir).map(readWardInfo);

  const completeCount = wards.filter((w) => w.status === "complete").length;
  const totalTests = wards.reduce((sum, w) => sum + w.tests, 0);
  const blockedCount = wards.filter((w) => w.status === "blocked").length;
  const projectName = readProjectName(projectDir, "Project");

  const rows = wards
    .map((w) => {
      const symbol = STATUS_SYMBOLS[w.status] ?? "❓";
      const date = w.completed ?? "-";
      return `| ${w.id} | ${w.name} | ${w.tests} | ${symbol} ${statusLabel(w.status)} | ${date} |`;
    })
    .join("\n");

  return (
    `# Progress — ${projectName}\n\n` +
    `## Summary\n` +
    `${completeCount} of ${wards.length} Wards complete · ${totalTests} estimated tests · ${blockedCount} blocked\n\n` +
    `## Ward Status\n` +
    `| Ward | Name | Tests | Status | Date |\n` +
    `|------|------|-------|--------|------|\n` +
    `${rows}\n` +
    `\n## Test Summary\n` +
    `- Estimated total: ${totalTests}\n`
  );
}
