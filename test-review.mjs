import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {normalizeDriveLink as normalize} from './drive-links.mjs';
let n=0;function ok(v,msg){assert.ok(v,msg);console.log('PASS review',++n,msg)}
const examples=[['https://drive.google.com/drive/u/0/folders/folder?usp=sharing','folder','https://drive.google.com/drive/folders/folder'],['https://drive.google.com/open?id=sample&resourcekey=0-sample','file','https://drive.google.com/file/d/sample/view?resourcekey=0-sample'],['https://docs.google.com/document/d/sample/edit?usp=sharing','file','https://docs.google.com/document/d/sample/edit']];
for(const [v,k,w] of examples)ok(normalize(v,k)===w,'Canonical '+k+' link');
for(const v of ['https://drive.google.com.evil.example/file/d/sample/view','https://drive.google.com/redirect?url=https://evil.example','https://drive.google.com:1234/file/d/sample/view','https://drive.google.com/file/d/sample/view?resourcekey=%0a','https://drive.google.com@evil.example/file/d/sample/view','javascript:alert(1)']){assert.throws(()=>normalize(v));ok(true,'Rejected unsafe/non-resource URL')}
assert.throws(()=>normalize('https://drive.google.com/drive/folders/folder','file'));ok(true,'Folder rejected in file field');
const html=readFileSync(new URL('./public/index.html',import.meta.url),'utf8');new Function(html.split('<script>')[1].split('</script>')[0]);ok(true,'Inline UI script parses');
const dir=mkdtempSync(join(tmpdir(),'studio-review-')),base='http://127.0.0.1:4193',pwd=randomBytes(20).toString('hex');
const proc=spawn(process.execPath,['server.mjs'],{cwd:dirname(fileURLToPath(import.meta.url)),env:{...process.env,STUDIO_DB_MODE:process.env.STUDIO_TEST_USE_POSTGRES==='1'?'postgres':'sqlite',NODE_ENV:'test',HOST:'127.0.0.1',PORT:'4193',APP_ORIGIN:base,DB_PATH:join(dir,'test.sqlite'),ADMIN_EMAIL:'admin@example.test',ADMIN_PASSWORD:pwd},stdio:'ignore'});
async function call(action,body,cookie){const r=await fetch(base+'/api/'+action,{method:body===undefined?'GET':'POST',headers:{Origin:base,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
async function state(cookie){return (await call('state',undefined,cookie)).body}
try{
 for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,50))}
 const a=(await call('login',{email:'admin@example.test',password:pwd})).cookie;assert.ok(a);
 for(const id of ['a','b'])assert.equal((await call('clients',{id,name:id,email:id+'@example.test',quota:1,active:true,raw:'https://drive.google.com/drive/folders/raw'+id},a)).status,200);
 const getClient=async id=>{const i=await call('invite',{clientId:id},a);return (await call('accept',{email:id+'@example.test',password:pwd,token:i.body.url.split('=')[1]})).cookie};
 const ca=await getClient('a'),cb=await getClient('b');assert.ok(ca&&cb);
 const item={id:'p',clientId:'a',title:'Sample',type:'노출형',stage:'고객 검수',shared:true,script:'Draft 1',reviewUrl:'https://drive.google.com/file/d/review1/view',note:'Internal only'};
 assert.equal((await call('contents',item,a)).status,200);
 const old=(await state(a)).contents[0];ok(!!old.reviewVersion&&old.reviewHistory.length===0,'Version issued and empty history');
 const record=patch=>call('review',{id:'p',clientId:'a',via:'이메일',confirmed:true,decision:'approve',feedback:'Approved',...patch},a);
 ok((await call('contents',{...item,reviewUrl:'https://drive.google.com/drive/folders/wrong'},a)).status===400,'Server rejects folder as review video');
 ok((await call('clients',{id:'a',name:'a',email:'a@example.test',quota:1,active:true,raw:'https://drive.google.com/file/d/wrong/view'},a)).status===400,'Server rejects file as client folder');
 const revised={...item,reviewUrl:'https://drive.google.com/file/d/review2/view'};
 ok((await call('contents',{...revised,script:'Draft 2'},a)).status===409,'A published script cannot be silently replaced with a video edit');
 assert.equal((await call('contents',revised,a)).status,200);
 const latest=(await state(a)).contents[0];ok(latest.reviewVersion!==old.reviewVersion,'Edited draft has new version');
 ok((await record({reviewVersion:old.reviewVersion})).status===409,'Old screen cannot approve new draft');
 ok((await record({})).status===409,'Missing version is rejected');
 for(const who of [ca,cb])ok((await call('review',{id:'p',clientId:'a',via:'전화',confirmed:true,reviewVersion:latest.reviewVersion,decision:'changes',feedback:'Please update'},who)).status===403,'Customer cannot change a review');
 ok((await record({clientId:'b',reviewVersion:latest.reviewVersion})).status===404,'Mismatched account cannot be selected');
 assert.equal((await record({reviewVersion:latest.reviewVersion,decision:'changes',feedback:'Please update'})).status,200);
 ok((await state(a)).contents[0].reviewHistory[0].feedback.includes('Please update')&&!JSON.stringify(await state(ca)).includes('Please update'),'External review history private');
 assert.equal((await call('contents',revised,a)).status,200);
 const v3=(await state(a)).contents[0];ok(v3.reviewVersion!==latest.reviewVersion&&v3.feedback===''&&v3.reviewHistory.length===1,'New round keeps previous feedback');
 assert.equal((await record({reviewVersion:v3.reviewVersion})).status,200);
 const approved=(await state(a)).contents[0];ok(approved.reviewHistory.length===2&&approved.reviewHistory[0].decision==='approve','Both decisions preserved in order');
 ok((await state(cb)).contents.length===0,'Other customer cannot see review history');
 ok((await call('contents',{...revised,stage:'승인 완료',script:'Different script'},a)).status===409,'Approved script cannot be silently swapped');
 const delivered={...revised,stage:'납품 완료',final:'https://drive.google.com/file/d/final/view'};
 ok((await call('contents',delivered,a)).status===200,'First final link may be added on delivery');
 ok((await state(ca)).contents[0].final===delivered.final,'Delivered file is visible');
 ok((await call('contents',{...delivered,final:'https://drive.google.com/file/d/other/view'},a)).status===409,'Delivered final file cannot be silently swapped');
 assert.equal((await call('contents',{...delivered,shared:false},a)).status,200);ok((await state(ca)).contents.length===0,'Unsharing hides item and review history');
 ok((await state(a)).contents[0].reviewHistory.length===2,'Administrator retains review history');
 console.log('\n'+n+' review checks passed.');
}finally{proc.kill();await new Promise(r=>proc.once('exit',r));rmSync(dir,{recursive:true,force:true})}
