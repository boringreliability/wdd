import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {validateProject} from "./commands/validate.js";

for (const value of [null, true, false, 1, {}, [], "automatic", "after_acceptance ", "manual", "after_acceptance", undefined]) {
  test("validation is read-only for merge_policy=" + JSON.stringify(value), t => {
    const root = mkdtempSync(join(tmpdir(),"policy-"));
    t.after(()=>rmSync(root,{recursive:true,force:true}));
    for(const dir of ["wards","reviews","memory","templates","epics"])
      mkdirSync(join(root,".wdd",dir),{recursive:true});
    for(const name of ["PROJECT.md","CONTEXT.md","PROGRESS.md"])
      writeFileSync(join(root,".wdd",name),name==="CONTEXT.md"?"## Active Constraints\n":"");
    const path = join(root,".wdd","config.json");
    const before = JSON.stringify({project:"fixture", merge_policy:value});
    writeFileSync(path,before);
    const result = validateProject(root);
    assert.equal(readFileSync(path,"utf8"),before);
    const valid = value === undefined || value === "manual" || value === "after_acceptance";
    assert.equal(result.valid,valid,"RED_DELIVERY_POLICY invalid opt-in must fail validation");
    if (!valid) assert.ok(result.errors.some(e => e.includes("merge_policy")));
  });
}
