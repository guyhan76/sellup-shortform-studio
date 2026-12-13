// Pure helpers shared by the admin UI and Node. Return only canonical public paths.
export const networks={instagram:'인스타그램',youtube:'유튜브',tiktok:'틱톡'};
export function parseReferenceLink(raw){
 if(typeof raw!=='string'||raw.length>2048||!/^https:\/\//i.test(raw.trim())||/[\\\r\n\t]/.test(raw))return null;
 let u;
 try{u=new URL(raw.trim())}catch{return null}
 if(u.protocol!=='https:'||u.port||u.username||u.password)return null;
 const host=u.hostname,path=u.pathname;
 if(['instagram.com','www.instagram.com','m.instagram.com'].includes(host)){
  const m=path.match(/^\/(?:[\w.]+\/)?(reel|reels|p)\/([a-zA-Z0-9_-]{4,80})\/?$/);
  return m?{platform:'instagram',url:'https://www.instagram.com/'+(m[1]==='p'?'p':'reel')+'/'+m[2]+'/'}:null;
 }
 if(['www.youtube.com','youtube.com','m.youtube.com','youtu.be'].includes(host)){
  const id=host==='youtu.be'?path.match(/^\/([\w-]{11})\/?$/)?.[1]:
   path==='/watch'&&u.searchParams.getAll('v').length===1?u.searchParams.get('v'):path.match(/^\/shorts\/([\w-]{11})\/?$/)?.[1];
  if(!id||!/^[\w-]{11}$/.test(id))return null;
  return {platform:'youtube',id,url:'https://www.youtube.com/'+(path.startsWith('/shorts/')?'shorts/':'watch?v=')+id};
 }
 if(['www.tiktok.com','tiktok.com','m.tiktok.com'].includes(host)){
  const m=path.match(/^\/@([A-Za-z0-9_.]{1,40})\/video\/(\d{10,22})\/?$/);
  if(m)return {platform:'tiktok',url:'https://www.tiktok.com/@'+m[1]+'/video/'+m[2]};
  const code=path.match(/^\/t\/([a-zA-Z0-9_-]{5,40})\/?$/)?.[1];
  if(code)return {platform:'tiktok',short:true,url:'https://www.tiktok.com/t/'+code+'/'};
 }
 if(['vm.tiktok.com','vt.tiktok.com'].includes(host)&&/^\/[a-zA-Z0-9_-]{5,40}\/?$/.test(path))
  return {platform:'tiktok',short:true,url:'https://'+host+path.replace(/\/?$/,'/')};
 return null;
}

// Only parse local plain text. Never execute subtitles or fetch linked resources.
export function transcriptText(raw,format){
 if(!['txt','srt','vtt'].includes(format))throw Error('SRT, VTT, TXT 파일을 선택하세요.');
 if(/[\u0000\uFFFD]/.test(raw))throw Error('UTF-8로 저장한 자막 파일을 선택하세요.');
 const text=raw.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim();
 const timing=/^(?:\d{1,3}:)?[0-5]?\d:[0-5]\d[.,]\d{3}\s+-->\s+(?:\d{1,3}:)?[0-5]?\d:[0-5]\d[.,]\d{3}(?:\s+.*)?$/;
 let result=text;
 if(format!=='txt'){
  const out=[];
  for(const block of text.split(/\n[ \t]*\n+/)){
   const lines=block.split('\n').map(s=>s.trim());
   if(/^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(lines[0]))continue;
   const start=lines.findIndex(line=>timing.test(line));
   if(start<0)continue;
   const words=lines.slice(start+1).map(line=>line.replace(/<[^<>\n]{1,200}>/g,'')
    .replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').replace(/&nbsp;/g,' ').trim()).filter(Boolean);
   if(format==='vtt'&&words.length>1&&out.at(-1)===words[0])words.shift();
   out.push(...words);
  }
  result=out.join('\n');
 }
 if(!result)throw Error('읽을 수 있는 문장이 없습니다. 파일을 확인하세요.');
 if(result.length>9000)throw Error('원문이 9,000자를 넘습니다. 필요한 구간만 선택하세요.');
 return result;
}

// Only change a pasted block automatically when its beginning identifies a transcript.
const timestamp=/^\s*(?:\[(?:\d{1,2}:)?\d{1,2}:[0-5]\d\]\s*|(?:\d{1,2}:)?\d{1,2}:[0-5]\d(?:[ \t]+|$))/;
export function stripTimestamps(raw){
 return raw.split(/\r?\n/).map(s=>s.replace(timestamp,'')).filter(s=>s.trim()).join('\n');
}
export function pastedTranscript(raw){
 if(!raw||raw.length>1024*1024)throw Error('1MB 이하의 대본을 붙여넣으세요.');
 const text=raw.trim().replace(/\r\n?/g,'\n');
 if(/^WEBVTT(?:\s|$)/.test(text))return transcriptText(text,'vtt');
 if(/^(?:\d+\s*\n)?(?:\d{1,3}:)?\d{1,2}:\d\d[.,]\d{3}\s+-->/.test(text))return transcriptText(text,'srt');
 if(!/^\[?(?:00?:)?0{1,2}:00(?:\]|\s)/.test(text))return '';
 // Some web exports have word-level timestamps on a single line.
 if(!text.includes('\n')&&/^\[0{1,2}:00\]\s/.test(text)){
  const stamps=text.match(/\[\d{1,2}:[0-5]\d\](?=\s)/g);
  if(stamps?.length>=2)return transcriptText(text.replace(/\[\d{1,2}:[0-5]\d\]\s+/g,''),'txt');
 }
 const lines=text.split('\n');
 if(lines.filter(l=>timestamp.test(l)).length<2)return '';
 return transcriptText(stripTimestamps(text),'txt');
}

// Keep the raw transcript intact for comparison. Only fix a close sound-alike
// when the text also contains evidence of a facial concern.
export const sameSubject='레퍼런스와 같은 주제';
export function speechContext(ref){
 const evidence=[ref.title,ref.publicTitle,ref.spoken,ref.subtitle,ref.slides,ref.caption].filter(Boolean).join('\n');
 const skin=/팔자\s*주름|팔자\s*라인|쌩얼|생얼|민낯|입가|콧방울|피부|얼굴|볼륨|미간|시술|필러|리프팅|보톡스|노안|성형|주름\s*개선|인디[언안]\s*[밴벤]드/.test(evidence);
 const spoken=ref.spoken||'';
 const corrected=skin&&!/발바닥|발뒤꿈치|족적/.test(evidence)
  ?spoken.replace(/(?:발자국?|팔짜|팔자국|팔자)\s*(?:주름|쥬름|쭈름)/g,'팔자주름'):spoken;
 const main=[ref.title,ref.publicTitle,corrected,ref.subtitle,ref.slides].filter(Boolean).join('\n')||ref.caption||'';
 const focus=/팔자\s*주름/.test(main)?'팔자주름':'';
 const consult=/상담|진료|견적\s*문의/.test(evidence)||!!focus&&/시술|성형|피부과|병원|필러|리프팅|인디[언안]\s*[밴벤]드/.test(evidence);
 return {corrected,focus,consult};
}
