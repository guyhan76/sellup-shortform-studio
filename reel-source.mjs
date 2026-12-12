// Public Instagram media, or publisher metadata for YouTube and TikTok.
import {parseReferenceLink,networks} from './public/link-tools.mjs';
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
function pageMedia(html,canonical,allowCards){
 const code=codeOf(canonical),info=new Map();
 for(const tag of html.match(/<meta\b[^>]{1,16000}>/gi)||[]){
  const attrs={};
  for(const [,k,,v] of tag.matchAll(/\b(property|name|content)\s*=\s*(["'])([\s\S]*?)\2/gi))attrs[k.toLowerCase()]=v;
  const name=(attrs.property||attrs.name||'').toLowerCase();
  if(!info.has(name))info.set(name,attrs.content);
 }
 let identified=false;
 if(info.get('og:url')){
  try{identified=codeOf(info.get('og:url'))===code}catch{return {}}
  if(!identified)return {};
 }
 let caption='',videoUrl;
 if(identified){
  // Only a quoted post excerpt, never site marketing or login copy.
  const desc=decodeMeta(info.get('og:description'));
  caption=desc.match(/:\s*["“]([\s\S]+)["”]\s*\.?$/)?.[1]?.trim()||'';
 }
 for(const key of ['og:video:secure_url','og:video','og:video:url']){
  const url=allowedMedia(info.get(key));if(url){videoUrl=url;break}
 }
 let budget=60000;
 for(const [,kind,data] of html.matchAll(/<script\b[^>]{0,512}?\btype\s*=\s*["']application\/(ld\+json|json)["'][^>]{0,512}>([\s\S]*?)<\/script>/gi)){
  let json;try{json=JSON.parse(data)}catch{continue}
  if(kind.toLowerCase()==='ld+json'){
   for(const video of [json,json?.video,...(Array.isArray(json?.['@graph'])?json['@graph']:[])]){
    if(video?.['@type']!=='VideoObject')continue;
    if(video.url){try{if(codeOf(video.url)!==code)continue}catch{continue}}
    videoUrl??=allowedMedia(video.contentUrl);
   }
   continue;
  }
  // Public player data may include unrelated suggestions. Never use a different item.
  const stack=[json];
  while(stack.length&&budget-->0){
   const item=stack.pop();
   if(!item||typeof item!=='object')continue;
   if((item.code===code||item.shortcode===code)&&item.is_private!==true&&item.user?.is_private!==true){
    const text=item.caption?.text||item.edge_media_to_caption?.edges?.[0]?.node?.text;
    if(typeof text==='string'&&text.trim())caption=text.trim();
    if(allowCards){
     const cards=cardSources(item);
     if(cards)return {cards,caption};
    }
    const variants=Array.isArray(item.video_versions)?item.video_versions.slice(0,16):[];
    const url=[item.video_url,...variants.map(v=>v?.url)].map(allowedMedia).find(Boolean);
    videoUrl??=url;
   }
   for(const child of Object.values(item))if(child&&typeof child==='object'&&stack.length<budget)stack.push(child);
  }
 }
 return {caption,url:videoUrl};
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
export async function fetchReel(raw,fetcher=fetch,{allowCaption=false,allowCards=false}={}){
 const parsed=parseReferenceLink(raw);
 if(!parsed)stop('인스타그램·유튜브·틱톡의 영상 또는 게시물 주소를 확인하세요.',400);
 if(parsed.platform!=='instagram')return publicInfo(parsed,fetcher);
 const page=parsed.url;
 const settings={redirect:'error',credentials:'omit',signal:AbortSignal.timeout(24000)};
 let caption='',stage='page';
 try{
  const doc=await fetcher(page,{...settings,headers:{Accept:'text/html'}});
  if(!doc.ok||!doc.headers.get('content-type')?.startsWith('text/html')){
   await doc.body?.cancel();stop(fallback);
  }
  stage='metadata';
  const post=pageMedia((await limited(doc,4000000)).toString('utf8'),page,allowCards);
  caption=post.caption;
  if(post.cards){
   const result={kind:'cards',caption:allowCaption?(caption||'').slice(0,3000):''};
   try{return {...result,photos:await downloadCards(post.cards,fetcher,settings)}}
   catch{return {...result,photos:[],warning:'모든 장을 확인할 수 없습니다. 원본 순서대로 사진을 선택하세요.'}}
  }
  if(!post.url)stop(fallback);
  stage='video';
  const media=await fetcher(post.url,{...settings,headers:{Accept:'video/mp4'}});
  if(!media.ok||!/^video\/mp4\b/i.test(media.headers.get('content-type')||'')){
   await media.body?.cancel();stop(fallback);
  }
  const bytes=await limited(media,48*1024*1024);
  if(bytes.toString('ascii',4,8)!=='ftyp')stop(fallback);
  return bytes;
 }catch(e){
  if(allowCaption&&caption)return {kind:'caption',caption:caption.slice(0,3000)};
  if(e.status===413)throw e;
  if(stage==='page')stop('인스타그램에서 공개 페이지를 받지 못했습니다. 사진이나 영상을 직접 선택하세요.');
  if(stage==='metadata')stop('이 페이지에서 원본을 찾지 못했습니다. 사진이나 영상을 직접 선택하세요.');
  stop(fallback);
 }
}
