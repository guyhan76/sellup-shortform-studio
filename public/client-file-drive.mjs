import {kinds,limit,fileInfo,inspect} from './client-file-formats.mjs';

const base='https://www.googleapis.com/drive/v3/files';
const upload='https://www.googleapis.com/upload/drive/v3/files';
const fields='id,name,mimeType,size,sha256Checksum,parents,trashed,ownedByMe,shared,appProperties,capabilities(canAddChildren)';
const folderMime='application/vnd.google-apps.folder';
const json={'Content-Type':'application/json; charset=UTF-8'};
const stop=message=>{throw Error(message)};
const valid=id=>{if(!/^[\w-]{1,200}$/.test(id||''))stop('Drive 식별자를 확인하세요.');return id};
const checkPrivate=f=>{
 if(!f||f.shared!==false||f.ownedByMe!==true||f.trashed!==false)
  stop('본인 소유의 비공개 서류 폴더와 파일만 사용할 수 있습니다. Drive 공유 설정과 휴지통을 확인하세요.');
};
export function archiveDrive(token,network=fetch){
 async function call(url,options={},optional=false){
  const response=await network(url,{...options,credentials:'omit',redirect:'error',cache:'no-store',
   signal:AbortSignal.timeout(120000),headers:{...options.headers,Authorization:'Bearer '+token}});
  if(optional&&response.status===404)return null;
  if(response.status===401)throw Object.assign(Error('Google 연결이 만료되었습니다. 다시 시도하세요.'),{expired:true});
  if(response.status===403||response.status===404)stop('서류 보관 계정과 파일 접근 권한을 확인하세요.');
  if(response.status===409)stop('다른 저장이 진행됐습니다. 새로고침 후 다시 확인하세요.');
  if(!response.ok)stop('Drive 저장을 마치지 못했습니다. 용량과 연결 상태를 확인하고 다시 시도하세요.');
  return response;
 }
 async function read(id,optional=false){
  const response=await call(base+'/'+valid(id)+'?fields='+fields,{},optional);
  return response?response.json():null;
 }
 async function parentFor(id,box){
  const parent=await read(id);
  checkPrivate(parent);
  if(parent.mimeType!==folderMime||parent.id!==id||!parent.capabilities?.canAddChildren||parent.name==='관리서류'||box.contentFolders.includes(id))
   stop('원본·수정본·완성본·관리서류가 들어갈 거래처 상위 폴더를 선택하세요.');
  for(const folderId of box.contentFolders){
   const other=await read(folderId,true);
   if(other?.parents?.length&&!other.parents.includes(id))stop('선택한 폴더가 이 거래처의 원본·수정본·완성본 상위 폴더와 다릅니다.');
  }
  return parent;
 }
 async function existingFolder(parent){
  const q="'"+valid(parent.id)+"' in parents and name='관리서류' and mimeType='"+folderMime+"' and trashed=false";
  const query=new URLSearchParams({q,fields:'nextPageToken,incompleteSearch,files('+fields+')',spaces:'drive',pageSize:'2'});
  const result=await (await call(base+'?'+query)).json();
  if(result.nextPageToken||result.incompleteSearch||!Array.isArray(result.files)||result.files.length>1)
   stop('관리서류 폴더가 여러 개이거나 목록이 불완전합니다. Drive에서 확인하세요.');
  const match=result.files[0];
  if(match){
   checkPrivate(match);
   if(match.appProperties?.studioArchive||!match.capabilities?.canAddChildren)stop('기존 관리서류 폴더 연결을 확인하세요.');
  }
  return match?.id;
 }
 async function folderFor(box,allowCreate){
  const id=valid(box.folderId);
  let folder=await read(id,allowCreate);
  if(!folder&&allowCreate&&!box.items.some(x=>x.saved)){
   const meta={id,mimeType:folderMime,name:'관리서류',parents:[box.parentId],
    appProperties:{studioArchive:box.marker}};
   folder=await (await call(base+'?fields='+fields,{method:'POST',headers:json,body:JSON.stringify(meta)})).json();
  }
  checkPrivate(folder);
  if(folder.id!==id||folder.mimeType!==folderMime||folder.name!=='관리서류'||
   folder.parents?.length!==1||folder.parents[0]!==box.parentId||
   (folder.appProperties?.studioArchive&&folder.appProperties.studioArchive!==box.marker)||!folder.capabilities?.canAddChildren)
   stop('거래처 전용 서류 폴더를 확인할 수 없습니다.');
  return folder;
 }
 async function uploadFile(box,row,blob){
  const meta={id:row.id,parents:[box.folderId],name:'['+kinds[row.kind]+'] '+row.name,
   mimeType:row.mime,appProperties:{studioArchive:box.marker,record:row.record}};
  const init=await call(upload+'?uploadType=resumable&fields=id',{method:'POST',body:JSON.stringify(meta),
   headers:{...json,'X-Upload-Content-Type':row.mime,'X-Upload-Content-Length':String(row.size)}});
  const session=init.headers.get('Location');
  if(!session||!session.startsWith(upload+'?')||new URL(session).origin!==new URL(upload).origin)
   stop('Google에서 업로드 주소를 확인하지 못했습니다. 다시 연결해 주세요.');
  const result=await (await call(session,{method:'PUT',headers:{'Content-Type':row.mime},body:blob})).json();
  if(result.id!==row.id)stop('업로드 결과가 다릅니다. 같은 파일을 다시 선택하세요.');
 }
 async function verify(box,row,api){
  const folder=await folderFor(box,false);
  const file=await read(row.id);
  checkPrivate(file);
  if(file.id!==row.id||file.parents?.length!==1||file.parents[0]!==box.folderId||
   file.appProperties?.studioArchive!==box.marker||file.appProperties?.record!==row.record||
   file.sha256Checksum!==row.digest||Number(file.size)!==row.size)
   stop('등록 정보와 보관된 파일이 다릅니다. 원본을 확인하세요.');
  // Send a limited receipt. Never send a Google credential or upload location.
  return api({op:'confirm',record:row.record,folder,file});
 }
 async function save(file,kind,details,api,model,parentId){
  const data=await inspect(kind,file);
  const parent=await parentFor(parentId,model);
  const folderId=model.folderId||await existingFolder(parent);
  const {ids}=await (await call(base+'/generateIds?count=2&space=drive')).json();
  if(!Array.isArray(ids)||ids.length!==2)stop('파일 등록을 준비할 수 없습니다.');
  const box=await api({op:'prepare',kind,...data,...details,fileId:valid(ids[0]),folderId:valid(folderId||ids[1]),parentId:parent.id,parentName:parent.name});
  const row=box.item;
  if(row.saved)return {duplicate:true};
  if(row.kind!==kind||row.digest!==data.digest||row.size!==file.size)stop('등록할 서류를 다시 확인하세요.');
  await folderFor(box,true);
  // A retry uses the original ID. No existing archive file can be overwritten.
  if(!box.existing||!await read(row.id,true))await uploadFile(box,row,file);
  await verify(box,row,api);
  return {duplicate:false};
 }
 async function importFile(item,kind){
  const id=valid(item.id),headers={};
  if(item.resourceKey)headers['X-Goog-Drive-Resource-Keys']=id+'/'+valid(item.resourceKey);
  const path=base+'/'+id;
  const file=await (await call(path+'?supportsAllDrives=true&fields=id,name,mimeType,size,trashed,capabilities(canDownload)',{headers})).json();
  if(file.id!==id||file.trashed||file.capabilities?.canDownload!==true||!file.name)stop('다운로드할 수 있는 파일을 선택하세요.');
  const native=['document','presentation','spreadsheet'].some(t=>file.mimeType==='application/vnd.google-apps.'+t);
  if(!native&&file.mimeType?.startsWith('application/vnd.google-apps.'))stop('폴더나 바로가기 대신 원본 파일을 선택하세요.');
  const name=native?file.name.replace(/\.pdf$/i,'')+'.pdf':file.name;
  const {mime}=fileInfo(kind,name,native?1:Number(file.size));
  const res=await call(path+(native?'/export?mimeType=application%2Fpdf':'?alt=media&supportsAllDrives=true'),{headers});
  const reader=res.body.getReader(),chunks=[];
  let size=0;
  while(true){
   const {value,done}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>limit||!native&&size>Number(file.size)){await reader.cancel();stop('파일 크기가 바뀌었거나 50MB를 넘었습니다.')}
   chunks.push(value);
  }
  if(!size||!native&&size!==Number(file.size))stop('파일을 전부 읽지 못했습니다. 다시 선택하세요.');
  return new File(chunks,name,{type:mime});
 }
 return {save,verify,importFile,parentFor};
}
