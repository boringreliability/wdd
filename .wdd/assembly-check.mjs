// Plan fixture only. Run with the project's development environment (Node 24).
import { run } from 'node:test';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const [mode, id] = process.argv.slice(2);
const { wards } = JSON.parse(readFileSync(new URL('./epics/assembly.review.json', import.meta.url)));
const ward = wards[id];
const group = ['test', 'negative', 'smoke'].indexOf(mode);
const full = mode === 'integration' || mode === 'regression';
const requireCheck = ok => { if (!ok) throw Error('Invalid or incomplete check'); };
const emit = report => console.log(JSON.stringify(report));

try {
  requireCheck(mode === 'integration' ? !id : ward && (group >= 0 || full));
  const files = full ? readdirSync('src', { recursive: true })
    .filter(f => f.endsWith('.test.ts')).map(f => 'src/' + f).sort() : [ward.tests[group]];
  const spec = wards['assembly-001'];
  if (full) {
    requireCheck(files.length === 44);
    files.push(...spec.tests);
  }
  requireCheck(files.every(f => existsSync(f)));
  // WDD comparison worktrees have no installed development dependencies.
  const build = args => execFileSync('npm', args, { stdio: ['ignore', 2, 2] });
  if (!existsSync('node_modules/tsx')) build(['ci', '--offline', '--no-audit', '--no-fund']);
  build(['run', 'build']);
  const failures = [];
  let passed = 0, failed = 0, skipped = 0, tests = 0;
  let binding = '';
  if (full) {
    // Execute the reviewed check against this checkout outside the fixtures.
    const result = JSON.parse(execFileSync(process.execPath, spec.files,
      { encoding: 'utf8', timeout: 30000 }));
    const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
    requireCheck(result.head === git('rev-parse', 'HEAD') &&
      result.tree === git('rev-parse', 'HEAD^{tree}') &&
      result.source === 'a4ee375c8dcd49b6ad1b89917c7b8441097acb53' &&
      result.delivery === 29 && result.reintegration === 4);
    binding = ' head=' + result.head + ' tree=' + result.tree + ' source=' + result.source + ' receipts=29+4';
  }
  for (const batch of full ? [files.slice(0, 44), spec.tests] : [files]) {
    let summary;
    for await (const { type, data } of run({ files: batch, concurrency: 3, execArgv: ['--import', 'tsx'] })) {
      if (type === 'test:summary' && !data.file) summary = data;
      if (type === 'test:fail') {
        const error = data.details?.error;
        if (error?.failureType === 'subtestsFailed') continue;
        failures.push({ name: data.name, code: error?.cause?.code, message: error?.message });
        console.error(data.name, error?.message?.slice(0, 600));
      }
    }
    const c = summary.counts;
    requireCheck(c.tests > 0 && !c.skipped && !c.todo && !c.cancelled && c.tests === c.passed + c.failed);
    requireCheck(summary.success === (c.failed === 0));
    if (full) requireCheck(batch === spec.tests ? c.tests >= 3 : c.tests === 350);
    passed += c.passed;
    failed += c.failed;
    skipped += c.skipped;
    tests += c.tests;
  }
  const red = mode === 'test' && failed > 0 && failures.length === failed &&
    failures.every(f => f.code === 'ERR_ASSERTION' && f.message?.split(/\s+/).includes(ward.failure));
  const detail = red ? ward.failure + ' ' + failures.map(f => f.name).join(', ').slice(0, 1500)
    : mode + ' ' + tests + ' tests' + binding;
  emit({ passed, failed, skipped, detail });
  process.exitCode = failed ? 1 : 0;
} catch (error) {
  console.error(error.message);
  emit({ passed: 0, failed: 1, skipped: 0, detail: 'Check infrastructure or evidence invalid' });
  process.exitCode = 2;
}
