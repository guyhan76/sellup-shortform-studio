import {speechContext,sameSubject,parseReferenceLink,transcriptText,stripTimestamps,pastedTranscript} from './public/link-tools.mjs';
import assert from 'node:assert/strict';
import {fetchReel,permalink,writeVideoWithCaption} from './reel-source.mjs';
import {adapt,extract,extractCards,referenceBrief,inspectResult} from './reference.mjs';
let n=0;
const ok=(value,msg)=>{assert.ok(value,msg);console.log('PASS reference',++n,msg)};
const env={STUDIO_AI_API_KEY:'fixture',STUDIO_AI_ENABLED:'1',STUDIO_AI_MODEL:'fixture',STUDIO_AI_ORGANIZATION_ID:'org-test',STUDIO_AI_PROJECT_ID:'proj_test'};
const link='https://www.instagram.com/reel/test_clip/';
ok(permalink(link+'?tracking=xyz')===link,'Drop link tracking');
for(const raw of ['https://www.instagram.com.example.test/reel/test_clip/','http://instagram.com/p/test_clip','https://instagram.com:8080/p/test_clip','https://example.com@instagram.com/reel/test_clip','data:text/plain,ok','https://instagram.com/accounts/login'])assert.throws(()=>permalink(raw));
ok(true,'Link types and authority checked');
const doc=html=>new Response(html,{headers:{'Content-Type':'text/html'}});
const video=()=>new Response(Buffer.from('....ftypisom-media'),{headers:{'Content-Type':'video/mp4'}});
const html='<meta property="og:video:secure_url" content="https://video.cdninstagram.com/test.mp4?a=1&amp;b=2">';
let seen=[];
const media=await fetchReel(link,async(url,opts)=>{
 assert.equal(opts.redirect,url===link?'manual':'error');assert.equal(opts.credentials,'omit');seen.push(url);return url===link?doc(html):video();
});
ok(media.length&&seen[1]==='https://video.cdninstagram.com/test.mp4?a=1&b=2','Public media metadata only');
const ld='<script type="application/ld+json">'+JSON.stringify({'@type':'VideoObject',contentUrl:'https://s.fbcdn.net/clip.mp4'})+'</script>';
ok((await fetchReel(link,async url=>url===link?doc(ld):video())).length,'Structured public video metadata');
for(const bad of ['<meta property="og:description" content="caption only">',html.replace('video.cdninstagram.com','other.example'),html.replace('https:','http:'),'<meta property="og:url" content="https://instagram.com/p/not_this/">'+html]){
 let calls=0;
 await assert.rejects(fetchReel(link,async()=>{calls++;return doc(bad)}),e=>e.status===422);
 assert.equal(calls,1);
}
ok(true,'No caption substitution or foreign downloads');
await assert.rejects(fetchReel(link,async url=>url===link?doc(html):new Response('not a video',{headers:{'content-type':'video/mp4'}})));
await assert.rejects(fetchReel(link,async url=>url===link?doc(html):new Response('x',{headers:{'content-type':'video/mp4','content-length':'60000000'}})),e=>e.status===413);
ok(true,'Media type and size enforced');
const player=item=>'<script type="application/json" data-test="1">'+JSON.stringify({data:[item,{code:'unrelated',video_url:'https://unrelated.fbcdn.net/other.mp4'}]})+'</script>';
const src='https://s.cdninstagram.com/test.mp4';
const lookup=(page,allowCaption=true)=>fetchReel(link,async(url,opts)=>{
 if(url===link)return doc(page);
 assert.equal(url,src);assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');
 return video();
},{allowCaption});
const item={code:'test_clip',video_versions:[{url:'https://other.example/demo.mp4'},{url:src}]};
const identity='<meta property="og:url" content="https://www.instagram.com/channel/p/test_clip/">';
ok(Buffer.isBuffer(await lookup(identity+player(item))),'Public MP4 identified by code, ignoring other recommendations and foreign variants');
ok(Buffer.isBuffer(await lookup(player({shortcode:'test_clip',video_url:src}))),'Alternate public player format');
for(const bad of [player({...item,code:'other'}),player({...item,user:{is_private:true}}),identity.replace('test_clip','elsewhere')+player(item),player({code:'other',caption:{text:'wrong'}})])await assert.rejects(lookup(bad),e=>e.status===422);
ok(true,'Reject other posts, private items and misidentified pages');
const captionDoc=identity+'<meta property="og:description" content="2 likes, 1 comment - fixture on December 10: &quot;가방 &amp; 컵&#10;어떻게 골라요?&quot;.">';
assert.deepEqual(await lookup(captionDoc),{kind:'caption',caption:'가방 & 컵\n어떻게 골라요?'});
await assert.rejects(lookup(captionDoc,false),e=>e.status===422);
ok(true,'Explicit opt-in for caption only with post identity');
const fromPost=await lookup(player({code:'test_clip',caption:{text:'제목과 캡션'}}));
ok(fromPost.kind==='caption'&&fromPost.caption==='제목과 캡션'&&!fromPost.spoken,'Text is never a video transcript');
{
 const caption='컵 고르는 법 🥤\n첫째, 손잡이를 보세요.';
 const page=player({...item,caption:{text:caption}});
 const request=async url=>url===link?doc(page):video();
 const bundle=await fetchReel(link,request,{allowCaption:true,includeVideoCaption:true,allowTranscript:true});
 assert.equal(bundle.kind,'video');
 const parts=[];
 let headers;
 writeVideoWithCaption({writeHead(status,h){assert.equal(status,200);headers=h},write:b=>parts.push(b),end:b=>parts.push(b)},bundle);
 const body=Buffer.concat(parts);
 assert.equal(body.length,headers['Content-Length']);
 assert.equal(headers['Cache-Control'],'no-store');
 assert.equal(headers['Cross-Origin-Resource-Policy'],'same-origin');
 const form=await new Response(body,{headers}).formData();
 assert.equal(form.get('caption'),caption);
 assert.equal(form.get('video').type,'video/mp4');
 assert.deepEqual(await form.get('video').arrayBuffer(),await video().arrayBuffer());
 ok(true,'Public video and Unicode post caption arrive as separate fields in one response');
 ok(Buffer.isBuffer(await lookup(page))&&Buffer.isBuffer(await fetchReel(link,request,{includeVideoCaption:true}))&&
  Buffer.isBuffer(await fetchReel(link,async url=>url===link?doc(player(item)):video(),{includeVideoCaption:true,allowCaption:true})),
  'Video-only clients, disabled captions and posts without captions retain raw MP4');
}
// Instagram may return an author-qualified canonical path. Validate each hop before fetching.
const moveTo=location=>new Response(null,{status:302,headers:{location}});
const canonicalPost='https://www.instagram.com/author/p/test_clip/';
const hopsIG=[];
const recovered=await fetchReel(link+'?evlk=drop',async(url,opts)=>{
 hopsIG.push(url);
 assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,url===src?'error':'manual');
 assert.ok(!Object.keys(opts.headers).some(k=>/cookie|authorization/i.test(k)));
 if(url===link)return moveTo('/author/p/test_clip/?tracking=discard');
 return url===canonicalPost?doc(player(item)):video();
});
assert.deepEqual(hopsIG,[link,canonicalPost,src]);
ok(Buffer.isBuffer(recovered),'Only follow same-post public Instagram redirects and remove tracking');
for(const location of [link,'/accounts/login/?next=private','//example.test/p/test_clip/','/p/elsewhere/',
 'http://www.instagram.com/p/test_clip/','https://someone@www.instagram.com/p/test_clip/','/challenge/','/author/p/test_clip/extra']){
 let calls=0;
 await assert.rejects(fetchReel(link,async()=>{calls++;return moveTo(location)}),
  e=>e.status===422&&!e.message.includes('private')&&(!location.includes('login')||e.message.includes('로그인')));
 assert.equal(calls,1);
}
ok(true,'No request to login, challenge, other posts, loop or foreign destination');
let redirectCount=0;
await assert.rejects(fetchReel(link,async()=>moveTo('/user'+(++redirectCount)+'/p/test_clip/')),e=>e.status===422);
ok(redirectCount===3,'Public redirects have a strict total request limit');
for(const [status,notice] of [[403,/거절/],[404,/공개 범위/],[429,/횟수/]]){
 await assert.rejects(fetchReel(link,async()=>new Response('not for display',{status})),e=>notice.test(e.message)&&!e.message.includes('display'));
}
ok(true,'Distinguish refusal, unavailable post and throttling without echoing upstream bodies');
const track='https://media.cdninstagram.com/a.vtt';
const withTrack={...item,video_subtitles_uri:track,caption:{text:'광고주 캡션'}};
const readIG=(post,read)=>fetchReel(link,async(url,opts)=>{
 if(url===link)return doc(player(post));
 assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');
 return read(url);
},{allowTranscript:true,allowCaption:true});
const fetchedTracks=[];
const transcribed=await readIG(withTrack,url=>{
 fetchedTracks.push(url);
 return new Response('WEBVTT\n\n00:00.000 --> 00:02.000\n첫마디\n\n00:03.000 --> 00:05.000\n둘째',{headers:{'Content-Type':'text/vtt'}});
});
assert.deepEqual(fetchedTracks,[track]);
assert.deepEqual(transcribed,{kind:'transcript',spoken:'첫마디\n둘째',caption:'광고주 캡션',hasVideo:true});
ok(true,'Public WebVTT supplies speech separately from a caption, before downloading video');
let forbiddenTrack=0;
for(const post of [{...withTrack,owner:{is_private:true}},{...withTrack,code:'someone_else'}])
 await assert.rejects(readIG(post,()=>{forbiddenTrack++;return video()}),e=>e.status===422);
