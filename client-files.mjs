import {randomUUID} from 'node:crypto';
import {kinds,fileInfo} from './public/client-file-formats.mjs';

const driveId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(id);
const conflict=message=>{throw Object.assign(Error(message),{status:409})};
export function fileCounts(client){
 const counts={business:0,proposal:0,quote:0,contract:0};
 for(const row of client.privateFiles?.items||[])if(row.saved&&Object.hasOwn(counts,row.kind))counts[row.kind]++;
 return counts;
}
const folderType='application/vnd.google-apps.folder';
function confirmReceipt(folder,file,box,row){
 const privateItem=x=>x&&x.ownedByMe===true&&x.trashed===false&&x.shared===false&&x.appProperties?.studioArchive===box.marker;
 if(!folder||folder.ownedByMe!==true||folder.shared!==false||folder.trashed!==false||
    folder.id!==box.folderId||folder.name!=='관리서류'||folder.mimeType!==folderType||folder.parents?.length!==1||folder.parents[0]!==box.parentId||
    !privateItem(file)||file.id!==row.id||file.mimeType===folderType||!Array.isArray(file.parents)||
    file.parents.length!==1||file.parents[0]!==box.folderId||file.appProperties?.record!==row.record||
    Number(file.size)!==row.size||file.sha256Checksum!==row.digest)
  conflict('보관한 파일과 전용 폴더를 확인하지 못했습니다. 같은 파일로 다시 시도하세요.');
}
// The server only records the administrator's Drive receipts. No bytes, bearer
// tokens or upload-session URLs pass through this API. Calls are serialized in DB.
export async function clientFiles(db,f,u,{getRow,uid,fail,assert,txt,date,audit}){
 const client=await getRow('clients',uid(f.clientId));
 if(!client)fail(404,'거래처를 찾을 수 없습니다.');
 const box=client.privateFiles||{items:[]};
 const view=()=>({name:client.name,parentId:box.parentId,parentName:box.parentName,folderId:box.folderId,marker:box.marker,
  contentFolders:[client.raw,client.reviewFolder,client.final].filter(Boolean).map(x=>x.split('?')[0].split('/').at(-1)),
  items:box.items,counts:fileCounts(client)});
 if(f.op==='list')return view();
 const info=()=>({day:date(f.day),memo:txt(f.memo,300)});
 let row;
 if(f.op==='prepare'){
  assert(typeof f.kind==='string'&&Object.hasOwn(kinds,f.kind),'서류 종류를 확인하세요.');
  let type;
  try{type=fileInfo(f.kind,f.name,f.size)}catch(e){fail(400,e.message)}
  assert(typeof f.digest==='string'&&/^[a-f0-9]{64}$/.test(f.digest),'파일 확인 값이 필요합니다.');
  row=box.items.find(x=>x.kind===f.kind&&x.digest===f.digest);
  if(row)return {...view(),item:row,existing:true};
  const folderId=box.folderId||f.folderId;
  assert(driveId(f.parentId)&&driveId(folderId)&&driveId(f.fileId)&&new Set([folderId,f.fileId,f.parentId]).size===3,'Drive 파일 정보를 확인하세요.');
  if(box.parentId&&box.parentId!==f.parentId)conflict('등록된 거래처 폴더가 다릅니다.');
  const others=await db.prepare('SELECT payload FROM clients').all();
  for(const {payload} of others){
   const other=JSON.parse(payload),archive=other.privateFiles;
   if([other.raw,other.reviewFolder,other.final].some(url=>[folderId,f.parentId].includes(url?.split('?')[0].split('/').at(-1))))
    conflict('콘텐츠 폴더와 서류 보관 폴더를 분리하세요.');
   if(!archive)continue;
   if((other.id!==client.id&&[archive.folderId,archive.parentId].some(id=>[folderId,f.parentId].includes(id)))||
    [archive.parentId,archive.folderId].includes(f.fileId)||archive.items.some(x=>[folderId,f.fileId,f.parentId].includes(x.id)))conflict('다른 파일 또는 거래처와 겹칩니다. 다시 시도하세요.');
  }
  box.parentId=f.parentId;box.parentName=txt(f.parentName,255);box.folderId=folderId;box.marker??=randomUUID();
  row={kind:f.kind,id:f.fileId,record:randomUUID(),name:f.name.trim(),size:f.size,mime:type.mime,digest:f.digest,
   ...info(),created:Date.now(),revision:1};
  box.items.unshift(row);
 }else{
  row=box.items.find(x=>x.record===f.record);
  if(!row)fail(404,'해당 거래처의 서류를 찾을 수 없습니다.');
  if(f.op==='confirm'){
   confirmReceipt(f.folder,f.file,box,row);
   if(!row.saved){row.saved=Date.now();row.revision++}
   else return {...view(),item:row};
  }else if(f.op==='edit'){
   if(!row.saved||row.revision!==f.revision)conflict('서류 정보가 변경되었습니다. 새로고침 후 다시 확인하세요.');
   Object.assign(row,info(),{revision:row.revision+1,edited:Date.now()});
  }else fail(400,'지원하지 않는 서류 작업입니다.');
 }
 client.privateFiles=box;
 await db.prepare('UPDATE clients SET payload=? WHERE id=?').run(JSON.stringify(client),client.id);
 await audit(u,'client_file_'+f.op,client.id,row.kind+'/'+row.record);
 return {...view(),item:row};
}
