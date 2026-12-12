// Used only inside the authenticated Drive and YouTube popups.
const MB=1024*1024;
export function driveReference(file,id){
 if(!file||file.id!==id||file.trashed!==false||file.capabilities?.canDownload!==true)
  throw Error('파일을 내려받을 권한과 휴지통 상태를 확인하세요.');
 const mime=file.mimeType,ext=String(file.name||'').split('.').pop().toLowerCase();
 const video=['video/mp4','video/webm','video/quicktime','video/x-m4v'].includes(mime);
 const text=['srt','vtt','txt'].includes(ext)&&['text/plain','application/x-subrip','text/srt','text/vtt','application/octet-stream','application/srt'].includes(mime);
 if(!video&&!text)throw Error('MP4, MOV, M4V, WebM 영상이나 SRT, VTT, TXT 자막을 선택하세요.');
 const size=Number(file.size);
 if(!Number.isSafeInteger(size)||size<=0||size>(video?120:1)*MB)
  throw Error('영상은 120MB, 자막·대본은 1MB까지 선택할 수 있습니다.');
 return {size,format:video?'video':ext,type:video?mime:'text/plain'};
}

// Stop reading at the limit even if a provider omits the length or the file has changed.
export async function boundedBlob(response,max,type,exact=false){
 if(!response.ok||!response.body||response.status!==200||/text\/html|application\/json/i.test(response.headers.get('content-type')||''))
  throw Error('파일을 읽을 수 없습니다. 권한과 형식을 확인하세요.');
 const reader=response.body.getReader(),parts=[];
 let size=0;
 try{
  if(Number(response.headers.get('content-length'))>max)throw Error('불러올 자료가 너무 큽니다.');
  for(;;){
   const {done,value}=await reader.read();
   if(done)break;
   size+=value.byteLength;
   if(size>max)throw Error('불러올 자료가 너무 큽니다.');
   parts.push(value);
  }
 }catch(e){await reader.cancel().catch(()=>{});throw e}
 finally{reader.releaseLock()}
 if(!size||exact&&size!==max)throw Error('파일 크기가 달라졌습니다. 다시 선택하세요.');
 return new Blob(parts,{type});
}

export function tracksForVideo(items,videoId){
 const tracks=[];
 if(!Array.isArray(items))return tracks;
 for(const {id,snippet:s} of items){
  if(s?.videoId!==videoId||s.status!=='serving'||s.isDraft||s.trackKind==='forced'||
    typeof id!=='string'||!/^[a-zA-Z0-9_=-]{1,256}$/.test(id)||!s.language)continue;
  const lang=String(s.language).slice(0,35),automatic=s.trackKind==='ASR';
  const title=[lang,automatic?'자동 자막':'등록 자막',String(s.name||'').slice(0,60)].filter(Boolean).join(' · ');
  tracks.push({id,title,priority:(/^ko(?:-|$)/i.test(lang)?0:2)+Number(automatic)});
 }
 return tracks.sort((a,b)=>a.priority-b.priority);
}