const badTrack=await readIG({...withTrack,video_subtitles_uri:'https://other.example/wrong.vtt'},url=>{
 if(url!==src)forbiddenTrack++;
 return video();
});
ok(forbiddenTrack===0&&Buffer.isBuffer(badTrack),'Never fetch other posts, private tracks or non-CDN subtitle URLs');
for(const bad of [doc('login'),moveTo('https://example.test'),new Response('WEBVTT\n\ninvalid'),
 new Response('xxx',{headers:{'Content-Type':'text/vtt','Content-Length':2000000}})]){
 const result=await readIG(withTrack,url=>url===src?video():bad);
 assert.ok(Buffer.isBuffer(result));
}
ok(true,'Malformed, redirected and oversized subtitles do not break MP4 preview');
const transcriptLd=url=>doc('<script type="application/ld+json">'+JSON.stringify({'@type':'VideoObject',url,transcript:'대사만'})+'</script>');
const byId=url=>fetchReel(link,async()=>transcriptLd(url),{allowTranscript:true});
assert.deepEqual(await byId(canonicalPost),{kind:'transcript',spoken:'대사만',caption:'',hasVideo:false});
for(const url of [undefined,'https://instagram.com/p/something_else/'])await assert.rejects(byId(url));
ok(true,'Structured transcript requires matching permalink');
const gallery='https://www.instagram.com/p/test_album/';
const pics=['https://pic.cdninstagram.com/a.jpg','https://s.fbcdn.net/b.jpg'];
const picBytes=n=>Buffer.from([255,216,255,n,255,217]);
const albums={code:'test_album',caption:{text:'게시물 내용'},carousel_media:pics.map(url=>({image_versions2:{candidates:[{url}]}}))};
let downloads=[];
const album=(post,broken=false)=>fetchReel(gallery+'?share=discard',async(url,opts)=>{
 assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,url===gallery?'manual':'error');
 if(url===gallery)return doc(player(post));
 downloads.push(url);
 if(broken&&url===pics[1])return doc('not a photo');
 return new Response(picBytes(pics.indexOf(url)),{headers:{'Content-Type':'image/jpeg'}});
},{allowCards:true,allowCaption:true});
const imported=await album(albums);
assert.deepEqual(downloads,pics);
ok(imported.kind==='cards'&&imported.caption==='게시물 내용'&&imported.photos[0].endsWith(picBytes(0).toString('base64'))&&!JSON.stringify(imported).includes('cdninstagram'),'Carousel order preserved and CDN links not returned');
const graph={shortcode:'test_album',edge_sidecar_to_children:{edges:pics.map(display_url=>({node:{display_url}}))}};
ok((await album(graph)).photos.length===2,'Sidecar metadata');
ok((await album({code:'test_album',__typename:'GraphImage',display_url:pics[0]})).photos.length===1,'Single photo');
downloads=[];
for(const mod of [{carousel_media_count:4},{carousel_media:Array(21).fill({display_url:pics[0]})},{carousel_media:[{display_url:'https://images.example.test/x.jpg'}]},{carousel_media:[{display_url:pics[0],is_video:true}]}]){
 const partial=await album({...albums,...mod});
 assert.ok(partial.warning&&partial.caption&&!partial.photos.length);
}
await assert.rejects(album({...albums,code:'other'}));
await assert.rejects(album({...albums,user:{is_private:true}}));
ok(!downloads.length,'No unrelated, private, mixed, oversized or partial album fetches');
const failed=await album(albums,true);
ok(!failed.photos.length&&failed.warning&&failed.caption,'A missing photo never silently shifts the rest');
const a=Buffer.alloc(46);a.write('RIFF');a.writeUInt32LE(38,4);a.write('WAVEfmt ',8);a.writeUInt32LE(16,16);a.writeUInt16LE(1,20);a.writeUInt16LE(1,22);a.writeUInt32LE(16000,24);a.writeUInt16LE(16,34);a.write('data',36);a.writeUInt32LE(2,40);
const frame={sec:.1,jpg:Buffer.from([255,216,255,217]).toString('base64')};
const mediaInput={audio:a.toString('base64'),frames:[frame],consent:true};
const complete=value=>Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(value)}]}]});
const photoInput={consent:true,photos:[0,1].map(i=>picBytes(i).toString('base64')),captionImage:picBytes(2).toString('base64'),url:'secret',clientId:'secret'};
let sent=0;
for(const update of [{consent:false},{photos:[] ,captionImage:null},{photos:['foo']},{photos:Array(21).fill(photoInput.photos[0])},{captionImage:'not an image'}])
 await assert.rejects(extractCards({...photoInput,...update},env,()=>{sent++}));
