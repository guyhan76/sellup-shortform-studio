// Only this admin-only popup loads Google libraries. Tokens are kept in a local closure,
// never transmitted to Studio, persisted in storage, or included in a postMessage.
import { selectedDriveLink } from '/drive-selection.mjs';
const scope='https://www.googleapis.com/auth/drive.file';
const params=new URLSearchParams(location.hash.slice(1));const nonce=params.get('nonce'),kind=params.get('kind');
const status=document.querySelector('#status'),choose=document.querySelector('#choose');
const state=document.querySelector('#state'),stateTitle=document.querySelector('#state-title'),label=document.querySelector('#choose-label');
const types={folder:['공유 폴더 선택','원본 또는 완성본을 보관한 Google Drive 폴더를 선택하세요.','Drive에서 폴더 선택'],video:['영상 파일 선택','검수 또는 납품할 영상 파일을 선택하세요.','Drive에서 영상 선택'],file:['파일 선택','연결할 파일을 선택하거나 업로드하세요.','Drive에서 파일 선택'],any:['자료 선택','파일 또는 폴더를 선택하세요.','Drive에서 자료 선택']};
const [title,description,buttonText]=types[kind]||['Google Drive 연결','관리센터에서 다시 연결해 주세요.','Drive 열기'];
document.querySelector('#picker-title').textContent=title;
document.querySelector('#description').textContent=description;
const say=(s,phase='error',heading='연결을 확인해 주세요',enabled=false,buttonLabel=buttonText)=>{
 state.dataset.state=phase;stateTitle.textContent=heading;status.textContent=s;choose.disabled=!enabled;label.textContent=buttonLabel;
};
const ready=(message='Google 계정 승인 후 자료를 선택할 수 있습니다.')=>say(message,'ready','선택 준비 완료',true);
const retry=(message)=>say(message,'error','다시 시도해 주세요',true);
let activePicker=null;
function closePopup(){activePicker?.dispose();window.close()}
document.querySelector('#close').addEventListener('click',closePopup);
document.querySelector('#cancel').addEventListener('click',closePopup);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!activePicker){e.preventDefault();closePopup()}});

function load(src){return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=src;s.onload=resolve;s.onerror=()=>reject(Error('Google 연결 모듈을 불러오지 못했습니다.'));document.head.append(s)})}
async function init(){
 if(!window.opener||!['folder','file','video','any'].includes(kind)||!nonce||!/^[a-f0-9-]{20,80}$/.test(nonce))throw Error('관리센터의 Drive 선택 버튼으로 다시 열어 주세요.');
 const r=await fetch('/api/drive-config',{credentials:'same-origin'});if(!r.ok)throw Error('관리자 로그인과 Drive 설정이 필요합니다.');const config=await r.json();if(!config.enabled)throw Error('Google Drive 연동 설정이 아직 없습니다. 링크 직접 입력을 이용해 주세요.');
 await Promise.all([load('https://apis.google.com/js/api.js'),load('https://accounts.google.com/gsi/client')]);
 await new Promise((resolve,reject)=>gapi.load('picker',{callback:resolve,onerror:reject,timeout:15000,ontimeout:reject}));
 function openPicker(token){
  let picker;
  const view=new google.picker.DocsView(google.picker.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(kind==='folder'||kind==='any');
  if(kind==='folder')view.setMimeTypes('application/vnd.google-apps.folder');
  const builder=new google.picker.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(config.apiKey).setAppId(config.appId).setOrigin(location.origin).setCallback(async result=>{
   if(result.action===google.picker.Action.CANCEL){picker?.dispose();activePicker=null;ready('선택을 취소했습니다. 다시 선택할 수 있습니다.');return;}
   if(result.action==='error'){picker?.dispose();activePicker=null;retry('Drive 연결 오류가 발생했습니다. 다시 시도해 주세요.');return;}
   if(result.action!==google.picker.Action.PICKED)return;
   say('선택한 자료의 연결 가능 여부를 확인하고 있습니다.','busy','자료 확인 중',false,'확인 중…');
   try{const item=result.docs?.[0];if(!item||!item.id||!/^[A-Za-z0-9_-]{1,200}$/.test(item.id))throw Error('파일을 다시 선택하세요.');
    const endpoint=new URL('https://www.googleapis.com/drive/v3/files/'+item.id);endpoint.searchParams.set('fields','id,name,mimeType,trashed,webViewLink,resourceKey');endpoint.searchParams.set('supportsAllDrives','true');
    const headers={Authorization:'Bearer '+token};if(item.resourceKey&&/^[A-Za-z0-9_-]{1,200}$/.test(item.resourceKey))headers['X-Goog-Drive-Resource-Keys']=item.id+'/'+item.resourceKey;
    const response=await fetch(endpoint,{headers,redirect:'error',cache:'no-store'});if(!response.ok)throw Error('선택한 자료의 접근 권한을 확인하지 못했습니다.');const file=await response.json();const url=selectedDriveLink(file,kind,item.id);
    window.opener.postMessage({type:'studio-drive-selection',nonce,url},location.origin);picker?.dispose();activePicker=null;say('관리센터에 링크를 전달했습니다.','success','자료 연결 완료',false,'선택 완료');window.close();
   }catch(e){picker?.dispose();activePicker=null;retry(e.message||'파일 확인에 실패했습니다.');}
  });
  if(kind!=='folder')builder.addView(new google.picker.DocsUploadView().setIncludeFolders(true));
  picker=builder.build();activePicker=picker;picker.setVisible(true);say('Google Drive에서 연결할 자료를 선택하세요.','busy','자료 선택 중',false,'선택 중…');
 }
 const client=google.accounts.oauth2.initTokenClient({client_id:config.clientId,scope,include_granted_scopes:false,callback:r=>{
  if(r.error||!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,scope)){retry('Google 계정의 접근 승인이 필요합니다.');return;}
  try{openPicker(r.access_token)}catch{activePicker?.dispose();activePicker=null;retry('Drive 선택 창을 열 수 없습니다.');}
 },error_callback:()=>{retry('Google 로그인 창을 다시 열어 주세요.')}});
 ready();
 choose.onclick=()=>{say('Google 계정에서 접근 권한을 승인해 주세요.','busy','Google 계정 확인 중',false,'계정 확인 중…');try{client.requestAccessToken({prompt:'consent'})}catch{retry('팝업 허용 여부를 확인하세요.')}};
}
init().catch(e=>say(e.message||'Drive 설정을 확인하세요.'));
