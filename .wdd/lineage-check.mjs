// Plan-only runner. Preserve the accepted assembly runner and its 350 + 26 tests.
import { run } from 'node:test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

const [mode, id] = process.argv.slice(2);
const emit = result => console.log(JSON.stringify(result));
const ensure = ok => { if (!ok) throw Error('Invalid lineage check'); };
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

try {
  const plan = JSON.parse(readFileSync(new URL('./epics/lineage.review.json', import.meta.url)));
  const ward = plan.wards['lineage-001'];
  const index = ['test', 'negative', 'smoke'].indexOf(mode);
  const full = mode === 'integration' || mode === 'regression';
  ensure(mode === 'integration' ? !id : id === 'lineage-001' && (full || index >= 0));
  const groups = full ? ward.tests : [ward.tests[index]];
  ensure(groups.every(file => existsSync(file)));
  const head = git('rev-parse', 'HEAD');
  const tree = git('rev-parse', 'HEAD^{tree}');
  let passed = 0, failed = 0, skipped = 0;
  let binding = '';
  if (full) {
    // Includes locked dependency installation, build, and the real CLI binding check.
    const raw = execFileSync(process.execPath, ['.wdd/assembly-check.mjs', 'integration'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    const result = JSON.parse(raw);
    ensure(result.passed === 376 && result.failed === 0 && result.skipped === 0 &&
      result.detail === 'integration 376 tests head=' + head + ' tree=' + tree +
        ' source=a4ee375c8dcd49b6ad1b89917c7b8441097acb53 receipts=29+4');
    passed = result.passed;
    binding = ' head=' + head + ' tree=' + tree + ' original=376';
  } else {
    const build = args => execFileSync('npm', args, { stdio: ['ignore', 2, 2] });
    if (!existsSync('node_modules/tsx')) build(['ci', '--offline', '--no-audit', '--no-fund']);
    build(['run', 'build']);
  }
  const failures = [];
  for (const file of groups) {
    let summary;
    for await (const { type, data } of run({ files: [file], concurrency: 1 })) {
      if (type === 'test:summary' && !data.file) summary = data;
      if (type !== 'test:fail') continue;
      const error = data.details?.error;
      if (error?.failureType === 'subtestsFailed') continue;
      failures.push({ name: data.name, code: error?.cause?.code, message: error?.message });
      console.error(data.name, error?.message?.slice(0, 500));
    }
    const c = summary.counts;
    ensure(c.tests > 0 && !c.skipped && !c.todo && !c.cancelled &&
      c.tests === c.passed + c.failed && summary.success === (c.failed === 0));
    passed += c.passed;
    failed += c.failed;
    skipped += c.skipped;
  }
  ensure(git('rev-parse', 'HEAD') === head);
  const red = mode === 'test' && failed > 0 && failures.length === failed &&
    failures.every(f => f.code === 'ERR_ASSERTION' && f.message?.split(/\s+/).includes(ward.failure));
  const detail = red ? ward.failure + ' ' + failures.map(f => f.name).join(', ').slice(0, 1500)
    : mode + ' ' + (passed + failed) + ' tests' + binding;
  emit({ passed, failed, skipped, detail });
  process.exitCode = failed ? 1 : 0;
} catch (error) {
  console.error(error.message.slice(0, 800));
  emit({ passed: 0, failed: 1, skipped: 0, detail: 'Check infrastructure or evidence invalid' });
  process.exitCode = 2;
}
