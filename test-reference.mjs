import assert from 'node:assert/strict';
import {fetchReel,permalink} from './reel-source.mjs';
import {adapt,extract,extractCards,referenceBrief} from './reference.mjs';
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
 assert.equal(opts.redirect,'error');assert.equal(opts.credentials,'omit');seen.push(url);return url===link?doc(html):video();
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
const gallery='https://www.instagram.com/p/test_album/';
const pics=['https://pic.cdninstagram.com/a.jpg','https://s.fbcdn.net/b.jpg'];
const picBytes=n=>Buffer.from([255,216,255,n,255,217]);
const albums={code:'test_album',caption:{text:'게시물 내용'},carousel_media:pics.map(url=>({image_versions2:{candidates:[{url}]}}))};
let downloads=[];
const album=(post,broken=false)=>fetchReel(gallery+'?share=discard',async(url,opts)=>{
 assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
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
const response={cards:[{number:1,copy:'표지',scene:'큰 글자'},{number:2,copy:'',scene:'빨간 컵'}],caption:'캡처 본문'};
const recognized=await extractCards(photoInput,env,async(url,opts)=>{
 sent++;const req=JSON.parse(opts.body),content=req.input[0].content;
 assert.equal(req.store,false);assert.ok(!opts.body.includes('secret')&&content[4].text.includes('캡션 캡처'));
 assert.deepEqual(content.filter(x=>x.type==='input_image').map(x=>x.image_url.split(',')[1]),[...photoInput.photos,photoInput.captionImage]);
 return complete(response);
});
ok(sent===1&&recognized.slides==='1장 · 표지'&&recognized.scenes.includes('2장 · 빨간 컵')&&recognized.caption==='캡처 본문','One request isolates printed copy, description and caption');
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
 return complete({subtitle:'고르는 방법',action:'고개를 젓는다'});
});
ok(count===2&&output.spoken==='왜 그럴까요?'&&output.action&&output.subtitle,'Speech and sampled frames returned separately');
const partial=await extract(mediaInput,env,async url=>url.endsWith('transcriptions')?new Response('private',{status:403}):complete({subtitle:'제목',action:''}));
ok(!partial.spoken&&partial.subtitle==='제목'&&partial.warnings.length===1&&!JSON.stringify(partial).includes('private'),'Partial results and safe errors');
const input={consent:true,reference:{kind:'cards',signal:'댓글',question:'재질은 무엇인가요?',slides:'첫 장은 질문\n둘째 장은 답변',caption:'캡션 별도',spoken:'private'},topic:'캠핑 컵',facts:'접이식 손잡이',format:'shortform',type:'노출형',goal:'저장',duration:30,clientId:'private',url:'private',email:'private'};
const cap={kind:'caption',caption:'질문과 비교',signal:'댓글',spoken:'ignored'};
const capBrief=referenceBrief({...input,reference:cap});
assert.throws(()=>referenceBrief({...input,reference:{...cap,caption:''}}));
ok(capBrief.reference.kind==='caption'&&!capBrief.reference.spoken&&capBrief.reference.caption===cap.caption,'Caption-only source has no spoken audio or invented video');
const result={analysis:{hook:'질문',need:'공간',transition:'비교 후',rhythm:'문답'},target:'캠핑 초보',headlines:['뭘 챙기세요?','가방이 꽉 찼나요?','손잡이 접어 봤어요?'].map(text=>({text,empathy:4,benefit:4,curiosity:4,reason:'공감'})),recommended:1,body:['짐이 많아요.','손잡이를 접어 보세요.'],cta:'저장해 주세요.',caption:'다음 캠핑 전 저장해요.',directions:'손을 크게 담는다.',review:'동작 확인'};
let charged=0;
const out=await adapt(input,env,async(url,opts)=>{
 charged++;const j=JSON.parse(opts.body);
 ok(!opts.body.includes('private')&&j.input.includes('캡션 별도')&&j.input.includes('첫 장은 질문'),'Explicit card copy and caption only');
 ok(['이문공호','전환','원본','단일 CTA','A형','OX'].every(t=>j.instructions.includes(t)),'Lecture and format guidance');
 return complete(result);
});
ok(charged===1&&out.cta===result.cta,'One call for analysis and script');
const reel={kind:'reel',action:'손을 든다',signal:'조회수'};
ok(referenceBrief({...input,reference:reel}).reference.action==='손을 든다','Silent action references');
for(const patch of [{consent:false},{reference:{...reel,action:''}},{reference:{...input.reference,slides:''}},{duration:55},{topic:''}]){
 await assert.rejects(adapt({...input,...patch},env,async()=>{charged++}));
}
ok(charged===1,'Incomplete source never sent');
for(const patch of [{recommended:4},{body:[]},{caption:'가격 9000원'},{cta:'무조건 성공'}])await assert.rejects(adapt(input,env,async()=>complete({...result,...patch})));
ok(true,'Invalid composition and unsupported claims blocked');
const same='오늘은 매일 출근할 때 가방에 챙길 물건을 하나씩 자세히 살펴봐요.';
await assert.rejects(adapt({...input,reference:{...reel,spoken:same}},env,async()=>complete({...result,body:[same,'다음']})));
ok(true,'Reject long copied reference lines');
await assert.rejects(adapt({...input,format:'cardnews'},env,async()=>complete(result)));
const cards=await adapt({...input,format:'cardnews'},env,async()=>complete({...result,body:Array.from({length:6},(_,i)=>'카드 '+i)}));
ok(cards.body.length===6,'Cover plus six body slides plus CTA');
console.log(n+' reference checks passed.');
