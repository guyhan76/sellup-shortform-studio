import {boundedBlob,tracksForVideo} from '/import-tools.mjs';
const $=id=>document.getElementById(id);
const params=new URLSearchParams(location.hash.slice(1));
const nonce=params.get('nonce'),videoId=params.get('video');
const scope='https://www.googleapis.com/auth/youtube.force-ssl';
const endpoint='https://youtube.googleapis.com/youtube/v3/captions';
const button=$('connect');
let stopped=false,request=null;
function close(){
 stopped=true;request?.abort();button.onclick=null;window.close();
}
$('cancel').onclick=close;
document.addEventListener('keydown',e=>{if(e.key==='Escape')close()});
function show(message,label,action){
 if(stopped)return;
 $('status').textContent=message;
 button.textContent=label;button.disabled=!action;button.onclick=action||null;
}
async function service(url,token){
 request?.abort();request=new AbortController();
 const response=await fetch(url,{headers:{Authorization:'Bearer '+token},credentials:'omit',redirect:'error',
  cache:'no-store',signal:AbortSignal.any([request.signal,AbortSignal.timeout(20000)])});
 if(response.status===403)throw Error('자막 편집 권한과 YouTube API 설정 또는 사용 한도를 확인하세요.');
 if(response.status===404)throw Error('영상이나 자막을 찾을 수 없습니다.');
 if(!response.ok)throw Error('Google 계정과 연결 상태를 확인하세요.');
 return response;
}
async function init(){
 if(!window.opener||!/^[a-f0-9-]{36}$/.test(nonce||'')||!/^[\w-]{11}$/.test(videoId||''))throw Error();
 const config=await fetch('/api/reference/connections',{signal:AbortSignal.timeout(10000),cache:'no-store'});
 if(!config.ok)throw Error();
 const {youtubeClientId:client_id}=await config.json();
 if(!client_id)throw Error();
 await new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  const timer=setTimeout(reject,15000);
  script.onload=()=>{clearTimeout(timer);resolve()};script.onerror=()=>{clearTimeout(timer);reject()};
  script.src='https://accounts.google.com/gsi/client';document.head.append(script);
 });
 const oauth=google.accounts.oauth2;
 const retry=message=>{
  $('choices').hidden=true;$('tracks').replaceChildren();
  show(message,'다시 연결',authorize);
 };
 function failed(error){
  retry(error.name==='Error'?error.message:'연결이 원활하지 않습니다. 다시 연결하거나 파일을 선택하세요.');
 }
 async function captions(r){
  if(stopped)return;
  if(r.error||!r.access_token||!oauth.hasGrantedAllScopes(r,scope))return retry('Google 계정의 동의가 필요합니다.');
  show('영상에 등록된 자막을 확인하고 있습니다.','목록 확인 중…');
  try{
   const url=new URL(endpoint);url.searchParams.set('part','snippet');url.searchParams.set('videoId',videoId);
   url.searchParams.set('fields','items(id,snippet(videoId,language,trackKind,name,status,isDraft))');
   const response=await service(url,r.access_token);
   const tracks=tracksForVideo((await response.json()).items,videoId);
   if(stopped)return;
   if(!tracks.length)return retry('사용할 자막이 없습니다. 영상이나 자막 파일을 선택하세요.');
   $('tracks').replaceChildren(...tracks.map(t=>new Option(t.title,t.id)));
   $('choices').hidden=false;
   show('선택한 자막을 대사로 가져옵니다. AI를 호출하지 않습니다.','자막 가져오기',async()=>{
    const id=$('tracks').value;
    if(stopped||!tracks.some(t=>t.id===id))return;
    $('choices').hidden=true;
    show('선택한 자막을 확인하고 있습니다.','가져오는 중…');
    try{
     const track=await service(endpoint+'/'+encodeURIComponent(id)+'?tfmt=vtt',r.access_token);
     const blob=await boundedBlob(track,1024*1024,'text/vtt');
     if(stopped||!window.opener||window.opener.closed)return close();
     window.opener.postMessage({type:'studio-youtube-reference',nonce,videoId,format:'vtt',blob},location.origin);
     close();
    }catch(e){failed(e)}
   });
  }catch(e){failed(e)}
 }
 const client=oauth.initTokenClient({client_id,scope,include_granted_scopes:false,callback:captions,
  error_callback:()=>retry('계정 연결을 취소했거나 팝업이 차단됐습니다.')});
 function authorize(){
  show('Google 계정에서 권한을 확인하세요.','승인 대기 중…');
  try{client.requestAccessToken({prompt:'consent'})}catch{retry('Google 계정 연결 창을 열 수 없습니다.')}
 }
 show('영상 ID · '+videoId,'Google 계정 연결',authorize);
}
init().catch(()=>show('관리자 로그인과 자막 연결 설정을 확인하세요.','다시 시도',()=>location.reload()));
