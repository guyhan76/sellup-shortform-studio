import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {archiveDrive} from './public/client-file-drive.mjs';
import {inspect,fileInfo,limit} from './public/client-file-formats.mjs';
import {teamAt,teamReport} from './account-team.mjs';

const bytes=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0]);
const cert=new File([bytes],'사업자등록증.png');
const hash=data=>createHash('sha256').update(data).digest('hex');
assert.equal((await inspect('business',cert)).digest,hash(bytes));
await assert.rejects(inspect('business',new File(['not a photo'],'사본.jpg')));
await assert.rejects(inspect('business',new File(['<script>'],'bad.pdf')));
assert.throws(()=>fileInfo('proposal','bad.svg',12));
assert.throws(()=>fileInfo('business','bad.hwpx',12));
assert.throws(()=>fileInfo('contract','a.pdf',limit+1));
assert.equal((await inspect('proposal',new File(['PK\x03\x04ppt/presentation.xml'],'안내.pptx'))).mime,'application/vnd.openxmlformats-officedocument.presentationml.presentation');
assert.equal((await inspect('contract',new File(['PK\x03\x04Contents/content.hpf'],'거래.hwpx'))).mime,'application/vnd.hancom.hwpx');
const shared={shared:false,ownedByMe:true,trashed:false,capabilities:{canAddChildren:true}};
const folder={...shared,mimeType:'application/vnd.google-apps.folder'};
const db=new Map([['parent',{...folder,id:'parent',name:'예시 거래처'}],['raw',{...folder,id:'raw',parents:['parent']}],
 ['copy',{id:'copy',name:'기획안',mimeType:'application/vnd.google-apps.presentation',capabilities:{canDownload:true}}]]);
const box={name:'예시 거래처',marker:'owner-marker',items:[],contentFolders:['raw']};
let creates=0,uploads=0,meta,prepared=null,lost=true,called=0;
const network=async (input,opts)=>{
 const url=new URL(input),method=opts.method||'GET',path=url.pathname,key=path.split('/').at(-1);
 assert.equal(url.origin,'https://www.googleapis.com');
 assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
 assert.equal(opts.headers.Authorization,'Bearer mock_secret');
 if(key==='generateIds')return Response.json({ids:['file'+called++,'folder-1']});
 if(key==='export')return new Response('%PDF-1.4 exported');
 if(path==='/drive/v3/files'&&method==='GET'){
  assert.match(url.searchParams.get('q'),/'parent' in parents and name='관리서류'/);
  return Response.json({files:[]});
 }
 if(path==='/drive/v3/files'&&method==='POST'){
  const created={...folder,...JSON.parse(opts.body)};
  assert.equal(created.name,'관리서류');assert.deepEqual(created.parents,['parent']);
  db.set(created.id,created);creates++;return Response.json(created);
 }
 if(method==='GET')return db.has(key)?Response.json(db.get(key)):new Response('',{status:404});
 if(path==='/upload/drive/v3/files'&&method==='POST'){
  meta=JSON.parse(opts.body);assert.deepEqual(meta.parents,['folder-1']);
  return new Response('',{headers:{Location:input+'&upload_id=private_session'}});
 }
 assert.equal(method,'PUT');assert.equal(url.searchParams.get('upload_id'),'private_session');
 const value=Buffer.from(await opts.body.arrayBuffer());
 const saved={...shared,...meta,size:String(value.length),sha256Checksum:hash(value)};
 db.set(meta.id,saved);uploads++;return Response.json({id:meta.id});
};
const api=async payload=>{
 assert.doesNotMatch(JSON.stringify(payload),/mock_secret|private_session|data:image/);
 if(payload.op==='prepare'){
  if(prepared)return {...box,existing:true,item:prepared};
  prepared={...payload,id:payload.fileId,record:'fixture-record'};
  box.folderId=payload.folderId;box.parentId=payload.parentId;box.items=[prepared];
  return {...box,item:prepared};
 }
 assert.equal(payload.op,'confirm');
 if(lost){lost=false;throw Error('lost acknowledgement')}
 assert.equal(payload.file.sha256Checksum,hash(bytes));prepared.saved=Date.now();
};
const drive=archiveDrive('mock_secret',network);
const save=()=>drive.save(cert,'business',{},api,box,'parent');
db.get('parent').shared=true;
await assert.rejects(save(),/비공개/);db.get('parent').shared=false;
db.get('raw').parents=['wrong'];await assert.rejects(save(),/상위 폴더/);db.get('raw').parents=['parent'];
assert.equal(uploads,0);
await assert.rejects(save(),/lost acknowledgement/);
assert.equal((await save()).duplicate,false);
assert.equal((await save()).duplicate,true);
assert.equal(creates,1);assert.equal(uploads,1);
db.get('folder-1').shared=true;await assert.rejects(drive.verify(box,prepared,api),/비공개/);
db.get('folder-1').shared=false;db.get('file0').sha256Checksum='changed';await assert.rejects(drive.verify(box,prepared,api),/등록 정보/);
const pdf=await drive.importFile({id:'copy'},'proposal');
assert.equal(pdf.name,'기획안.pdf');assert.match(await pdf.text(),/^%PDF-/);
const history=[{month:'2026-12',sales:'A',manager:'A'},{month:'2027-02',sales:'B',manager:'C'},{month:'2027-01',sales:'A',manager:'D'}];
assert.equal(teamAt(history,'2027-01').manager,'D');assert.equal(teamAt(history,'2027-03').sales,'B');
const res=teamReport({clients:['c1','c2'].map(id=>({id,active:true,teamHistory:history})),
 contracts:['c1','c2'].map(clientId=>({clientId,month:'2026-12',amount:200,paid:150,balance:50,quota:4})),
 contents:[{clientId:'c1',deliveredOn:'2026-12-10'},{clientId:'c1',deliveredOn:'2027-01-01'}]},'2026-12');
assert.equal(res.sales.length,1);assert.equal(res.sales[0].amount,400);assert.equal(res.managers[0].delivered,1);
console.log('PASS Client files mock · Drive parent, private archive, binary verification, upload recovery, staff attribution');
