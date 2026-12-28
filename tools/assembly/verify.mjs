// Local, read-only verification of the approved PR #3 composition.
import { execFileSync } from 'node:child_process';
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

function history(head) {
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

function checkout(head) {
  const staged = list('diff','--cached','--no-renames','--name-only','-z',head);
  requireThat(!staged.length,'staged input: '+staged[0]);
  const extra = list('ls-files','--others','--exclude-standard','-z').find(f=>!record(f));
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

function verifyEpic(files,slug,accepted,revision,count) {
  const dir = '.wdd/reviews/'+slug+'/';
  const report = dir+slug+'.integration.json';
  requireThat(parents(accepted) === revision,'wrong acceptance parent for '+slug);
  requireThat(JSON.stringify(delta(revision,accepted)) ===
    JSON.stringify(['A',report,'A',report+'.approval.json']),'wrong acceptance delta for '+slug);
  requireThat(!git('diff','--name-only',accepted,source,'--',dir),'changed review tree: '+slug);
  const ancestors = new Set(git('rev-list',accepted).split('\n'));
  const mandateDigest = hash(files.get(dir+'mandate.json'));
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
  const files = checkout(head);
  const result = {head,tree:treeOf(head),source,
    delivery:verifyEpic(files,'delivery',delivery,'ed89eee426f7adea95f53737431c283d949e6912',29),
    reintegration:verifyEpic(files,'reintegration',correction,'53a163a1f7fdbaa2ed0995c6a641c5506cd1e13d',4)};
  // Even valid current receipts cannot excuse edits or a substituted lineage.
  history(head);
  requireThat(git('rev-parse','HEAD') === head,'checkout moved during verification');
  console.log(JSON.stringify(result));
} catch (error) {
  console.error('Assembly verification failed: '+error.message);
  process.exitCode = 1;
}
