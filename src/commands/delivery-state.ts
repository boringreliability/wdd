import {createRequire} from "node:module";
import {closeSync,openSync,lstatSync,existsSync} from "node:fs";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import type {DatabaseSync} from "node:sqlite";
import {git,type Prepared} from "./delivery-integration.js";

export type Attempt=Omit<Prepared,"input"> & {
  phase:"intent"|"merged"|"verified"|"blocked"; repository:string; epic:string;
  authority?:string; suspended?:Attempt; recovered?:string;directive?:{actor?:string;signature?:string;subject:string};
  id:string;pr:number;actual?:string;post?:Prepared["check"];reason?:string;recovery?:string;
};
type State=Attempt|{phase:"idle"};
const ref="refs/wdd/delivery";
const location=(root:string)=>join(git(root,"rev-parse","--path-format=absolute","--git-common-dir"),"wdd-delivery.sqlite");
function valid(ok:unknown):asserts ok {if(!ok)throw Error("Unavailable or inconsistent delivery journal");}

// SQLite provides a crash-released OS lock on a single local filesystem.
// The independent append-only index also detects deletion/rewind of the Git log.
// Load lazily: legacy workflows do not require node:sqlite.
function open(root:string,readOnly:boolean){
  const file=location(root);
  valid(existsSync(file) && lstatSync(file).isFile());
  const {DatabaseSync}=createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
  return new DatabaseSync(file,{readOnly});
}

function load(root:string,db:DatabaseSync){
  const rows=db.prepare("SELECT seq,oid,entry FROM events ORDER BY seq").all();
  valid(rows.length);
  const history=git(root,"log","--no-show-signature","--reverse","--format=%H%x09%P%x09%B%x00",ref)
    .split("\0").filter(s=>s.trim());
  valid(history.length===rows.length);
  const verified:Attempt[]=[];
  let parent="",state:State={phase:"idle"};
  for(const [i,row] of rows.entries()){
    const [oid,prev,message]=history[i].trim().split("\t");
    valid(row.seq===i+1 && row.oid===oid && prev===parent && row.entry===message);
    state=JSON.parse(message);
    if(state.phase==="verified")verified.push(state);
    parent=oid;
  }
  if(state.phase==="verified" && state.suspended)state=state.suspended;
  return {state,parent,verified};
}

function append(root:string,db:DatabaseSync,parent:string,state:State){
  const entry=JSON.stringify(state);
  const tree=execFileSync("git",["mktree"],{cwd:root,input:"",encoding:"utf8",stdio:"pipe"}).trim();
  const oid=git(root,"commit-tree",tree,...(parent?["-p",parent]:[]),"-m",entry);
  // A torn dual write blocks all further attempts. Never auto-initialize or
  // silently repair either copy from the other after an interrupted write.
  db.prepare("INSERT INTO events(oid,entry) VALUES(?,?)").run(oid,entry);
  git(root,"-c","core.fsync=reference","update-ref",ref,oid,parent||"0".repeat(oid.length));
  return oid;
}

export function initialize(root:string){
  const file=location(root);
  valid(!git(root,"for-each-ref","--format=%(objectname)",ref) && !existsSync(file));
  valid(!git(root,"remote") && git(root,"config","--local","--get","wdd.repository"));
  closeSync(openSync(file,"wx",0o600));
  const db=open(root,false);
  try{
    db.exec("PRAGMA synchronous=FULL;CREATE TABLE events(seq INTEGER PRIMARY KEY,oid TEXT UNIQUE NOT NULL,entry TEXT NOT NULL)");
    append(root,db,"",{phase:"idle"});
  }finally{db.close();}
}

export function status(root:string):State{
  const db=open(root,true);
  try{return load(root,db).state;}
  catch{throw Error("Delivery journal unavailable, inconsistent or locked");}
  finally{db.close();}
}
export function serialized(root:string,work:(state:State,save:(next:Attempt)=>void,verified:Attempt[])=>Attempt){
  const db=open(root,false);
  try{
    // EXCLUSIVE locking mode retains the file lock across durable autocommits.
    try{db.exec("PRAGMA locking_mode=EXCLUSIVE;PRAGMA synchronous=FULL;BEGIN EXCLUSIVE;COMMIT");}
    catch{throw Error("Delivery journal locked or unavailable");}
    let snapshot;
    try{snapshot=load(root,db);}catch{throw Error("Delivery journal unavailable or inconsistent");}
    let parent=snapshot.parent;
    return work(snapshot.state,next=>{parent=append(root,db,parent,next);},snapshot.verified);
  }finally{db.close();}
}