ok(!sent,'Reject unapproved, oversized or invalid inputs before calling AI');
const response={title:'표지',cards:[{number:1,copy:'표지',scene:'큰 글자'},{number:2,copy:'',scene:'빨간 컵'}],caption:'캡처 본문'};
const recognized=await extractCards(photoInput,env,async(url,opts)=>{
 sent++;const req=JSON.parse(opts.body),content=req.input[0].content;
 assert.equal(req.store,false);assert.ok(!opts.body.includes('secret')&&content[4].text.includes('캡션 캡처'));
 assert.deepEqual(content.filter(x=>x.type==='input_image').map(x=>x.image_url.split(',')[1]),[...photoInput.photos,photoInput.captionImage]);
 return complete(response);
});
ok(sent===1&&recognized.title==='표지'&&recognized.slides==='1장 · 표지'&&recognized.scenes.includes('2장 · 빨간 컵')&&recognized.caption==='캡처 본문','One request isolates printed copy, description and caption');
const ignored=await extractCards({...photoInput,captionImage:null},env,async()=>complete(response));
ok(!ignored.caption,'Never invent captions from card images');
const justCaption=await extractCards({...photoInput,photos:[]},env,async()=>complete({...response,cards:[]}));
ok(!justCaption.slides&&justCaption.caption==='캡처 본문','Separate caption screenshot only');
for(const cards of [[],response.cards.slice().reverse(),response.cards.slice(1),[response.cards[0],response.cards[0]]])
 await assert.rejects(extractCards(photoInput,env,async()=>complete({...response,cards})));
ok(true,'Missing, duplicate or reordered output rejected');
let count=0;
for(const patch of [{consent:false},{audio:'bogus'},{frames:[{...frame,jpg:'invalid'}]},{frames:Array(19).fill(frame)}])
 await assert.rejects(extract({...mediaInput,...patch},env,async()=>{count++}));
