// Disposable API test. No Google accounts, real customers, SNS or paid providers.
import assert from 'node:assert/strict';
import {issueRecovery,validRecovery} from './admin-recovery.mjs';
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
 ok(['raw','final','reviewFolder','homepage','tone','intro','target','color','instagram','quota'].every(k=>!(k in ca)),'All folder links, internal profile and private terms excluded');
 const decisionForItem=async (id,decision,feedback,reviewVersion,status=200)=>request(admin,'review',{id,clientId:basic.id,decision,feedback,via:'전화',confirmed:true,reviewVersion},status);
 const activeToken=async id=>(await state(admin)).contents.find(c=>c.id===id).reviewVersion;
 const draft=(await request(admin,'plan',{mode:'rules',topic:'예시 머그',problem:'컵을 자주 바꾸시나요?',benefit:'두 가지 손잡이',goal:'저장',duration:30})).data;
 ok(draft.mode==='rules'&&draft.headlines.length===3&&draft.scenes.map(s=>s.end-s.start).join('/')==='3/5/3/12/7'&&draft.scenes.map(s=>s.role).join('/')==='인트로/문제 제기/상품 전환/문제 해결/CTA','Lecture draft uses 3 hooks and five timed scenes in order');
 const item={id:'film',clientId:basic.id,type:'매출전환형',title:'테스트',hook:draft.headlines[draft.recommended].text,
  script:draft.scenes.map(x=>x.dialogue).join('\n'),caption:draft.caption,stage:'기획',shared:false,note:'internal',raw:clip('internal')};
 await request(admin,'contents',item);
 await request(admin,'events',{id:'shoot',clientId:basic.id,title:'촬영',type:'촬영',date:day,time:'13:30',shared:true});
 for(const stage of ['촬영','편집'])await request(admin,'contents',{...item,stage});
 const privateView=await state(a);
 ok(!privateView.contents.length&&privateView.events.length===1&&!(await state(b)).events.length,'Private editing and isolated shoot schedule');
 const pair={...item,goal:'상담',format:'shortform',duration:30,
  link:'https://www.instagram.com/reel/Example_Test/?tracking=secret',
  reference:{kind:'reel',title:'원제목',spoken:'담당자 전용 원문',caption:'원본 설명',subtitle:'원본 자막',action:'손짓',signal:'기타',ignored:'discard'}};
 const library={clientId:basic.id};
 const archive=async()=> (await request(admin,'script-archive',library)).data.items;
 await request(a,'script-archive',library,403);
 await request(b,'script-confirm',pair,403);
 await request(admin,'script-confirm',pair,409);
 const inside=await archive();
 ok(inside.length===1&&!inside[0].original&&inside[0].planned.title===item.title,'Existing scripts remain searchable without fabricating an original');
 const review={...item,stage:'고객 검수',shared:true,reviewUrl:clip('cut1')};
 await request(admin,'contents',review);
 const first=(await state(a)).contents[0];
 ok(first.reviewUrl===review.reviewUrl&&!('note' in first)&&!('raw' in first)&&!('final' in first),'Review hides internal assets and notes');
 const firstToken=await activeToken(item.id);
 await request(a,'review',{id:item.id,reviewVersion:firstToken,decision:'changes',feedback:'첫 장면 교체'},403);
 await decisionForItem(item.id,'changes','첫 장면 교체',firstToken);
 const revision={...review,reviewUrl:clip('cut2')};
 await request(admin,'contents',revision);
 const second=(await state(a)).contents[0];
 await decisionForItem(item.id,'approve','승인',firstToken,409);
 await decisionForItem(item.id,'approve','승인',await activeToken(item.id));
 ok((await state(admin)).contents[0].reviewHistory.length===2&&!second.reviewHistory,'Reapproval keeps both rounds and refuses stale approval');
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
 ok(saved.deliveredOn===day&&saved.final===delivery.final&&!saved.reviewHistory&&(await state(admin)).contents[0].reviewHistory.length===2,'Logout, restart and login preserve delivery and private history');
 ok(result.count===1&&result.ratios.retention3s.value===71&&result.summary.orders===null,'Shared report persists and missing values stay unmeasured');
 await request(admin,'access',{clientId:basic.id,active:false});
 await request(a,report,undefined,401);
 ok(!(await state(b)).contents.length,'Revoked session blocked and other client still isolated');
 const finalPair={...pair,id:'finished',title:'비용 확인',script:'상담용 기획 본문',caption:'기획 캡션'};
 await request(admin,'script-confirm',{...finalPair,link:'https://example.test/private'},400);
 await request(admin,'script-confirm',{...finalPair,shared:true},400);
 await request(admin,'script-confirm',{...finalPair,reference:{...pair.reference,spoken:'',subtitle:'',action:''}},400);
 const firstPair=(await request(admin,'script-confirm',finalPair)).data;
 const repeated=(await request(admin,'script-confirm',finalPair)).data;
 await request(admin,'script-confirm',{...finalPair,reference:{...pair.reference,spoken:'다른 원문'}},409);
 await request(admin,'script-confirm',{...finalPair,clientId:'demo-b'},409);
 const savedPair=(await archive()).find(x=>x.id===finalPair.id);
 ok(repeated.confirmedAt===firstPair.confirmedAt&&savedPair.original.spoken===finalPair.reference.spoken&&savedPair.planned.script===finalPair.script&&savedPair.link.endsWith('/Example_Test/')&&!JSON.stringify(savedPair).includes('discard'),'One private pair per content, canonical URL and immutable confirmation');
 ok(!(await request(admin,'script-archive',{clientId:'demo-b'})).data.items.length,'Archive strictly scoped to one client');
 const older={...item,id:'older-draft'};
 await request(admin,'contents',older);
 await request(admin,'script-confirm',{...pair,id:older.id});
 ok((await archive()).filter(x=>x.id===older.id&&x.original).length===1,'Confirming a prior draft creates no duplicate content');
 const exposed=await request(admin,'contents',{...finalPair,script:'수정된 공유문',stage:'고객 검수',shared:true,reviewUrl:clip('next')});
 ok(!exposed.data.scriptPair&&!JSON.stringify(await state(admin)).includes('담당자 전용 원문'),'Archive omitted from ordinary state and editing responses');
 await request(admin,'access',{clientId:basic.id,active:true});
 const customer=await login(basic.email);
 const customerView=JSON.stringify(await state(customer));
 ok(customerView.includes('수정된 공유문')&&!customerView.includes('담당자 전용 원문')&&!customerView.includes('상담용 기획 본문')&&!customerView.includes('Example_Test'),'Publishing edited content never exposes private originals or superseded approved copy');
 await request(customer,'script-archive',library,403);
 // Private material, approvals and all assets must stay on a single content row.
 const chain={...finalPair,id:'series',title:'차수 검증',script:'최초 시안'};
 const identity={id:chain.id,clientId:chain.clientId};
 await request(admin,'script-confirm',chain);
 const loadBook=async()=>(await request(admin,'production',{...identity,op:'read'})).data;
 const getShared=async()=> (await state(customer)).contents.find(x=>x.id===identity.id);
 const put=async(args,status=200)=>request(admin,'production',{...identity,token:(await loadBook()).token,...args},status);
 const send=key=>put({op:'send',key,share:true});
 const reply=async(decision,feedback)=>decisionForItem(identity.id,decision,feedback,await activeToken(identity.id));
 await request(customer,'production',{...identity,op:'read'},403);
 await request(b,'production',{...identity,op:'note'},403);
 await request(admin,'production',{...identity,clientId:'demo-b',op:'read'},404);
 await put({op:'source',link:'javascript:wrong'},400);
 await put({op:'source',link:clip('privateFilm'),script:'참조 메모'});
 await put({op:'send',key:'script-1',share:false},400);
 ok(!await getShared()&&(await loadBook()).pair.original.spoken===pair.reference.spoken,'Reference pair remains internal until the working copy is submitted');
 await send('script-1');
 const staleVersion=await activeToken(identity.id);
 const oldToken=(await loadBook()).token;
 await reply('changes','인트로 수정');
 await put({op:'draft',kind:'script',token:oldToken,title:'old',script:'old'},409);
 await put({op:'note',key:'script-1',feedback:'내부 전화 메모',via:'전화'});
 for(let i=1;i<=3;i++){
  await put({op:'draft',kind:'script',title:'차수 검증',hook:'확인',script:'수정 대본 '+i,memo:'비공개 메모 '+i});
  const privateCheck=JSON.stringify(await getShared());
  ok(!privateCheck.includes('수정 대본 '+i)&&!privateCheck.includes('내부 전화 메모')&&!privateCheck.includes('비공개 메모')&&!privateCheck.includes('privateFilm')&&!privateCheck.includes('참조 메모'),'Private script revision '+i+' and manual feedback not exposed');
  await send('script-'+(i+1));
  if(i===1)await decisionForItem(chain.id,'approve','구 버전 확인',staleVersion,409);
  ok((await getShared()).progress.reviewKind==='script'&&(await getShared()).script==='수정 대본 '+i,'Submitted exact script revision '+i);
  await reply(i<3?'changes':'approve','대본 의견 '+i);
 }
 ok((await getShared()).progress.script.approved&&!(await getShared()).progress.video,'Script approval is separate');
 await put({op:'draft',kind:'video',url:folder('oops')},400);
 await put({op:'draft',kind:'video',url:clip('v1')});
 await put({op:'deliver',key:'video-1',share:true},409);
 const beforeVideo=(await state(admin)).contents.find(x=>x.id===identity.id);
 await request(admin,'contents',{...beforeVideo,stage:'납품 완료',final:clip('v1'),deliveredOn:day},409);
 ok((await getShared()).stage==='승인 완료'&&!((await getShared()).final),'Script approval does not release an unapproved video draft');
 await send('video-1');
 await put({op:'note',via:'카카오톡',feedback:'외부 장면 교체',key:'video-1',request:true});
 ok((await getShared()).stage==='수정 요청'&&!JSON.stringify(await getShared()).includes('외부 장면 교체'),'External request closes the right round without impersonating the customer');
 await put({op:'draft',kind:'video',url:clip('v1')+'?resourcekey=changed'},409);
 await put({op:'draft',kind:'video',url:clip('v2')});
 ok((await getShared()).reviewUrl===clip('v1')&&!(await getShared()).progress.video.approved,'Internal video revision does not replace the shared link');
 await send('video-2');
 await reply('changes','00:05 컷 수정');
 await put({op:'restore',kind:'video',key:'video-1'});
 await send('video-3');
 await reply('approve','영상 승인');
 const approvedItem=(await state(admin)).contents.find(x=>x.id===identity.id);
 ok(approvedItem.progress.script.approved&&approvedItem.progress.video.approved&&approvedItem.reviewUrl===clip('v1')&&approvedItem.reviewHistory[1].kind==='video','Restoring an old video creates a new approved cut without losing script approval');
 const ready={...approvedItem,stage:'납품 완료',final:clip('v1'),raw:folder('shoots'),deliveredOn:day};
 await put({op:'deliver',key:'video-2',share:true},409);
 await put({op:'deliver',key:'video-3',share:false},409);
 await put({op:'deliver',key:'video-3',share:true});
 const deliveredItem=await getShared();
 ok(deliveredItem.final===clip('v1')&&deliveredItem.deliveredOn&&deliveredItem.stage==='납품 완료','One-step delivery uses the exact approved version with explicit confirmation');
 await put({op:'deliver',key:'video-3',share:true},409);
 const deliveredState=(await state(admin)).contents.find(x=>x.id===identity.id);
 await request(admin,'contents',{...deliveredState,raw:folder('shoots')});
 await request(admin,'contents',{...ready,stage:'기획'},409);
 const history=await loadBook();
 ok(history.rounds.length===7&&history.notes.length===2&&history.versions.find(v=>v.key==='final-1').videoKey==='video-3'&&history.versions.find(v=>v.key==='video-3').scriptKey==='script-4','Delivery and raw footage have separate records with the exact versions and feedback');
 await put({op:'restore',kind:'script',key:'script-1'});
 ok((await getShared()).script==='수정 대본 3'&&(await getShared()).final===clip('v1'),'Restoring a private draft leaves delivered content untouched');
 const fromOther=(await state(b)).contents;
 ok(!fromOther.some(x=>x.id===chain.id)&&!JSON.stringify(await state(admin)).includes('내부 전화 메모'),'Private history requires a matching item and admin detail request');
 const auto={...item,id:'seed',initialPlan:{title:'원안',script:'저장 전 자동 생성'}};
 await request(admin,'contents',auto);
 const autoBook=(await request(admin,'production',{id:auto.id,clientId:auto.clientId,op:'read'})).data;
 ok(autoBook.versions.filter(v=>v.kind==='script').length===2&&autoBook.versions[0].script==='저장 전 자동 생성','First generated copy survives pre-save manual changes');
 await request(admin,'access',{clientId:basic.id,active:false});
 await stop();await start();admin=await login(env.ADMIN_EMAIL);
 const restored=(await archive()).find(x=>x.id===finalPair.id);
 ok(restored.planned.script===finalPair.script&&restored.original.spoken===pair.reference.spoken,'Both scripts survive edits and restart');
 const rebootBook=await loadBook();
 ok(rebootBook.versions.length===history.versions.length+1&&rebootBook.rounds[5].feedback==='00:05 컷 수정'&&rebootBook.notes[1].via==='카카오톡'&&rebootBook.active.video==='video-3','All linked revisions, decisions and external feedback survive restart');
 const fake=issueRecovery({id:'a',pwd:'salt:verifier'},5000);
 ok(!fake.pwd.includes(fake.code)&&validRecovery({id:'a',pwd:fake.pwd},fake.code,5001)&&!validRecovery({id:'a',pwd:fake.pwd},fake.code,fake.expires)&&!validRecovery({id:'b',pwd:fake.pwd},fake.code,5001),'Recovery scoped to account and expires');
 const current={currentPassword:password},newPassword=randomBytes(24).toString('hex');
 const otherAdmin=await login(env.ADMIN_EMAIL);
 await request(b,'issue-recovery',current,403);
 await request(b,'change-password',{...current,nextPassword:newPassword},403);
 await request(admin,'issue-recovery',{currentPassword:newPassword},403);
 await request(admin,'change-password',{...current,nextPassword:'short'},400);
 await request(admin,'change-password',{...current,nextPassword:password},400);
 ok((await state(admin)).user.role==='admin','Current password and administrator role required');
 const firstCode=(await request(admin,'issue-recovery',current)).data.code;
 const secondCode=(await request(admin,'issue-recovery',current)).data.code;
 const reset={email:env.ADMIN_EMAIL,nextPassword:newPassword,code:secondCode};
 await request('','recover-admin',{...reset,code:firstCode},403);
 await request('','recover-admin',{...reset,email:'b@example.test'},403);
 ok(firstCode!==secondCode&&!JSON.stringify(await state(admin)).includes(secondCode),'Reissue supersedes old code and keeps it out of state');
 await request(admin,'change-password',{...current,nextPassword:newPassword});
 await request(admin,'state',undefined,401);await request(otherAdmin,'state',undefined,401);
 await request('','login',{email:env.ADMIN_EMAIL,password},401);
 await request('','recover-admin',reset,403);
 ok((await state(b)).user.role==='client','Change invalidates all admin sessions and old recovery codes only');
 const next=(await request('','login',{email:env.ADMIN_EMAIL,password:newPassword})).cookie;
 const code=(await request(next,'issue-recovery',{currentPassword:newPassword})).data.code;
 await stop();await start();
 const recover={email:env.ADMIN_EMAIL,code,nextPassword:randomBytes(24).toString('hex')};
 const resultReset=await request('','recover-admin',recover);
 await request(next,'state',undefined,401);
 await request('','recover-admin',recover,403);
 await request('','login',{email:env.ADMIN_EMAIL,password:newPassword},401);
 const signedIn=await request('','login',{email:env.ADMIN_EMAIL,password:recover.nextPassword});
 ok(!resultReset.cookie?.split('=')[1]&&!!signedIn.cookie,'Offline code survives restart, single use, requires fresh login');
 await request(signedIn.cookie,'issue-recovery',{currentPassword:recover.nextPassword});
 console.log(n+' full workflow checks passed.');
}finally{await stop();rmSync(dir,{recursive:true,force:true})}
