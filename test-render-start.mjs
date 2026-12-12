import assert from 'node:assert/strict';import {databaseUrl,setupServer} from './render-start.mjs';let n=0;const ok=(x,m)=>{assert.ok(x,m);console.log('PASS render setup',++n,m)};
ok(databaseUrl({})==='','Missing connection remains unconfigured');
ok(databaseUrl({STUDIO_DATABASE_URL:'postgresql://fixture'})==='postgresql://fixture','Explicit connection supported');
const cfg={STUDIO_DB_POOLER_HOST:'aws-1-ap-northeast-2.pooler.supabase.com',STUDIO_DB_PROJECT_REF:'abcdefghijklmnopqrst',STUDIO_DB_PASSWORD:'test:@/'};
ok(databaseUrl(cfg)==='postgresql://studio_app.abcdefghijklmnopqrst:test%3A%40%2F@aws-1-ap-northeast-2.pooler.supabase.com:5432/postgres','Pooler uses scoped role and safely encoded password');
assert.throws(()=>databaseUrl({...cfg,STUDIO_DB_POOLER_HOST:'other.example.test'}));ok(true,'Untrusted pooler host rejected');
const s=setupServer();try{await new Promise(r=>s.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+s.address().port;ok((await fetch(base)).status===200,'Setup page available');ok((await fetch(base+'/demo')).status===200,'Demo available');ok((await fetch(base+'/health')).status===503,'Setup not reported healthy');ok((await fetch(base+'/api/state')).status===503,'Customer API unavailable');ok((await fetch(base+'/api/login',{method:'POST'})).status===503,'Authentication and writes unavailable')}finally{await new Promise(r=>s.close(r))}
console.log(n+' render setup checks passed.');
