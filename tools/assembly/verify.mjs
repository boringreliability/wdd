// Local, read-only verification of the approved PR #3 composition.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';

const source = 'a4ee375c8dcd49b6ad1b89917c7b8441097acb53';
const tree = '168db59140d01b5ec4504fa6e72ddad2d2a51124';
const plan = 'dc015113dc6e2eb69e4a62367aa4e03e77ee6afc';
const mandate = 'c4ef205826a6edd232e46ac89ffe701e330537ac';
const delivery = 'fb450a4d47fa2c533179fd07bd987e3b81874250';
const correction = 'af8ae7347d0a80f8ddbd0900c8a76b7582da46ca';
const allowed = new Set([
  'tools/assembly/verify.mjs', 'tools/assembly/test.test.mjs',
  'tools/assembly/negative.test.mjs', 'tools/assembly/smoke.test.mjs',
  '.wdd/wards/assembly/ward-001.md', '.wdd/PROGRESS.md',
  '.wdd/memory/snapshots/ward-assembly-001-complete.md',
]);
const record = file => /^\.wdd\/reviews\/assembly\/(?:assembly-001(?:\.[1-9]\d*)?\.(?:red|gold)|assembly\.integration)\.json(?:\.(?:approval|rejection|rejected|invalidated|receipt)\.json)*$/.test(file);
function requireThat(ok, detail) {
  if (!ok) throw Error(detail);
}
const hash = (bytes, algorithm='sha256') => createHash(algorithm).update(bytes).digest('hex');
const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args],
  {encoding:'utf8',stdio:['ignore','pipe','pipe']}).trimEnd();
const list = (...args) => git(...args).split('\0').filter(Boolean);
const parents = id => git('show','-s','--format=%P',id);
const treeOf = id => git('rev-parse',id+'^{tree}');
const delta = (a,b) => list('diff-tree','-r','--no-commit-id','--no-renames','--name-status','-z',a,b);

function assemblyHistory(head) {
  requireThat(parents(source) === delivery+' '+correction, 'wrong PR parents');
  requireThat(treeOf(source) === tree && treeOf(correction) === tree, 'wrong PR tree');
  requireThat(parents(plan) === source && parents(mandate) === plan, 'wrong plan parent');
  // Walk every edge to the pinned mandate. A tip-only diff misses restored edits.
  const chain = git('rev-list','--parents',head,'^'+mandate).split('\n');
  let current = head;
  for (const row of chain) {
    const [id,parent,...extra] = row.split(' ');
    requireThat(id === current && parent && !extra.length, 'unexpected parent in assembly lineage');
    current = parent;
  }
  requireThat(current === mandate, 'wrong assembly ancestry');
  for (const row of chain) {
    const [id,parent] = row.split(' ');
    const changes = delta(parent,id);
    for (let i=0; i<changes.length; i+=2) {
      const file = changes[i+1];
      requireThat(allowed.has(file) || (record(file) && changes[i] === 'A'),
        'unauthorized historical change: '+file);
    }
  }
  requireThat(!git('log','--full-history','--diff-merges=separate','--no-renames',
    '--diff-filter=DMT','--format=%H','--name-only',source,'--',
    '.wdd/reviews/delivery','.wdd/reviews/reintegration'), 'modified historical review evidence');
}

const assembly = 'c01e0247f432e47ffd51d5001c34ef4641a3bd1c';
const main = 'f01412c6b5f78b1f471d3354ccf3a97e3911a3db';
const base = '9776daede52cd1c479491242fa176f70c31ce939';
const acceptedTree = '839913461091d2c0b510403a229e4174d9e8134f';
const lineagePlan = '9222acd4721da771fbce67a61401b7c02de71cad';
const lineage = 'f52f09eb0cdfc35cd8991a5af0647a174f3838ab';
const ward = '.wdd/wards/lineage/ward-001.md';
const report = '.wdd/reviews/lineage/lineage.integration.json';
const receipt = report+'.approval.json';
const runRecord = file => /^\.wdd\/reviews\/lineage\/lineage-001(?:\.[1-9]\d*)?\.(?:red|gold)\.json(?:\.approval\.json|\.rejected\.json(?:\.receipt\.json)?|\.rejection\.json|\.invalidated\.json(?:\.approval\.json)?)?$/.test(file);
const tests = new Set(['test','negative','smoke'].map(name=>'tools/lineage/'+name+'.test.mjs'));
const admin = new Set(['.wdd/PROGRESS.md','.wdd/memory/snapshots/ward-lineage-001-complete.md']);

