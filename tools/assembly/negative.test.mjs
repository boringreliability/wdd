import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, chmodSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { fixture, source, delivery, correction } from './test.test.mjs';

const review = '.wdd/reviews/delivery/';
const receipt = review + 'delivery-002.1.gold.json.rejected.json.receipt.json';
const invalidation = review + 'delivery-002.2.red.json.invalidated.json';
const acceptance = '.wdd/reviews/reintegration/reintegration.integration.json.approval.json';
const product = 'src/commands/review.ts';

for (const [label,name,change] of [
  ['missing rejection receipt', receipt, unlinkSync],
  ['forged actor', acceptance, file => {
    const r = JSON.parse(readFileSync(file));
    writeFileSync(file,JSON.stringify({...r,actor:'codex'},null,2)+'\n');
  }],
  ['changed digest',receipt,file => {
    const r = JSON.parse(readFileSync(file));
    writeFileSync(file,JSON.stringify({...r,evidence:'0'.repeat(64)},null,2)+'\n');
  }],
  ['invalidation mode',invalidation,file => chmodSync(file,0o755)],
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
  f.reject(new RegExp(name.replaceAll('.','\\.')));
});

for (const name of [invalidation,product]) test('detect edit and restoration of '+name,t => {
  const f = fixture(t);
  appendFileSync(f.path(name),' ');
  f.commit();
  f.git('restore','--source',f.head,'--',name);
  f.commit();
  assert.equal(f.git('rev-parse','HEAD^{tree}'),f.git('rev-parse',f.head+'^{tree}'));
  f.reject(new RegExp(name.replaceAll('.','\\.')));
});
for (const staged of [false,true]) test('reject protected dirty input, staged='+staged,t => {
  const f = fixture(t);
  appendFileSync(f.path(product),' ');
  if (staged) {
    f.git('add',product);
    f.git('restore','--source','HEAD','--worktree',product);
    assert.equal(f.git('diff','--cached','--name-only'),product);
  }
  f.reject(/src\/commands\/review\.ts/);
});
for (const parents of [[correction,delivery],[delivery]]) test('reject substituted source ancestry '+parents[0],t => {
  const f = fixture(t);
  const other = f.git('commit-tree',source+'^{tree}',...parents.flatMap(p=>['-p',p]),'-m','wrong source');
  const tip = f.git('commit-tree',f.head+'^{tree}','-p',other,'-m','same content');
  f.git('checkout','-q','--detach',tip);
  assert.equal(f.git('diff',f.head,tip),'');
  f.reject(/ancestry|lineage|parent/);
});
test('ignore misleading success and revision environment variables',t => {
  const f = fixture(t);
  appendFileSync(f.path(product),' ');
  f.commit();
  const saved = {...process.env};
  try {
    Object.assign(process.env,{HEAD:f.head,ASSEMBLY_OK:'1',SOURCE:source});
    f.reject(/src\/commands\/review\.ts/);
  } finally {
    for (const k of ['HEAD','ASSEMBLY_OK','SOURCE']) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  }
});
