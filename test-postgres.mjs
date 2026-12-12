// Destructive fixture reset is restricted to a disposable local CI database.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
const adminUrl=process.env.STUDIO_TEST_DATABASE_ADMIN_URL;
const parsed=new URL(adminUrl||'');
if(process.env.CI!=='true'||parsed.hostname!=='127.0.0.1'||parsed.pathname!=='/studio_ci'||parsed.username!=='postgres')throw Error('Postgres integration test requires disposable localhost studio_ci in CI.');
const root=postgres(adminUrl,{ssl:false,max:1,onnotice:()=>{}});
const pw=randomBytes(24).toString('hex'), customerPassword=randomBytes(24).toString('hex'), appPassword=randomBytes(24).toString('hex');
let checks=0;const ok=(condition,description)=>{assert.ok(condition,description);console.log('PASS PostgreSQL',++checks,description)};
const userUrl=new URL(adminUrl);userUrl.username='studio_app';userUrl.password=appPassword;
const env={...process.env,STUDIO_DB_MODE:'postgres',STUDIO_TEST_USE_POSTGRES:'1',STUDIO_DATABASE_URL:userUrl.toString(),STUDIO_DB_TEST_INSECURE:'1',NODE_ENV:'test',ADMIN_EMAIL:'admin@example.test',ADMIN_PASSWORD:pw};
const procs=new Set();
async function reset(){await root.unsafe('TRUNCATE studio_private.performance,studio_private.payments,studio_private.contracts,studio_private.review_history,studio_private.audit,studio_private.sessions,studio_private.invites,studio_private.users,studio_private.contents,studio_private.events,studio_private.clients RESTART IDENTITY')}
async function stop(proc){if(proc&&proc.exitCode===null&&proc.signalCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done}procs.delete(proc)}
async function start(port){const base=`http://127.0.0.1:${port}`;const proc=spawn(process.execPath,['server.mjs'],{env:{...env,PORT:String(port),HOST:'127.0.0.1',APP_ORIGIN:base},stdio:['ignore','ignore','inherit']});procs.add(proc);for(let n=0;n<150;n++){try{if((await fetch(base+'/health')).ok)return {proc,base}}catch{}if(proc.exitCode!==null)throw Error('Postgres server exited');await new Promise(r=>setTimeout(r,50))}throw Error('Postgres server did not start')}
async function call(server,action,body,cookie){const r=await fetch(server.base+'/api/'+action,{method:body===undefined?'GET':'POST',headers:{Origin:server.base,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
try{
 // Random hex generated here only; never use a production database or secret.
 await root.unsafe(`CREATE ROLE studio_app LOGIN PASSWORD '${appPassword}' NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS`);
 await root.unsafe('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN');
 await root.unsafe(readFileSync(new URL('./db/postgres-schema.sql',import.meta.url),'utf8'));
 const grants=await root.unsafe("SELECT rolname, has_schema_privilege(rolname,'studio_private','USAGE') AS can_use, has_table_privilege(rolname,'studio_private.users','SELECT') AS can_read FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','studio_app')");
 ok(grants.filter(x=>x.rolname!=='studio_app').length===3&&grants.filter(x=>x.rolname!=='studio_app').every(x=>!x.can_use&&!x.can_read),'API roles have no schema or users access');
 ok(grants.find(x=>x.rolname==='studio_app')?.can_read,'Dedicated backend role can access its data');
 for(const file of ['test.mjs','test-review.mjs','test-finance.mjs','test-studio-tools.mjs']){await reset();const r=spawnSync(process.execPath,[file],{env,stdio:'inherit',timeout:90000});assert.equal(r.status,0,`${file} failed on Postgres`);ok(true,`${file} existing suite passes with PostgreSQL`)}
 await reset();let a=await start(4195),b=await start(4196);
 ok(Number((await root.unsafe("SELECT count(*) AS n FROM studio_private.users WHERE role='admin'"))[0].n)===1,'Two servers share one administrator');
 const ac=(await call(a,'login',{email:'admin@example.test',password:pw})).cookie;assert.ok(ac);
 ok((await call(b,'state',undefined,ac)).status===200,'Session works across server instances');
 for(const id of ['a','b'])assert.equal((await call(a,'clients',{id,name:id,email:id+'@example.test',quota:4,active:true},ac)).status,200);
 const invitation=await call(a,'invite',{clientId:'a'},ac),token=invitation.body.url.split('=')[1];
 const accepts=await Promise.all([call(a,'accept',{email:'a@example.test',password:customerPassword,token}),call(b,'accept',{email:'a@example.test',password:customerPassword,token})]);
 ok(accepts.map(x=>x.status).sort().join(',')==='200,403','Concurrent one-time invitation can only be accepted once');
 const cc=accepts.find(x=>x.status===200).cookie;
 const item={id:'sample-a',clientId:'a',title:'Script A',type:'노출형',stage:'고객 검수',shared:true,script:'Saved draft',note:'INTERNAL'};
 assert.equal((await call(a,'contents',item,ac)).status,200);assert.equal((await call(b,'contents',{...item,id:'sample-b',clientId:'b'},ac)).status,200);
 const st=(await call(b,'state',undefined,cc)).body;
 ok(st.contents.length===1&&st.contents[0].id==='sample-a'&&!('note' in st.contents[0]),'Customer isolation across instances');
 const review={id:'sample-a',reviewVersion:st.contents[0].reviewVersion,decision:'approve'};
 const decisions=await Promise.all([call(a,'review',review,cc),call(b,'review',review,cc)]);
 ok(decisions.map(x=>x.status).sort().join(',')==='200,409','Concurrent approval records exactly one decision');
 await stop(a.proc);await stop(b.proc);a=await start(4195);
 const persisted=(await call(a,'state',undefined,cc)).body;
 ok(persisted.contents[0].stage==='승인 완료'&&persisted.contents[0].reviewHistory.length===1&&typeof persisted.contents[0].reviewHistory[0].ts==='number','Content and review survive server restart');
 // Force an audit failure and ensure record creation is rolled back (no false success).
 await root.unsafe("ALTER TABLE studio_private.audit ADD CONSTRAINT ci_failure CHECK (target <> 'rollback-test')");
 const failed=await call(a,'contents',{...item,id:'rollback-test'},ac);
 ok(failed.status===500&&!(await call(a,'state',undefined,ac)).body.contents.some(c=>c.id==='rollback-test'),'Database failure rolls back content and audit');
 await root.unsafe('ALTER TABLE studio_private.audit DROP CONSTRAINT ci_failure');
 b=await start(4196);assert.equal((await call(a,'access',{clientId:'a',active:false},ac)).status,200);
 ok((await call(b,'state',undefined,cc)).status===401,'Revocation invalidates session on every instance');
 const invalid=spawnSync(process.execPath,['server.mjs'],{env:{...env,STUDIO_DATABASE_URL:'',PORT:'4197'},encoding:'utf8',timeout:5000});
 ok(invalid.status===1,'Missing Postgres configuration fails instead of creating SQLite');
 console.log(`${checks} PostgreSQL-specific checks passed (plus existing API and review suites).`);
}finally{for(const proc of procs)await stop(proc);await root.end({timeout:2})}
