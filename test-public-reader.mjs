import assert from 'node:assert/strict';
import {fetchReel} from './reel-source.mjs';
import {prepareReader,verifiedWheel,readPublicReel} from './instagram-reader.mjs';

const code='B23456789ab',link='https://www.instagram.com/reel/'+code+'/';
const embed='https://www.instagram.com/p/'+code+'/embed/captioned/';
const reelPlayer=link+'embed/';
const media='https://sample.cdninstagram.com/clip.mp4';
const track='https://sample.fbcdn.net/subtitle.vtt';
const page=content=>new Response(content,{headers:{'content-type':'text/html'}});
const login=()=>new Response(null,{status:302,headers:{location:'/accounts/login/?next=confidential'}});
const player=obj=>page('<script type="application/json" data-sjs>'+JSON.stringify({contextJSON:JSON.stringify({gql_data:{shortcode_media:obj}})})+'</script>');
const clip={shortcode:code,video_url:media,edge_media_to_caption:{edges:[{node:{text:'게시물 문구'}}]}};
const video=()=>new Response(Buffer.from('....ftypisom....'),{headers:{'content-type':'video/mp4'}});
const cc=()=>new Response('WEBVTT\n\n00:00.000 --> 00:02.000\n영상 대사',{headers:{'content-type':'text/vtt'}});
let count=0;
function pass(msg){console.log('PASS Instagram',++count,msg)}
const calls=[];
let reads=0;
function request(first,second,metadata,download=video,input=link,alternate=empty){
 calls.length=0;reads=0;
 return fetchReel(input,async(url,opts)=>{
  calls.push(url);
  assert.equal(opts.credentials,'omit');
  assert.ok(!Object.keys(opts.headers).some(k=>/authorization|cookie/i.test(k)));
  if(url===link)return first();
  if(url===embed){assert.equal(opts.redirect,'manual');return second()}
  if(url===reelPlayer){assert.equal(opts.redirect,'manual');return alternate()}
  assert.equal(opts.redirect,'error');
  if(url===track)return cc();
  assert.equal(url,media);return download();
 },{allowCaption:true,includeVideoCaption:true,allowTranscript:true,allowCards:true,publicReader:async(id,signal)=>{
  reads++;assert.equal(id,code);assert.ok(signal instanceof AbortSignal);return metadata;
 }});
}
const empty=()=>page('<html></html>');
const model={code,urls:['http://example.org/other',media],caption:'공개 캡션'};
const original=await request(()=>player(clip),empty,model);
assert.equal(original.kind,'video');assert.equal(original.caption,'게시물 문구');
assert.deepEqual(calls,[link,media]);assert.equal(reads,0);
pass('Immediate public MP4 makes no fallback requests');
const transcript=await request(login,()=>player({...clip,video_subtitles_uri:track}),model,video,link+'?share=private');
assert.deepEqual(transcript,{kind:'transcript',spoken:'영상 대사',caption:'게시물 문구',hasVideo:true});
assert.deepEqual(calls,[link,embed,track]);assert.equal(reads,0);
pass('Public embed supplies exact-post WebVTT after generic sign-in screen, without visiting sign-in');
const recovered=await request(()=>page('<title>Login • Instagram</title>'),()=>player(clip));
assert.equal(recovered.kind,'video');assert.equal(recovered.caption,'게시물 문구');
assert.deepEqual(calls,[link,embed,media]);
pass('Captioned public player yields a verified clip separately from its caption');
const wrapped=()=>page('<script>window.unused({"contextJSON":'+JSON.stringify(JSON.stringify({media:clip}))+'})</script>');
assert.equal((await request(login,wrapped)).kind,'video');
assert.deepEqual(calls,[link,embed,media]);
pass('Inline embed is treated only as data');
const native=()=>page('<meta property="og:url" content="'+reelPlayer+'">'+
 '<video><source src="'+media+'"><track kind="captions" src="'+track+'"></video>');
