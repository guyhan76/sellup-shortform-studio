import {kinds,accepted,fileInfo} from './client-file-formats.mjs';
import {archiveDrive} from './client-file-drive.mjs';

const $=id=>document.getElementById(id);
const clientId=new URLSearchParams(location.hash.slice(1)).get('client');
const scope='https://www.googleapis.com/auth/drive.file';
const size=n=>n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB';
const dateOf=ts=>new Date(ts+32400000).toISOString().slice(0,10);
const node=(tag,text,cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n};
const button=(text,fn)=>{const b=node('button',text,'small');b.type='button';b.onclick=fn;return b};
const say=(s,warn=false)=>{$('status').textContent=s;$('status').className=warn?'warn':''};
const error=e=>say(e.name==='TimeoutError'?'연결 시간이 초과되었습니다. 같은 파일로 다시 시도하세요.':e.message||'다시 시도하세요.',true);
let model,root,kind='business',chosen=[],editing,locked=false,drive,expires=0,oauth,resolveAuth,rejectAuth,config,pickerReady=false;
const dayLabel=()=>kind==='business'?'수신일':'발송일';
function forget(){drive=null;expires=0}
async function api(body){
 const r=await fetch('/api/client-files',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',
  body:JSON.stringify({...body,clientId})});
 if([401,403].includes(r.status)){forget();$('workspace').hidden=true}
 const result=await r.json();
 if(!r.ok)throw Error(result.error||'등록 내용을 확인하세요.');
 return result;
}
function authorize(){
 if(drive&&expires>Date.now())return Promise.resolve(drive);
 if(!oauth)throw Error('Google 연결 설정을 확인하세요.');
 return new Promise((resolve,reject)=>{
  resolveAuth=resolve;rejectAuth=reject;
  oauth.requestAccessToken({prompt:'select_account'});
 });
}
function controls(){
 for(const id of ['parent','pick'])$(id).disabled=locked||!oauth||!pickerReady;
 for(const id of ['local','clear','memo','day','reload','editSave','cancelEdit'])$(id).disabled=locked;
 $('save').disabled=locked||!oauth||!root||!chosen.length;
 document.querySelectorAll('#kinds button,#list button').forEach(b=>b.disabled=locked);
}
async function work(fn){
 if(locked)return;
 locked=true;controls();say('');
 try{await fn()}catch(e){if(e.expired)forget();error(e)}
 finally{locked=false;controls()}
}
function draw(){
 $('name').textContent=model.name+' · 거래처 서류';
 $('note').textContent='고객 포털에 공개되지 않습니다. 거래처 폴더는 비공개로 유지하세요.';
 $('workspace').hidden=false;
 if(model.parentId)root={id:model.parentId,name:model.parentName};
 $('path').textContent=(root?.name||'거래처 폴더')+' / 관리서류';
 $('pathHint').textContent=model.parentId?'이 거래처의 서류를 한 폴더에 보관합니다.':root?'처음 저장할 때 접근 가능한 관리서류 폴더를 찾고, 없으면 만듭니다.':'숏폼대행 안에서 거래처명 폴더를 선택하세요.';
 $('parent').hidden=!!model.parentId;
 $('parent').textContent=root?'폴더 다시 선택':'거래처 폴더 선택';
 $('folder').hidden=!model.items.some(x=>x.saved);
 if(!$('folder').hidden)$('folder').href='https://drive.google.com/drive/folders/'+model.folderId;
 $('kinds').replaceChildren();
 for(const [k,label] of Object.entries(kinds)){
  const b=button(label,()=>{
   if(kind===k)return;
   if(chosen.length&&!confirm('저장하지 않은 파일 선택을 취소할까요?'))return;
   kind=k;clear();draw();say('');
  });
  b.className='';b.dataset.kind=k;b.setAttribute('aria-pressed',String(kind===k));b.append(node('strong',model.counts[k]+'건'));$('kinds').append(b);
 }
 $('direction').textContent=kind==='business'?'거래처에서 수신':'셀업랩스 작성';
 $('dayLabel').textContent=dayLabel();
 $('local').accept=accepted(kind);
 $('uploadTitle').textContent=kinds[kind]+' 등록';
 $('formats').textContent=(kind==='business'?'이미지 · PDF':'이미지 · PDF · 한글 · Word · PowerPoint · Excel')+' · 파일당 50MB';
 $('listTitle').textContent='보관 목록 '+model.counts[kind]+'건';
 const list=$('list');list.replaceChildren();
 const rows=model.items.filter(x=>x.kind===kind).sort((a,b)=>(b.saved||b.created)-(a.saved||a.created));
 if(!rows.length)list.append(node('p','등록한 '+kinds[kind]+' 파일이 없습니다.','empty'));
 for(const row of rows){
  const article=node('article',''),left=node('div',''),actions=node('div','','actions');
  left.append(node('b',row.name),node('small',[row.day?dayLabel()+' '+row.day:'',row.saved?'등록일 '+dateOf(row.saved):'등록 미완료',size(row.size)].filter(Boolean).join(' · ')));
  if(row.memo)left.append(node('p',row.memo));
  if(row.saved){
   const a=node('a','파일 열기 ↗','small');a.href='https://drive.google.com/file/d/'+row.id+'/view';a.target='_blank';a.rel='noopener noreferrer';
   actions.append(button('정보 수정',()=>edit(row)),a);
  }else{
   left.append(node('p','이미 업로드했다면 저장을 확인하세요. 업로드 전이라면 같은 파일을 다시 선택하세요.','warn'));
   actions.append(button('저장 확인',()=>work(async()=>{
    const session=await authorize();
    await session.verify(model,row,api);await refresh();say('보관을 확인했습니다.');
   })));
  }
  article.append(left,actions);list.append(article);
 }
 controls();
}
async function refresh(){model=await api({op:'list'});draw()}
function clear(){
 chosen=[];$('local').value='';$('submit').reset();$('submit').hidden=true;$('selection').replaceChildren();controls();
}
function choose(files){
 if(!files.length||locked&&files instanceof FileList)return;
 try{
  for(const f of files)fileInfo(kind,f.name,f.size);
  chosen=Array.from(files);
  $('selection').replaceChildren(...chosen.map(f=>node('p',f.name+' · '+size(f.size))));
  $('submit').hidden=false;
  say(!root?'먼저 거래처 폴더를 선택하세요.':'');
 }catch(e){clear();error(e)}
 controls();
}
function edit(row){
 editing=row;$('editDay').value=row.day;$('editMemo').value=row.memo;
 $('editName').textContent=row.name;$('editDayLabel').textContent=dayLabel();$('editError').textContent='';$('edit').showModal();
}
$('editForm').onsubmit=async e=>{
 e.preventDefault();const row=editing;$('editSave').disabled=true;
 try{
  await api({op:'edit',record:row.record,revision:row.revision,day:$('editDay').value,memo:$('editMemo').value});
  $('edit').close();await refresh();say('서류 정보를 수정했습니다.');
 }catch(e){$('editError').textContent=e.message}
 finally{$('editSave').disabled=false}
};
$('cancelEdit').onclick=()=>$('edit').close();
$('clear').onclick=()=>{clear();say('')};
$('local').onchange=ev=>{choose(ev.target.files);ev.target.value=''};
$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('drag')};
$('drop').ondragleave=()=>$('drop').classList.remove('drag');
$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('drag');if(!locked)choose(e.dataTransfer.files)};
$('reload').onclick=()=>work(refresh);
$('submit').onsubmit=ev=>{
 ev.preventDefault();
 work(async()=>{
  if(!chosen.length||!root)throw Error('거래처 폴더와 파일을 선택하세요.');
  const session=await authorize(),details={day:$('day').value,memo:$('memo').value};
  let saved=0,duplicate=0;
  const total=chosen.length;
  try{
   while(chosen.length){
    say((saved+duplicate+1)+' / '+total+' · '+chosen[0].name+' 보관 중…');
    const result=await session.save(chosen[0],kind,details,api,model,root.id);
    if(result.duplicate)duplicate++;else saved++;
    chosen.shift();await refresh();
   }
   clear();say(saved+'건 보관 완료'+(duplicate?' · 같은 파일 '+duplicate+'건 제외':''));
  }catch(e){
   if(chosen.length)choose(chosen);else clear();
   await refresh().catch(()=>{});throw e;
  }
 });
};
function picker(token,folders){
 return new Promise((resolve,reject)=>{
  const view=new google.picker.DocsView(google.picker.ViewId.DOCS).setIncludeFolders(true).setSelectFolderEnabled(folders);
  if(folders)view.setMimeTypes('application/vnd.google-apps.folder');
  const p=new google.picker.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(config.apiKey)
   .setAppId(config.appId).setOrigin(location.origin).setCallback(res=>{
    if(res.action===google.picker.Action.PICKED){p.dispose();resolve(res.docs[0])}
    if(res.action===google.picker.Action.CANCEL){p.dispose();resolve(null)}
    if(res.action==='error'){p.dispose();reject(Error('Drive 선택 창을 다시 열어 주세요.'))}
   }).build();
  p.setVisible(true);
 });
}
function select(folders){
 return work(async()=>{
  const session=await authorize();
  const item=await session.pick(folders);
  if(!item)return;
  if(folders){
   const parent=await session.parentFor(item.id,model);
   root={id:parent.id,name:parent.name};draw();say('선택한 거래처 폴더를 확인한 뒤 저장하세요.');
  }else{
   say('선택한 파일을 확인하고 있습니다.');
   const file=await session.importFile(item,kind);
   choose([file]);
  }
 });
}
$('parent').onclick=()=>select(true);
$('pick').onclick=()=>select(false);
function load(src){
 return new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src=src;
  script.onload=resolve;script.onerror=()=>reject(Error('Google 연결 모듈을 불러오지 못했습니다.'));
  document.head.append(script);
 });
}
async function prepareFormCopy(){
 const args=new URLSearchParams(location.hash.slice(1));
 if(!args.has('form'))return;
 const res=await fetch('/api/business-forms',{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({op:'word',clientId,id:args.get('form'),version:Number(args.get('version'))})});
 const file=await res.json();
 if(!res.ok||!file.final||!Object.hasOwn(kinds,file.type))throw Error(file.error||'확정된 문서만 보관할 수 있습니다.');
 const bytes=Uint8Array.from(atob(file.bytes),c=>c.charCodeAt(0));
 kind=file.type;draw();choose([new File([bytes],file.name,{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'})]);
 $('memo').value='서식자료 · '+file.name;
 say(root?'확정본을 불러왔습니다. 폴더를 확인한 뒤 비공개 저장을 누르세요.':'확정본을 불러왔습니다. 거래처 폴더를 선택한 뒤 비공개 저장을 누르세요.');
}
async function init(){
 if(!clientId)throw Error('거래처 목록에서 서류 관리를 열어 주세요.');
 await refresh();
 await prepareFormCopy();
 const res=await fetch('/api/drive-config');config=await res.json();
 if(!res.ok||!config.enabled)throw Error('관리자 로그인과 Google Drive 설정을 확인하세요.');
 await Promise.all([load('https://accounts.google.com/gsi/client'),load('https://apis.google.com/js/api.js')]);
 const failed=()=>{forget();rejectAuth?.(Error('계정 연결을 취소했거나 권한이 없습니다. 다시 선택하세요.'))};
 oauth=google.accounts.oauth2.initTokenClient({client_id:config.clientId,scope,include_granted_scopes:false,error_callback:failed,callback:r=>{
  if(!r.access_token||r.error||!google.accounts.oauth2.hasGrantedAllScopes(r,scope))return failed();
  const token=r.access_token;
  drive={...archiveDrive(token),pick:folders=>picker(token,folders)};
  expires=Date.now()+Math.max(0,Number(r.expires_in||3600)-45)*1000;
  resolveAuth(drive);
 }});
 await new Promise((resolve,reject)=>gapi.load('picker',{callback:resolve,onerror:()=>reject(Error('Drive에 다시 연결하세요.')),timeout:15000,ontimeout:()=>reject(Error('Drive 선택 연결 시간이 초과되었습니다.'))}));
 pickerReady=true;controls();
}
if('BroadcastChannel' in window){
 const channel=new BroadcastChannel('studio-script-sync');
 channel.onmessage=event=>{if(event.data==='logout'){forget();location.replace('/')}}
}
window.addEventListener('pagehide',forget);
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
init().catch(error);