function verifyAcceptance(files,tip) {
  const revision = parents(tip);
  requireThat(/^[a-f0-9]{40}$/.test(revision) &&
    JSON.stringify(delta(revision,tip)) === JSON.stringify(['A',report,'A',receipt]),
    'wrong lineage acceptance delta');
  // Delegate replay of the recorded approvals, retries and scope to the
  // read-only verifier. Never run review commands supplied by the checkout.
  const cli = fileURLToPath(new URL('../../dist/cli.js',import.meta.url));
  let output;
  try {
    output = execFileSync(process.execPath,[cli,'review','verify','lineage','--recorded'],
      {encoding:'utf8',stdio:'pipe',env:{...process.env,GIT_NO_REPLACE_OBJECTS:'1'}});
  } catch {
    throw Error('invalid lineage review');
  }
  const run = JSON.parse(files.get(report));
  requireThat(output.trim() === 'Checked recorded acceptance (identity unverified) at '+revision &&
    run.commit === revision,'invalid lineage review');
  const [check] = run.checks;
  const round = files.get(ward).toString().match(/^review_round: (\d+)$/m)?.[1];
  const gold = JSON.parse(files.get('.wdd/reviews/lineage/lineage-001'+(round ? '.'+round : '')+'.gold.json'));
  const red = JSON.parse(files.get('.wdd/reviews/lineage/lineage-001'+(round ? '.'+round : '')+'.red.json'));
  // An endpoint diff alone would conceal transient edits after a decision.
  for (const [from,to,paths] of [[red.commit,gold.commit,[...tests]],
      [gold.commit,revision,[...tests,'tools/assembly/verify.mjs']]]) {
    requireThat(!git('log','-1','--format=%H',from+'..'+to,'--',...paths),'invalid lineage review');
  }
  const counts = gold.checks.map(item=>JSON.parse(item.stdout).passed);
  const total = 376 + counts[0] + counts[1] + counts[2];
  const result = JSON.parse(check.stdout);
  requireThat(run.checks.length === 1 && check.name === 'integration' && check.exit === 0 &&
    JSON.stringify(check.argv) === JSON.stringify(['node','.wdd/lineage-check.mjs','integration']) &&
    Number.isSafeInteger(result.passed) && result.passed === total && counts[3] === total && result.failed === 0 &&
    result.skipped === 0 && result.detail === 'integration '+result.passed+' tests head='+revision+
      ' tree='+treeOf(revision)+' original=376','wrong lineage integration binding');
}

