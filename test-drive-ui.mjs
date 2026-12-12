// Mock browser/provider callbacks without contacting Google or using live credentials.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {driveReference,boundedBlob,tracksForVideo} from './public/import-tools.mjs';
import {selectedDriveLink} from './public/drive-selection.mjs';
const source=readFileSync(new URL('./public/drive-picker.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
let count=0;const ok=(value,label)=>{assert.ok(value,label);console.log('PASS picker UI',++count,label)};
async function mount(kind='folder',enabled=true,opts={}){
 const ids=['status','choose','state','state-title','choose-label','picker-title','description','close','cancel'];
 const nodes=new Map(ids.map(id=>[id,{textContent:'',disabled:id==='choose',dataset:{},events:{},addEventListener(k,f){this.events[k]=f}}]));
 let closed=0,posted=[],callbacks={},disposed=0,tokenRequests=0,scope='',origin='https://example.test',metadataCalls=0,uploadViews=0;
 const chain=()=>({setIncludeFolders(){return this},setSelectFolderEnabled(){return this},setMimeTypes(){return this}});
 const picker={setVisible(){},dispose(){disposed++}};
 const doc={querySelector:s=>nodes.get(s.slice(1)),addEventListener(){},createElement(){return {}},head:{append(s){queueMicrotask(()=>opts.scriptFailure?s.onerror():s.onload())}}};
 const builder={addView(){return this},setOAuthToken(){return this},setDeveloperKey(){return this},setAppId(){return this},setOrigin(){return this},setCallback(f){callbacks.picker=f;return this},build(){return picker}};
 const context={URL,AbortController,AbortSignal,setTimeout,clearTimeout,URLSearchParams,selectedDriveLink,driveReference,boundedBlob,document:doc,location:{origin,hash:'#nonce=fixture-test-1234567890123456&kind='+kind},window:{opener:{postMessage(m,o){posted.push({m,o})}},close(){closed++}},fetch:async (url,optsFetch)=>{if(url==='/api/drive-config')return {ok:true,json:async()=>({enabled,clientId:'fixture.apps.googleusercontent.com',apiKey:'fixture-public-test-key',appId:'123456789'})};if(url.searchParams.has("alt"))return opts.download(url,optsFetch);metadataCalls++;if(opts.metadata)return opts.metadata();return {ok:true,json:async()=>({id:'folder_fixture',mimeType:'application/vnd.google-apps.folder'})}},gapi:{load(k,o){o.callback()}},google:{picker:{DocsView:function(){return chain()},ViewId:{DOCS:'docs'},PickerBuilder:function(){return builder},DocsUploadView:function(){uploadViews++;return chain()},Action:{CANCEL:'cancel',PICKED:'picked'}},accounts:{oauth2:{initTokenClient(o){callbacks.oauth=o;scope=o.scope;return {requestAccessToken(){tokenRequests++}}},hasGrantedAllScopes(){return true}}}}};
 // The actual nonce validation accepts hexadecimal characters and hyphens only.
 context.location.hash='#nonce=01234567-89ab-cdef-0123-456789abcdef&kind='+kind;
 runInNewContext(source,context);await new Promise(r=>setImmediate(r));
 return {nodes,callbacks,stats:()=>({closed,posted,disposed,tokenRequests,scope,metadataCalls,uploadViews})}
}
const a=await mount();
ok(a.nodes.get('picker-title').textContent==='공유 폴더 선택'&&a.nodes.get('choose-label').textContent==='Drive에서 폴더 선택','Folder-specific title and action');
ok(a.nodes.get('state').dataset.state==='ready'&&!a.nodes.get('choose').disabled,'Ready state enables action');
a.nodes.get('choose').onclick();ok(a.nodes.get('state').dataset.state==='busy'&&a.nodes.get('choose').disabled&&a.stats().tokenRequests===1,'Authorization shows busy state');
a.callbacks.oauth.error_callback();ok(a.nodes.get('state').dataset.state==='error'&&!a.nodes.get('choose').disabled,'OAuth cancellation allows retry');
a.nodes.get('choose').onclick();a.callbacks.oauth.callback({access_token:'fixture-token'});ok(a.nodes.get('state').dataset.state==='busy'&&a.stats().scope==='https://www.googleapis.com/auth/drive.file','Picker retains least privilege scope');
await a.callbacks.picker({action:'cancel'});ok(a.nodes.get('state').dataset.state==='ready'&&!a.nodes.get('choose').disabled&&a.stats().disposed===1,'Picker cancel restores ready state');
a.nodes.get('choose').onclick();a.callbacks.oauth.callback({access_token:'fixture-token'});await a.callbacks.picker({action:'picked',docs:[{id:'folder_fixture'}]});
ok(a.stats().metadataCalls===1&&a.stats().posted.length===1&&a.stats().posted[0].m.url.endsWith('/folders/folder_fixture')&&a.stats().closed===1&&a.nodes.get('state').dataset.state==='success','Verified canonical link returned to opener and popup closes');
ok(!('access_token' in a.stats().posted[0].m)&&a.stats().posted[0].o==='https://example.test','No token transmitted; exact origin retained');
const b=await mount('video');ok(b.nodes.get('picker-title').textContent==='영상 파일 선택'&&b.nodes.get('choose-label').textContent==='Drive에서 영상 선택','Video-specific title and action');
b.nodes.get('cancel').events.click();ok(b.stats().closed===1&&b.stats().posted.length===0,'Cancel closes without selecting anything');
const c=await mount('file',false);ok(c.nodes.get('state').dataset.state==='error'&&c.nodes.get('choose').disabled,'Unconfigured integration remains disabled');
function authorize(m){
 m.nodes.get('choose').onclick();
 m.callbacks.oauth.callback({access_token:'fixture-only'});
}
const selected={action:'picked',docs:[{id:'clip'}]};
const file=(mimeType='video/mp4')=>({ok:true,json:async()=>({id:'clip',mimeType,resourceKey:'resource_key'})});
const pending=Promise.withResolvers();
const d=await mount('video',true,{metadata:()=>pending.promise});
authorize(d);
const oldCallback=d.callbacks.picker,waiting=oldCallback(selected);
await oldCallback({action:'cancel'});
authorize(d);
pending.resolve(file());
await waiting;
ok(!d.stats().posted.length&&d.stats().closed===0&&d.nodes.get('state').dataset.state==='busy','Late response after cancel cannot fill or close the next selection');
await d.callbacks.picker(selected);
ok(d.stats().posted.length===1&&d.stats().posted[0].m.url==='https://drive.google.com/file/d/clip/view?resourcekey=resource_key','Retry returns verified video and resource key');
ok(d.stats().uploadViews===2&&a.stats().uploadViews===0,'Upload is available for videos only in this pair');
const dup=await mount('video',true,{metadata:()=>file()});
authorize(dup);
await Promise.all([dup.callbacks.picker(selected),dup.callbacks.picker(selected)]);
ok(dup.stats().posted.length===1&&dup.stats().metadataCalls===1,'Duplicate picks return exactly one result');
let mime='image/png';
const wrong=await mount('video',true,{metadata:()=>file(mime)});
authorize(wrong);await wrong.callbacks.picker(selected);
ok(!wrong.stats().posted.length&&!wrong.nodes.get('choose').disabled,'Wrong file type allows retry');
mime='video/mp4';authorize(wrong);await wrong.callbacks.picker(selected);
ok(wrong.stats().posted.length===1,'Correct type succeeds on retry');
const fail=await mount('folder',true,{scriptFailure:true});
ok(!fail.nodes.get('choose').disabled&&fail.nodes.get('state').dataset.state==='error','Network failure offers a reload action');
const refFile={id:'clip',name:'fixture.vtt',mimeType:'text/vtt',size:'3',trashed:false,capabilities:{canDownload:true}};
const refPick=await mount('reference',true,{
 metadata:async()=>({ok:true,json:async()=>refFile}),
 download:async(url,options)=>{
  assert.equal(url.origin+url.pathname,'https://www.googleapis.com/drive/v3/files/clip');
  assert.equal(url.searchParams.get('alt'),'media');
  assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
  return new Response('ABC');
 }
});
authorize(refPick);await refPick.callbacks.picker(selected);
const imported=refPick.stats().posted[0];
ok(refPick.stats().uploadViews===0&&refPick.stats().scope===a.stats().scope&&imported.o==='https://example.test','Reference mode has no uploads and keeps drive.file and fixed origin');
ok(imported.m.type==='studio-drive-reference'&&imported.m.format==='vtt'&&await imported.m.blob.text()==='ABC'&&Object.keys(imported.m).sort().join()==='blob,format,nonce,type','Reference transfers only data and routing fields');
for(const bad of [{id:'other'},{trashed:true},{capabilities:{}},{capabilities:{canDownload:false}},{size:0},{size:1048577},{mimeType:'text/html'},{mimeType:'video/mp4',size:125829121}]){
 assert.throws(()=>driveReference({...refFile,...bad},'clip'));
}
ok(true,'Reference rejects unverified, inaccessible, mismatched or oversized Drive files');
ok(driveReference({...refFile,mimeType:'video/quicktime',size:125829120},'clip').format==='video','MOV accepted up to 120 MiB');
for(const response of [new Response('four'),new Response('abc',{headers:{'content-length':'9'}}),new Response('x'),new Response('txt',{headers:{'content-type':'text/html'}})])await assert.rejects(boundedBlob(response,3,'text/plain',true));
ok(true,'Provider bodies checked for content type, overrun, declared oversize and premature end');
const broken=await mount('reference',true,{metadata:async()=>({ok:true,json:async()=>refFile}),download:async()=>new Response('changed')});
authorize(broken);await broken.callbacks.picker(selected);
ok(!broken.stats().closed&&!broken.stats().posted.length&&!broken.nodes.get('choose').disabled,'Provider file change allows retry and sends nothing');
const track=(id,opts={})=>({id,snippet:{videoId:'sample',language:'ko',status:'serving',...opts}});
const tracks=tracksForVideo([track('en',{language:'en'}),track('auto',{trackKind:'ASR'}),track('ko'),track('other',{videoId:'different'}),track('pending',{status:'syncing'}),track('draft',{isDraft:true}),track('forced',{trackKind:'forced'}),track('../other')],'sample');
ok(tracks.map(t=>t.id).join()==='ko,auto,en','Only serving tracks for this video, manual Korean preferred, automatic labeled');
console.log(count+' picker UI checks passed (mock browser/provider).');
