import assert from 'node:assert/strict';
import {driveSession} from './public/document-drive.mjs';
import {folderMap} from './script-documents.mjs';
import {createHash} from 'node:crypto';

const hash=s=>createHash('sha256').update(s).digest('hex');
const url=id=>'https://drive.google.com/drive/folders/'+id;
const client={id:'1',raw:url('raw'),reviewFolder:url('review'),final:url('final')};
assert.deepEqual(folderMap(client,[client,{id:'2',raw:url('raw')}]).folders,{raw:'',reviewFolder:'review',final:'final'});
assert.equal(folderMap({...client,reviewFolder:client.final}).folders.final,'');
const conflict=async(p,code='conflict')=>assert.rejects(p,e=>e.code===code);
const files=new Map();
let shared=false,expired=false,rejectWrite=false,uploads=0,writes=0;
const network=async(value,opts)=>{
 const url=new URL(value),method=opts.method||'GET';
 assert.ok(['www.googleapis.com','docs.googleapis.com'].includes(url.hostname));
 assert.equal(opts.headers.Authorization,'Bearer fixture');
 assert.equal(opts.credentials,'omit');
 assert.equal(opts.redirect,'error');
 if(expired)return new Response('',{status:401});
 const path=url.pathname,id=path.split('/').at(-1).split(':')[0];
 if(id==='raw')return Response.json({id,shared,ownedByMe:true,mimeType:'application/vnd.google-apps.folder',capabilities:{canAddChildren:true}});
 if(path==='/drive/v3/files'){
  const q=url.searchParams.get('q');
  return Response.json({files:[...files.values()].filter(x=>q.includes(x.meta.appProperties.studioKey)).map(x=>x.meta)});
 }
 if(path==='/upload/drive/v3/files'){
  assert.equal(method,'POST');assert.match(opts.body.type,/^multipart\/related/);
  const boundary=opts.body.type.split('boundary=')[1];
  const [,header,media]= (await opts.body.text()).split('--'+boundary);
  const fields=JSON.parse(header.split('\r\n\r\n')[1]);
  const data=media.slice(media.indexOf('\r\n\r\n')+4,-2);
  const meta={...fields,id:'file'+(++uploads),version:'1',ownedByMe:true,shared:false};
  files.set(meta.id,{meta,data});
  return Response.json(meta);
 }
 if(id==='export'){
  const file=files.get(path.split('/').at(-2));
  return new Response(url.searchParams.get('mimeType')==='application/pdf'?'%PDF-1.7\n'+file.data:file.data+'\n');
 }
 const file=files.get(id);
 assert.ok(file,value);
 const bump=()=>file.meta.version=String(Number(file.meta.version)+1);
 if(url.hostname==='docs.googleapis.com'){
  if(method==='GET'){
   assert.equal(url.searchParams.get('includeTabsContent'),'true');
   return Response.json({revisionId:'revision',tabs:[{tabId:'first',documentTab:{body:{content:[{endIndex:file.data.length+2}]}}}]});
  }
  assert.equal(method,'POST');
  const {requests,writeControl}=JSON.parse(opts.body);
  assert.equal(writeControl.requiredRevisionId,'revision');
  assert.deepEqual(requests[0].deleteContentRange.range,{startIndex:1,endIndex:1+file.data.length,tabId:'first'});
  if(rejectWrite)return new Response('',{status:400});
  file.data=requests[1].insertText.text;writes++;bump();
  return Response.json({});
 }
 if(method==='PATCH'){
  file.meta.contentRestrictions=JSON.parse(opts.body).contentRestrictions;
  bump();
 }
 return Response.json(file.meta);
};
const put=driveSession('fixture',network);
const job=(key,text,more={})=>({name:'제목 '+key,folder:'raw',text,digest:hash(text),marker:hash(key),...more});
const first=job('draft','대본 🎥\n\n원안');
shared=true;await conflict(put(first),'private');assert.equal(uploads,0);
shared=false;expired=true;await conflict(put(first),'expired');expired=false;
const receipt=await put(first);
assert.deepEqual(await put(first),receipt);
assert.equal(uploads,1);
const next=job('draft','두 번째 원고',{file:{id:receipt.fileId,version:receipt.version,digest:first.digest}});
await conflict(put({...next,file:null}));
rejectWrite=true;await conflict(put(next));assert.equal(writes,0);rejectWrite=false;
const edited=await put(next);
assert.equal(edited.fileId,receipt.fileId);assert.equal(writes,1);
const doc=files.get(edited.fileId);
assert.equal(doc.data,next.text);
doc.meta.version='100';
doc.data='관리자가 Drive에서 직접 고친 원고';
await conflict(put({...next,text:'덮어쓰기',digest:hash('덮어쓰기'),file:{...next.file,version:edited.version}}));
assert.equal(writes,1);assert.match(doc.data,/직접/);
const final=job('approved','확정본',{lock:true});
const saved=await put(final);
const source=files.get(saved.fileId);
assert.ok(source.meta.contentRestrictions[0].readOnly);
const pdf=job('pdf',final.text,{lock:true,source:'approved',sourceMarker:final.marker,sourceFile:{id:saved.fileId,version:saved.version,digest:final.digest}});
source.meta.version='8';await conflict(put(pdf),'sourceChanged');source.meta.version=saved.version;
const result=await put(pdf);
assert.match(files.get(result.fileId).data,/^%PDF-/);
assert.ok(files.get(result.fileId).meta.contentRestrictions[0].readOnly);
assert.deepEqual(await put(pdf),result);
assert.equal(uploads,3);
console.log('PASS Drive sync mock · private folders, lost receipts, version conflicts, conditional updates, locked Docs and PDF');