function checkEdges(tip) {
  requireThat(parents(lineagePlan) === main && parents(lineage) === lineagePlan,'wrong lineage plan');
  const spec = id=>execFileSync('git',['--no-replace-objects','show',id+':'+ward],{encoding:'utf8'});
  const fixed = text=>text.replace(/^review_round: [1-9]\d*\n/m,'').replace(/^status: .*$/m,'').replace(/^completed: .*$/m,'');
  const original = fixed(spec(lineage));
  let current = lineage;
  let round = 0;
  let phase = 'planned';
  for (const row of git('rev-list','--reverse','--parents',tip,'^'+lineage).split('\n').filter(Boolean)) {
    const [id,parent,...extra] = row.split(' ');
    requireThat(parent === current && !extra.length,'unexpected parent in correction lineage');
    const text = spec(id);
    const status = text.match(/^status: "(\w+)"$/m)?.[1];
    const nextRound = Number(text.match(/^review_round: (\d+)$/m)?.[1] ?? 0);
    // A mixed rejection freezes the rejected implementation through
    // fresh Red. WDD requires a new Red for every Gold retry.
    const retry = nextRound === round+1 && status === 'red';
    requireThat(retry || (nextRound === round && !(status === 'red' &&
      ['gold','approved'].includes(phase))),'invalid lineage round');
    round = nextRound;
    const transitions = {planned:['red'],red:['red','approved','gold'],approved:['gold','red'],
      gold:['gold','red','complete'],complete:['complete']};
    requireThat(fixed(text) === original && transitions[phase]?.includes(status) &&
      (status === 'complete' ? /^completed: "\d{4}-\d\d-\d\d"$/m : /^completed: null$/m).test(text),
      'invalid lineage ward');
    const changes = delta(parent,id);
    for (let i=0; i<changes.length; i+=2) {
      const type = changes[i], file = changes[i+1];
      const added = type === 'A';
      const valid = file === ward && type === 'M' && (status !== phase || retry) ||
        tests.has(file) && status === 'red' && (added || type === 'M') ||
        file === 'tools/assembly/verify.mjs' && status === 'gold' && type === 'M' ||
        runRecord(file) && added && phase !== 'complete' &&
          (file.includes('.red.json') ? phase !== 'planned' : phase === 'gold') ||
        admin.has(file) && status === 'complete' && (added || type === 'M') ||
        (file === report || file === receipt) && added && id === tip && phase === 'complete';
      requireThat(valid,'unauthorized historical change: '+file);
      requireThat(git('ls-tree',id,'--',file).startsWith('100644 blob '),'wrong file mode: '+file);
    }
    phase = status;
    current = id;
  }
  requireThat(current === tip,'wrong correction ancestry');
}

function history(head,files,ancestors) {
  if (!ancestors.has(main) && head !== assembly) {
    requireThat(!ancestors.has(assembly) && parents(head) !== base && !parents(head).includes(' '),'unrecognized assembly merge');
    assemblyHistory(head);
    requireThat(git('rev-list',assembly).split('\n').includes(head),'unrecognized assembly merge');
    return;
  }
  verifyEpic(files,'assembly',assembly,'daa87dcb81302526f3e86d6ae31ff738f2fd0027',6,main);
  assemblyHistory(assembly);
  if (head === assembly) return;
  requireThat(parents(main) === base+' '+assembly && treeOf(main) === acceptedTree &&
    treeOf(assembly) === acceptedTree,'unrecognized assembly merge');
  if (head === main) return;

  // Only the final delivery may introduce a second parent. Check the
  // correction side separately, including every intermediate commit.
  const [destination,second,...others] = parents(head).split(' ');
  if (second) {
    requireThat(destination === main && !others.length,'wrong lineage destination');
    requireThat(treeOf(head) === treeOf(second),'wrong lineage merge tree');
    requireThat(/^[a-f0-9]{40}$/.test(parents(second)),'wrong lineage tip');
    requireThat(files.has(report) && files.has(receipt),
      'missing lineage acceptance');
  }
  const tip = second || head;
  // No changes are permitted after the acceptance pair, even if reverted.
  if (!second && files.has(report) && !delta(destination,head).includes(report)) {
    const changed = git('log','-1','--format=%H','--',report);
    const paths = list('log','--format=','--no-renames','--name-only','-z',changed+'..'+head);
    requireThat(!paths.length,'unauthorized historical change: '+paths[0]);
    throw Error('wrong lineage acceptance delta');
  }
  requireThat(ancestors.has(lineage),'wrong correction ancestry');
  if (files.has(report) || files.has(receipt)) verifyAcceptance(files,tip);
  checkEdges(tip);
}

function checkout(head,merged) {
  const staged = list('diff','--cached','--no-renames','--name-only','-z',head);
  requireThat(!staged.length,'staged input: '+staged[0]);
  const extra = list('ls-files','--others','--exclude-standard','-z').find(f=>merged ? !(runRecord(f) || f === report || f === receipt) : !record(f));
  requireThat(!extra,'untracked input: '+extra);
  const files = new Map();
  // Compare raw bytes, including files Git may consider unchanged in its index.
  for (const entry of list('ls-tree','-rz',head)) {
    const [meta,file] = entry.split('\t');
    const stat = lstatSync(file);
    requireThat(stat.isFile() && !(stat.mode & 0o111),'wrong file mode: '+file);
    const bytes = readFileSync(file);
    const oid = hash(Buffer.concat([Buffer.from('blob '+bytes.length+'\0'),bytes]),'sha1');
    requireThat(meta === '100644 blob '+oid,'dirty input: '+file);
    files.set(file,bytes);
  }
  return files;
}