ok(count===0,'Validate all media and consent before billing');
const output=await extract(mediaInput,env,async(url,opts)=>{
 count++;assert.equal(opts.headers['OpenAI-Project'],'proj_test');assert.equal(opts.redirect,'error');
 if(url.endsWith('/audio/transcriptions')){
  assert.equal(opts.body.get('file').name,'speech.wav');
  assert.equal(opts.body.get('model'),'gpt-transcribe');
  return Response.json({text:'왜 그럴까요?'});
 }
 const content=JSON.parse(opts.body);
 assert.equal(content.store,false);assert.equal(content.input[0].content[1].type,'input_image');
 return complete({title:'고르는 방법',subtitle:'고르는 방법',action:'고개를 젓는다',caption:'작성자 설명'});
});
ok(count===2&&output.title==='고르는 방법'&&output.caption==='작성자 설명'&&output.spoken==='왜 그럴까요?'&&output.action&&output.subtitle,'Speech and sampled frames returned separately');
const partial=await extract(mediaInput,env,async url=>url.endsWith('transcriptions')?new Response('private',{status:403}):complete({subtitle:'제목',action:''}));
ok(!partial.spoken&&partial.subtitle==='제목'&&partial.warnings.length===1&&!JSON.stringify(partial).includes('private'),'Partial results and safe errors');
const input={consent:true,reference:{kind:'cards',signal:'댓글',question:'재질은 무엇인가요?',slides:'첫 장은 질문\n둘째 장은 답변',caption:'캡션 별도',spoken:'private'},topic:'캠핑 컵',facts:'접이식 손잡이',format:'shortform',type:'노출형',goal:'저장',duration:30,clientId:'private',url:'private',email:'private'};
const cap={kind:'caption',caption:'질문과 비교',signal:'댓글',spoken:'ignored'};
const capBrief=referenceBrief({...input,reference:cap});
assert.throws(()=>referenceBrief({...input,reference:{...cap,caption:''}}));
ok(capBrief.reference.kind==='caption'&&!capBrief.reference.spoken&&capBrief.reference.caption===cap.caption,'Caption-only source has no spoken audio or invented video');
const design={points:['납작하게 접기','작은 가방에 보관'],selection:'가방 안에 넣기',proof:['손잡이를 접어'],path:'',item:'',reward:''};
const incomplete={title:'가방에 쏙 들어가는 컵',design,analysis:{hook:'질문',need:'공간',transition:'비교 후',rhythm:'문답'},target:'캠핑 초보',headlines:['뭘 챙기세요?','가방이 꽉 찼나요?','손잡이 접어 봤어요?'].map(text=>({text,parts:{audience:"",number:"",gain:"",verb:""},empathy:4,benefit:4,curiosity:4,reason:'공감'})),recommended:1,body:{intro:'짐이 또 걸리죠?',problem:'가방 지퍼에 손잡이가 걸려요.',transition:'이 컵은 손잡이가 접혀요.',solution:'손잡이를 접으면 옆 칸에 쏙 들어가요.'},cta:'다음 캠핑 전에 보게 저장해 주세요.',caption:'다음 캠핑 전 저장해요.',directions:'손을 크게 담는다.',review:'동작 확인'};
const result={...incomplete,headlines:['확인','볼까요?','따라 해요'].map((verb,i)=>({
 ...incomplete.headlines[i],text:'캠핑족, 짐 줄일 1단계 '+verb,parts:{audience:'캠핑족',gain:'짐 줄일',number:'1단계',verb}}))};
function composeExample(raw){
 return {...raw,subject:'컵',body:Array.isArray(raw.body)?raw.body:{...raw.body,solution:[raw.body.solution]}};
}
let charged=0;
const out=await adapt(input,env,async(url,opts)=>{
 charged++;const j=JSON.parse(opts.body);
 ok(!opts.body.includes('private')&&j.input.includes('캡션 별도')&&j.input.includes('첫 장은 질문'),'Explicit card copy and caption only');
 ok(['이문공호','전환','원본','단일 CTA','A형','OX','숙제 1','숙제 2','design.proof'].every(t=>j.instructions.includes(t)),'Lecture and format guidance');
 return complete(composeExample(result));
});
ok(charged===1&&out.cta===result.cta&&out.title===result.title&&out.body.join('|')===Object.values(result.body).join('|'),'One call returns title, four ordered sections, CTA and caption');
const rewritten=await adapt({...input,revision:{title:'수정한 제목',caption:'수정한 캡션',head:'헤더',body:'직접 적은 본문',cta:'저장하세요',request:'다른 장면'}},env,async(url,opts)=>{
 const j=JSON.parse(opts.body),schema=j.text.format.schema;
 assert.deepEqual(schema.properties.body.required,['intro','problem','transition','solution']);
 assert.ok(schema.required.includes('title')&&j.instructions.includes('body.transition'));
 const revision=JSON.parse(j.input).revision;
 assert.equal(revision.title,'수정한 제목');assert.equal(revision.caption,'수정한 캡션');
 return complete(composeExample(result));
});
ok(rewritten.body[2]===result.body.transition,'Revisions include edited title and caption with the structured body');
const reel={kind:'reel',action:'손을 든다',signal:'조회수'};
ok(referenceBrief({...input,reference:reel}).reference.action==='손을 든다','Silent action references');
for(const patch of [{consent:false},{reference:{...reel,action:''}},{reference:{...input.reference,slides:''}},{duration:55},{topic:''}]){
 await assert.rejects(adapt({...input,...patch},env,async()=>{charged++}));
}
ok(charged===1,'Incomplete source never sent');
for(const patch of [{title:''},{title:'9000원'},{body:{...result.body,transition:''}},{recommended:4},{body:[]},{caption:'가격 9000원'},{cta:'무조건 성공'}])await assert.rejects(adapt(input,env,async()=>complete(composeExample({...result,...patch}))));
ok(true,'Invalid composition and unsupported claims blocked');
const same='오늘은 매일 출근할 때 가방에 챙길 물건을 하나씩 자세히 살펴봐요.';
await assert.rejects(adapt({...input,reference:{...reel,spoken:same}},env,async()=>complete(composeExample({...result,body:{...result.body,solution:same}}))));
ok(true,'Reject long copied reference lines');
await assert.rejects(adapt({...input,format:'cardnews'},env,async()=>complete(result)));
const cards=await adapt({...input,format:'cardnews'},env,async()=>complete({...result,subject:'컵',body:Array.from({length:6},(_,i)=>'카드 '+i)}));
ok(cards.body.length===6,'Cover plus six body slides plus CTA');
ok(inspectResult(incomplete,referenceBrief(input)).quality.issues.some(s=>s.includes('수치')&&s.includes('이익')),'Incomplete heads are flagged during internal review only');
const ref={...input,presentation:'2인 대화형',goal:'댓글',route:'댓글 키워드 소풍, 접는 법을 DM으로 전달'};
const dialogue={...result,body:['[친구] 컵이 또 걸려?','[진행자] 손잡이가 튀어나와서 가방 지퍼가 안 닫히잖아.','[진행자] 손잡이를 접어 봐. 아까 튀어나오던 부분이 컵 옆에 딱 붙었지? 가방 옆 칸에 쏙 들어가고 지퍼가 끝까지 닫혀.','[친구] 그럼 내 컵도 옆에 넣을래.'],
 headlines:['캠핑족, 짐 줄이는 1가지 따라 해요','캠핑족, 짐 줄이는 1가지 볼까요?','캠핑족, 짐 줄이는 1가지 확인해요'].map((text,i)=>({...result.headlines[i],text,parts:{audience:'캠핑족',number:'1가지',gain:'짐 줄이는',verb:['따라 해요','볼까요?','확인해요'][i]}})),
 design:{...design,path:'DM',item:'소풍',reward:'접는 법'},cta:'‘소풍’ 댓글 남기면 접는 법을 DM으로 보내드려요.',caption:'댓글에 ‘소풍’을 남기세요.'};
