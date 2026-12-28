// Plan fixture only. Run with the project's development environment (Node 24).
import { run } from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const [mode, id] = process.argv.slice(2);
const { wards } = JSON.parse(readFileSync(new URL('./epics/reintegration.review.json', import.meta.url)));
const ward = wards[id];
const group = ['test', 'negative', 'smoke'].indexOf(mode);
const full = mode === 'integration' || mode === 'regression';
const requireCheck = ok => { if (!ok) throw Error('Invalid or incomplete check'); };
const emit = report => console.log(JSON.stringify(report));

try {
  requireCheck(mode === 'integration' ? !id : ward && (group >= 0 || full));
  const files = full ? readdirSync('src', { recursive: true })
    .filter(f => f.endsWith('.test.ts')).map(f => 'src/' + f).sort() : [ward.tests[group]];
  if (full) {
    for (const [name, spec] of Object.entries(wards)) {
      if (id && name > id) continue;
      requireCheck(spec.tests.every(f => files.includes(f)));
    }
  }
  // WDD comparison worktrees have no installed development dependencies.
  const build = args => execFileSync('npm', args, { stdio: ['ignore', 2, 2] });
  if (!existsSync('node_modules/tsx')) build(['ci', '--offline', '--no-audit', '--no-fund']);
  build(['run', 'build']);
  const failures = [];
  let summary;
  for await (const { type, data } of run({ files, concurrency: 3, execArgv: ['--import', 'tsx'] })) {
    if (type === 'test:summary' && !data.file) summary = data;
    if (type === 'test:fail') {
      const error = data.details?.error;
      if (error?.failureType === 'subtestsFailed') continue;
      failures.push({ name: data.name, code: error?.cause?.code, message: error?.message });
      console.error(data.name, error?.message?.slice(0, 600));
    }
  }
  const { passed, failed, skipped, todo, cancelled, tests } = summary.counts;
  requireCheck(tests > 0 && !skipped && !todo && !cancelled && tests === passed + failed);
  if (full) {
    const added = wards["reintegration-001"].tests;
    requireCheck(tests >= 332 + added.length);
  }
  requireCheck(summary.success === (failed === 0));
  const red = mode === 'test' && failed > 0 && failures.length === failed &&
    failures.every(f => f.code === 'ERR_ASSERTION' && f.message?.split(/\s+/).includes(ward.failure));
  const detail = red ? ward.failure + ' ' + failures.map(f => f.name).join(', ').slice(0, 1500)
    : mode + ' ' + tests + ' tests';
  emit({ passed, failed, skipped, detail });
  process.exitCode = failed ? 1 : 0;
} catch (error) {
  console.error(error.message);
  emit({ passed: 0, failed: 1, skipped: 0, detail: 'Check infrastructure or evidence invalid' });
  process.exitCode = 2;
}
