import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { fixture, verify, source } from '../assembly/test.test.mjs';

export const main = 'f01412c6b5f78b1f471d3354ccf3a97e3911a3db';
export const base = '9776daede52cd1c479491242fa176f70c31ce939';
export const accepted = 'c01e0247f432e47ffd51d5001c34ef4641a3bd1c';
export const tree = '839913461091d2c0b510403a229e4174d9e8134f';
export const mandate = 'f52f09eb0cdfc35cd8991a5af0647a174f3838ab';
export const at = (f,id) => f.git('checkout','-q','--detach',id);
export const merge = (f,parents,content) => f.git('commit-tree',content,
  ...parents.flatMap(id=>['-p',id]),'-m','disposable lineage fixture');
export function positive(f,id,red=false) {
  at(f,id);
  const snapshot = () => [f.git('rev-parse','HEAD'),f.git('status','--porcelain')];
  assert.deepEqual(snapshot(),[id,'']);
  const r = verify(f.root);
  assert.deepEqual(snapshot(),[id,'']);
  if (red && id === main && r.status === 1 && !r.stdout &&
      r.stderr.trim() === 'Assembly verification failed: unexpected parent in assembly lineage')
    assert.fail('RED_LINEAGE genuine PR #3 merge refused despite exact parents and accepted tree');
  assert.equal(r.status,0,r.stderr);
  assert.deepEqual(JSON.parse(r.stdout),{head:id,tree:f.git('rev-parse',id+'^{tree}'),
    source,delivery:29,reintegration:4});
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  test('accepted assembly tip remains valid',t=>positive(fixture(t),accepted));
  test('same accepted tree at the exact PR #3 merge with both ordered parents',t=>{
    const f=fixture(t);
    assert.equal(f.git('show','-s','--format=%P',main),base+' '+accepted);
    for(const id of [accepted,main]) assert.equal(f.git('rev-parse',id+'^{tree}'),tree);
    positive(f,accepted);
    positive(f,main,true);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  test('diagnose PR #3 with the unaccepted integration as second parent',t=>{
    const f=fixture(t);
    positive(f,main);
    const revision='daa87dcb81302526f3e86d6ae31ff738f2fd0027';
    assert.equal(f.git('rev-parse',accepted+'^'),revision);
    const id=merge(f,[base,revision],tree);
    at(f,id);
    assert.equal(f.git('show','-s','--format=%P %T',id),base+' '+revision+' '+tree);
    const r=verify(f.root);
    assert.equal(r.status,1);
    assert.equal(r.stdout,'');
    if(r.stderr.trim()==='Assembly verification failed: unexpected parent in assembly lineage')
      assert.fail('RED_LINEAGE substituted approval misdiagnosed as a linear ancestry failure');
    assert.equal(r.stderr.trim(),'Assembly verification failed: unrecognized assembly merge');
  });
}
