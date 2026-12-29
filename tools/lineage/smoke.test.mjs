import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fixture } from '../assembly/test.test.mjs';
import { main, base, accepted, mandate, at, merge, positive } from './test.test.mjs';

// Model future recorded decisions only in a detached disposable clone.
// No CLI approval calls, remote writes or changes to the real review store.
function future(t,fault='') {
  const f=fixture(t);
  const read=file=>readFileSync(f.path(file),'utf8');
  const put=(file,data)=>writeFileSync(f.path(file),data);
  const hash=file=>createHash('sha256').update(read(file)).digest('hex');
  const dir='.wdd/reviews/lineage/';
  const ward='.wdd/wards/lineage/ward-001.md';
  const policy=JSON.parse(read('.wdd/epics/lineage.review.json'));
  const spec=policy.wards['lineage-001'];
  const head=()=>f.git('rev-parse','HEAD');
  const retry=fault.startsWith('retry');
  let history;
  at(f,retry?'a66b9d061201b39e07859f9a58ecb94d5a14e3e1':mandate);
  if(retry){
    const gold=dir+'lineage-001.gold.json', rejected=gold+'.rejected.json';
    f.git('restore','--source',f.head,'--staged','--worktree','--',gold,rejected,
      rejected+'.receipt.json',dir+'lineage-001.red.json.rejection.json');
    const {commit,reviewer,reason,categories}=JSON.parse(read(rejected));
    assert.equal(head(),commit);
    history=[{round:0,phase:'gold',commit,reviewer,reason,categories,digest:hash(rejected)}];
    put(ward,read(ward).replace('completed: null','completed: null\nreview_round: 1'));
  }
  const status=value=>put(ward,read(ward).replace(/^status: .*$/m,'status: "'+value+'"'));
  const record=(phase,actor,commit)=>{
    const integration=phase==='integration';
    const id=integration?'lineage':'lineage-001';
    const round=retry&&!integration?1:0;
    const file=dir+id+(round?'.1':'')+'.'+phase+'.json';
    const commands=integration?{integration:policy.integration}:
      phase==='red'?{test:spec.checks.test}:spec.checks;
    const checks=Object.entries(commands).map(([name,argv])=>{
      const red=phase==='red', full=['integration','regression'].includes(name);
      const n=full?376+3+16+16:name==='negative'?16:name==='smoke'?16:3;
      const tree=f.git('rev-parse',commit+'^{tree}');
      const detail=red?'RED_LINEAGE simulated':name+' '+n+' tests'+(full?
        ' head='+(integration&&fault==='revision'?main:commit)+' tree='+(integration&&fault==='tree'?main:tree)+' original=376':'');
      return {name,argv,exit:+red,stdout:JSON.stringify({passed:n-(+red),failed:+red,skipped:0,detail}),stderr:''};
    });
    const time=new Date().toISOString();
    put(file,JSON.stringify({id,phase,round,commit,...(round?{retry:{history}}:{}),time,node:process.version,platform:'fixture',
      mandate:integration&&fault==='mandate'?main:hash(dir+'mandate.json'),checks,
      ...(phase==='gold'?{red:hash(dir+(round?'lineage-001.1.red.json':'lineage-001.red.json'))}:{})}));
    put(file+'.approval.json',JSON.stringify({mode:'recorded',actor,commit,
      subject:file.slice(dir.length),evidence:hash(file),time,note:'Synthetic fixture only'}));
  };
  f.git('restore','--source',f.head,'--staged','--worktree','--',...spec.tests);
  status('red');f.commit();
  record('red','opus',head());
  f.git('restore','--source',f.head,'--staged','--worktree','--',...spec.files);
  status('gold');f.commit();
  record('gold',fault==='reviewer'?'codex':'carbon',head());
  if(fault==='evidence'){
    const file=dir+'lineage-001.gold.json';
    put(file,read(file)+' ');
  }
  if(fault==='retry-history'){
    const file=dir+'lineage-001.gold.json.rejected.json';
    put(file,read(file)+' ');
  }
  status('complete');
  put(ward,read(ward).replace('completed: null','completed: "2026-12-29"'));
  f.commit();
  const revision=head();
  record('integration',fault==='owner'?'codex':'dennis',revision);
  if(fault==='delta') put('.wdd/PROGRESS.md','unexpected change');
  f.commit();
  const tip=head();
  const result=merge(f,[fault==='destination'?base:main,tip],(fault==='resolution'?accepted:tip)+'^{tree}');
  assert.equal(f.git('show','-s','--format=%P',result),(fault==='destination'?base:main)+' '+tip);
  return {f,result,tip};
}

test('accepted correction and its exact two-parent delivery both verify',t=>{
  const {f,result,tip}=future(t);
  positive(f,tip);
  positive(f,result);
});
for (const [fault,reason] of [
  ['destination','wrong lineage destination'],['resolution','wrong lineage merge tree'],
  ['delta','wrong lineage acceptance delta'],['tree','wrong lineage integration binding'],
  ['mandate','invalid lineage review'],['owner','invalid lineage review'],
  ['reviewer','invalid lineage review'],['evidence','invalid lineage review'],
  ['revision','wrong lineage integration binding'],['retry-history','invalid lineage review'],
]) test('future merge rejects '+fault,t=>{
  const {f,result}=future(t,fault);
  at(f,result);
  f.reject(reason);
});

test('fresh Red and Gold after real mixed rejection preserve historical decisions',t=>{
  const {f,tip,result}=future(t,'retry');
  positive(f,tip);
  positive(f,result);
});
for(const [kind,reason] of [['reversed','wrong lineage destination'],
  ['third','wrong lineage destination'],['substituted','missing lineage acceptance'],
  ['nested','wrong lineage tip']]) test('future delivery rejects '+kind,t=>{
  const {f,tip,result}=future(t);
  positive(f,result);
  const parents={reversed:[tip,main],third:[main,tip,base],
    substituted:[main,accepted],nested:[main,result]}[kind];
  const id=merge(f,parents,parents[1]+'^{tree}');
  at(f,id);
  assert.equal(f.git('show','-s','--format=%P',id),parents.join(' '));
  f.reject(reason);
});
