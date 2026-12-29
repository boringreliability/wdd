import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

export const source = 'a4ee375c8dcd49b6ad1b89917c7b8441097acb53';
export const delivery = 'fb450a4d47fa2c533179fd07bd987e3b81874250';
export const correction = 'af8ae7347d0a80f8ddbd0900c8a76b7582da46ca';
const verifier = fileURLToPath(new URL('./verify.mjs', import.meta.url));

export function verify(cwd) {
  const r = spawnSync(process.execPath, [verifier], { cwd, encoding:'utf8', timeout:30000 });
  if (r.error) throw r.error;
  assert.equal(r.signal, null);
  return r;
}

export function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'assembly-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  const git = (...args) => execFileSync('git', args, {cwd:root, encoding:'utf8'}).trim();
  const head = execFileSync('git', ['rev-parse','HEAD'], {encoding:'utf8'}).trim();
  git('clone','-q','--shared','--no-checkout', process.cwd(), '.');
  git('config','user.name','Test');
  git('config','user.email','test@example.org');
  git('checkout','-q','--detach',head);
  const commit = () => { git('add','-A'); git('commit','-qm','mutation'); };
  const path = name => join(root,name);
  const reject = pattern => {
    const r = verify(root);
    assert.equal(r.status,1,r.stdout + r.stderr);
    assert.equal(r.stderr.trim(),'Assembly verification failed: '+pattern);
    assert.equal(r.stdout,'');
  };
  return {root,head,git,commit,path,reject};
}

// Before implementation the agreed baseline compares only the two review
// directories. Git errors throw and cannot produce the Red marker.
function check(f) {
  f.git('diff','--exit-code',delivery,'HEAD','--','.wdd/reviews/delivery');
  f.git('diff','--exit-code',correction,'HEAD','--','.wdd/reviews/reintegration');
  if (!existsSync(verifier)) {
    assert.equal(f.git('ls-files','tools/assembly/verify.mjs'),'');
    return 0;
  }
  const r = verify(f.root);
  if (r.status !== 0) {
    assert.equal(r.status,1,r.stderr);
    assert.equal(r.stderr.trim(),'Assembly verification failed: unauthorized historical change: src/cli.ts');
  }
  return r.status;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  test('unchanged composition passes both directory comparisons and the active check', t => {
    assert.equal(check(fixture(t)),0);
  });
  test('reject committed src/cli.ts drift even when both accepted review directories still match', t => {
    const f = fixture(t);
    assert.equal(check(f),0);
    appendFileSync(f.path('src/cli.ts'),'\nprocess.exitCode = 17;\n');
    f.commit();
    assert.equal(f.git('diff','--name-status',f.head,'HEAD'),'M\tsrc/cli.ts');
    assert.equal(f.git('status','--porcelain'),'');
    assert.equal(check(f),1,'RED_ASSEMBLY unauthorized committed product edit accepted');
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  test('diagnose a forged owner before the generic history gate',t => {
    const f = fixture(t);
    const good = verify(f.root);
    assert.equal(good.status,0,good.stderr);
    assert.equal(JSON.parse(good.stdout).reintegration,4);
    const file = '.wdd/reviews/reintegration/reintegration.integration.json.approval.json';
    const receipt = JSON.parse(readFileSync(f.path(file)));
    assert.equal(receipt.actor,'dennis');
    writeFileSync(f.path(file),JSON.stringify({...receipt,actor:'codex'},null,2)+'\n');
    f.commit();
    assert.equal(f.git('diff','--name-status',f.head,'HEAD'),'M\t'+file);
    const bad = verify(f.root);
    assert.equal(bad.status,1);
    assert.equal(bad.stdout,'');
    const prefix = 'Assembly verification failed: ';
    if (bad.stderr.trim() === prefix+'unauthorized historical change: '+file)
      assert.fail('RED_ASSEMBLY forged actor rejected only by generic history gate');
    assert.equal(bad.stderr.trim(),prefix+'invalid receipt: '+file);
  });
}
