import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, chmodSync } from 'node:fs';
import { fixture, source } from '../assembly/test.test.mjs';
import { main, base, accepted, tree, at, merge, positive } from './test.test.mjs';

for (const [label,parents,content] of [
  ['reversed',[accepted,base],tree],
  ['missing main',[accepted],tree],
  ['missing approval',[base],tree],
  ['third parent',[base,accepted,source],tree],
  ['substituted destination',[source,accepted],tree],
  ['same parents and tree, different commit',[base,accepted],tree],
  ['changed resolution',[base,accepted],source+'^{tree}'],
]) test('reject substituted PR #3: '+label,t=>{
  const f=fixture(t);
  const id=merge(f,parents,content);
  assert.notEqual(id,main);
  assert.equal(f.git('show','-s','--format=%P',id),parents.join(' '));
  at(f,id);
  f.reject('unrecognized assembly merge');
});

const receipt='.wdd/reviews/assembly/assembly.integration.json.approval.json';
for(const [label,file,change,cause] of [
  ['receipt',receipt,'edit','invalid receipt: '],
  ['mode',receipt,'mode','wrong file mode: '],
  ['restored receipt',receipt,'restore','unauthorized historical change: '],
  ['runner','.wdd/lineage-check.mjs','edit','unauthorized historical change: '],
  ['restored plan','.wdd/epics/lineage.md','restore','unauthorized historical change: '],
  ['extra test','tools/lineage/extra.mjs','edit','unauthorized historical change: '],
  ['staged verifier','tools/assembly/verify.mjs','stage','staged input: '],
  ['dirty verifier','tools/assembly/verify.mjs','dirty','dirty input: '],
]) test('reject '+label,t=>{
  const f=fixture(t);
  f.git('config','core.filemode','true');
  if(change==='mode') chmodSync(f.path(file),0o755);
  else appendFileSync(f.path(file),' ');
  if(change==='stage') {
    f.git('add',file);
    f.git('restore','--source','HEAD','--worktree',file);
  } else if(change!=='dirty') f.commit();
  if(change==='restore') {
    f.git('restore','--source',f.head,'--',file);
    f.commit();
    assert.equal(f.git('diff',f.head,'HEAD'),'');
  }
  f.reject(cause+file);
});

test('reject an unaccepted correction even with exact content',t=>{
  const f=fixture(t);
  positive(f,f.head);
  at(f,merge(f,[main,f.head],f.head+'^{tree}'));
  f.reject('missing lineage acceptance');
});