function structuredDialogue(patch){
 const draft={...dialogue,...patch},lines=draft.body;
 return {...draft,body:{intro:lines[0],problem:lines[1],transition:'[진행자] 이 접이식 컵을 봐.',solution:lines.slice(2).join('\n')}};
}
const review=async(patch={},settings={})=>inspectResult(structuredDialogue(patch),referenceBrief({...ref,...settings})).quality.issues;
assert.deepEqual(await review(),[]);
ok(true,'Two speakers, one comment keyword and confirmed DM reward');
ok((await review({body:dialogue.body.slice(0,-1)})).some(x=>x.includes('친구')),'Missing friend reaction');
ok((await review({}, {route:''})).some(x=>x.includes('전달 약속')),'No borrowed DM promise');
ok((await review({headlines:dialogue.headlines.map(h=>({...h,text:h.text.replace('1가지','3가지'),parts:{...h.parts,number:'3가지'}})),design:{...dialogue.design,proof:['손잡이를 접어','옆 칸에']}})).some(x=>x.includes('3가지 약속, 본문 근거 2개')),'Three promised with two demonstrated');
ok((await review({}, {goal:'상담'})).some(x=>x.includes('상담 한 가지만')),'Comment instead of consultation flagged');
ok((await review({cta:'댓글 남기고 저장하고 상담을 신청하세요.'},{goal:'상담'})).some(x=>x.includes('상담 한 가지만')),'Multiple actions flagged');
const consultation={goal:'상담',route:'상담 신청란에 가방 폭을 입력하면 맞는 컵 안내'};
assert.deepEqual(await review({cta:'상담 신청란에 가방 폭을 남기면 맞는 컵을 알려드려요.',caption:'상담 신청란에 가방 폭을 남겨 주세요.',design:{...design,path:'상담 신청란',item:'가방 폭',reward:'맞는 컵'}},consultation),[]);
ok(true,'Consultation with verified route, input and answer');
ok((await review({cta:'상담을 신청하세요.'},consultation)).some(x=>x.includes('받을 정보')),'Vague consultation offer needs review');
ok((await review({headlines:dialogue.headlines.map(h=>({...h,text:h.text.replace('1가지','20대'),parts:{...h.parts,number:'20대'}}))})).some(x=>x.includes('수치 근거')),'Age alone cannot substantiate a benefit');
ok(referenceBrief({...input,presentation:'2인 대화형',format:'cardnews'}).presentation==='자동','Card output suppresses stale dialogue format');
const fragmentHead=dialogue.headlines.map(({text,...h})=>h);
const fromParts=await adapt(ref,env,async(url,opts)=>{
 const schema=JSON.parse(opts.body).text.format.schema;
 assert.equal(Object.keys(schema.properties).at(-1),'design');
 assert.equal('text' in schema.properties.headlines.items.properties,false);
 return complete(composeExample(structuredDialogue({headlines:fragmentHead})));
});
ok(fromParts.headlines[1].text==='캠핑족, 짐 줄이는 1가지 볼까요?'&&!('quality' in fromParts),'Reference uses the same four fragments as the direct editor');
const early=await review({headlines:dialogue.headlines.map(h=>({...h,text:h.text+' 더 알고 싶으면 댓글을 남겨요'})),body:['[자막] 어떤 컵이 편할까요?',...dialogue.body.slice(0,-1),'[친구] 다른 건요?','[진행자] 댓글 남겨 주세요.']});
ok(['16자','마지막 친구','본문의 전환 요청'].every(word=>early.some(s=>s.includes(word))),'Long title, repeated call and question without reaction all flagged');
const onlySubtitle=await review({body:['[자막] 신청하면 맞는 컵을 안내합니다.','[친구] 왜요?','[진행자] 손잡이를 접어 봐.','[친구] 이걸 쓸래.'],cta:'상담 신청란에 가방 폭을 남겨주세요.',caption:'상담 신청란에 가방 폭을 남겨주세요.',design:{...design,path:'상담 신청란',item:'가방 폭',reward:'맞는 컵'}},consultation);
ok(['받을 정보','30초'].every(word=>onlySubtitle.some(s=>s.includes(word))),'A subtitle is neither spoken time nor a spoken consultation benefit');
const videoId='Ab1_2-34567',shorts='https://www.youtube.com/shorts/'+videoId;
const tik='https://www.tiktok.com/@example.creator/video/7123456789012345678';
const ytWatch='https://www.youtube.com/watch?v='+videoId;
const provider=name=>Response.json({type:'video',provider_name:name,title:'  예시 제목\n 두 줄 ',author_name:'ignored',html:'<script>ignored()</script>'});
ok(parseReferenceLink(shorts+'?si=ignored#more').url===shorts&&parseReferenceLink('https://youtu.be/'+videoId+'?t=4').url===ytWatch,'Normalize Shorts, short shares and remove tracking');
ok(parseReferenceLink(ytWatch.replace('www.','m.')+'&list=ignored').url===ytWatch&&parseReferenceLink(tik+'?lang=ko').url===tik,'Mobile YouTube watch and TikTok video paths');
for(const raw of [shorts+'zz','https://www.youtube.com/feed',ytWatch+'&v=bad',shorts.replace('youtube.com','youtube.com.example.test'),tik.replace('https:','http:'),tik.replace('www.','test@www.'),tik.replace('.com/','.com:1234/'),'https://vt.tiktok.com/','https://www.tiktok.com/@creator','https://example.test/shorts/'+videoId]){
 let calls=0;
 await assert.rejects(fetchReel(raw,async()=>{calls++}),e=>e.status===400);
 assert.equal(calls,0);
}
ok(true,'Unsupported platform paths fail locally');
const yt=await fetchReel(shorts+'?si=tracker',async(url,options)=>{
 const u=new URL(url);assert.equal(u.origin+u.pathname,'https://www.youtube.com/oembed');assert.equal(u.searchParams.get('url'),ytWatch);
 assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');assert.ok(!JSON.stringify(options.headers).includes('Authorization'));return provider('YouTube');
});
assert.deepEqual(yt,{kind:'metadata',platform:'youtube',url:shorts,title:'예시 제목 두 줄'});
ok(true,'Only public YouTube title, never media or HTML');
const shared='https://vt.tiktok.com/AbC1234/';
const jump=location=>new Response(null,{status:302,headers:{location}});
const tk=await fetchReel(shared+'?x=tracking',async(url,opts)=>{
 if(url===shared){assert.equal(opts.redirect,'manual');return jump(tik+'?share=ignored')}
 const u=new URL(url);assert.equal(u.origin+u.pathname,'https://www.tiktok.com/oembed');assert.equal(u.searchParams.get('url'),tik);return provider('TikTok');
});
ok(tk.platform==='tiktok'&&tk.url===tik&&tk.kind==='metadata'&&!tk.spoken&&!tk.html,'Resolve TikTok share to canonical post without forwarding markup');
ok(parseReferenceLink('https://vm.tiktok.com/Z1234567').short&&parseReferenceLink('https://www.tiktok.com/t/Z1234567/').short,'Recognize TikTok mobile share paths');
for(const invalid of ['https://other.example/video',ytWatch,tik.replace('https:','http:'),shared]){
 let hops=0;await assert.rejects(fetchReel(shared,async()=>{hops++;return jump(invalid)}),e=>e.status===422);assert.equal(hops,1);
}
ok(true,'TikTok share cannot leave permitted paths or follow a loop');
for(const response of [doc('Login'),Response.json({type:'video',provider_name:'TikTok',title:'other'}),Response.json({type:'video',provider_name:'YouTube',title:' '}),Response.json({title:'a'.repeat(70000)}),new Response('private',{status:403})]){
 await assert.rejects(fetchReel(shorts,async()=>response),e=>e.status===422&&!e.message.includes('private'));
}
ok(true,'Inaccessible or mismatched metadata offers local fallback');
ok(transcriptText('\uFEFF1\r\n00:00:00,001 --> 00:00:01,000\r\n<i>한 줄</i>\r\n\r\n2\r\n00:00:02,000 --> 00:00:03,000\r\n둘째','srt')==='한 줄\n둘째','SRT sequence numbers and timestamps removed');
ok(transcriptText('WEBVTT\n\nNOTE sample\n\n00:00.100 --> 00:02.300 align:start\n안녕\n\n00:02.300 --> 00:03.000\n안녕\n친구 &amp; 나','vtt')==='안녕\n친구 & 나','VTT notes, rolling cue and formatting handled');
ok(transcriptText('1\n2가지 방법','txt')==='1\n2가지 방법','Plain copy preserves numbers');
for(const args of [['','txt'],['hello','vtt'],['a'.repeat(9001),'txt'],['bad\u0000','srt'],['x','html']])assert.throws(()=>transcriptText(...args));
ok(true,'Invalid transcripts cannot replace existing text');
const titleRef={kind:'metadata',signal:'조회수',platform:'youtube',publicTitle:'소개 영상',url:shorts,spoken:'not transcribed'};
const titleBrief=referenceBrief({...input,reference:titleRef,channel:'tiktok'});
ok(!titleBrief.reference.spoken&&!titleBrief.reference.url&&titleBrief.channel==='tiktok','Title is separate from destination and unobserved media');
const titleDraft=await adapt({...input,reference:titleRef,channel:'youtube'},env,async(url,opts)=>{
 const j=JSON.parse(opts.body);
 assert.ok(j.instructions.includes('유튜브 쇼츠')&&j.instructions.includes('영상은 미확인')&&!j.input.includes(videoId)&&!j.input.includes('not transcribed'));
 return complete(composeExample(result));
});
ok(titleDraft.analysis.rhythm==='원본 영상 미확인'&&titleDraft.analysis.transition==='원본 영상 미확인','A title never implies verified footage or pacing');
for(const patch of [{reference:{...titleRef,platform:'unknown'}},{reference:{...titleRef,publicTitle:''}},{channel:'unknown'}])assert.throws(()=>referenceBrief({...input,...patch}));
ok(true,'Require known platforms and nonempty title');
const mixed=referenceBrief({...input,reference:{...titleRef,kind:'reel',spoken:'사용자 대사'}});
ok(mixed.reference.spoken==='사용자 대사'&&mixed.reference.publicTitle==='소개 영상'&&!mixed.reference.url,'User transcript remains distinct from metadata');
const embed=id=>Response.json({type:'video',provider_name:'TikTok',embed_product_id:id,html:'ignored'});
assert.deepEqual(await fetchReel(tik,async()=>embed('7123456789012345678')),{kind:'link',platform:'tiktok',url:tik});
ok(true,'TikTok embed-only response verifies link without fake post copy');
await assert.rejects(fetchReel(tik,async()=>embed('7000000000000000000')),e=>e.status===422);
ok(true,'TikTok embed id mismatch rejected');
ok(stripTimestamps('0:00\n첫 줄\n00:03 다음 줄\n약속은 09:30\n1:02:03 끝')==='첫 줄\n다음 줄\n약속은 09:30\n끝','Optional pasted transcript cleanup preserves times in dialogue');
ok(pastedTranscript('0:00\n안녕하세요\n0:02 약속은 15:30')==='안녕하세요\n약속은 15:30','YouTube-style pasted transcript keeps spoken times');
ok(pastedTranscript('[00:00] 첫 장면\n[00:02]동작')==='첫 장면\n동작','Bracketed caption cues');
ok(pastedTranscript('1\n00:00:00,000 --> 00:00:03,000\n이건 어때요?')==='이건 어때요?'&&pastedTranscript('WEBVTT\n\n00:00.000 --> 00:03.000\n문장')==='문장','Pasted SRT and VTT');
ok(!pastedTranscript('09:30 미팅\n10:00 종료')&&!pastedTranscript('0:00 시작')&&!pastedTranscript('요금 10:00'),'Ordinary notes remain untouched');
assert.throws(()=>pastedTranscript('0:00 첫 줄\n0:03 '+'나'.repeat(9001)));
ok(true,'No silent transcript truncation');
const noisy={kind:'reel',signal:'기타',spoken:'얼굴 시술 전 발자국 주름 관리 비용을 물어봤어요.',caption:'정보는 댓글로 [별명]을 남겨주세요.'};
const skin=speechContext(noisy);
ok(skin.focus==='팔자주름'&&skin.consult&&skin.corrected.includes('팔자주름')&&noisy.spoken.includes('발자국'),'Context corrects speech while preserving the original');
ok(!speechContext({spoken:'발바닥에 남은 발자국 주름'}).focus&&!speechContext({spoken:'가방을 고르는 법',caption:'댓글에 팔자주름을 입력해요'}).focus,'No replacement for unrelated speech or a comment password');
const commonError=speechContext({spoken:'쌩얼에 인디언벤드와 처진 발자주름이 고민이에요.'});
ok(commonError.consult&&commonError.focus==='팔자주름'&&commonError.corrected.includes('처진 팔자주름'),'Spoken near-homophones are recognized with corroborating facial context');
const consult={...input,reference:noisy,topic:sameSubject,goal:'상담',facts:'',type:'매출전환형'};
const bad={...result,subject:'비율',title:'비율 확인',body:{intro:'어떻게 할까요?',solution:['발자국 주름처럼 보세요.'],transition:'상품을 선택해요.'},cta:'지금 구매하세요.'};
let attempts=0;
const fixed=await adapt(consult,env,async(_,opts)=>{
 attempts++;
 const request=JSON.parse(opts.body);
 const schema=request.text.format.schema.properties;
 assert.equal(JSON.parse(request.input).focus,'팔자주름');
 assert.equal(schema.body.properties.solution.type,'array');
 assert.equal(schema.headlines.items.properties.copy.type,'string');
 assert.ok(request.instructions.includes('댓글 암호'));
 return complete(bad);
});
ok(attempts===1&&fixed.editorial&&fixed.title.includes('팔자주름')&&fixed.headlines.length===3&&fixed.body[3].includes('첫째')&&fixed.body[3].includes('둘째')&&fixed.body[3].includes('금액')&&fixed.body[3].includes('총 얼마')&&fixed.cta.includes('상담')&&!/발자국|비율|구매|issues|review/.test(JSON.stringify(fixed)),'A drifted consultation becomes an actionable two-answer script without a diagnostic list or paid retry');
const completeScript={...result,subject:'팔자주름',title:'팔자주름 상담 전에 비용 비교하는 법',
 headlines:['확인','비교해요','따져요'].map((verb,i)=>({...result.headlines[i],text:undefined,copy:'팔자주름 총액 2항목 '+verb,parts:{audience:'팔자주름',gain:'총액',number:'2항목',verb}})),
 body:{intro:'견적이 왜 다르죠?',problem:'처음 금액에 뭐가 포함되는지 모르면 비교하기 어렵죠.',transition:'팔자주름 상담 때 이렇게 물어보세요.',solution:['첫째, 기본 관리에는 무엇이 들어가나요?','둘째, 추가 항목을 합치면 얼마인가요?']},
 design:{...design,item:'팔자주름',reward:'총비용'},cta:'팔자주름이 신경 쓰이는 부분을 짚고 총비용을 상담해 보세요.',caption:'팔자주름 비용을 상담해 보세요.'};
