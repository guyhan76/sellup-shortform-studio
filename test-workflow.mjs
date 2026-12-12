// Disposable API test. No Google accounts, real customers, SNS or paid providers.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const postgres=process.env.STUDIO_TEST_USE_POSTGRES==='1';
if(postgres){
 const u=new URL(process.env.STUDIO_DATABASE_URL);
 assert(process.env.CI==='true'&&u.hostname==='127.0.0.1'&&u.pathname==='/studio_ci'&&u.username==='studio_app');
}
const dir=mkdtempSync(join(tmpdir(),'studio-cycle-'));
const base='http://127.0.0.1:4210',password=randomBytes(24).toString('hex');
const env={...process.env,STUDIO_DB_MODE:postgres?'postgres':'sqlite',NODE_ENV:'test',HOST:'127.0.0.1',PORT:'4210',APP_ORIGIN:base,DB_PATH:join(dir,'db.sqlite'),ADMIN_EMAIL:'admin@example.test',ADMIN_PASSWORD:password,STUDIO_AI_ENABLED:'0'};
let proc,n=0;
const ok=(value,label)=>{assert.ok(value,label);console.log('PASS workflow',++n,label)};
async function start(){
 proc=spawn(process.execPath,['server.mjs'],{env,stdio:['ignore','ignore','inherit']});
 for(let i=0;i<150;i++){
  if(proc.exitCode!==null)throw Error('Test server exited');
  try{if((await fetch(base+'/health')).ok)return}catch{}
  await new Promise(resolve=>setTimeout(resolve,50));
 }
 throw Error('Startup timeout');
}
async function stop(){
 if(proc?.exitCode===null&&proc.signalCode===null){
  const done=new Promise(r=>proc.once('exit',r));proc.kill();await done;
 }
}
async function request(cookie,path,body,status=200){
 const res=await fetch(base+'/api/'+path,{method:body===undefined?'GET':'POST',
  headers:{Origin:base,'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},
  body:body===undefined?undefined:JSON.stringify(body)});
 assert.equal(res.status,status,path+' returned '+res.status);
 return {data:await res.json(),cookie:res.headers.get('set-cookie')?.split(';')[0]};
}
const state=async c=>(await request(c,'state')).data;
const login=async email=>(await request('','login',{email,password})).cookie;
const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10),month=day.slice(0,7);
const folder=id=>'https://drive.google.com/drive/folders/'+id;
const clip=id=>'https://drive.google.com/file/d/'+id+'/view';
try{
 await start();
 let admin=await login(env.ADMIN_EMAIL);
 const basic={id:'demo-a',name:'예시 A',email:'a@example.test',active:true,quota:10,instagram:'https://www.instagram.com/example/',target:'타겟',color:'기존 컬러·톤',raw:folder('raw'),final:folder('final')};
 const detail={...basic,homepage:'https://example.test/',tone:'차분한 말투',intro:'내부 소개',reviewFolder:folder('reviewOnly')};
 await request(admin,'clients',basic);
 await request(admin,'clients',detail);
 await request(admin,'clients',basic);
 const stored=(await state(admin)).clients[0];
 ok(Object.keys(detail).every(k=>stored[k]===detail[k]),'Legacy form retains new profile, original links and color');
 await request(admin,'clients',{...detail,homepage:'http://example.test/'},400);
 await request(admin,'clients',{...detail,reviewFolder:clip('not-folder')},400);
 ok((await state(admin)).clients[0].reviewFolder===detail.reviewFolder,'Invalid edits rejected without overwriting stored data');
 await request(admin,'clients',{id:'demo-b',name:'예시 B',email:'b@example.test',active:true,quota:2});
 async function activate(clientId,email){
  const inv=await request(admin,'invite',{clientId});
  const result=await request('','accept',{email,password,token:inv.data.url.split('=')[1]});
  return result.cookie;
 }
 let a=await activate('demo-a',basic.email);
 const b=await activate('demo-b','b@example.test');
 const ca=(await state(a)).clients[0];
 ok(ca.raw===detail.raw&&ca.final===detail.final&&['reviewFolder','homepage','tone','intro','target','color','instagram'].every(k=>!(k in ca)),'Only customer-facing folders reach the customer');
 const draft=(await request(admin,'plan',{mode:'rules',topic:'예시 머그',problem:'컵을 자주 바꾸시나요?',benefit:'두 가지 손잡이',goal:'저장',duration:30})).data;
 ok(draft.mode==='rules'&&draft.headlines.length===3&&draft.scenes.map(s=>s.end-s.start).join('/')==='3/5/15/7','Lecture draft uses 3 hooks and four timed scenes');
 const item={id:'film',clientId:basic.id,type:'매출전환형',title:'테스트',hook:draft.headlines[draft.recommended].text,
  script:draft.scenes.map(x=>x.dialogue).join('\n'),caption:draft.caption,stage:'기획',shared:false,note:'internal',raw:clip('internal')};
 await request(admin,'contents',item);
 await request(admin,'events',{id:'shoot',clientId:basic.id,title:'촬영',type:'촬영',date:day,time:'13:30',shared:true});
 for(const stage of ['촬영','편집'])await request(admin,'contents',{...item,stage});
 const privateView=await state(a);
 ok(!privateView.contents.length&&privateView.events.length===1&&!(await state(b)).events.length,'Private editing and isolated shoot schedule');
 const review={...item,stage:'고객 검수',shared:true,reviewUrl:clip('cut1')};
 await request(admin,'contents',review);
 const first=(await state(a)).contents[0];
 ok(first.reviewUrl===review.reviewUrl&&!('note' in first)&&!('raw' in first)&&!('final' in first),'Review hides internal assets and notes');
 await request(a,'review',{id:item.id,reviewVersion:first.reviewVersion,decision:'changes',feedback:'첫 장면 교체'});
 const revision={...review,reviewUrl:clip('cut2')};
 await request(admin,'contents',revision);
 const second=(await state(a)).contents[0];
 await request(a,'review',{id:item.id,reviewVersion:first.reviewVersion,decision:'approve'},409);
 await request(a,'review',{id:item.id,reviewVersion:second.reviewVersion,decision:'approve'});
 ok((await state(a)).contents[0].reviewHistory.length===2,'Reapproval keeps both rounds and refuses stale approval');
 const delivery={...revision,stage:'납품 완료',deliveredOn:day,final:clip('master')};
 await request(admin,'contents',delivery);
 await request(admin,'contents',{...delivery,stage:'게시 완료',published:'https://example.test/post'});
 const metrics={contentId:item.id,platform:'Instagram',month,source:'manual',views:200,starts:100,threeSeconds:71,shared:true};
 await request(admin,'performance',metrics);
 const report='performance-report?month='+month+'&clientId='+basic.id;
 await request(b,report,undefined,403);
 await request(a,'logout',{});
 await request(a,'state',undefined,401);
 await stop();await start();
 a=await login(basic.email);admin=await login(env.ADMIN_EMAIL);
 const saved=(await state(a)).contents[0],result=(await request(a,report)).data;
 ok(saved.deliveredOn===day&&saved.final===delivery.final&&saved.reviewHistory.length===2,'Logout, restart and login preserve delivery and history');
 ok(result.count===1&&result.ratios.retention3s.value===71&&result.summary.orders===null,'Shared report persists and missing values stay unmeasured');
 await request(admin,'access',{clientId:basic.id,active:false});
 await request(a,report,undefined,401);
 ok(!(await state(b)).contents.length,'Revoked session blocked and other client still isolated');
 console.log(n+' full workflow checks passed.');
}finally{await stop();rmSync(dir,{recursive:true,force:true})}
