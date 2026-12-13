// Runs only in the administrator's own Drive window. Access tokens stay here.
const base='https://www.googleapis.com/drive/v3/files';
const docs='https://docs.googleapis.com/v1/documents/';
const docMime='application/vnd.google-apps.document';
const pdfMime='application/pdf';
const fields='id,version,mimeType,parents,appProperties,trashed,shared,ownedByMe,contentRestrictions,capabilities(canAddChildren)';
const bad=code=>{throw Object.assign(Error(code),{code})};
const checkId=id=>{if(typeof id!=='string'||!/^[\w-]{1,200}$/.test(id))bad('conflict');return id};
const locked=f=>f.contentRestrictions?.some(x=>x.readOnly);
const normalize=s=>s.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trimEnd();
export function driveSession(token,network=fetch){
 async function call(url,options={},format='json'){
  const response=await network(url,{...options,headers:{...options.headers,Authorization:'Bearer '+token},
   cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(18000)});
  if(!response.ok){
   if(response.status===401)bad('expired');
   if(response.status===403&&url.startsWith(docs))bad('docs');
   if(response.status===403||response.status===404)bad('permission');
   if(response.status===412||response.status===409||response.status===400&&url.endsWith(':batchUpdate'))bad('conflict');
   bad('failed');
  }
  return response[format]();
 }
 const file=id=>call(base+'/'+checkId(id)+'?fields='+fields);
 const exportFile=(id,mime,format)=>call(base+'/'+checkId(id)+'/export?mimeType='+encodeURIComponent(mime),{},format);
 function privateFile(f){
  if(f.trashed||f.shared!==false||f.ownedByMe!==true)bad('private');
 }
 function verify(f,job){
  privateFile(f);
  if(!f.parents?.includes(job.folder)||f.appProperties?.studioKey!==job.marker||
   f.mimeType!==(job.source?pdfMime:docMime)||!/^\d+$/.test(f.version))bad('conflict');
  return f;
 }
 async function find(job){
  if(job.file)return verify(await file(job.file.id),job);
  // Recover a creation whose network response or server acknowledgement was lost.
  if(!/^[0-9a-f]{64}$/.test(job.marker))bad('conflict');
  const params=new URLSearchParams({q:"appProperties has { key='studioKey' and value='"+job.marker+"' } and trashed=false",
   fields:'nextPageToken,incompleteSearch,files('+fields+')',spaces:'drive',pageSize:'2'});
  const found=await call(base+'?'+params);
  if(found.incompleteSearch||found.nextPageToken||!Array.isArray(found.files)||found.files.length>1)bad('conflict');
  return found.files.length?verify(found.files[0],job):null;
 }
 async function create(job,media){
  const boundary='studio_'+crypto.randomUUID();
  const meta={name:job.name,parents:[job.folder],mimeType:job.source?pdfMime:docMime,
   appProperties:{studioKey:job.marker,initialHash:job.digest}};
  const type=job.source?pdfMime:'text/plain; charset=UTF-8';
  const body=new Blob(['--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
   JSON.stringify(meta),'\r\n--'+boundary+'\r\nContent-Type: '+type+'\r\n\r\n',media,'\r\n--'+boundary+'--\r\n'],
   {type:'multipart/related; boundary='+boundary});
  return verify(await call('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields='+fields,{method:'POST',body}),job);
 }
 async function replace(job,f){
  if(job.lock||locked(f)||!job.file||job.file.version!==f.version)bad('conflict');
  const d=await call(docs+checkId(f.id)+'?includeTabsContent=true');
  const parts=d.tabs?.[0]?.documentTab?.body?.content;
  if(!d.revisionId||d.tabs?.length!==1||d.tabs[0].childTabs?.length||!parts?.length)bad('conflict');
  const tabId=d.tabs[0].tabId,endIndex=parts.at(-1).endIndex-1;
  if(!tabId||!Number.isSafeInteger(endIndex)||endIndex<1)bad('conflict');
  // Verify again after reading the document. The write control closes the
  // race if another editor saves between the last read and the batch.
  if(verify(await file(f.id),job).version!==f.version)bad('conflict');
  const requests=[];
  if(endIndex>1)requests.push({deleteContentRange:{range:{startIndex:1,endIndex,tabId}}});
  requests.push({insertText:{location:{index:1,tabId},text:job.text}});
  await call(docs+f.id+':batchUpdate',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({requests,writeControl:{requiredRevisionId:d.revisionId}})});
  return verify(await file(f.id),job);
 }
 async function makePdf(job){
  const source=job.sourceFile;
  if(!source||source.digest!==job.digest)bad('conflict');
  const assertSource=async()=>{
   const f=verify(await file(source.id),{...job,marker:job.sourceMarker,source:''});
   if(f.version!==source.version||!locked(f))bad('conflict');
  };
  try{
   await assertSource();
   const blob=await exportFile(source.id,pdfMime,'blob');
   if(!blob.size||await blob.slice(0,5).text()!=='%PDF-')bad('failed');
   await assertSource();
   return blob;
  }catch(e){if(e.code==='conflict')bad('sourceChanged');throw e}
 }
 return async function store(job){
  const folder=await file(job.folder);
  privateFile(folder);
  if(folder.mimeType!=='application/vnd.google-apps.folder'||folder.id!==job.folder||!folder.capabilities?.canAddChildren)bad('permission');
  let f=await find(job);
  if(!f)f=await create(job,job.source?await makePdf(job):job.text);
  else if(job.file&&job.file.version!==f.version)bad('conflict');
  else if(job.file&&job.file.digest!==job.digest)f=await replace(job,f);
  if(!job.source){
   // Missing receipts never authorize overwriting an existing Google document.
   const plain=await exportFile(f.id,'text/plain','text');
   if(normalize(plain)!==normalize(job.text))bad('conflict');
  }else if(f.appProperties.initialHash!==job.digest)bad('conflict');
  const before=f;
  f=verify(await file(f.id),job);
  if(before.version!==f.version)bad('conflict');
  if(job.lock&&!locked(f)){
   f=verify(await call(base+'/'+checkId(f.id)+'?fields='+fields,{method:'PATCH',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({contentRestrictions:[{readOnly:true,reason:'고객 승인 대본 보존'}]})}),job);
   if(!locked(f))bad('failed');
   // A change immediately before locking must not be certified as approved.
   if(!job.source&&normalize(await exportFile(f.id,'text/plain','text'))!==normalize(job.text))bad('conflict');
   const check=verify(await file(f.id),job);
   if(!locked(check)||check.version!==f.version)bad('conflict');
  }
  return {fileId:f.id,version:f.version};
 };
}
