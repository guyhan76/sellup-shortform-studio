import {createHash,randomUUID} from 'node:crypto';
import {readBook,scriptEditions} from './production.mjs';

const hash=x=>createHash('sha256').update(x).digest('hex');
const fail=(message,status=409)=>{throw Object.assign(new Error(message),{status})};
const clean=s=>String(s||'').replace(/\r\n?/g,'\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f\uE000-\uF8FF]/g,'').trim();
const safeName=s=>clean(s).replace(/[\\/:*?"<>|\n\t]/g,' ').slice(0,58);
const section=arr=>arr.filter(([,v])=>v).map(([k,v])=>'【'+k+'】\n'+clean(v)).join('\n\n');
const scriptBody=v=>section([['제목',v.title],['헤드카피',v.hook],['기획 대본',v.script],['게시 캡션',v.caption]]);
const folderId=url=>url?.match(/^https:\/\/drive\.google\.com\/drive\/folders\/([\w-]+)(?:\?|$)/)?.[1]||'';
const slots=['raw','reviewFolder','final'];
export function folderMap(client,others=[]){
 const all=slots.map(k=>folderId(client[k]));
 const foreign=new Set(others.filter(c=>c.id!==client.id).flatMap(c=>slots.map(k=>folderId(c[k]))));
 for(const c of [client,...others])if(c.privateFiles?.folderId)foreign.add(c.privateFiles.folderId);
 const folders=Object.fromEntries(slots.map((k,i)=>[k,all[i]&&all.indexOf(all[i])===all.lastIndexOf(all[i])&&!foreign.has(all[i])?all[i]:'']));
 return {folders,scope:hash(JSON.stringify([client.id,folders]))};
}
// Rebuild the queue from the same immutable history used for review. No raw
// scripts are copied to a second table or returned with the global state.
export function documents(c,b,folders){
 const jobs=new Map(),editions=scriptEditions(b);
 const code=hash(c.clientId+'/'+c.id).slice(0,10);
 function add(key,place,label,title,body,source=''){
  const text=label+'\n\n'+clean(body);
  const name=code+'_'+safeName(title||'콘텐츠')+'_'+label+(source?'.pdf':'');
  const digest=hash(text),folder=folders[place];
  const rec=b.cloud?.[key]||{};
  const remote=rec.file;
  let status='pending';
  if(!folder)status='folder';
  else if(rec.lease?.until>Date.now())status='busy';
  else if(remote&&remote.folder!==folder)status='conflict';
  else if(rec.error==='conflict')status='conflict';
  else if(rec.error&&rec.attempt===digest)status=rec.error;
  else if(remote?.digest===digest)status='saved';
  if(source&&status!=='saved'&&status!=='folder'&&jobs.get(source)?.status!=='saved')status='waiting';
  jobs.set(key,{id:c.id,key,place,folder,label,name,text,digest,source,status,
   lock:place==='final',file:remote,marker:hash([c.clientId,c.id,key,rec.copy||'base'].join('/'))});
 }
 if(b.pair){
  const p=b.pair,r=p.original;
  add('reference','raw','레퍼런스 대본',r.title||p.planned.title,section([
   ['원본 게시물',p.link],['제목',r.title],['게시 문구',r.publicTitle],['대사',r.spoken],
   ['카드 원문',r.slides],['화면 자막',r.subtitle],['동작·장면',r.action],['사진 설명',r.scenes],['캡션',r.caption]
  ]));
 }
 for(const v of b.versions){
  if(v.kind==='source'&&v.script)add(v.key,'raw','추가 레퍼런스 '+v.n,v.script.split('\n')[0],section([['원본 링크',v.link],['원문',v.script]]));
  if(v.kind!=='script')continue;
  const {edition,final}=editions.get(v.key);
  // Consecutive internal edits replace the desired text for just this edition.
  const first=edition==='V1.0',body=scriptBody(v);
  const label=(first?'기획 대본 ':edition.endsWith('.0')?'수정 대본 ':'교정 대본 ')+edition;
  add('script-'+edition,first?'raw':'reviewFolder',label,v.title,body);
  if(final){
   const key='approved-'+edition;
   add(key,'final','최종 승인 대본 '+edition,v.title,body);
   add('pdf-'+edition,'final','최종 승인 대본 '+edition,v.title,body,key);
  }
 }
 return jobs;
}
function summary(j){
 const {id,key,place,label,name,digest,status,source,marker}=j;
 return {id,key,place,label,name,digest,status,source,marker,fileId:j.file?.id,version:j.file?.version,ts:j.file?.ts};
}
export function documentSummary(c,b,folders){
 return [...documents(c,b,folders).values()].map(summary);
}
const codes=['conflict','permission','expired','failed','docs','private'];
// Invoked inside the same database transaction as other admin operations.
// An opaque lease serializes writers without holding a transaction across Google calls.
export async function documentAction(db,f,u,{audit,getRow,uid,reviewVersion}){
 const clientId=uid(f.clientId);
 const clients=(await db.prepare('SELECT payload FROM clients').all()).map(r=>JSON.parse(r.payload));
 const client=clients.find(c=>c.id===clientId);
 if(!client)fail('거래처를 확인하세요.',404);
 const {folders,scope}=folderMap(client,clients);
 if(f.op==='list'){
  const rows=await db.prepare('SELECT payload FROM contents WHERE client_id=? ORDER BY created DESC').all(clientId);
  const items=rows.flatMap(r=>{
   const c=JSON.parse(r.payload);
   return c.clientId===clientId?documentSummary(c,readBook(c,reviewVersion(c)),folders):[];
  });
  return {client:client.name,folders,scope,items};
 }
 if(f.scope!==scope)fail('폴더 설정이 바뀌었습니다. 다시 연결하세요.');
 const c=await getRow('contents',uid(f.id));
 if(!c||c.clientId!==clientId)fail('거래처와 콘텐츠를 확인하세요.',404);
 const b=readBook(c,reviewVersion(c));
 const jobs=documents(c,b,folders),j=jobs.get(f.key);
 if(!j||!j.folder||f.marker!==j.marker)fail('문서와 저장 폴더를 확인하세요.');
 if(!c.production){
  const {pair,token,...original}=b;
  c.production={...original,token};
 }
 const cloud=c.production.cloud??={};
 const rec=cloud[j.key]??={};
 let result={ok:true};
 if(f.op==='claim'){
  if(j.digest!==f.digest||j.status==='busy'||j.status==='saved'||j.status==='waiting'||j.status==='conflict')fail('문서 상태가 바뀌었습니다. 다시 확인하세요.');
  if(j.status!=='pending'&&f.retry!==true)fail('다시 저장을 선택하세요.');
  const lease={id:randomUUID(),until:Date.now()+180000,digest:j.digest,folder:j.folder};
  rec.lease=lease;
  const src=j.source?jobs.get(j.source):null;
  result={...j,lease:lease.id,sourceFile:src?.file,sourceMarker:src?.marker};
 }else if(f.op==='finish'){
  const lease=rec.lease;
  if(!lease||lease.id!==f.lease||lease.until<Date.now()||lease.folder!==j.folder||lease.digest!==f.digest)fail('저장 작업이 만료됐습니다. 다시 확인하세요.');
  if(f.error){
   if(j.source&&f.error==='sourceChanged'&&cloud[j.source]?.file){
    cloud[j.source].error='conflict';delete rec.error;delete rec.attempt;
   }else{
    if(!codes.includes(f.error))fail('동기화 상태를 확인하세요.',400);
    rec.error=f.error;rec.attempt=lease.digest;
   }
  }else{
   if(typeof f.fileId!=='string'||!/^[\w-]{1,200}$/.test(f.fileId)||typeof f.version!=='string'||!/^\d{1,22}$/.test(f.version))fail('Drive 결과를 확인하세요.',400);
   if(rec.file&&rec.file.id!==f.fileId)fail('연결된 문서가 다릅니다.');
   rec.file={id:f.fileId,version:f.version,folder:j.folder,digest:lease.digest,ts:Date.now()};
   delete rec.error;delete rec.attempt;
  }
  delete rec.lease;
 }else if(f.op==='copy'){
  if(j.status!=='conflict'||f.confirmed!==true||j.digest!==f.digest)fail('충돌 문서를 먼저 확인하세요.');
  // The old Google file stays intact, including external edits.
  (rec.prior??=[]).push({file:rec.file,marker:j.marker,ts:Date.now()});
  rec.copy=randomUUID();delete rec.file;delete rec.error;delete rec.attempt;delete rec.lease;
 }else fail('지원하지 않는 문서 작업입니다.',400);
 await db.prepare('UPDATE contents SET payload=? WHERE id=? AND client_id=?').run(JSON.stringify(c),c.id,clientId);
 await audit(u,'documents_'+f.op,c.id,j.key);
 return result;
}
