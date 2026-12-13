// Public Instagram media, or publisher metadata for YouTube and TikTok.
import {randomUUID} from 'node:crypto';
import {parseReferenceLink,networks,transcriptText} from './public/link-tools.mjs';
const stop=(message,status=422)=>{throw Object.assign(new Error(message),{status})};
const fallback='공개 영상을 불러올 수 없습니다. 사용 권한이 있는 영상 파일을 올리거나 원문을 직접 입력하세요.';
export function permalink(raw){
 const parsed=parseReferenceLink(raw);
 if(parsed?.platform!=='instagram')stop('인스타그램 게시물 링크를 확인하세요.',400);
 return parsed.url;
}
function allowedMedia(raw){
 if(typeof raw!=='string'||raw.length>10000)return;
 let url;
 try{url=new URL(raw.replace(/&amp;|&#38;|&#x26;/gi,'&'))}catch{return}
 if(url.protocol!=='https:'||url.port||url.username||url.password||!/(^|\.)(cdninstagram\.com|fbcdn\.net)$/.test(url.hostname))return;
 return url.href;
}
// Match the post, even when Instagram advertises a /reel/ permalink as /p/.
const codeOf=url=>permalink(url).split('/')[4];
function decodeMeta(value=''){
 return value.replace(/&(amp|quot|apos|lt|gt|#x[0-9a-f]+|#\d+);/gi,(raw,k)=>{
  const key=k.toLowerCase();
  if(!key.startsWith('#'))return {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'}[key];
  const n=key.startsWith('#x')?parseInt(key.slice(2),16):Number(key.slice(1));
  return n>0&&n<=0x10ffff?String.fromCodePoint(n):'';
 }).trim();
}
function cardSources(item){
 const edges=item.edge_sidecar_to_children?.edges;
 const many=item.carousel_media??(Array.isArray(edges)?edges.map(e=>e?.node):null);
 const single=item.media_type===1||item.__typename==='GraphImage';
 if(!Array.isArray(many)&&!single)return;
 const slides=many||[item];
 const expected=item.carousel_media_count??item.edge_sidecar_to_children?.count;
 if(!slides.length||slides.length>20||(expected!=null&&Number(expected)!==slides.length))return [];
 return slides.map(node=>{
  if(!node||node.is_private||node.user?.is_private||node.is_video||node.media_type===2||node.__typename==='GraphVideo'||node.video_versions?.length||node.video_url)return;
  const candidates=node.image_versions2?.candidates;
  const urls=Array.isArray(candidates)?candidates.slice(0,12).map(x=>x?.url):[];
  return [node.display_url,...urls].map(allowedMedia).find(Boolean);
 });
}
async function downloadCards(urls,fetcher,settings){
 if(!urls.length||!urls.every(Boolean))throw Error('incomplete album');
 let remaining=12*1024*1024;
 const photos=[];
 for(const url of urls){
  const res=await fetcher(url,{...settings,headers:{Accept:'image/jpeg,image/png,image/webp'}});
  const mime=(res.headers.get('content-type')||'').split(';')[0].toLowerCase();
  if(!res.ok||!['image/jpeg','image/png','image/webp'].includes(mime)){
   await res.body?.cancel();throw Error('image unavailable');
  }
  const b=await limited(res,Math.min(remaining,4*1024*1024));
  const valid=mime==='image/jpeg'?b[0]===255&&b[1]===216&&b[2]===255:
   mime==='image/png'?b.toString('hex',0,8)==='89504e470d0a1a0a':
   b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP';
  if(!valid)throw Error('image type');
  remaining-=b.length;
  photos.push('data:'+mime+';base64,'+b.toString('base64'));
 }
 return photos;
}
function pageMedia(html,canonical,allowCards,embed=false){
 const code=codeOf(canonical),info=new Map();
 for(const tag of html.match(/<meta\b[^>]{1,16000}>/gi)||[]){
  const attrs={};
  for(const [,k,,v] of tag.matchAll(/\b(property|name|content)\s*=\s*(["'])([\s\S]*?)\2/gi))attrs[k.toLowerCase()]=v;
  const name=(attrs.property||attrs.name||'').toLowerCase();
  if(!info.has(name))info.set(name,attrs.content);
 }
 let identified=false;
 if(info.get('og:url')){
  const target=info.get('og:url');
  try{identified=!!(embed&&playerURL(target,canonical,code))||codeOf(target)===code}catch{return {blocked:true}}
  if(!identified)return {blocked:true};
 }
 let caption='',videoUrl,track,transcript;
 const versions=new Set();
 if(identified){
  // Only a quoted post excerpt, never site marketing or login copy.
  const desc=decodeMeta(info.get('og:description'));
  caption=desc.match(/:\s*["“]([\s\S]+)["”]\s*\.?$/)?.[1]?.trim()||'';
 }
 for(const key of ['og:video:secure_url','og:video','og:video:url']){
  if(embed&&!identified)break;
  const url=allowedMedia(info.get(key));if(url){videoUrl=url;break}
 }
 let budget=60000;
 // Embedded posts use a second layer of JSON in contextJSON. Never execute page scripts.
 let contextBudget=2_000_000,otherPost=false;
 for(const [,attrs,data] of html.matchAll(/<script\b([^>]{0,1024})>([\s\S]*?)<\/script>/gi)){
  const kind=attrs.match(/\btype\s*=\s*["']application\/(ld\+json|json)["']/i)?.[1];
  let json;
  if(!kind&&!/\bdata-sjs\b/i.test(attrs)){
   if(!embed||!data.includes('"contextJSON"'))continue;
   // Some public embeds wrap the JSON value in an inline script.
   const start=data.indexOf('"contextJSON"');
   const literal=data.slice(start+13).match(/^\s*:\s*("(?:[^"\\]|\\.)*")/)?.[1];
   if(!literal||literal.length>contextBudget)continue;
   try{json={contextJSON:JSON.parse(literal)}}catch{continue}
  }else try{json=JSON.parse(data)}catch{continue}
  if(kind?.toLowerCase()==='ld+json'){
   for(const video of [json,json?.video,...(Array.isArray(json?.['@graph'])?json['@graph']:[])]){
    if(video?.['@type']!=='VideoObject')continue;
    if(embed&&!video.url)continue;
    if(video.url){try{if(codeOf(video.url)!==code)continue}catch{continue}}
    if(video.url&&typeof video.transcript==='string'&&video.transcript.length<=9000){
     try{transcript??=transcriptText(video.transcript,'txt')}catch{}
    }
    videoUrl??=allowedMedia(video.contentUrl);
   }
   continue;
  }
  // Public player data may include unrelated suggestions. Never use a different item.
  const stack=[json];
  while(stack.length&&budget-->0){
   const item=stack.pop();
   if(!item||typeof item!=='object')continue;
   if(typeof item.contextJSON==='string'&&item.contextJSON.length<=contextBudget){
    contextBudget-=item.contextJSON.length;
    try{stack.push(JSON.parse(item.contextJSON))}catch{}
   }
   if(item.shortcode||typeof item.code==='string'&&(item.video_versions||item.video_url))otherPost=true;
   if(item.code===code||item.shortcode===code){
    if(item.is_private===true||item.user?.is_private===true||item.owner?.is_private===true||
       item.is_unavailable===true||item.is_gated===true||item.if_not_gated_logged_out===null)return {blocked:true};
    identified=true;
    track??=allowedMedia(item.video_subtitles_uri);
    const text=item.caption?.text||item.edge_media_to_caption?.edges?.[0]?.node?.text;
    if(typeof text==='string'&&text.trim())caption=text.trim();
    if(allowCards){
     const cards=cardSources(item);
     if(cards)return {cards,caption};
    }
    const variants=Array.isArray(item.video_versions)?item.video_versions.slice(0,16):[];
    for(const candidate of [item.video_url,...variants.map(v=>v?.url)]){
     const url=allowedMedia(candidate);
     if(url&&versions.size<4)versions.add(url);
    }
    videoUrl??=versions.values().next().value;
   }
   for(const child of Object.values(item))if(child&&typeof child==='object'&&stack.length<budget)stack.push(child);
  }
 }
 const unrelated=embed&&!identified&&(otherPost||info.has('og:video')||info.has('og:video:url')||info.has('og:video:secure_url'));
 if(embed&&identified&&!otherPost&&!videoUrl){
  // Only the single native public player on an identified embed can supply media.
  const players=html.match(/<video\b/gi)?.length===1&&html.match(/<video\b[^>]*>[\s\S]*?<\/video\s*>/i);
  if(players){
   for(const [tag,name] of players[0].matchAll(/<(video|source|track)\b[^>]{0,16000}>/gi)){
    const src=allowedMedia(tag.match(/\ssrc\s*=\s*["']([^"']+)["']/i)?.[1]);
    if(name.toLowerCase()==='track'){
     if(/\skind\s*=\s*["'](?:captions|subtitles)["']/i.test(tag))track??=src;
    }else videoUrl??=src;
   }
  }
 }
 return {caption,url:videoUrl,variants:[...versions],track,transcript,identified,blocked:unrelated};
}
async function limited(res,max){
 const chunks=[];let n=0;
 if(Number(res.headers.get('content-length'))>max){await res.body?.cancel();stop('영상이 너무 큽니다. 파일을 직접 선택하세요.',413)}
 for await(const chunk of res.body){
  n+=chunk.length;
  if(n>max)stop('용량을 초과했습니다. 영상 파일을 직접 선택하세요.',413);
  chunks.push(chunk);
 }
 return Buffer.concat(chunks,n);
}
// Only the two fixed oEmbed services can provide new-platform metadata.
// Resolve TikTok app share links one hop at a time, never trusting another host.
async function publicInfo(parsed,fetcher){
 const settings={credentials:'omit',signal:AbortSignal.timeout(12000)};
 const name=networks[parsed.platform];
 try{
  const seen=new Set();
  while(parsed.short){
   if(seen.size>=3||seen.has(parsed.url))throw Error();
   seen.add(parsed.url);
   const res=await fetcher(parsed.url,{...settings,redirect:'manual',headers:{Accept:'text/html'}});
   const location=res.headers.get('location');
   await res.body?.cancel();
   if(![301,302,303,307,308].includes(res.status)||!location||location.length>4096)throw Error();
   const next=parseReferenceLink(new URL(location,parsed.url).href.split(/[?#]/)[0]);
   if(next?.platform!=='tiktok')throw Error();
   parsed=next;
  }
  const yt=parsed.platform==='youtube';
  const endpoint=yt?'https://www.youtube.com/oembed':'https://www.tiktok.com/oembed';
  const target=yt?'https://www.youtube.com/watch?v='+parsed.id:parsed.url;
  const response=await fetcher(endpoint+'?url='+encodeURIComponent(target)+(yt?'&format=json':''),
   {...settings,redirect:'error',headers:{Accept:'application/json'}});
  if(!response.ok||!/^application\/json\b/i.test(response.headers.get('content-type')||'')||
     Number(response.headers.get('content-length'))>65536){await response.body?.cancel();throw Error()}
  const info=JSON.parse((await limited(response,65536)).toString('utf8'));
  if(info?.type!=='video'||info.provider_name?.toLowerCase()!==parsed.platform)throw Error();
  if(!yt&&info.embed_product_id!=null&&String(info.embed_product_id)!==parsed.url.split('/').at(-1))throw Error();
  if(!yt&&info.embed_product_id&&(info.title==null||info.title===''))
   return {kind:'link',platform:parsed.platform,url:parsed.url};
  if(typeof info.title!=='string')throw Error();
  // Never forward HTML, scripts, account links or a media URL from the provider.
  const title=info.title.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim();
  if(!title||title.length>3000)throw Error();
  return {kind:'metadata',platform:parsed.platform,url:parsed.url,title};
 }catch{
  stop(name+' 공개 정보를 가져오지 못했습니다. '+(parsed.short?'원본 영상 주소를 붙여넣거나 ':'')+'영상이나 자막 파일을 선택하세요.');
 }
}
// Follow public permalink changes only. No cookies, no login/challenge or off-site hops.
const signIn='인스타그램이 로그인을 요청해 공개 대사를 확인할 수 없습니다.';
function loginRequired(){throw Object.assign(Error(signIn),{status:422,loginPage:true})}
async function instagramPage(page,fetcher,settings){
 const seen=new Set(),code=codeOf(page);
 let url=page;
 while(!seen.has(url)&&seen.size<3){
  seen.add(url);
  const doc=await fetcher(url,{...settings,redirect:'manual',headers:{
   Accept:'text/html,application/xhtml+xml','Accept-Language':'ko-KR,ko;q=0.9,en;q=0.7',
   'User-Agent':'SellupShortformStudio/1.0 (public post preview)'
  }});
  if(doc.ok&&/^text\/html\b/i.test(doc.headers.get('content-type')||'')){
   const html=(await limited(doc,4000000)).toString('utf8');
   if(loginPage(html))loginRequired();
   return html;
  }
  await doc.body?.cancel();
  if(doc.status===429)stop('인스타그램이 요청 횟수를 제한했습니다. 잠시 후 다시 시도하세요.');
  if(doc.status===401||doc.status===403)stop('인스타그램이 관리센터의 원본 요청을 거절했습니다.');
  if(doc.status===404||doc.status===410)stop('게시물을 찾을 수 없습니다. 링크와 공개 범위를 확인하세요.');
  if(![301,302,303,307,308].includes(doc.status))break;
  const location=doc.headers.get('location');
  if(!location||location.length>2048||/[\\\t\r\n]/.test(location))break;
  const next=new URL(location,url);
  if(next.origin!=='https://www.instagram.com'||next.username||next.password)break;
  if(next.pathname.startsWith('/accounts/login'))loginRequired();
  const parsed=parseReferenceLink(next.href);
  if(parsed?.platform!=='instagram'||codeOf(parsed.url)!==code)break;
  url=next.origin+next.pathname;
 }
 stop('인스타그램에서 같은 게시물의 공개 페이지를 확인할 수 없습니다.');
}
// A public embed can be available independently of the regular anonymous page.
// Accept embed redirects only for the identical post on Instagram. Discard
// query parameters, never visit account pages, and bound this to two requests.
function playerURL(raw,base,code){
 if(!raw||raw.length>2048||/[\\\r\n\t]/.test(raw))return;
 let u;
 try{u=new URL(raw,base)}catch{return}
 if(u.origin!=='https://www.instagram.com'||u.username||u.password)return;
 const m=u.pathname.match(/^\/(?:[\w.]+\/)?(?:p|reel|reels)\/([\w-]+)\/embed\/(?:captioned\/?)?$/);
 if(m&&m[1]===code)return u.origin+u.pathname;
}
async function embeddedPost(page,fetcher,settings,login){
 const code=codeOf(page);
 let url='https://www.instagram.com/p/'+code+'/embed/captioned/';
 for(let step=0;step<2;step++){
  const res=await fetcher(url,{...settings,redirect:'manual',headers:{
   Accept:'text/html','Accept-Language':'ko-KR,ko;q=0.9,en;q=0.7',
   'User-Agent':'SellupShortformStudio/1.0 (public post preview)'
  }});
  if(!res.ok||!/^text\/html\b/i.test(res.headers.get('content-type')||'')){
   await res.body?.cancel();
   if(res.status===429)stop('인스타그램이 요청 횟수를 제한했습니다. 잠시 후 다시 시도하세요.');
   const next=playerURL(res.headers.get('location'),url,code);
   if(!step&&[301,302,303,307,308].includes(res.status)&&next&&next!==url){url=next;continue}
   const prompt=[301,302,303,307,308].includes(res.status)&&/^(?:https:\/\/www\.instagram\.com)?\/accounts\/login(?:\/|\?|$)/.test(res.headers.get('location')||'');
   return {blocked:true,prompt};
  }
  const html=(await limited(res,4000000)).toString('utf8');
  if(loginPage(html)||deniedPage(html))return {blocked:true,prompt:loginPage(html)&&!deniedPage(html)};
  const post=pageMedia(html,page,false,true);
  // A generic, public player shell sometimes contains no post at all.
  if(!step&&login&&!post.blocked&&!post.identified&&!post.url&&!post.transcript&&!post.track){
   url=page+'embed/';
   continue;
  }
  return post;
 }
 return {blocked:true};
}

const loginPage=html=>/<title[^>]*>\s*(?:Login|Log in|로그인)\s*[•|·-]\s*Instagram/i.test(html);
const deniedPage=html=>/<title[^>]*>\s*(?:Challenge|Security Check|보안 확인|Page Not Found|페이지를 사용할 수 없습니다)/i.test(html);
async function publicPost(page,fetcher,settings,allowCards,reader){
 const code=codeOf(page);
 const eligible=reader&&page.includes('/reel/')&&code.length<=28;
 let post={},login=false;
 try{
  const html=await instagramPage(page,fetcher,settings);
  if(deniedPage(html))stop('게시물의 공개 범위를 확인하세요.');
  post=pageMedia(html,page,allowCards);
 }catch(e){
  if(!eligible||!e.loginPage)throw e;
  login=true;
 }
 if(!eligible||post.blocked||post.cards||post.url||post.track||post.transcript)return post;
 let embedded;
 try{embedded=await embeddedPost(page,fetcher,settings,login)}
 catch(e){
  if(post.caption)return post;
  if(e.status)throw e;
  stop(login?signIn:fallback);
 }
 if(embedded.blocked){
  if(login&&embedded.prompt)loginRequired();
  if(login)stop(signIn);
  return post;
 }
 if(embedded.caption)post.caption=embedded.caption;
 if(embedded.url||embedded.track||embedded.transcript)
  return {...embedded,caption:post.caption};
 // A public player shell may not contain the video. The anonymous extractor
 // checks availability and only accepts the explicitly non-gated public object.
 if(!settings.signal.aborted){
  let result;
  try{result=await reader(code,settings.signal)}catch{} // An optional reader cannot discard the caption.
  if(result?.code===code&&Array.isArray(result.urls)){
   const variants=result.urls.slice(0,6).map(allowedMedia).filter(Boolean);
   const url=variants[0];
   if(url){
    post.url=url;post.variants=variants;
    if(typeof result.caption==='string'&&result.caption.trim())post.caption=result.caption.trim();
   }
  }
 }
 if(login&&!post.url&&!post.caption)loginRequired();
 return post;
}

async function publicTranscript(post,fetcher,settings){
 if(post.transcript)return post.transcript;
 if(!post.track)return;
 try{
  const res=await fetcher(post.track,{...settings,headers:{Accept:'text/vtt,application/octet-stream'}});
  if(!res.ok||!/^(?:text\/(?:vtt|plain)|application\/octet-stream)\b/i.test(res.headers.get('content-type')||'')){
   await res.body?.cancel();return;
  }
  const raw=(await limited(res,1024*1024)).toString('utf8');
  if(/^\uFEFF?WEBVTT(?:\s|$)/.test(raw))return transcriptText(raw,'vtt');
 }catch{} // A missing or malformed optional track must not prevent video preview.
}
// At most two distinct renditions from the same public item. Try a second
// only when the first has not been read (expired URL or declared oversize).
async function readClip(post,fetcher,settings){
 const max=48*1024*1024;
 const urls=[...new Set([post.url,...(post.variants||[])].filter(Boolean))].slice(0,2);
 let issue='missing';
 for(const url of urls){
  const media=await fetcher(url,{...settings,headers:{Accept:'video/mp4,application/octet-stream;q=0.8'}});
  const tooBig=Number(media.headers.get('content-length'))>max;
  const usable=/^(?:video\/mp4|application\/octet-stream)\b/i.test(media.headers.get('content-type')||'');
  if(!media.ok||tooBig||!usable){
   await media.body?.cancel();
   if(media.status===404||media.status===410){issue='expired';continue}
   if(media.ok&&tooBig){issue='size';continue}
   issue=media.status===429?'limit':[401,403].includes(media.status)?'denied':'format';
   break;
  }
  const bytes=await limited(media,max);
  if(bytes.toString('ascii',4,8)==='ftyp')return bytes;
  issue='format';break;
 }
 if(issue==='size')stop('영상이 너무 큽니다. 파일을 직접 선택하세요.',413);
 throw Object.assign(Error(fallback),{status:422,issue});
}

// Send the caption alongside the MP4 without a second fetch or a base64 copy of the video.
export function writeVideoWithCaption(res,{bytes,caption}){
 const boundary='studio-'+randomUUID();
 const before=Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="caption"\r\n\r\n'+caption+
  '\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="video"; filename="reel.mp4"\r\nContent-Type: video/mp4\r\n\r\n');
 const after=Buffer.from('\r\n--'+boundary+'--\r\n');
 res.writeHead(200,{'Content-Type':'multipart/form-data; boundary='+boundary,'Content-Length':before.length+bytes.length+after.length,
  'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin'});
 res.write(before);res.write(bytes);res.end(after);
}
export async function fetchReel(raw,fetcher=fetch,{allowCaption=false,allowCards=false,allowTranscript=false,includeVideoCaption=false,publicReader=null}={}){
 const parsed=parseReferenceLink(raw);
 if(!parsed)stop('인스타그램·유튜브·틱톡의 영상 또는 게시물 주소를 확인하세요.',400);
 if(parsed.platform!=='instagram')return publicInfo(parsed,fetcher);
 const page=parsed.url;
 const settings={redirect:'error',credentials:'omit',signal:AbortSignal.timeout(24000)};
 let caption='',stage='page',publicPage=false;
 try{
  const post=await publicPost(page,fetcher,settings,allowCards,publicReader);
  stage='metadata';
   publicPage=!post.blocked;
  caption=post.caption;
  if(post.cards){
   const result={kind:'cards',caption:allowCaption?(caption||'').slice(0,3000):''};
   try{return {...result,photos:await downloadCards(post.cards,fetcher,settings)}}
   catch{return {...result,photos:[],warning:'모든 장을 확인할 수 없습니다. 원본 순서대로 사진을 선택하세요.'}}
  }
  if(allowTranscript){
   const spoken=await publicTranscript(post,fetcher,settings);
   if(spoken)return {kind:'transcript',spoken,caption:allowCaption?(caption||'').slice(0,3000):'',hasVideo:!!post.url};
  }
  stage='video';
  const bytes=await readClip(post,fetcher,settings);
  if(includeVideoCaption&&allowCaption&&caption)return {kind:'video',bytes,caption:caption.slice(0,3000)};
  return bytes;
 }catch(e){
  if(allowCaption&&caption){
   const result={kind:'caption',caption:caption.slice(0,3000)};
   if(publicReader&&page.includes('/reel/'))result.mediaIssue=settings.signal.aborted?'timeout':e.status===413?'size':e.issue||'unavailable';
   return result;
  }
  if(e.status===413)throw e;
  if(stage==='page'&&e.status===422)throw e;
  if(settings.signal.aborted)stop('인스타그램 응답이 늦습니다. 잠시 후 다시 시도하세요.');
  if(stage==='page')stop('인스타그램 연결에 실패했습니다. 잠시 후 다시 시도하세요.');
  if(stage==='metadata')stop('이 게시물에서 가져올 수 있는 공개 영상이나 자막이 없습니다.');
  if(publicPage&&e.issue==='missing'&&page.includes('/reel/'))
   throw Object.assign(Error(fallback),{status:422,speechFallback:true});
  stop(fallback);
 }
}
