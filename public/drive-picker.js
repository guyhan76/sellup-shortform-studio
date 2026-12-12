// Only this admin-only popup loads Google libraries. Tokens are kept in a local closure,
// never transmitted to Studio, persisted in storage, or included in a postMessage.
import { selectedDriveLink } from '/drive-selection.mjs';
const scope='https://www.googleapis.com/auth/drive.file';
const params=new URLSearchParams(location.hash.slice(1));const nonce=params.get('nonce'),kind=params.get('kind');
const status=document.querySelector('#status'),choose=document.querySelector('#choose');
const say=s=>{status.textContent=s};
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
   if(result.action===google.picker.Action.CANCEL){picker?.dispose();choose.disabled=false;say('선택을 취소했습니다.');return;}
   if(result.action!==google.picker.Action.PICKED)return;
   try{const item=result.docs?.[0];if(!item||!item.id||!/^[A-Za-z0-9_-]{1,200}$/.test(item.id))throw Error('파일을 다시 선택하세요.');
    const endpoint=new URL('https://www.googleapis.com/drive/v3/files/'+item.id);endpoint.searchParams.set('fields','id,name,mimeType,trashed,webViewLink,resourceKey');endpoint.searchParams.set('supportsAllDrives','true');
    const headers={Authorization:'Bearer '+token};if(item.resourceKey&&/^[A-Za-z0-9_-]{1,200}$/.test(item.resourceKey))headers['X-Goog-Drive-Resource-Keys']=item.id+'/'+item.resourceKey;
    const response=await fetch(endpoint,{headers,redirect:'error',cache:'no-store'});if(!response.ok)throw Error('선택한 자료의 접근 권한을 확인하지 못했습니다.');const file=await response.json();const url=selectedDriveLink(file,kind,item.id);
    window.opener.postMessage({type:'studio-drive-selection',nonce,url},location.origin);picker?.dispose();window.close();
   }catch(e){picker?.dispose();choose.disabled=false;say(e.message||'파일 확인에 실패했습니다.');}
  });
  if(kind!=='folder')builder.addView(new google.picker.DocsUploadView().setIncludeFolders(true));
  picker=builder.build();picker.setVisible(true);
 }
 const client=google.accounts.oauth2.initTokenClient({client_id:config.clientId,scope,include_granted_scopes:false,callback:r=>{
  if(r.error||!r.access_token||!google.accounts.oauth2.hasGrantedAllScopes(r,scope)){choose.disabled=false;say('Google 접근 승인이 필요합니다.');return;}
  try{openPicker(r.access_token)}catch{choose.disabled=false;say('Drive 선택 창을 열 수 없습니다.');}
 },error_callback:()=>{choose.disabled=false;say('Google 로그인 창을 다시 열어 주세요.')}});
 choose.disabled=false;say(kind==='folder'?'거래처에 공유할 정확한 폴더를 선택하세요.':'파일을 선택하거나 업로드할 수 있습니다. 업로드 위치와 고객별 공유 권한을 반드시 확인하세요.');
 choose.onclick=()=>{choose.disabled=true;try{client.requestAccessToken({prompt:'consent'})}catch{choose.disabled=false;say('팝업 허용 여부를 확인하세요.')}};
}
init().catch(e=>say(e.message||'Drive 설정을 확인하세요.'));
