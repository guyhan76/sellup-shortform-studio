import {driveSession} from '/document-drive.mjs';
const $=id=>document.getElementById(id);
const clientId=new URLSearchParams(location.hash.slice(1)).get('client');
const scope='https://www.googleapis.com/auth/drive.file';
const locations={raw:'원본',reviewFolder:'수정본',final:'완성본'};
const labels={pending:'저장 대기',folder:'폴더 확인',saved:'저장 완료',busy:'저장 중',waiting:'승인 문서 대기',
 conflict:'변경 충돌',permission:'권한 확인',expired:'재연결 필요',private:'공유 설정 확인',failed:'저장 실패',docs:'문서 권한 확인'};
const hints={
 folder:'거래처 정보에서 원본·수정본·완성본을 각각 다른 전용 폴더로 연결하세요. 다른 거래처의 폴더도 사용할 수 없습니다.',
 conflict:'Drive에서 변경되었거나 파일을 확인할 수 없어 중단했습니다. 원본을 먼저 확인한 뒤 웹 대본을 새 파일로 보관하세요.',
 private:'다른 사용자와 공유된 폴더·문서에는 저장하지 않습니다. 본인 소유의 비공개 폴더를 선택하세요.',
 docs:'Google Docs API 활성화 및 문서 수정 권한을 확인하세요.',
 permission:'이 계정으로 폴더나 파일에 접근할 수 없습니다. 거래처 정보에서 Drive 선택으로 연결한 폴더를 확인하세요.',
 expired:'Google 연결을 갱신하세요.',failed:'웹 저장은 유지됩니다. 연결을 확인한 뒤 다시 시도하세요.'
};
const node=(tag,label,cls='')=>{const e=document.createElement(tag);e.textContent=label;e.className=cls;return e};
function link(title,url){
 const a=node('a',title);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a;
}
function say(s,warn=false){$('status').textContent=s;$('status').className=warn?'issue':''}
async function api(payload){
 const res=await fetch('/api/documents',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({clientId,...payload})});
 if(res.status===401||res.status===403)disconnect();
 const data=await res.json();
 if(!res.ok)throw Error(data.error||'관리자 로그인 상태를 확인하세요.');
 return data;
}
let storeDoc,connectedScope,expires=0,running=false,again=false,ready=false,model,oauth;
function updateUI(){
 $('connect').disabled=!ready||running;
 $('connect').textContent=storeDoc?'자동 저장 중지':'Google 연결 및 자동 저장';
 $('refresh').disabled=running;
}
function disconnect(){storeDoc=null;connectedScope='';expires=0;updateUI()}
function render(){
 const {folders,items}=model;
 $('client').textContent=model.client+' · 대본 자동 저장';
 $('folders').replaceChildren();
 for(const [key,label] of Object.entries(locations)){
  const id=folders[key];
  $('folders').append(id?link(label+' ↗','https://drive.google.com/drive/folders/'+id):node('span',label+' 미연결','tag issue'));
 }
 $('total').textContent='저장 완료 '+items.filter(x=>x.status==='saved').length+' / '+items.length+'건';
 $('items').replaceChildren();
 for(const item of items){
  const {status,fileId,source}=item;
  const card=node('article',''),row=node('div','','row');
  row.append(node('strong',item.label+(source?' · PDF':'')),node('span',labels[status],status==='saved'?'tag ok':hints[status]?'tag issue':'tag'));
  card.append(row,node('small',locations[item.place]+' / '+item.name));
  const actions=node('div','','actions');
  if(fileId){
   const url=source?'https://drive.google.com/file/d/'+fileId+'/view':'https://docs.google.com/document/d/'+fileId;
   actions.append(link(status==='saved'?'열기 ↗':'기존 파일 확인 ↗',source?url:url+'/edit'));
   if(!source&&status==='saved')actions.append(link('DOCX 다운로드',url+'/export?format=docx'));
  }
  if(hints[status]){
   card.append(node('p',hints[status],'issue'));
   if(status!=='folder'){
    const btn=node('button',status==='conflict'?'웹 대본을 새 파일로 저장':'다시 저장');
    btn.disabled=running||!storeDoc;
    btn.onclick=()=>pump(item);actions.append(btn);
   }
  }
  if(actions.childElementCount)card.append(actions);
  $('items').append(card);
 }
 if(!items.length)$('items').append(node('p','아직 저장한 대본이 없습니다. 연결 후 관리센터에서 대본을 저장하세요.'));
}
const params=i=>({id:i.id,key:i.key,scope:model.scope,digest:i.digest,marker:i.marker});
async function save(i,retry){
 const ref=params(i);
 if(i.status==='conflict'){
  if(!confirm('기존 Drive 파일을 그대로 두고 웹 저장본을 새 파일로 연결할까요?'))return;
  await api({...ref,op:'copy',confirmed:true});again=true;return;
 }
 const job=await api({...ref,op:'claim',retry});
 let result;
 try{result=await storeDoc(job)}
 catch(e){
  const code=e.code==='sourceChanged'||Object.hasOwn(hints,e.code)?e.code:'failed';
  result={error:code};
  if(code==='expired')disconnect();
 }
 await api({...ref,op:'finish',lease:job.lease,...result});
}
async function load(){
 model=await api({op:'list'});
 if(storeDoc&&connectedScope!==model.scope){
  disconnect();throw Error('폴더 설정이 바뀌었습니다. 새로고침 후 다시 연결하세요.');
 }
}
async function pump(retry){
 if(running){again=true;return}
 running=true;updateUI();
 try{
  await load();render();
  if(storeDoc&&Date.now()>=expires)disconnect();
  if(!storeDoc){say(ready?'웹에 저장되어 있습니다. Google 연결 후 대기 중인 문서를 저장합니다.':'Google 연결을 준비합니다.');return}
  let targets=retry?model.items.filter(i=>i.id===retry.id&&i.key===retry.key&&i.marker===retry.marker&&i.digest===retry.digest&&i.status===retry.status):model.items.filter(i=>i.status==='pending'||i.status==='expired');
  // A newly saved final Doc may make its PDF ready during this pass.
  for(const i of targets){
   if(!storeDoc||Date.now()>=expires){disconnect();break}
   say(i.label+' 저장 중…');
   await save(i,!!retry||i.status==='expired');
   if(i.place==='final'&&!i.source)again=true;
  }
  if(targets.length)await load();
  const issues=model.items.filter(i=>hints[i.status]).length;
  say(!storeDoc?'Google에 다시 연결해 주세요.':issues?'자동 저장 연결 중 · 확인할 문서 '+issues+'건':'자동 저장 연결 중 · 창을 닫으면 자동 저장이 멈춥니다.',!!issues||!storeDoc);
 }catch(e){say(e.message||'저장 목록을 확인할 수 없습니다.',true)}
 finally{
  running=false;updateUI();if(model)render();
  if(again){again=false;if(storeDoc)setTimeout(()=>pump(),250)}
 }
}
async function init(){
 if(!clientId)throw Error('자료실에서 거래처를 선택해 주세요.');
 await pump();
 if(!model)return;
 const response=await fetch('/api/drive-config');
 const config=response.ok?await response.json():null;
 if(!config?.enabled)throw Error('관리자 로그인과 Google Drive 연동 설정을 확인하세요.');
 await new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';
  script.onload=resolve;script.onerror=()=>reject(Error('Google 연결 모듈을 불러오지 못했습니다. 새로고침해 주세요.'));
  document.head.append(script);
 });
 const failed=()=>{say('Google 연결이 취소되었거나 권한이 없습니다. 웹 저장은 유지됩니다.',true);disconnect()};
 oauth=google.accounts.oauth2.initTokenClient({client_id:config.clientId,scope,include_granted_scopes:false,error_callback:failed,callback:r=>{
  if(r.error||!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,scope))return failed();
  storeDoc=driveSession(r.access_token);expires=Date.now()+Math.max(0,Number(r.expires_in||3600)-45)*1000;
  pump();
 }});
 ready=true;updateUI();say('연결 전 · 저장할 거래처와 폴더를 확인하세요.');
 $('connect').onclick=()=>{
  if(storeDoc){disconnect();render();say('자동 저장이 중지됐습니다.');return}
  connectedScope=model.scope;
  $('connect').disabled=true;say('Google 계정에서 접근을 승인하세요.');
  try{oauth.requestAccessToken({prompt:'select_account'})}catch{failed()}
 };
}
$('refresh').onclick=()=>pump();
$('close').onclick=()=>{disconnect();window.close()};
if('BroadcastChannel' in window){
 const channel=new BroadcastChannel('studio-script-sync');
 channel.onmessage=event=>{if(event.data==='logout'){disconnect();location.reload()}else if(storeDoc&&event.data==='changed')pump()};
}
setInterval(()=>{if(storeDoc&&!running)pump()},45000);
window.addEventListener('pagehide',()=>disconnect());
init().catch(e=>say(e.message,true));
