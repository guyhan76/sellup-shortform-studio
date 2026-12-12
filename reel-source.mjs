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
function mediaFromPage(html,canonical){
 const info=new Map();
 for(const tag of html.match(/<meta\b[^>]{1,13000}>/gi)||[]){
  const attrs={};
  for(const [,k,,v] of tag.matchAll(/\b(property|name|content)\s*=\s*(["'])(.*?)\2/gi))attrs[k.toLowerCase()]=v;
  const name=(attrs.property||attrs.name||'').toLowerCase();
  if(!info.has(name))info.set(name,attrs.content);
 }
 if(info.get('og:url')){
  try{if(permalink(info.get('og:url'))!==canonical)return}catch{return}
 }
 for(const key of ['og:video:secure_url','og:video','og:video:url']){
  const url=allowedMedia(info.get(key));if(url)return url;
 }
 for(const [,data] of html.matchAll(/<script\b[^>]{0,512}type=["']application\/ld\+json["'][^>]{0,256}>([\s\S]*?)<\/script>/gi)){
  let json;try{json=JSON.parse(data)}catch{continue}
  const choices=[json,json?.video,...(Array.isArray(json?.['@graph'])?json['@graph']:[])];
  for(const video of choices){
   if(video?.['@type']!=='VideoObject')continue;
   const url=allowedMedia(video.contentUrl);if(url)return url;
  }
 }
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
export async function fetchReel(raw,fetcher=fetch){
 const page=permalink(raw);
 const settings={redirect:'error',credentials:'omit',signal:AbortSignal.timeout(24000)};
 try{
  const doc=await fetcher(page,{...settings,headers:{Accept:'text/html'}});
  if(!doc.ok||!doc.headers.get('content-type')?.startsWith('text/html'))stop(fallback);
  const url=mediaFromPage((await limited(doc,3000000)).toString('utf8'),page);
  if(!url)stop(fallback);
  const media=await fetcher(url,{...settings,headers:{Accept:'video/mp4'}});
  if(!media.ok||!/^video\/mp4\b/i.test(media.headers.get('content-type')||''))stop(fallback);
  const bytes=await limited(media,48*1024*1024);
  if(bytes.toString('ascii',4,8)!=='ftyp')stop(fallback);
  return bytes;
 }catch(e){if(e.status===413)throw e;stop(fallback)}
}
