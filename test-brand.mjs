import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';import {mkdtempSync,rmSync} from 'node:fs';import {tmpdir} from 'node:os';import {join} from 'node:path';import {randomBytes} from 'node:crypto';import {setupServer} from './render-start.mjs';
const dir=mkdtempSync(join(tmpdir(),'studio-brand-'));const base='http://127.0.0.1:4198';const pw=randomBytes(16).toString('hex');
const proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,STUDIO_DB_MODE:'sqlite',NODE_ENV:'test',DB_PATH:join(dir,'test.sqlite'),HOST:'127.0.0.1',PORT:'4198',APP_ORIGIN:base,ADMIN_EMAIL:'admin@example.test',ADMIN_PASSWORD:pw},stdio:['ignore','ignore','inherit']});
const setup=setupServer();let n=0;const ok=(c,m)=>{assert.ok(c,m);console.log('PASS branding',++n,m)};
async function assets(origin){
 const r=await fetch(origin+'/manifest.webmanifest');const m=await r.json();ok(r.ok&&r.headers.get('content-type').includes('application/manifest+json')&&m.id==='/'&&m.start_url==='/'&&m.scope==='/'&&m.display==='standalone','Install manifest is public and valid');
 for(const icon of m.icons){const x=await fetch(origin+icon.src);const b=Buffer.from(await x.arrayBuffer());const size=Number(icon.sizes.split('x')[0]);ok(x.ok&&x.headers.get('content-type')==='image/png'&&b.readUInt32BE(16)===size&&b.readUInt32BE(20)===size,'Icon PNG dimensions '+size)}
 const l=await fetch(origin+'/brand/sellup-logo.png?v=1');const b=Buffer.from(await l.arrayBuffer());ok(l.ok&&b.readUInt32BE(16)===600&&b.readUInt32BE(20)===148,'Original aspect ratio logo served');
 const h=await fetch(origin+'/brand/icon-192.png',{method:'HEAD'});ok(h.ok&&Number(h.headers.get('content-length'))>0,'Public asset HEAD works');
}
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok)break}catch{}if(i===99)throw Error('Test server unavailable');await new Promise(r=>setTimeout(r,100))}
 const home=await fetch(base);const html=await home.text();ok(html.includes('rel="manifest"')&&html.includes('class="brand-logo"')&&home.headers.get('content-security-policy').includes("manifest-src 'self'")&&home.headers.get('content-security-policy').includes("img-src 'self'"),'Main login and portal logo and CSP');
 await assets(base);
 ok((await fetch(base+'/api/state')).status===401,'Protected API remains protected');
 ok((await fetch(base+'/studio-tools')).status===401,'Studio tools still require login');
 const lr=await fetch(base+'/api/login',{method:'POST',headers:{Origin:base,'Content-Type':'application/json'},body:JSON.stringify({email:'admin@example.test',password:pw})});assert.equal(lr.status,200);
 const tools=await fetch(base+'/studio-tools',{headers:{Cookie:lr.headers.get('set-cookie').split(';')[0]}});ok(tools.ok&&(await tools.text()).includes('class="brand-logo"')&&tools.headers.get('content-security-policy').includes("manifest-src 'self'"),'Authenticated planning page has matching brand');
 ok((await fetch(base+'/brand/not-a-file.png')).status===404,'Unknown assets not served');
 await new Promise(r=>setup.listen(0,'127.0.0.1',r));const demo='http://127.0.0.1:'+setup.address().port;await assets(demo);ok((await fetch(demo+'/api/state')).status===503,'Setup mode remains fail-closed');
 console.log(n+' branding checks passed.');
}finally{if(setup.listening)await new Promise(r=>setup.close(r));if(proc.exitCode===null&&proc.signalCode===null){const stopped=new Promise(r=>proc.once('exit',r));proc.kill();await stopped}rmSync(dir,{recursive:true,force:true})}
