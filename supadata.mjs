import {setTimeout as wait} from 'node:timers/promises';
import {parseReferenceLink} from './public/link-tools.mjs';

const origin='https://api.supadata.ai/v1';
class SpeechError extends Error {}
const fail=(status,message)=>{throw Object.assign(new SpeechError(message),{status})};
const unavailable='릴스 대사를 받지 못했습니다. 공개 범위와 음성을 확인하세요.';
const interrupted='변환 결과를 확인하지 못했습니다. 중복 요청을 막기 위해 재시도하지 않았습니다.';

export function speechReady(env=process.env){
 return /^[\x21-\x7e]{1,512}$/.test(env.SUPADATA_API_KEY?.trim()||'');
}

// Neither provider payloads nor arbitrary error messages belong in the response or logs.
async function readJSON(response){
 if(![200,202].includes(response.status)){
  await response.body?.cancel();
  if(response.status===401)fail(503,'Supadata 키를 확인하세요.');
  if(response.status===429)fail(429,'Supadata의 무료 한도 또는 요청 횟수를 확인하세요.');
  if(response.status===206||response.status===403||response.status===404)fail(422,unavailable);
  fail(502,interrupted);
 }
 if(!/^application\/json\b/i.test(response.headers.get('content-type')||'')){
  await response.body?.cancel();fail(502,interrupted);
 }
 const chunks=[];let size=0;
 for await(const chunk of response.body){
  size+=chunk.length;
  if(size>256*1024)fail(502,interrupted);
  chunks.push(chunk);
 }
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// Accept only explicitly free names. Numeric limits alone do not prove the plan is free.
// Only a short plan label and credit numbers may be shown on configuration errors.
function freeAccount(raw,status,key){
 const account=raw?.plan!==undefined?raw:raw?.data;
 const plan=account?.plan;
 const name=typeof plan==='string'?plan:plan?.name;
 const max=account?.maxCredits,used=account?.usedCredits;
 const label=typeof name==='string'?name.trim():'';
 const normalized=label.toLowerCase().replace(/[_-]+/g,' ').replace(/\s+/g,' ');
 const free=/^free(?: plan| tier)?(?: \(?100 credits?(?:\/month)?\)?)?$/.test(normalized);
 if(status!==200||!free){
  const safeLabel=/^[a-zA-Z][a-zA-Z0-9 ()_./-]{0,36}$/.test(label)&&!label.includes(key)&&!/[a-f\d]{10}/i.test(label);
  const detail=safeLabel?label:('형식 '+(name===undefined?typeof plan:typeof name));
  const limit=Number.isSafeInteger(max)?' · 한도 '+max:'';
  fail(403,'Supadata 무료 요금제를 확인할 수 없습니다 ('+detail+limit+'). 릴스를 전송하지 않았습니다.');
 }
 if(!Number.isSafeInteger(max)||!Number.isSafeInteger(used)||used<0||max-used<2)
  fail(429,'Supadata 무료 잔여량을 확인하세요. 릴스를 전송하지 않았습니다.');
}

export async function reelSpeech(input,{env=process.env,fetcher=fetch,pause=wait,signal}={}){
 const link=parseReferenceLink(input?.url);
 if(input?.consent!==true||link?.platform!=='instagram'||!link.url.includes('/reel/'))
  fail(400,'공개 릴스 주소와 전송 동의를 확인하세요.');
 if(!speechReady(env))fail(503,'Supadata 무료 계정 연결이 필요합니다.');
 const timeout=AbortSignal.timeout(130000);
 const stop=signal?AbortSignal.any([signal,timeout]):timeout;
 const key=env.SUPADATA_API_KEY.trim();
 async function request(path){
  let response;
  try{
   stop.throwIfAborted();
   response=await fetcher(origin+path,{
    signal:stop,headers:{Accept:'application/json','x-api-key':key},
    redirect:'error',credentials:'omit',cache:'no-store'
   });
  }catch{fail(502,interrupted)}
  try{return {status:response.status,data:await readJSON(response)}}
  catch(e){if(e instanceof SpeechError)throw e;fail(502,interrupted)}
 }
 async function delay(ms){
  try{await pause(ms,undefined,{signal:stop})}catch{fail(504,interrupted)}
 }
 const {data:account,status}=await request('/me');
 freeAccount(account,status,key);
 // Space requests on the Free plan. Submit only once, even on a network timeout.
 await delay(1100);
 const query=new URLSearchParams({url:link.url,text:'true',mode:'auto'});
 const start=await request('/transcript?'+query);
 let data=start.data;
 if(start.status===202){
  const job=data?.jobId;
  if(typeof job!=='string'||!/^[a-zA-Z0-9_-]{1,128}$/.test(job))fail(502,interrupted);
  for(let i=0;i<60;i++){
   await delay(2000);
   ({data}=await request('/transcript/'+job));
   if(data?.status==='completed')break;
   if(data?.status==='failed')fail(422,unavailable);
   if(!['active','queued'].includes(data?.status))fail(502,interrupted);
  }
  if(data?.status!=='completed')fail(504,interrupted);
 }
 const spoken=typeof data?.content==='string'?data.content.trim():'';
 if(!spoken||!/[0-9\p{L}]/u.test(spoken)||spoken.includes(key))fail(422,unavailable);
 if(spoken.length>9000)fail(413,'대사가 9,000자를 넘습니다. 필요한 부분만 직접 입력하세요.');
 return {kind:'transcript',spoken,provider:'supadata'};
}