const localPlayer=await request(login,empty,model,video,link,native);
assert.equal(localPlayer.kind,'transcript');assert.equal(localPlayer.spoken,'영상 대사');
assert.deepEqual(calls,[link,embed,reelPlayer,track]);assert.equal(reads,0);
pass('Exact Reel player after empty public embed supplies native captions before video');
const redirect=location=>()=>new Response(null,{status:302,headers:{location}});
assert.equal((await request(login,redirect(reelPlayer+'?tracking=removed'),model,video,link,()=>player(clip))).kind,'video');
assert.deepEqual(calls,[link,embed,reelPlayer,media]);assert.equal(reads,0);
pass('Same public player permalink redirect is restricted to this post and stripped of parameters');
for(const target of [reelPlayer.replace(code,'another'),reelPlayer.replace('www.','user@www.'),embed,'/challenge/']){
 await assert.rejects(request(login,redirect(target),model),/로그인/);
 assert.deepEqual(calls,[link,embed]);assert.equal(reads,0);
}
for(const alt of [login,redirect(embed),()=>player({...clip,is_gated:true}),()=>new Response(null,{status:403}),
 ()=>page('<meta property="og:url" content="'+reelPlayer.replace(code,'different')+'"><video src="'+media+'"></video>')]){
 await assert.rejects(request(login,empty,model,video,link,alt),/로그인/);
 assert.deepEqual(calls,[link,embed,reelPlayer]);assert.equal(reads,0);
}
pass('Stop at a mismatched, gated, redirected or denied alternate player');
const publicShell=await request(login,empty,model);
assert.equal(publicShell.caption,'공개 캡션');assert.equal(reads,1);
assert.deepEqual(calls,[link,embed,reelPlayer,media]);
await assert.rejects(request(login,empty,undefined),/로그인/);
assert.equal(reads,1);
pass('Check anonymous availability on an empty public player, never follow the login URL');
const alt=await request(empty,empty,model);
assert.equal(alt.kind,'video');assert.equal(alt.caption,'공개 캡션');
assert.deepEqual(calls,[link,embed,media]);assert.equal(reads,1);
pass('Extractor URLs are screened before a single CDN request');
for(const data of [undefined,{...model,code:'elsewhere'},{...model,urls:['https://foreign.example/test.mp4']},
 {...model,urls:['https://fake.fbcdn.net@invalid.example/']},{...model,urls:['http://sample.fbcdn.net/file']}]){
 await assert.rejects(request(empty,empty,data),e=>e.status===422);
 assert.deepEqual(calls,[link,embed]);
}
pass('No fetch on identity mismatch, invalid authority or protocol');
for(const bad of [login,()=>player({...clip,shortcode:'different'}),()=>player({...clip,owner:{is_private:true}}),
 ()=>page('<meta property="og:video" content="'+media+'">'),()=>page('<title>Log in • Instagram</title>'),
 ()=>page('<title>Challenge</title>'),()=>new Response(null,{status:302,headers:{location:'https://other.example/'}})]){
 await assert.rejects(request(login,bad,model),e=>e.status===422&&e.message.includes('로그인')&&!/confidential/.test(e.message));
 assert.deepEqual(calls,[link,embed]);assert.equal(reads,0);
}
pass('Never follow a login or foreign embed redirect or accept an unidentified player');
for(const denied of [401,403,404,410,429].map(status=>()=>new Response('',{status})).concat([
 ()=>player({...clip,is_private:true}),()=>player({...clip,is_gated:true}),
 ()=>new Response(null,{status:302,headers:{location:'/challenge/'}})])){
 await assert.rejects(request(denied,empty,model),e=>e.status===422);
 assert.deepEqual(calls,[link]);assert.equal(reads,0);
}
pass('Stop on explicit denial, throttling, challenge, private or gated object');
await assert.rejects(request(empty,()=>new Response('',{status:429}),model),/횟수/);
assert.equal(reads,0);
pass('Stop on embed throttling');
const partial=await request(empty,()=>player({...clip,video_url:null}),undefined);
assert.deepEqual(partial,{kind:'caption',caption:'게시물 문구',mediaIssue:'missing'});
pass('Never promote caption to spoken words');
await assert.rejects(request(empty,empty,{...model,caption:''},()=>new Response('bad',{headers:{'content-type':'video/mp4'}})),e=>e.status===422);
pass('Extractor media must match MP4 signature');
await assert.rejects(request(empty,empty,{...model,caption:''},()=>new Response('x',{headers:{'content-type':'video/mp4','content-length':60000000}})),e=>e.status===413);
pass('Extractor respects MP4 size cap');
const second='https://sample.cdninstagram.com/alternative.mp4';
const versions={...clip,video_versions:[{url:media},{url:'https://example.org/no.mp4'},{url:second}]};
async function readVersions(first,videoUrls=versions){
 const visits=[];
 const result=await fetchReel(link,async(url,opts)=>{
  visits.push(url);
  if(url===link)return player(videoUrls);
  assert.equal(opts.redirect,'error');
  if(url===media)return first();
  assert.equal(url,second);
  return new Response(Buffer.from('....ftypisom....'),{headers:{'content-type':'application/octet-stream'}});
 },{publicReader:async()=>model,allowCaption:true,includeVideoCaption:true});
 return {result,visits};
}
for(const first of [()=>new Response(null,{status:410}),()=>new Response(null,{status:404}),
 ()=>new Response('x',{headers:{'content-length':60000000,'content-type':'video/mp4'}})]){
 const {result,visits}=await readVersions(first);
 assert.deepEqual(visits,[link,media,second]);assert.equal(result.kind,'video');assert.equal(result.caption,'게시물 문구');
}
pass('Expired or declared oversized rendition may use one alternate for the same post');
for(const [status,issue] of [[403,'denied'],[401,'denied'],[429,'limit'],[500,'format']]){
 const {result,visits}=await readVersions(()=>new Response('never show this',{status}));
 assert.deepEqual(visits,[link,media]);assert.deepEqual(result,{kind:'caption',caption:'게시물 문구',mediaIssue:issue});
}
pass('Never switch rendition after explicit denial, throttling or unexpected response');
const invalid=await readVersions(()=>new Response('invalid',{headers:{'content-type':'application/octet-stream'}}));
assert.deepEqual(invalid.visits,[link,media]);assert.equal(invalid.result.mediaIssue,'format');
pass('Generic binary response still requires MP4 signature');
await assert.rejects(verifiedWheel(async(url,opts)=>{
 assert.equal(new URL(url).hostname,'files.pythonhosted.org');
 assert.equal(opts.redirect,'error');return new Response('wrong package');
}),/checksum/);
await assert.rejects(verifiedWheel(async()=>new Response('x',{headers:{'content-length':5000000}})),/unavailable/);
pass('Refuse altered or oversized dependencies before running them');
for(const id of ['../wrong','--self-test','wrong;id','a'.repeat(29),'','a\nb'])
 assert.equal(await readPublicReel(id,AbortSignal.timeout(200)),undefined);
assert.equal(await readPublicReel(code,AbortSignal.abort()),undefined);
pass('Reject malformed inputs and aborted requests before starting any helper');
if(process.env.GITHUB_ACTIONS==='true'||process.argv.includes('--with-wheel')){
 assert.ok(await prepareReader(),'The pinned yt-dlp extractor must pass its offline fixture');
 pass('Verified yt-dlp wheel and real Instagram extractor with a synthetic page');
}
console.log(count+' Instagram checks passed.');
