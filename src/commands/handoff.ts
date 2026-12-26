import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { parseFrontmatter } from "../frontmatter.js";
import { resolveWardFile } from "../utils/ward-id.js";
import { listInFlightWards } from "../utils/working-memory.js";

const agentId = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const valid = (note: unknown): note is string =>
  typeof note === "string" &&
  note.trim() !== "" &&
  note.length <= 600 &&
  !/[\x00-\x1f\x7f]/.test(note);

export function handoff(root: string, id: string, agent: string, note: string) {
  if (!agentId.test(agent) || !valid(note))
    throw new Error("Use a lowercase agent id and a single line of 1–600 characters.");
  if (!listInFlightWards(root).some((w) => w.id === id))
    throw new Error("Use the full ID of an open Ward.");
  const ward = resolveWardFile(root, id);
  const { frontmatter } = parseFrontmatter(fs.readFileSync(ward, "utf8"));
  const folder = path.join(root, ".wdd", "handoffs", id);
  fs.mkdirSync(folder, { recursive: true });
  const tmp = path.join(folder, randomUUID() + ".tmp");
  fs.writeFileSync(
    tmp,
    JSON.stringify(
      { status: frontmatter.status, updated: new Date().toISOString(), note: note.trim() },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  fs.renameSync(tmp, path.join(folder, agent + ".json"));
}

function sources(root: string, include = false) {
  const result = [{ dir: root, label: "here" }];
  if (!include) return result;
  const data = execFileSync("git", ["worktree", "list", "--porcelain", "-z"], {
    cwd: root,
    encoding: "utf8",
  });
  for (const entry of data.split("\0\0")) {
    const [first, ...fields] = entry.split("\0");
    const dir = first.slice("worktree ".length);
    if (!dir || !fs.existsSync(dir) || fs.realpathSync(root) === fs.realpathSync(dir)) continue;
    const label =
      fields.find((f) => f.startsWith("branch refs/heads/"))?.slice(18) ?? path.basename(dir);
    result.push({ dir, label });
  }
  return result;
}

export function renderHandoffs(
  root: string,
  opts: { epic?: string; ward?: string; worktrees?: boolean },
) {
  const lines: string[] = [];
  for (const { dir, label } of sources(root, opts.worktrees)) {
    const base = path.join(dir, ".wdd", "handoffs");
    if (!fs.existsSync(base)) continue;
    for (const ward of listInFlightWards(dir, opts.epic)) {
      if (opts.ward && ward.id !== opts.ward) continue;
      if (!/^(?:[a-z0-9][a-z0-9-]*-)?\d+[a-z]?$/.test(ward.id)) continue;
      const folder = path.join(base, ward.id);
      if (!fs.existsSync(folder) || fs.lstatSync(folder).isSymbolicLink()) continue;
      for (const file of fs.readdirSync(folder).sort()) {
        const agent = file.slice(0, -5);
        if (!file.endsWith(".json") || !agentId.test(agent)) continue;
        const full = path.join(folder, file);
        const info = fs.lstatSync(full);
        if (!info.isFile() || info.size > 4096) continue;
        try {
          const note = JSON.parse(fs.readFileSync(full, "utf8"));
          if (!valid(note.note) || !valid(note.updated) || !valid(note.status)) throw new Error();
          lines.push(
            `  [${label}] ${ward.id} ${agent} (${note.status}, ${note.updated}) ${note.note}`,
          );
        } catch {
          lines.push(`  [${label}] ${ward.id} ${agent} (invalid handoff)`);
        }
      }
    }
  }
  return lines.length ? "\n\nHandoffs (advisory only):\n" + lines.join("\n") : "";
}
