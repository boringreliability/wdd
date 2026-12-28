import { createHash } from 'node:crypto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, chmodSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { fixture, source, delivery, correction } from './test.test.mjs';

const review = '.wdd/reviews/delivery/';
const receipt = review + 'delivery-002.1.gold.json.rejected.json.receipt.json';
const invalidation = review + 'delivery-002.2.red.json.invalidated.json';
const acceptance = '.wdd/reviews/reintegration/reintegration.integration.json.approval.json';
const product = 'src/commands/review.ts';

function patch(fields) {
  return file => writeFileSync(file,JSON.stringify({...JSON.parse(readFileSync(file)),...fields},null,2)+'\n');
}
const rejection = receipt.slice(0,-'.receipt.json'.length);
const history = 'unauthorized historical change: ';
for (const [label,name,change,cause] of [
  ['missing rejection receipt', receipt, unlinkSync,'wrong receipt count for delivery'],
  ['forged actor', acceptance, patch({actor:'codex'}),'invalid receipt: '+acceptance],
  ['wrong revision',receipt,patch({commit:delivery}),'invalid receipt: '+receipt],
  ['wrong subject',receipt,patch({subject:'mandate.json'}),'invalid receipt: '+receipt],
  ['changed digest',receipt,patch({evidence:'0'.repeat(64)}),'invalid receipt: '+receipt],
  ['changed evidence alone',rejection,file=>appendFileSync(file,' '),'invalid receipt: '+receipt],
  ['invalidation mode',invalidation,file => chmodSync(file,0o755),'wrong file mode: '+invalidation],
  ['added product file','src/unapproved.ts',file => writeFileSync(file,'export {};')],
  ['changed configuration','.wdd/config.json',file => appendFileSync(file,' ')],
  ['changed original plan','.wdd/epics/delivery.md',file => appendFileSync(file,' ')],
  ['changed integration runner','.wdd/assembly-check.mjs',file => appendFileSync(file,' ')],
  ['extra tool','tools/assembly/extra.mjs',file => writeFileSync(file,'export {};')],
]) test('reject '+label,t => {
  const f = fixture(t);
  f.git('config','core.filemode','true');
  change(f.path(name));
  f.commit();
  assert.equal(f.git('diff','--name-only',f.head,'HEAD'),name);
  f.reject(cause ?? history+name);
});

for (const name of [invalidation,product]) test('detect edit and restoration of '+name,t => {
  const f = fixture(t);
  appendFileSync(f.path(name),' ');
  f.commit();
  f.git('restore','--source',f.head,'--',name);
  f.commit();
  assert.equal(f.git('rev-parse','HEAD^{tree}'),f.git('rev-parse',f.head+'^{tree}'));
  f.reject(history+name);
});
for (const staged of [false,true]) test('reject protected dirty input, staged='+staged,t => {
  const f = fixture(t);
  appendFileSync(f.path(product),' ');
  if (staged) {
    f.git('add',product);
    f.git('restore','--source','HEAD','--worktree',product);
    assert.equal(f.git('diff','--cached','--name-only'),product);
  }
  f.reject((staged ? 'staged input: ' : 'dirty input: ')+product);
});
for (const parents of [[correction,delivery],[delivery]]) test('reject substituted source ancestry '+parents[0],t => {
  const f = fixture(t);
  const other = f.git('commit-tree',source+'^{tree}',...parents.flatMap(p=>['-p',p]),'-m','wrong source');
  const tip = f.git('commit-tree',f.head+'^{tree}','-p',other,'-m','same content');
  f.git('checkout','-q','--detach',tip);
  assert.equal(f.git('diff',f.head,tip),'');
  f.reject(parents.length === 2 ? 'unexpected parent in assembly lineage' : 'wrong assembly ancestry');
});
test('ignore misleading success and revision environment variables',t => {
  const f = fixture(t);
  appendFileSync(f.path(product),' ');
  f.commit();
  const saved = {...process.env};
  try {
    Object.assign(process.env,{HEAD:f.head,ASSEMBLY_OK:'1',SOURCE:source});
    f.reject(history+product);
  } finally {
    for (const k of ['HEAD','ASSEMBLY_OK','SOURCE']) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  }
});

test('untracked input is distinct from changed tracked bytes',t => {
  const f = fixture(t);
  writeFileSync(f.path('src/extra.ts'),'export {};');
  f.reject('untracked input: src/extra.ts');
});

for (const [name,field,suffix,message] of [
  [rejection,'evidence','.receipt.json','wrong rejection: '],
  [invalidation,'red','.approval.json','wrong invalidation: '],
]) test('reject a broken inner binding despite updated receipt '+name,t => {
  const f = fixture(t);
  patch({[field]:'0'.repeat(64)})(f.path(name));
  const evidence = createHash('sha256').update(readFileSync(f.path(name))).digest('hex');
  patch({evidence})(f.path(name+suffix));
  f.commit();
  f.reject(message+name+suffix);
});