const passed=await adapt(consult,env,async()=>complete(completeScript));
ok(!passed.editorial&&passed.headlines[1].text===completeScript.headlines[1].copy&&!passed.quality&&!passed.review&&passed.body[3]===completeScript.body.solution.join('\n'),'A complete answer keeps natural Korean and exact individual solutions');
for(const solution of [['첫째, 포함 항목을 비교하세요.'],['기본 비용을 적어요.','기본 비용을 적어요.'],['확인해요.','살펴봐요.']]){
 const output=await adapt(consult,env,async()=>complete({...completeScript,body:{...completeScript.body,solution}}));
 assert.ok(output.editorial&&output.body[3].includes('둘째'));
}
ok(true,'One, duplicate or generic answers cannot support two promised points');
await assert.rejects(adapt({...consult,topic:'캠핑용 컵'},env,async()=>complete(completeScript)));
await assert.rejects(adapt({...consult,revision:{...completeScript,head:'수정',body:'유지',request:'질문부터'}},env,async()=>complete(bad)));
ok(true,'Explicit topic overrides source and failed revisions cannot replace prior edits');
const slow={...completeScript,body:{...completeScript.body,transition:'관리 방법의 설명이 길어져서 같은 설명이 계속됩니다. '.repeat(4)},cta:'어떤 관리 방법과 비용을 상담할지 물어볼 수 있게 도와드릴게요.'};
const shortTake={intro:'비용부터 보셨나요?',problem:'가격표만으론 총액을 모르죠.',solution:['첫째, 제게 맞는 관리 방법과 이유는 뭔가요?','둘째, 따로 드는 비용까지 총 얼마인가요?'],transition:'팔자주름 상담 때 물어보세요.',cta:'팔자주름 부위를 짚고 총비용을 상담해 보세요.'};
let requests=0;
const timed=await adapt(consult,env,async(_,opts)=>{
 requests++;
 const request=JSON.parse(opts.body);
 assert.ok(request.text.format.schema.required.includes('shortTake'));
 assert.ok(request.instructions.includes('CTA까지 포함')&&request.instructions.includes('135자'));
 return complete({...slow,shortTake});
});
ok(requests===1&&!timed.editorial&&timed.body[3]===shortTake.solution.join('\n')&&timed.cta===shortTake.cta,'Prefer the complete concise take from the same response without another request');
const durationLength=plan=>(plan.body.join('')+plan.cta).replace(/\[(친구|진행자)\]/g,'').replace(/[^\p{L}\p{N}]/gu,'').length;
for(const duration of [15,20,30])for(const presentation of ['1인 시연형','2인 대화형']){
 const corrected=await adapt({...consult,duration,presentation},env,async()=>complete({...slow,shortTake:{...shortTake,solution:shortTake.solution.slice(0,1)}}));
 assert.ok(corrected.editorial&&corrected.body[3].includes('둘째')&&corrected.cta.includes('상담'));
 assert.ok(durationLength(corrected)<=duration*4.5,duration+'s '+presentation+' exceeds speech limit: '+durationLength(corrected));
 const noCost=await adapt({...consult,reference:{...noisy,spoken:'팔자주름이 신경 쓰여서 상담을 알아봤어요.'},duration,presentation},env,async()=>complete(bad));
 assert.ok(noCost.editorial&&durationLength(noCost)<=duration*4.5&&!noCost.body.join('').includes('비용'));
}
ok(true,'Incomplete short versions never drop an answer and timed consultation copy fits 15, 20 and 30 seconds');
const indirect=await adapt(consult,env,async()=>complete({...completeScript,cta:'상담에서 물어볼 수 있게 도와드릴게요.',shortTake}));
ok(indirect.cta===shortTake.cta&&!indirect.editorial,'Select a direct consultation request instead of a vague offer');
await assert.rejects(adapt({...consult,revision:{...completeScript,head:'수정',body:'유지',request:'짧게'}},env,async()=>complete(slow)));
ok(true,'A failed shortening cannot overwrite a previously edited take');
// Full path through the same final editor as a paid generation. No external calls.
const editDraft=(patch={},request={})=>adapt({...input,...request},env,async()=>complete(composeExample({...result,...patch})));
const tooLong=result.headlines.map(h=>({...h,copy:'처음 장비를 챙긴다면 지금부터 반드시 기억해야 할 '+h.text}));
const shortened=await editDraft({headlines:tooLong});
ok(shortened.headlines.length===3&&shortened.headlines.every(h=>Array.from(h.text.replace(/\s/g,'')).length<=16&&Object.values(h.parts).every(x=>h.text.includes(x))&&!h.copy),'Long AI copy rebuilt from whole A-type fragments for every option');
const weak=result.headlines.map(h=>({...h,parts:{...h.parts,verb:''}}));
weak[2]=result.headlines[2];
const selected=await editDraft({headlines:weak,recommended:0});
ok(selected.headlines[selected.recommended].text===weak[2].text&&selected.headlines.every(h=>h.parts.verb),'Reject weak recommendation and restore alternatives from a supported promise');
for(const [name,patch] of Object.entries({
 age:{headlines:result.headlines.map(h=>({...h,text:h.text.replace('1단계','30대'),parts:{...h.parts,number:'30대'}}))},
 broad:{headlines:result.headlines.map(h=>({...h,text:h.text.replace('캠핑족','누구나'),parts:{...h.parts,audience:'누구나'}}))},
 emptyGain:{headlines:result.headlines.map(h=>({...h,parts:{...h.parts,gain:''}}))},
 wrongBenefit:{headlines:result.headlines.map(h=>({...h,parts:{...h.parts,gain:'비용 절약'}}))},
 noAction:{headlines:result.headlines.map(h=>({...h,parts:{...h.parts,verb:'궁금'}}))},
 missingProblem:{body:{...result.body,problem:''}},
 copiedBridge:{body:{...result.body,transition:result.body.problem}},
 longIntro:{body:{...result.body,intro:'여러분 오늘은 제가 가방에 넣기 좋은 캠핑 컵을 자세히 보여드릴게요.'}},
 repeatedIntro:{body:{...result.body,intro:result.headlines[1].text}},
 vagueCta:{cta:'저장하세요.'},twoActions:{cta:'가방에 넣는 법을 저장하고 댓글을 남겨 주세요.'},
 borrowedPath:{cta:'프로필 링크에서 컵 목록을 저장하세요.'}
})){
 await assert.rejects(editDraft(patch),e=>e.status===502);
 ok(true,'Reject '+name+' without billing a retry');
}
const aligned=await editDraft({headlines:result.headlines.map(h=>({...h,text:h.text.replace('1단계','3단계'),parts:{...h.parts,number:'3단계'}}))});
ok(aligned.headlines.every(h=>h.parts.number==='1단계'&&h.text.includes('1단계')),'A corrected list count updates both the head and its proof labels');
const order=await editDraft();
ok(order.body.join('/')===[result.body.intro,result.body.problem,result.body.transition,result.body.solution].join('/'),'Problem precedes product, demonstration follows product');
const ox=await editDraft({body:{intro:'[자막] 어떤 컵?',problem:'[동작] 지퍼가 걸린다',transition:'[자막] 접이식 컵',solution:'[동작] 접는 컵 ○'}});
ok(ox.body.every(line=>line.startsWith('[')),'Silent demonstration keeps actions without forced narration');
console.log(n+' reference checks passed.');
