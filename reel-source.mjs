// Only public Instagram permalink documents and their Instagram-hosted video.
const stop=(message,status=422)=>{throw Object.assign(new Error(message),{status})};
const fallback='공개 영상을 불러올 수 없습니다. 사용 권한이 있는 영상 파일을 올리거나 원문을 직접 입력하세요.';
export function permalink(raw){
 let u;
 try{if(typeof raw!=='string'||raw.length>2048)throw Error();u=new URL(raw.trim())}catch{stop('인스타그램 릴스 링크를 확인하세요.',400)}
 const match=u.pathname.match(/^\/(?:[\w.]+\/)?(reel|reels|p)\/([a-zA-Z0-9_-]{4,80})\/?$/);
 if(u.protocol!=='https:'||u.port||u.username||u.password||!['instagram.com','www.instagram.com','m.instagram.com'].includes(u.hostname)||!match)
  stop('인스타그램에서 릴스의 링크 복사를 이용해 주세요.',400);
 return 'https://www.instagram.com/'+(match[1]==='p'?'p':'reel')+'/'+match[2]+'/';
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
function pageMedia(html,canonical){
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
 let caption='';
 if(identified){
  // Only a quoted post excerpt, never site marketing or login copy.
  const desc=decodeMeta(info.get('og:description'));
  caption=desc.match(/:\s*["“]([\s\S]+)["”]\s*\.?$/)?.[1]?.trim()||'';
 }
 for(const key of ['og:video:secure_url','og:video','og:video:url']){
  const url=allowedMedia(info.get(key));if(url)return {url,caption};
 }
 let budget=60000;
 for(const [,kind,data] of html.matchAll(/<script\b[^>]{0,512}?\btype\s*=\s*["']application\/(ld\+json|json)["'][^>]{0,512}>([\s\S]*?)<\/script>/gi)){
  let json;try{json=JSON.parse(data)}catch{continue}
  if(kind.toLowerCase()==='ld+json'){
   for(const video of [json,json?.video,...(Array.isArray(json?.['@graph'])?json['@graph']:[])]){
    if(video?.['@type']!=='VideoObject')continue;
    if(video.url){try{if(codeOf(video.url)!==code)continue}catch{continue}}
    const url=allowedMedia(video.contentUrl);if(url)return {url,caption};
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
    const variants=Array.isArray(item.video_versions)?item.video_versions.slice(0,16):[];
    const url=[item.video_url,...variants.map(v=>v?.url)].map(allowedMedia).find(Boolean);
    if(url)return {url,caption};
   }
   for(const child of Object.values(item))if(child&&typeof child==='object'&&stack.length<budget)stack.push(child);
  }
 }
 return {caption};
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
export async function fetchReel(raw,fetcher=fetch,{allowCaption=false}={}){
 const page=permalink(raw);
 const settings={redirect:'error',credentials:'omit',signal:AbortSignal.timeout(24000)};
 let caption='',stage='page';
 try{
  const doc=await fetcher(page,{...settings,headers:{Accept:'text/html'}});
  if(!doc.ok||!doc.headers.get('content-type')?.startsWith('text/html')){
   await doc.body?.cancel();stop(fallback);
  }
  stage='metadata';
  const post=pageMedia((await limited(doc,4000000)).toString('utf8'),page);
  caption=post.caption;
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
  if(stage==='page')stop('인스타그램에서 공개 페이지를 받지 못했습니다. 원본을 열어 캡션을 붙여넣거나 영상 파일을 선택하세요.');
  if(stage==='metadata')stop('이 페이지에서 영상 파일과 캡션을 찾지 못했습니다. 원본을 열어 캡션을 붙여넣거나 영상 파일을 선택하세요.');
  stop(fallback);
 }
}
