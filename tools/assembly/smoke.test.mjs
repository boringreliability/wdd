import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { verify, source, delivery, correction } from './test.test.mjs';

test('real command binds the checkout and both accepted histories without writing',() => {
  const git = (...args) => execFileSync('git',args,{encoding:'utf8'}).trim();
  const before = git('status','--porcelain');
  const head = git('rev-parse','HEAD');
  const tree = git('rev-parse','HEAD^{tree}');
  assert.equal(git('show','-s','--format=%P',source),delivery+' '+correction);
  git('merge-base','--is-ancestor',source,head);
  const r = verify(process.cwd());
  assert.equal(r.status,0,r.stderr);
  assert.deepEqual(JSON.parse(r.stdout),{head,tree,source,delivery:29,reintegration:4});
  assert.equal(git('rev-parse','HEAD'),head);
  assert.equal(git('status','--porcelain'),before);
});