function verifyEpic(files,slug,accepted,revision,count,anchor=source) {
  const dir = '.wdd/reviews/'+slug+'/';
  const report = dir+slug+'.integration.json';
  requireThat(parents(accepted) === revision,'wrong acceptance parent for '+slug);
  requireThat(JSON.stringify(delta(revision,accepted)) ===
    JSON.stringify(['A',report,'A',report+'.approval.json']),'wrong acceptance delta for '+slug);
  requireThat(!git('diff','--name-only',accepted,anchor,'--',dir),'changed review tree: '+slug);
  const ancestors = new Set(git('rev-list',accepted).split('\n'));
  const mandateDigest = hash(files.get(dir+'mandate.json'));
  const pinned = new Map(list('ls-tree','-rz',accepted,'--',dir).map(entry=>{
    const [meta,file] = entry.split('\t');
    return [file,meta];
  }));
  let seen = 0;
  for (const [file,bytes] of files) {
    if (!file.startsWith(dir) || !/\.(approval|receipt)\.json$/.test(file)) continue;
    const name = file.slice(dir.length).replace(/\.(approval|receipt)\.json$/,'');
    const receipt = JSON.parse(bytes);
    const evidence = files.get(dir+name);
    const data = JSON.parse(evidence);
    const actor = name === 'mandate.json' || dir+name === report ? 'dennis'
      : name.endsWith('.invalidated.json') ? 'codex'
      : name.includes('.red.json') ? 'opus' : name.includes('.gold.json') ? 'carbon' : undefined;
    requireThat(actor && receipt.mode === 'recorded' && receipt.actor === actor &&
      receipt.subject === name && receipt.evidence === hash(evidence) &&
      receipt.commit === (name === 'mandate.json' ? data.base : data.commit) &&
      ancestors.has(receipt.commit),'invalid receipt: '+file);
    if (dir+name === report) requireThat(data.commit === revision,'wrong integration revision: '+file);
    if (name === 'mandate.json') {
      requireThat(data.epic === slug,'wrong mandate: '+file);
    } else {
      const runName = name.replace(/\.(rejected|invalidated)\.json$/,'');
      const original = files.get(dir+runName);
      const run = JSON.parse(original);
      requireThat(run.mandate === mandateDigest && run.commit === receipt.commit,'wrong run: '+file);
      if (name.endsWith('.rejected.json'))
        requireThat(data.reviewer === actor && data.evidence === hash(original),'wrong rejection: '+file);
      if (name.endsWith('.invalidated.json'))
        requireThat(data.author === actor && data.red === hash(original),'wrong invalidation: '+file);
    }
    const oid = hash(Buffer.concat([Buffer.from('blob '+bytes.length+'\0'),bytes]),'sha1');
    requireThat(pinned.get(file) === '100644 blob '+oid,
      'invalid receipt: '+file);
    seen++;
  }
  requireThat(seen === count,'wrong receipt count for '+slug);
  return seen;
}

try {
  requireThat(!git('rev-parse','--show-prefix') && git('rev-parse','--is-shallow-repository') === 'false',
    'complete repository root required');
  const head = git('rev-parse','HEAD');
  // Check current evidence first so a generic history error cannot mask a broken receipt.
  const ancestors = new Set(git('rev-list',head).split('\n'));
  const files = checkout(head,ancestors.has(main));
  const result = {head,tree:treeOf(head),source,
    delivery:verifyEpic(files,'delivery',delivery,'ed89eee426f7adea95f53737431c283d949e6912',29),
    reintegration:verifyEpic(files,'reintegration',correction,'53a163a1f7fdbaa2ed0995c6a641c5506cd1e13d',4)};
  // Even valid current receipts cannot excuse edits or a substituted lineage.
  history(head,files,ancestors);
  requireThat(git('rev-parse','HEAD') === head,'checkout moved during verification');
  console.log(JSON.stringify(result));
} catch (error) {
  console.error('Assembly verification failed: '+error.message);
  process.exitCode = 1;
}
