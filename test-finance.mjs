import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {selectedDriveLink} from './public/drive-selection.mjs';
let n=0;const ok=(v,m)=>{assert.ok(v,m);console.log('PASS commerce/drive',++n,m)};
const file={id:'video_test',mimeType:'video/mp4',webViewLink:'https://evil.example',resourceKey:'abc-key'};
ok(selectedDriveLink(file,'video',file.id)==='https://drive.google.com/file/d/video_test/view?resourcekey=abc-key','Verified metadata canonical link ignores arbitrary webViewLink');
ok(selectedDriveLink({id:'folder_test',mimeType:'application/vnd.google-apps.folder'},'folder','folder_test').endsWith('/folders/folder_test'),'Folder selection accepted');
for(const [f,k,i] of [[{...file,trashed:true},'file',file.id],[file,'folder',file.id],[{...file,mimeType:'text/plain'},'video',file.id],[{...file,mimeType:'application/vnd.google-apps.shortcut'},'any',file.id],[file,'file','other'],[{...file,resourceKey:'a\n'},'file',file.id]]){assert.throws(()=>selectedDriveLink(f,k,i));ok(true,'Invalid or mismatched selected metadata rejected')}
const dir=mkdtempSync(join(tmpdir(),'studio-commerce-')),base='http://127.0.0.1:4198',pwd=randomBytes(20).toString('hex'),day=new Date(Date.now()+9*3600000).toISOString().slice(0,10),month=day.slice(0,7);
const env={...process.env,STUDIO_DB_MODE:process.env.STUDIO_TEST_USE_POSTGRES==='1'?'postgres':'sqlite',NODE_ENV:'test',HOST:'127.0.0.1',PORT:'4198',APP_ORIGIN:base,DB_PATH:join(dir,'test.sqlite'),ADMIN_EMAIL:'admin@example.test',ADMIN_PASSWORD:pwd,GOOGLE_PICKER_CLIENT_ID:'fixture.apps.googleusercontent.com',GOOGLE_PICKER_API_KEY:'fixture-not-a-real-key-123456789',GOOGLE_PICKER_APP_ID:'123456789'};
let proc;async function start(){proc=spawn(process.execPath,['server.mjs'],{env,stdio:'ignore'});for(let i=0;i<150;i++){try{if((await fetch(base+'/health')).ok)return}catch{}if(proc.exitCode!==null)throw Error('Test server failed');await new Promise(r=>setTimeout(r,50))}throw Error('Test server did not start')}
async function stop(){if(proc&&proc.exitCode===null){const done=new Promise(r=>proc.once('exit',r));proc.kill();await done}}
async function call(action,body,cookie){const r=await fetch(base+'/api/'+action,{method:body===undefined?'GET':'POST',headers:{Origin:base,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}}
async function state(cookie){return (await call('state',undefined,cookie)).body}
try{await start();const a=(await call('login',{email:'admin@example.test',password:pwd})).cookie;assert.ok(a);
 ok((await call('drive-config')).status===401,'Drive configuration requires authentication');
 ok((await call('drive-config',undefined,a)).body.enabled===true,'Admin can read public Picker configuration');
 const picker=await fetch(base+'/drive-picker',{headers:{Cookie:a}});ok(picker.status===200&&picker.headers.get('content-security-policy').includes('https://accounts.google.com/gsi/client'),'Google CSP scoped to admin Picker page');
 const main=await fetch(base+'/',{headers:{Cookie:a}});ok(!main.headers.get('content-security-policy').includes('accounts.google.com'),'Main page CSP remains strict');
 ok(picker.headers.get('referrer-policy')==='strict-origin','Admin Picker sends origin only, not path or query');
 ok(main.headers.get('referrer-policy')==='no-referrer','Main app keeps private referrer policy');
 const deniedPicker=await fetch(base+'/drive-picker');ok(deniedPicker.status===401&&deniedPicker.headers.get('referrer-policy')==='no-referrer','Unauthenticated Picker denied without referrer exception');
 const pickerScript=await fetch(base+'/drive-picker.js',{headers:{Cookie:a}});ok(pickerScript.headers.get('referrer-policy')==='no-referrer','Picker asset keeps default private referrer header');
 for(const id of ['a','b'])assert.equal((await call('clients',{id,name:id,email:id+'@example.test',quota:4,active:true},a)).status,200);
 const invite=async id=>{const inv=await call('invite',{clientId:id},a);return (await call('accept',{email:id+'@example.test',password:pwd,token:inv.body.url.split('=')[1]})).cookie};const ca=await invite('a'),cb=await invite('b');assert.ok(ca&&cb);
 ok((await call('drive-config',undefined,ca)).status===403,'Customer denied Picker credentials');
 ok((await fetch(base+'/drive-picker.js',{headers:{Cookie:ca}})).status===403,'Customer denied admin Picker code');
 const customerPicker=await fetch(base+'/drive-picker',{headers:{Cookie:ca}});ok(customerPicker.status===403&&customerPicker.headers.get('referrer-policy')==='no-referrer','Customer denied Picker document and referrer exception');
 const contract={id:'contract-a',clientId:'a',month,quota:2,amount:100000,due:day,shared:true,note:'PRIVATE CONTRACT NOTE'};
 ok((await call('contracts',contract,a)).status===200,'Monthly contract created');
 ok((await call('contracts',{...contract,id:'duplicate'},a)).status===409,'Duplicate client/month rejected');
 ok((await call('contracts',{...contract,clientId:'b'},a)).status===409,'Cannot move contract to different client');
 ok((await call('contracts',{...contract,id:'negative',amount:-1},a)).status===400,'Negative amount rejected');
 ok((await call('contracts',{...contract,id:'fraction',amount:0.1},a)).status===400,'Fractional KRW rejected');
 ok((await call('contracts',{...contract,id:'b-contract',clientId:'b',shared:false},a)).status===200,'Private second contract created');
 ok((await call('contracts',{...contract,amount:0},ca)).status===403,'Customer cannot edit contract');
 const receipt={id:'receipt-a',contractId:contract.id,amount:40000,date:day,method:'계좌이체',note:'PRIVATE RECEIPT NOTE'};
 ok((await call('payments',receipt,a)).status===200,'Partial receipt recorded');
 ok((await call('payments',receipt,a)).status===200,'Identical retry is idempotent');
 ok((await call('payments',{...receipt,amount:41000},a)).status===409,'Same record ID cannot change amount');
 let c=(await state(a)).contracts.find(x=>x.id===contract.id);ok(c.paid===40000&&c.balance===60000&&c.status==='부분 입금','Partial balance calculated without duplicate');
 ok((await call('payments',{...receipt,id:'too-much',amount:60001},a)).status===409,'Overpayment rejected');
 ok((await call('contracts',{...contract,amount:39999},a)).status===409,'Contract cannot fall below confirmed receipts');
 ok((await call('payments',{...receipt,id:'customer-edit'},ca)).status===403,'Customer cannot record payment');
 const attempts=await Promise.all(['r2','r3'].map(id=>call('payments',{...receipt,id,amount:60000},a)));ok(attempts.map(x=>x.status).sort().join(',')==='200,409','Concurrent receipts cannot over-collect');
 c=(await state(a)).contracts.find(x=>x.id===contract.id);ok(c.status==='완납'&&c.balance===0,'Paid status derived from ledger');
 const correction={id:'void-a',contractId:contract.id,ref:receipt.id,note:'Fixture correction'};
 ok((await call('payment-void',correction,a)).status===200,'Correction appends a new entry');
 ok((await call('payment-void',correction,a)).status===200,'Correction retry idempotent');
 ok((await call('payment-void',{...correction,id:'void-again'},a)).status===409,'Same receipt cannot be corrected twice');
 c=(await state(a)).contracts.find(x=>x.id===contract.id);ok(c.paid===60000&&c.balance===40000,'Correction recalculates balance');
 const item={id:'item-a',clientId:'a',title:'Fixture content',type:'노출형',stage:'납품 완료',shared:true,due:'2025-01-01',final:'https://drive.google.com/file/d/video_test/view',deliveredOn:day};
 ok((await call('contents',{...item,stage:'편집'},a)).status===400,'Actual delivery requires completed stage');
 ok((await call('contents',{...item,final:''},a)).status===400,'Actual delivery requires final link');
 ok((await call('contents',item,a)).status===200,'Actual delivery registered');
 c=(await state(a)).contracts.find(x=>x.id===contract.id);ok(c.delivered===1&&c.remaining===1,'Delivery counted by actual date not planned date');
 ok((await call('contents',{...item,deliveredOn:''},a)).status===409,'Historical delivery date cannot be silently removed');
 ok((await call('contents',{...item,stage:'고객 검수',reviewUrl:'https://drive.google.com/file/d/new_review/view'},a)).status===200,'Re-review preserves first actual delivery');
 c=(await state(a)).contracts.find(x=>x.id===contract.id);ok(c.delivered===1,'Revision does not double count or erase prior delivery');
 let customer=await state(ca);ok(customer.contracts.length===1&&customer.contracts[0].id===contract.id&&!('note' in customer.contracts[0])&&customer.payments.length===0,'Customer sees only explicitly shared summary, no internal ledger');
 ok((await state(cb)).contracts.length===0,'Other customer and unshared contract hidden');
 ok((await call('contracts',{...contract,shared:false},a)).status===200&&(await state(ca)).contracts.length===0,'Unsharing removes billing summary immediately');
 await stop();await start();const restored=await state(a);ok(restored.contracts.length===2&&restored.payments.length===3&&restored.contents[0].deliveredOn===day,'Contracts, receipt and delivery history survive restart');
 console.log(`${n} commerce/Drive checks passed.`);
}finally{await stop();rmSync(dir,{recursive:true,force:true})}
