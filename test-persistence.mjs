import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
const cwd=dirname(fileURLToPath(import.meta.url)),dir=mkdtempSync(join(tmpdir(),'studio-persistence-')),base='http://127.0.0.1:4192',db=join(dir,'active.sqlite'),snap=join(dir,'backup.sqlite'),restored=join(dir,'restored.sqlite');
const pwd=randomBytes(16).toString('hex'),clientPwd=randomBytes(16).toString('hex');
let proc,checks=0;
const ok=(v,m)=>{assert.ok(v,m);console.log('PASS persistence',++checks,m)};
const env={...process.env,HOST:'127.0.0.1',PORT:'4192',APP_ORIGIN:base,NODE_ENV:'test',ADMIN_EMAIL:'admin@example.test',ADMIN_PASSWORD:pwd};
async function start(path){proc=spawn(process.execPath,['server.mjs'],{cwd,env:{...env,DB_PATH:path},stdio:'ignore'});for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok)return}catch{}if(proc.exitCode!==null)throw Error('server exited');await new Promise(r=>setTimeout(r,50))}throw Error('server did not start')}
async function stop(){if(proc&&proc.exitCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done}proc=undefined}
async function call(path,method='GET',data,cookie=''){const r=await fetch(base+'/api/'+path,{method,headers:{'Content-Type':'application/json',Origin:base,...(cookie?{Cookie:cookie}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});return{status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
const run=(...args)=>spawnSync(process.execPath,args,{cwd,encoding:'utf8',env});
function prodInvalid(config){return spawnSync(process.execPath,['server.mjs'],{cwd,encoding:'utf8',timeout:3000,env:{...env,DB_PATH:'',PERSISTENT_DATA_DIR:'',NODE_ENV:'production',APP_ORIGIN:'https://studio.example.test',...config}})}
try{
 const vol=join(dir,'volume');mkdirSync(vol);
 let x=prodInvalid({});ok(x.status===1&&x.stderr.includes('absolute DB_PATH'),'Production refuses default ephemeral storage');
 x=prodInvalid({DB_PATH:join(dir,'outside.sqlite'),PERSISTENT_DATA_DIR:vol});ok(x.status===1&&x.stderr.includes('inside PERSISTENT_DATA_DIR'),'Production rejects path outside volume');
 x=prodInvalid({APP_ORIGIN:'https://studio.example.test/path',DB_PATH:join(vol,'test.sqlite'),PERSISTENT_DATA_DIR:vol});ok(x.status===1&&x.stderr.includes('canonical HTTPS'),'Production rejects URL with path');
 await start(db);
 let a=await call('login','POST',{email:'admin@example.test',password:pwd});ok(a.status===200,'Admin login on fresh database');const ac=a.cookie;
 for(const id of ['a','b']){x=await call('clients','POST',{id,name:'Client '+id,email:id+'@example.test',active:true,quota:4},ac);assert.equal(x.status,200)}
 x=await call('contents','POST',{id:'content-a',clientId:'a',title:'First script',type:'노출형',stage:'고객 검수',shared:true,script:'saved script',note:'private note'},ac);assert.equal(x.status,200);
 const inv=await call('invite','POST',{clientId:'a'},ac),token=inv.body.url.split('=')[1];const bInv=await call('invite','POST',{clientId:'b'},ac),bToken=bInv.body.url.split('=')[1];
 const c=await call('accept','POST',{email:'a@example.test',password:clientPwd,token});assert.equal(c.status,200);
 x=await call('review','POST',{id:'content-a',clientId:'a',reviewVersion:(await call('state','GET',undefined,ac)).body.contents[0].reviewVersion,confirmed:true,via:'전화',decision:'changes',feedback:'Please revise'},ac);assert.equal(x.status,200);
 const recovery=(await call('issue-recovery','POST',{currentPassword:pwd},ac)).body.code;assert.ok(recovery);
 x=run('db-maintenance.mjs','backup',db,snap);ok(x.status===0,'Verified online backup while server is running');
 x=run('db-maintenance.mjs','backup',db,snap);ok(x.status===1,'Existing backup cannot be overwritten');
 await stop();await start(db);
 x=await call('state','GET',undefined,ac);ok(x.status===200&&x.body.clients.length===2&&x.body.contents[0].script==='saved script','Business records and administrator session survive restart');
 x=await call('state','GET',undefined,c.cookie);ok(x.status===200&&x.body.clients.length===1&&x.body.contents[0].stage==='수정 요청'&&!('feedback' in x.body.contents[0])&&!('note' in x.body.contents[0]),'Customer scope and read-only status preserved across restart');
 x=await call('access','POST',{clientId:'a',active:false},ac);assert.equal(x.status,200);
 await stop();
 x=run('db-maintenance.mjs','restore',snap,db);ok(x.status===1,'Restore refuses to overwrite live database');
 x=run('db-maintenance.mjs','restore',snap,restored);ok(x.status===0,'Restore into new database succeeds');
 await start(restored);
 x=await call('recover-admin','POST',{email:'admin@example.test',code:recovery,nextPassword:clientPwd});ok(x.status===403,'Restoring a snapshot cannot revive a recovery code');
 x=await call('state','GET',undefined,ac);ok(x.status===401,'Old administrator session is invalid after restore');
 x=await call('state','GET',undefined,c.cookie);ok(x.status===401,'Old customer session is invalid after restore');
 x=await call('login','POST',{email:'a@example.test',password:clientPwd});ok(x.status===401,'Older backup cannot resurrect revoked customer access');
 x=await call('accept','POST',{email:'b@example.test',password:clientPwd,token:bToken});ok(x.status===403,'Older backup cannot resurrect unused invite');
 a=await call('login','POST',{email:'admin@example.test',password:pwd});ok(a.status===200,'Administrator can sign in after recovery');
 x=await call('state','GET',undefined,a.cookie);ok(x.status===200&&x.body.clients.length===2&&x.body.contents[0].feedback==='Please revise'&&x.body.clients.find(v=>v.id==='a').access==='blocked','Restored records and review are intact, client access blocked');
 x=await call('access','POST',{clientId:'a',active:true},a.cookie);assert.equal(x.status,200);
 x=await call('login','POST',{email:'a@example.test',password:clientPwd});ok(x.status===200,'Deliberate reauthorization works after manual review');
 console.log(`\n${checks} persistence checks passed.`);
}finally{await stop();rmSync(dir,{recursive:true,force:true})}
