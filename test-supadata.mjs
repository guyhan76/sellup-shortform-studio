import assert from 'node:assert/strict';
import {reelSpeech,speechReady} from './supadata.mjs';
import {fetchReel} from './reel-source.mjs';
import {pastedTranscript} from './public/link-tools.mjs';
const canonical='https://www.instagram.com/reel/Example_123/';
const base={url:canonical+'?tracking=discard-me',consent:true};
const key='fixture-not-usable',env={SUPADATA_API_KEY:key};
const account={plan:'Free',maxCredits:100,usedCredits:5};
const response=(data,status=200)=>Response.json(data,{status});
let n=0;
const ok=m=>console.log('PASS Supadata',++n,m);
const calls=[];
function run(answers,input=base,opts={}){
 calls.length=0;
 return reelSpeech(input,{env,pause:async()=>{},fetcher:async(raw,options)=>{
  const u=new URL(raw);
  calls.push(u.pathname);
  assert.equal(u.origin,'https://api.supadata.ai');
  assert.equal(options.headers['x-api-key'],key);
  assert.deepEqual(Object.keys(options.headers).sort(),['Accept','x-api-key']);
  assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
  assert.equal(options.cache,'no-store');
  if(u.pathname==='/v1/transcript')assert.deepEqual(Object.fromEntries(u.searchParams),{url:canonical,mode:'auto',text:'true'});
  else assert.equal(u.search,'');
  const next=answers.shift();
  if(next instanceof Error)throw next;
  return next;
 },...opts});
}
const rejected=(task,status)=>assert.rejects(task,e=>e.status===status&&!e.message.includes(key)&&!e.message.includes('private'));
for(const bad of [{}, {...base,consent:'true'}, {...base,consent:false},...[
 'https://example.test/reel/Example_123/',canonical.replace('reel','p'),canonical.replace('www.','name@www.'),
 'https://vm.tiktok.com/Example123/','http://instagram.com/reel/Example_123/'
].map(url=>({url,consent:true}))]){
 await rejected(run([],bad),400);assert.equal(calls.length,0);
}
assert.equal(speechReady({SUPADATA_API_KEY:'bad\nkey'}),false);
await rejected(run([],base,{env:{STUDIO_AI_API_KEY:key}}),503);assert.equal(calls.length,0);
ok('Requires a dedicated server key, consent and Instagram Reel identity before any request');
for(const plan of ['Pro','Basic','Free trial',null,undefined]){
 await rejected(run([response({...account,plan})]),403);
 assert.deepEqual(calls,['/v1/me']);
}
for(const credits of [99,100,-1,'0',null,undefined]){
 await rejected(run([response({...account,usedCredits:credits})]),429);
 assert.deepEqual(calls,['/v1/me']);
}
ok('Non-free and unknown plans, malformed or exhausted credit balances never transmit the URL');
for(const free of [{...account,plan:'Free Plan'},{...account,plan:{name:'Free'}},{data:{...account,plan:'free-tier'}},{...account,plan:'Free (100 credits)'}]){
 const out=await run([response(free),response({content:'예시'})]);
 assert.equal(out.spoken,'예시');
}
for(const value of [key,'Free trial','Basic Free','Not Free','Free+',{name:'Pro'}]){
 await rejected(run([response({...account,plan:value})]),403);
 assert.deepEqual(calls,['/v1/me']);
}
ok('Only explicit free tier labels pass and account diagnostics exclude secrets');
const monthly={...account,plan:'Free (100/mo)'};
const monthlyResult=await run([response(monthly),response({content:'무료 요금제 대사'})]);
assert.equal(monthlyResult.spoken,'무료 요금제 대사');
assert.deepEqual(calls,['/v1/me','/v1/transcript']);
for(const mismatch of [{maxCredits:101},{maxCredits:'100'},{maxCredits:null},{plan:'Pro (100/mo)'},{plan:'Free (100/mo) trial'},{plan:'Free (200/mo)'}]){
 await rejected(run([response({...monthly,...mismatch})]),403);
 assert.deepEqual(calls,['/v1/me']);
}
await rejected(run([response({...monthly,usedCredits:99})]),429);
assert.deepEqual(calls,['/v1/me']);
ok('The observed Free (100/mo) account requires a matching numeric limit and sufficient balance');
const result=await run([response(account),response({content:'  실제 대사 예시  ',lang:'ko',private:key})],{...base,client:'customer',caption:'private',token:key});
assert.deepEqual(result,{kind:'transcript',provider:'supadata',spoken:'실제 대사 예시'});
assert.deepEqual(calls,['/v1/me','/v1/transcript']);
ok('Synchronous speech only, canonical link without client details or tracking');
const job=()=>response({jobId:'task_1-a'},202);
const spoken=await run([response(account),job(),response({status:'queued'}),response({status:'active'}),response({status:'completed',content:'첫마디'})]);
assert.equal(spoken.spoken,'첫마디');
assert.deepEqual(calls,['/v1/me','/v1/transcript',...Array(3).fill('/v1/transcript/task_1-a')]);
ok('One submission with status-only polling for asynchronous results');
for(const id of ['../foreign','https://other.example/','?next=','',null]){
 await rejected(run([response(account),response({jobId:id},202)]),502);
 assert.equal(calls.length,2);
}
await rejected(run([response(account),job(),response({status:'failed',error:key})]),422);
await rejected(run([response(account),job(),...Array.from({length:60},()=>response({status:'active'}))]),504);
assert.equal(calls.filter(path=>path==='/v1/transcript').length,1);
ok('Bounded job handling refuses arbitrary poll paths, failure and timeouts');
for(const [reply,status] of [
 [response({content:'  '}),422],[response({content:key}),422],[response({content:'가'.repeat(9001)}),413],
 [response({content:'a'.repeat(270000)}),502],[response({error:key},401),503],[response({error:key},403),422],
 [response({error:key},429),429],[response({error:key},500),502],[new Response('private'),502],
 [response({content:'unavailable'},206),422],[new Error('private '+key),502]
]){
 await rejected(run([response(account),reply]),status);assert.equal(calls.length,2);
}
await rejected(run([],base,{signal:AbortSignal.abort()}),502);assert.equal(calls.length,0);
ok('Provider errors and invalid text remain private, no retries, no silent truncation');
const login=()=>new Response(null,{status:302,headers:{location:'/accounts/login/'}});
const lookup=second=>fetchReel(canonical,async url=>url===canonical?login():second(),{publicReader:async()=>undefined});
await assert.rejects(lookup(login),e=>e.status===422&&e.loginPage===true);
for(const block of [()=>new Response(null,{status:403}),()=>new Response(null,{status:429}),
 ()=>new Response('<title>Challenge</title>',{headers:{'content-type':'text/html'}})])
 await assert.rejects(lookup(block),e=>e.status===422&&!e.loginPage&&!e.speechFallback);
ok('Separate a generic sign-in interstitial from explicit denial, challenge or rate limit');
assert.equal(pastedTranscript('[00:00] 오늘은 [00:01] 어디로 [00:02] 가요?'),'오늘은 어디로 가요?');
assert.equal(pastedTranscript('오후 [13:00] 만나요.'),'');
ok('Web export inline timestamps removed only for a recognized transcript');
