import {parseReferenceLink,networks,transcriptText,stripTimestamps,pastedTranscript} from './link-tools.mjs';
export function setupReferences({api,showQuality,getClient,legacyBusy}){
 const $=id=>document.getElementById(id);
 const val=id=>$(id).value.trim();
 const panel=$('reference');
 let video=$('preview');
 const channels={instagram:'인스타그램 릴스',youtube:'유튜브 쇼츠',tiktok:'틱톡'};
 const inputs=['publicTitle','spoken','subtitle','action','slides','cardScenes','refCaption','refTopic','refFacts','refRoute','refTarget','refTone','refChanges'];
 const fields=['refTitle','refHead','refBody','refCTA','refPost'];
 const read=()=>Object.fromEntries(fields.map(k=>[k,val(k)]));
 let connections={},cancelImport=null,undoText=null;
 let loadedUrl='',loadedPlatform='',stale=false;
 let linkChecked=false,driveFallback=false,captionOpen=false,autoCaption=false;
 let src='link',media=null,mediaURL='',busy=false,available=false,step=1,current=null,prior=null;
 const toggle=(id,visible)=>{$(id).hidden=!visible};
 const say=(id,msg)=>{$(id).textContent=msg};
 const reason=(msg)=>{throw Error(msg)};
 function stopPlayer(){
  $('watchBox').replaceChildren();
  $('watchTikTok').setAttribute('aria-expanded','false');
  say('watchTikTok','틱톡 영상 보기');
 }
 window.addEventListener('pagehide',stopPlayer);
 window.addEventListener('hashchange',stopPlayer);
 $('watchTikTok').onclick=()=>{
  if($('watchBox').childElementCount)return stopPlayer();
  const p=parseReferenceLink(val('reelUrl'));
  if(p?.platform!=='tiktok'||p.short||src!=='link')return;
  const id=p.url.split('/').at(-1);
  if(!/^\d{10,22}$/.test(id))return;
  const frame=document.createElement('iframe');
  frame.title='틱톡 공식 영상 플레이어';
  frame.referrerPolicy='no-referrer';
  frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-presentation');
  frame.allow='fullscreen';
  frame.src='https://www.tiktok.com/player/v1/'+id+'?autoplay=0&description=1&closed_caption=1';
  $('watchBox').replaceChildren(frame);
  say('watchTikTok','플레이어 닫기');$('watchTikTok').setAttribute('aria-expanded','true');
  showTranscript();
 };
 function showStep(n){
  stopPlayer();
  step=n;back.hidden=back2.hidden=!current;
  ['sourcePanel','adaptPanel','refResult'].forEach((id,i)=>{
   toggle(id,n===i+1);
   const el=$('stages').children[i];
   if(n===i+1)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
  });
  $('cardOK').checked=$('adaptOK').checked=$('extractOK').checked=false;
  if(n===2)say('adaptStatus',available?'':'AI를 사용할 수 없습니다. ‘대본 직접 입력’에서 주제로 무료 초안을 만들 수 있습니다.');
  if(!busy)panel.scrollIntoView({block:'start'});
 }
 function topicDraft(open){
  if(busy||legacyBusy())return;
  stopPlayer();video.pause();
  toggle('reference',!open);toggle('topicPlanner',open);
  $('cardOK').checked=$('adaptOK').checked=$('extractOK').checked=false;
  $('planForm').elements.consent.checked=false;
  (open?$('backToText'):$('openTopic')).focus({preventScroll:true});
  $('planner').scrollIntoView({block:'start'});
 }
 $('openTopic').onclick=()=>topicDraft(true);
 $('backToText').onclick=()=>topicDraft(false);
 function controls(){
  for(const b of panel.querySelectorAll('button,input,select,textarea'))b.disabled=busy||b.dataset.edge==='1';
  $('cancelImport').disabled=false;
  $('planClient').disabled=busy||legacyBusy();
  $('refSave').disabled=busy||!!current?.saved;
  $('adaptScript').disabled=busy||!available;
  $('extractReel').disabled=busy||!available;
  $('extractCards').disabled=busy||!available||!hasPhotos();
  video.controls=!busy;
  sourceOptions();
 }
 async function run(status,progress,fn){
  if(busy||legacyBusy())return;
  busy=true;controls();say(status,progress);
  try{await fn()}catch(e){say(status,e.message||'처리하지 못했습니다. 입력을 확인하세요.')}
  finally{busy=false;controls();$('cardOK').checked=$('extractOK').checked=$('adaptOK').checked=false}
 }
 let photos=[],captionImage=null;
 const hasPhotos=()=>!!photos.length||!!captionImage;
 function paintCards(){
  $('cardOK').checked=false;
  toggle('cardTools',hasPhotos());toggle('captionProof',!!captionImage);toggle('clearCards',!!photos.length);
  if(captionImage)$('captionPreview').src=captionImage;else $('captionPreview').removeAttribute('src');
  const summary=[photos.length?'사진 '+photos.length+'장':'',captionImage?'캡션 캡처 1장':''].filter(Boolean).join(' · ');
  say('cardCount',summary);
  say('cardConsent',summary+'을 OpenAI로 전송하고 분석 비용이 발생하는 데 동의합니다. 요청 1건');
  say('extractCards',photos.length?(captionImage?'문구·사진 설명·캡션 추출':'문구·사진 설명 추출'):'캡션 추출');
  $('cardStrip').replaceChildren(...photos.map((url,i)=>{
   const box=document.createElement('figure'),img=new Image(),label=document.createElement('figcaption'),actions=document.createElement('div');
   img.loading='lazy';img.src=url;img.alt='카드뉴스 '+(i+1)+'장';
   label.textContent=(i+1)+'장';actions.className='actions';
   function button(text,name,offset){
    const b=document.createElement('button');
    b.textContent=text;b.setAttribute('aria-label',(i+1)+'장 '+name);
    if(i+offset<0||i+offset>=photos.length)b.dataset.edge='1';
    b.onclick=()=>{
     if(busy||!replaceCopy())return;
     if(offset===0)photos.splice(i,1);else [photos[i],photos[i+offset]]=[photos[i+offset],photos[i]];
     paintCards();controls();say('cardStatus','');
     $('cardStrip').children[Math.min(i+offset,photos.length-1)]?.scrollIntoView({inline:'nearest',block:'nearest'});
    };
    actions.append(b);
   }
   button('←','앞으로',-1);button('→','뒤로',1);button('빼기','빼기',0);
   box.append(img,label,actions);return box;
  }));
 }
 function resetCards(){
  photos=[];captionImage=null;$('cardFiles').value=$('captionFile').value='';
  paintCards();say('cardStatus','');
 }
 function replaceCopy(){
  if((val('slides')||val('cardScenes'))&&!confirm('사진이나 순서를 바꾸면 장별 문구와 사진 설명이 초기화됩니다. 계속할까요?'))return false;
  $('slides').value=$('cardScenes').value='';updateNext();
  return true;
 }
 $('clearCards').onclick=()=>{
  photos=[];paintCards();controls();say('cardStatus','사진을 비웠습니다. 입력한 원문은 유지됩니다.');
 };
 $('clearCaption').onclick=()=>{captionImage=null;paintCards();controls();say('cardStatus','캡션 캡처를 뺐습니다. 입력한 캡션은 유지됩니다.')};
 async function preparePhoto(source,limit){
  const img=new Image();
  if(typeof source==='string'){
   if(!/^data:image\/(jpeg|png|webp);base64,/i.test(source))reason('사진 형식을 확인하세요.');
   img.src=source;
  }else{
   if(!/^image\/(jpeg|png|webp)$/.test(source.type)||!source.size||source.size>12*1024*1024)reason('12MB 이하 JPG, PNG, WebP 사진만 선택하세요.');
   img.src=await new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('사진을 읽지 못했습니다.'));
    reader.readAsDataURL(source);
   });
  }
  try{await img.decode()}catch{reason('사진을 읽지 못했습니다. 파일을 확인하세요.')}
  const w=img.naturalWidth,h=img.naturalHeight;
  if(!w||!h||w*h>26000000)reason('해상도가 너무 높습니다. 크기를 줄여 주세요.');
  // Re-encode locally to omit filenames, location metadata and original file bytes.
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  for(const [side,quality] of [[1600,.9],[1440,.82],[1280,.76],[1080,.68]]){
   const scale=Math.min(1,side/Math.max(w,h));
   canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.drawImage(img,0,0,canvas.width,canvas.height);
   const jpg=canvas.toDataURL('image/jpeg',quality);
   if(jpg.startsWith('data:image/jpeg;base64,')&&jpg.length<=limit*4/3){
    canvas.width=canvas.height=1;return jpg;
   }
  }
  reason('사진 용량을 줄인 뒤 다시 선택하세요.');
 }
 async function prepareAlbum(items){
  const result=[];
  for(const file of items)result.push(await preparePhoto(file,340000));
  return result;
 }
 $('cardFiles').onchange=()=>{
  const items=Array.from($('cardFiles').files);$('cardFiles').value='';
  if(items.length)run('cardStatus','사진을 준비하고 있습니다…',async()=>{
   if(items.length+photos.length>20)reason('카드뉴스 사진은 최대 20장까지 선택하세요.');
   const ready=await prepareAlbum(items);
   if(!replaceCopy())return say('cardStatus','기존 원문을 유지했습니다.');
   photos.push(...ready);paintCards();say('cardStatus','사진 순서를 확인하세요.');
  });
 };
 $('captionFile').onchange=()=>{
  const image=$('captionFile').files[0];$('captionFile').value='';
  if(image)run('cardStatus','캡션을 준비하고 있습니다…',async()=>{
   captionImage=await preparePhoto(image,650000);paintCards();say('cardStatus','캡션 캡처를 확인하세요.');
  });
 };
 $('extractCards').onclick=()=>{
  if(!$('cardOK').checked||!hasPhotos())return say('cardStatus','사진과 비용 동의를 확인하세요.');
  if(((photos.length&&(val('slides')||val('cardScenes')))||(captionImage&&val('refCaption')))&&
    !confirm('선택한 자료에 해당하는 입력을 추출 결과로 교체할까요?')){$('cardOK').checked=false;return}
  run('cardStatus','장별 원문을 읽고 있습니다…',async()=>{
   const body={consent:true,photos:photos.map(url=>url.split(',')[1])};
   if(captionImage)body.captionImage=captionImage.split(',')[1];
   const result=await api('reference/cards',body);
   if(result.count!==photos.length)reason('장수를 확인할 수 없습니다. 입력은 유지됩니다.');
   if(photos.length){$('slides').value=result.slides;$('cardScenes').value=result.scenes}
   if(captionImage&&result.caption){$('refCaption').value=result.caption;autoCaption=false}
   say('cardStatus',captionImage&&!result.caption?'캡션을 읽지 못했습니다. 기존 캡션은 유지됩니다.':'추출 완료 · 원문과 사진 설명을 확인하세요.');
   say('sourceNotice','');updateNext();
  });
 };

 const hasTranscript=()=>['spoken','subtitle','action'].some(val);
 function showTranscript(visible=true){
  toggle('reelText',visible);
  toggle('textImport',visible||!!media);
 }
 function clearVideo(){
  video.pause();video.removeAttribute('src');video.load();
  if(mediaURL)URL.revokeObjectURL(mediaURL);
  media=null;mediaURL='';$('reelFile').value='';$('extractOK').checked=false;
  toggle('previewBox',false);say('mediaStatus','');
  showTranscript(src==='text'||hasTranscript());
 }
 function wipe(){
  clearVideo();
  for(const key of [...inputs,...fields,'reelUrl'])$(key).value='';
  for(const key of ['signal','refFormat','refChannel','refType','refGoal','refDuration','refStyle'])$(key).selectedIndex=0;
  for(const id of ['choices','observations','refQuality','sourceNotice','refSaved','refReview','refSummary','refLabel','adaptStatus'])say(id,'');
  for(const d of panel.querySelectorAll('details'))d.open=false;
  toggle('topicPlanner',false);toggle('reference',true);
  current=prior=null;toggle('reviseRow',false);toggle('refRestore',false);
  source('link',true);showStep(1);controls();
 }
 function source(kind,force=false,keepLink=false){
  if(!force&&src===kind)return true;
  const linked=keepLink||(['link','cards'].includes(src)&&['link','cards'].includes(kind));
  const clear=['publicTitle','spoken','action','subtitle','slides','cardScenes',...(linked?[]:['refCaption','reelUrl'])];
  if(!force&&(media||hasPhotos()||clear.some(val))&&
    !confirm('참고 자료를 바꾸면 현재 사진·영상과 장별 원문이 초기화됩니다. 계속할까요?'))return false;
  clearVideo();resetCards();
  linkChecked=driveFallback=captionOpen=false;
  if(!linked)autoCaption=false;
  for(const k of clear)$(k).value='';
  loadedUrl=loadedPlatform='';stale=false;toggle('publicInfo',false);
  $('textFile').value='';resetTextStatus();
  $('voice').checked=true;cost();
  src=kind;showTranscript(kind==='text');updateLink();updateNext();
  for(const b of panel.querySelectorAll('[data-source]'))b.setAttribute('aria-pressed',String(b.dataset.source===kind));
  toggle('openTopic',kind==='text');
  toggle('fileRow',kind==='file');toggle('linkRow',kind==='cards'||kind==='link');toggle('switchCards',false);
  toggle('reelInput',kind!=='cards');
  for(const id of ['cardInput','slidesRow','scenesRow'])toggle(id,kind==='cards');
  $('refFormat').value=kind==='cards'?'cardnews':'shortform';
  toggle('channelRow',kind!=='cards');toggle('durationRow',kind!=='cards');toggle('refStyleRow',kind!=='cards');say('sourceNotice','');
  return true;
 }
 $('switchCards').onclick=()=>source('cards');
 for(const b of panel.querySelectorAll('[data-source]'))b.onclick=()=>source(b.dataset.source);
 $('refFormat').onchange=()=>{for(const id of ['durationRow','refStyleRow','channelRow'])toggle(id,val('refFormat')==='shortform')};
 $('removeReel').onclick=()=>{clearVideo();toggle('fileRow',true);driveFallback=linkChecked;sourceOptions()};
 function sourceOptions(){
  const link=src==='link';
  const showCaption=!link||captionOpen||!!val('refCaption');
  toggle('importDrive',connections.drive===true&&(src==='file'||src==='text'||(link&&driveFallback)));
  toggle('captionRow',showCaption);
  toggle('addCaption',link&&linkChecked&&!showCaption&&!(loadedPlatform==='tiktok'&&!$('publicInfo').hidden));
  say('captionLabel',link&&autoCaption?'게시물 캡션':'게시물 캡션 (선택)');
 }
 $('addCaption').onclick=()=>{captionOpen=true;sourceOptions();$('refCaption').focus()};
 $('refCaption').oninput=()=>{autoCaption=false;captionOpen=true};
 function setCaption(text){
  $('refCaption').value=typeof text==='string'?text.slice(0,3000):'';
  autoCaption=!!val('refCaption');
  captionOpen=false;
 }
 function fillCaption(text){
  if(typeof text==='string'&&text.trim()&&(!val('refCaption')||autoCaption))setCaption(text);
 }
 function connectionButtons(){
  const p=parseReferenceLink(val('reelUrl'));
  const youtube=src==='link'&&p?.platform==='youtube';
  sourceOptions();
  toggle('importYouTube',youtube&&!!connections.youtubeClientId);
  toggle('youtubeHelp',youtube);
  $('youtubePage').removeAttribute('href');
  if(youtube)$('youtubePage').href='https://www.youtube.com/watch?v='+p.id;
 }
 api('reference/connections').then(config=>{connections=config;connectionButtons()}).catch(()=>{});
 function recovery(show){
  $('reelInput').classList.toggle('reelRecovery',show);
  toggle('reelGuide',show);
  say('videoFileLabel',show?'릴스 영상 · 화면 녹화본 선택':'영상 파일 선택');
 }
 function offerFiles(){
  const p=parseReferenceLink(val('reelUrl'));
  driveFallback=src==='link'&&!!p&&!media&&!hasTranscript();
  const ig=src==='link'&&p?.platform==='instagram';
  const reel=ig&&p.url.includes('/reel/');
  toggle('fileRow',src!=='cards'&&!media);
  toggle('switchCards',ig&&!reel);
  recovery(reel&&!media);
  showTranscript(src!=='cards'&&(!!p||hasTranscript()));
 }
 function updateLink(){
  recovery(false);say('loadReel','원본 불러오기');
  connectionButtons();
  const link=$('openOriginal'),p=parseReferenceLink(val('reelUrl'));
  stopPlayer();toggle('watchRow',src==='link'&&p?.platform==='tiktok'&&!p.short);
  link.hidden=true;link.removeAttribute('href');toggle('platformLabel',!!p);
  if(!p)return;
  const label=networks[p.platform];
  say('platformLabel',p.platform==='youtube'&&p.url.includes('/shorts/')?'유튜브 쇼츠':label);
  link.href=p.url;link.textContent=label+'에서 원본 보기 ↗';link.hidden=false;
 }
 const hasCopy=()=>hasPhotos()||['refCaption','spoken','subtitle','action','slides','cardScenes'].some(val);
 $('reelUrl').oninput=()=>{
  updateLink();
  const next=parseReferenceLink(val('reelUrl'));
  if(next&&next.url===loadedUrl)return;
  linkChecked=driveFallback=captionOpen=false;
  if(autoCaption)setCaption('');
  resetTextStatus();
  if(media)clearVideo();
  showTranscript(src==='link'&&(next?.platform==='youtube'||hasTranscript()));
  if((loadedUrl||next)&&hasCopy())stale=true;
  loadedUrl=loadedPlatform='';$('publicTitle').value='';toggle('publicInfo',false);
  say('mediaStatus','');toggle('fileRow',false);toggle('switchCards',false);
  if(hasCopy())say('mediaStatus','기존 원문을 유지했습니다. 새 링크의 내용과 일치하는지 확인하세요.');
  updateNext();
 };
 function resetTextStatus(){
  undoText=null;toggle('undoText',false);say('textStatus','');
 }
 function replaceText(text,before=$('spoken').value){
  undoText=before;toggle('undoText',before!==text);
  $('spoken').value=text;showTranscript();
  $('extractOK').checked=$('adaptOK').checked=false;
  updateNext();say('sourceNotice','');
 }
 $('undoText').onclick=()=>{
  if(undoText===null)return;
  replaceText(undoText);resetTextStatus();say('textStatus','이전 대사로 되돌렸습니다.');
 };
 $('cleanTimes').onclick=()=>{
  const original=val('spoken'),clean=stripTimestamps(original);
  if(!clean||!confirm('각 줄 앞의 시간 표시를 지울까요?'))return;
  replaceText(clean);say('textStatus','시간 표시를 지웠습니다. 대사를 확인하세요.');
 };
 $('spoken').addEventListener('paste',event=>{
  if(busy||!event.clipboardData)return;
  const raw=event.clipboardData.getData('text/plain');
  if(!raw)return;
  const box=$('spoken'),range=box.selectionEnd-box.selectionStart;
  try{
   const full=range===box.value.length;
   const text=full?pastedTranscript(raw):'';
   if(box.value.length-range+(text||raw).length>9000)reason('대사가 9,000자를 넘습니다. 필요한 구간만 붙여넣으세요.');
   if(!text)return;
   event.preventDefault();
   replaceText(text,box.value||(raw.length<=9000?raw:''));
   say('textStatus','자막의 시간 표시를 정리했습니다. 대사를 확인하세요.');
  }catch(e){event.preventDefault();say('textStatus',e.message)}
 });
 async function readText(file,format){
  if(!file.size||file.size>1024*1024)reason('1MB 이하의 자막·대본 파일을 선택하세요.');
  const text=transcriptText(await file.text(),format);
  if(val('spoken')&&!confirm('기존 음성 대사를 파일 내용으로 교체할까요?'))return false;
  replaceText(text);
  if(media&&$('voice').checked){$('voice').checked=false;cost()}
  say('textStatus','음성 대사에 '+text.length.toLocaleString('ko-KR')+'자를 입력했습니다. 원문을 확인하세요.');
  return true;
 }
 $('textFile').onchange=()=>{
  const file=$('textFile').files[0];if(!file)return;
  $('textFile').value='';
  run('textStatus','파일을 읽고 있습니다…',async()=>{
   if(!await readText(file,file.name.split('.').pop().toLowerCase()))say('textStatus','기존 원문을 유지했습니다.');
  });
 };
 // A single user-initiated popup. Never accept a link or credentials from it.
 function chooseReference(provider,videoId){
  const nonce=crypto.randomUUID();
  const path=provider==='youtube'?'/youtube-captions#video='+videoId:'/drive-picker#kind=reference';
  const popup=window.open(path+'&nonce='+nonce,'_blank','popup,width=610,height=720');
  if(!popup)reason('팝업을 허용한 뒤 다시 선택하세요.');
  return new Promise(resolve=>{
   let settled=false;
   function finish(value){
    if(settled)return;
    settled=true;clearInterval(poll);clearTimeout(limit);
    window.removeEventListener('message',receive);window.removeEventListener('pagehide',abort);
    window.removeEventListener('hashchange',abort);
    try{popup.close()}catch{}
    toggle('cancelImport',false);cancelImport=null;resolve(value);
   }
   const abort=()=>finish(null);
   function receive(e){
    const m=e.data;
    if(e.origin!==location.origin||e.source!==popup||m?.nonce!==nonce||m.type!=='studio-'+provider+'-reference')return;
    if(!(m.blob instanceof Blob)||!['srt','vtt','txt','video'].includes(m.format))return;
    if(provider==='youtube'&&(m.videoId!==videoId||m.format!=='vtt'))return;
    finish({blob:m.blob,format:m.format});
   }
   const poll=setInterval(()=>{if(popup.closed)setTimeout(abort,350)},500);
   const limit=setTimeout(abort,300000);
   cancelImport=abort;toggle('cancelImport',true);
   window.addEventListener('message',receive);window.addEventListener('pagehide',abort);
   window.addEventListener('hashchange',abort);
  });
 }
 $('cancelImport').onclick=()=>cancelImport?.();
 function importReference(provider){
  const link=parseReferenceLink(val('reelUrl')),youtube=provider==='youtube';
  if(src==='cards'||(youtube&&(src!=='link'||link?.platform!=='youtube')))return;
  stopPlayer();
  run('mediaStatus',youtube?'YouTube 자막을 선택하세요.':'Drive에서 영상 또는 자막·대본 파일 1개를 선택하세요.',async()=>{
   const item=await chooseReference(provider,link?.id);
   if(!item)return say('mediaStatus','가져오기를 취소했습니다. 기존 입력을 유지했습니다.');
   if(item.format==='video'){
    if(await preview(item.blob)){
     toggle('fileRow',false);updateNext();
     say('mediaStatus','Drive 영상을 불러왔습니다. 추출할 항목을 선택하세요.');
    }else say('mediaStatus','기존 입력을 유지했습니다.');
    return;
   }
   if(!await readText(item.blob,item.format))return say('mediaStatus','기존 원문을 유지했습니다.');
   say('mediaStatus',(youtube?'YouTube':'Drive')+' 대사를 불러왔습니다. 원문을 확인하세요.');
  });
 }
 $('importDrive').onclick=()=>importReference('drive');
 $('importYouTube').onclick=()=>importReference('youtube');
 function eventOnce(event,target=video){
  return new Promise((resolve,reject)=>{
   const fail=()=>finish(Error('영상을 읽을 수 없습니다. MP4로 변환하거나 직접 입력해 주세요.'));
   const ok=()=>finish();
   const timer=setTimeout(fail,12000);
   function finish(error){
    clearTimeout(timer);
    target.removeEventListener('error',fail);target.removeEventListener(event,ok);
    if(error)reject(error);else resolve();
   }
   target.addEventListener(event,ok,{once:true});target.addEventListener('error',fail,{once:true});
  });
 }
 async function preview(blob){
  stopPlayer();
  if(!blob||!blob.size||blob.size>120*1024*1024)reason('120MB 이하의 영상을 선택하세요.');
  const selected=URL.createObjectURL(blob);
  const candidate=document.createElement('video');
  candidate.id='preview';candidate.muted=true;candidate.playsInline=true;candidate.preload='metadata';
  try{
   const ready=eventOnce('loadedmetadata',candidate);candidate.src=selected;candidate.load();await ready;
   if(candidate.duration===Infinity){
    const done=eventOnce('seeked',candidate);candidate.currentTime=1e6;await done;
   }
   if(!candidate.videoWidth||!Number.isFinite(candidate.duration)||candidate.duration<=0||candidate.duration>180)
    reason('재생 가능한 3분 이하 영상을 선택하세요.');
   if(candidate.videoWidth*candidate.videoHeight>10000000)reason('해상도를 낮춘 뒤 다시 선택하세요.');
   const hasNotes=hasTranscript();
   const keep=hasNotes&&!media;
   if(hasNotes&&!confirm(keep?'기존 대사와 화면 기록에 해당하는 영상인가요? 기존 원문을 유지합니다.':'기존 대사와 화면 기록을 지우고 새 영상을 사용할까요?')){
    say('mediaStatus','기존 입력을 유지했습니다.');return false;
   }
   clearVideo();video.replaceWith(candidate);video=candidate;mediaURL=selected;media=blob;
   recovery(false);
   if(src==='link')toggle('fileRow',false);
   if(!keep){
    resetTextStatus();
    for(const id of ['spoken','subtitle','action'])$(id).value='';
   }
   if(keep&&val('spoken'))$('voice').checked=false;
   say('videoMeta',Math.ceil(video.duration)+'초 · '+(blob.size/1048576).toFixed(1)+'MB');
   toggle('previewBox',true);showTranscript(keep);cost();updateNext();say('mediaStatus',available?'':'AI 설정을 확인하거나 대본을 직접 입력하세요.');
   return true;
  }finally{
   $('reelFile').value='';
   if(mediaURL!==selected){candidate.removeAttribute('src');candidate.load();URL.revokeObjectURL(selected)}
  }
 }
 $('reelFile').onchange=()=>{
  const file=$('reelFile').files[0];
  if(file)run('mediaStatus','영상을 확인하고 있습니다…',()=>preview(file));
 };
 $('loadReel').onclick=()=>run('mediaStatus','공개 게시물을 확인하고 있습니다…',async()=>{
  try{
   const requested=parseReferenceLink(val('reelUrl'));
   if(!requested)reason('인스타그램·유튜브·틱톡 공유 링크를 확인하세요.');
   linkChecked=true;
   const allowTranscript=src==='link'&&requested.platform==='instagram'&&!val('spoken')&&!media;
   const res=await fetch('/api/reference/link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:requested.url,allowCaption:true,includeVideoCaption:true,allowCards:true,allowTranscript})});
   if(!res.ok){
    const failure=await res.json().catch(()=>null);
    reason(failure?.error||'원본을 가져오지 못했습니다. 잠시 후 다시 시도하세요.');
   }
   if(res.headers.get('content-type')?.includes('application/json')){
    const data=await res.json();
    if(data.kind==='metadata'||data.kind==='link'){
     const linkOnly=data.kind==='link'&&data.platform==='tiktok';
     const p=parseReferenceLink(data.url);
     if(!p||p.short||p.platform!==requested.platform||p.platform!==data.platform||(!requested.short&&p.url!==requested.url)||
        !['youtube','tiktok'].includes(p.platform)||(!linkOnly&&!data.title))reason('영상 정보를 확인할 수 없습니다.');
     if(src==='cards'&&!source('link',false,true))return say('mediaStatus','기존 카드뉴스를 유지했습니다.');
     if(stale&&hasCopy()){
      if(!confirm('이전 원문을 지우고 새 영상 정보로 교체할까요?'))return say('mediaStatus','기존 원문을 유지했습니다.');
      for(const k of ['spoken','subtitle','action','refCaption'])$(k).value='';
     }
     if(val('publicTitle')&&val('publicTitle')!==data.title&&!confirm('수정한 공개 정보를 다시 불러올까요?'))return say('mediaStatus','기존 입력을 유지했습니다.');
     loadedUrl=p.url;loadedPlatform=p.platform;stale=false;
     linkChecked=true;driveFallback=!media&&!hasTranscript();
     $('reelUrl').value=loadedUrl;updateLink();$('publicTitle').value=linkOnly?'':data.title;
     say('titleLabel',p.platform==='youtube'?'유튜브 영상 제목':'틱톡 게시 문구');
     toggle('publicInfo',!linkOnly);toggle('fileRow',!media);toggle('switchCards',false);
     showTranscript();updateNext();say('sourceNotice','');
     if(linkOnly)return say('mediaStatus','공개 문구가 없습니다. 영상을 보며 대사를 적거나 영상·자막 파일을 선택하세요.');
     say('mediaStatus',(p.platform==='youtube'?'제목':'게시 문구')+'만 불러왔습니다. 대사는 영상이나 자막 파일로 추가하세요.');
     return;
    }
    if(data.kind==='transcript'){
     if(!allowTranscript||typeof data.spoken!=='string'||!data.spoken.trim()||data.spoken.length>9000)
      reason('공개 자막을 확인할 수 없습니다.');
     if(stale&&hasCopy()&&!confirm('입력한 내용이 같은 영상의 원문인가요? 기존 내용을 유지하고 공개 자막을 추가합니다.'))
      return say('mediaStatus','기존 원문을 유지했습니다.');
     loadedUrl=requested.url;stale=false;
     driveFallback=false;fillCaption(data.caption);
     replaceText(data.spoken);
     $('voice').checked=false;cost();
     toggle('fileRow',true);toggle('switchCards',false);recovery(false);
     if(data.hasVideo)say('loadReel','영상도 불러오기');
     say('mediaStatus','공개 자막을 음성 대사에 입력했습니다. 내용을 확인하세요.');
     return;
    }
    if(data.kind==='cards'){
     if(!Array.isArray(data.photos)||data.photos.length>20)reason('사진 수를 확인하세요.');
     if((media||hasPhotos()||['spoken','subtitle','action','slides','cardScenes','refCaption'].some(val))&&
        !confirm('현재 자료와 입력한 원문을 새 카드뉴스로 바꿀까요?'))return say('mediaStatus','기존 원문을 유지했습니다.');
     let ready=[],warning=data.warning;
     try{ready=await prepareAlbum(data.photos)}catch{warning='사진을 모두 읽지 못했습니다. 직접 선택하세요.'}
     source('cards',true,true);
     loadedUrl=requested.url;photos=ready;paintCards();
     setCaption(data.caption);updateNext();
     const note=ready.length?'카드뉴스 '+ready.length+'장을 불러왔습니다.':warning||'사진 파일을 선택하세요.';
     say('mediaStatus',note+(data.caption?' 공개 캡션을 입력했습니다.':' 캡션을 직접 입력하거나 캡처를 선택하세요.'));
     return;
    }
    if(data.kind!=='caption'||!data.caption)reason('공개 캡션을 확인할 수 없습니다.');
    if(val('refCaption')&&val('refCaption')!==data.caption&&!confirm('기존 캡션을 불러온 공개 캡션으로 교체할까요?')){
     say('mediaStatus','기존 캡션을 유지했습니다.');return;
    }
    loadedUrl=requested.url;setCaption(data.caption);
    offerFiles();updateNext();
    say('mediaStatus','게시물 캡션만 불러왔습니다. 영상 대사는 추출되지 않았습니다.');
    return;
   }
   const bundled=res.headers.get('content-type')?.startsWith('multipart/form-data');
   const parts=bundled?await res.formData():null;
   const blob=parts?parts.get('video'):await res.blob();
   if(!(blob instanceof Blob))reason('영상을 확인할 수 없습니다.');
   if(src==='cards'&&!source('link',false,true))return say('mediaStatus','기존 카드뉴스를 유지했습니다.');
   toggle('switchCards',false);
   if(await preview(blob)){
    loadedUrl=requested.url;linkChecked=true;driveFallback=false;
    fillCaption(parts?.get('caption'));say('loadReel','원본 불러오기');
    if(available)say('mediaStatus','영상을 불러왔습니다. 추출할 항목을 선택하세요.');
   }
   toggle('fileRow',!media);updateNext();
  }catch(e){
   offerFiles();
   reason(e instanceof TypeError?'연결을 확인하고 다시 시도하세요.':e.message);
  }
 });
 function cost(){
  const calls=Number($('voice').checked)+Number($('visual').checked);
  $('extractOK').checked=false;
  say('extractInfo',calls?'선택한 자료를 OpenAI로 보내고 추출 비용이 발생하는 데 동의합니다. 요청 '+calls+'건':'음성 또는 화면을 선택하세요.');
 }
 $('voice').onchange=cost;$('visual').onchange=cost;
 function base64(bytes){
  let data='';
  for(let i=0;i<bytes.length;i+=16384)data+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(data);
 }
 async function monoWav(file){
  const context=new OfflineAudioContext(1,1,16000);
  const pcm=await context.decodeAudioData(await file.arrayBuffer());
  const n=pcm.length;
  if(!n||n>2880000||pcm.sampleRate!==16000)reason('지원하지 않는 음성 형식입니다.');
  const bytes=new Uint8Array(44+n*2),view=new DataView(bytes.buffer);
  const tag=(at,s)=>bytes.set(new TextEncoder().encode(s),at);
  const u32=(at,x)=>view.setUint32(at,x,true),u16=(at,x)=>view.setUint16(at,x,true);
  tag(0,'RIFF');u32(4,bytes.length-8);tag(8,'WAVEfmt ');u32(16,16);u16(20,1);u16(22,1);
  u32(24,16000);u32(28,32000);u16(32,2);u16(34,16);tag(36,'data');u32(40,n*2);
  const channels=Array.from({length:pcm.numberOfChannels},(_,k)=>pcm.getChannelData(k));
  let peak=0;
  for(let i=0;i<n;i++){
   let v=0;for(const c of channels)v+=c[i]/channels.length;
   peak=Math.max(peak,Math.abs(v));view.setInt16(44+i*2,Math.max(-1,Math.min(1,v))*32767,true);
  }
  if(peak<0.001)reason('소리가 없습니다.');
  return base64(bytes);
 }
 async function frames(){
  const c=document.createElement('canvas'),d=video.duration;
  const scale=Math.min(1,750/Math.max(video.videoWidth,video.videoHeight));
  c.width=Math.round(video.videoWidth*scale);c.height=Math.round(video.videoHeight*scale);
  const ctx=c.getContext('2d'),out=[];
  const count=Math.min(18,Math.max(2,Math.ceil(d)));
  for(let i=0;i<count;i++){
   // Include both the opening frame and the closing call to action.
   const sec=Number((Math.min(d*.05,.12)+(Math.max(.01,d*.985-Math.min(d*.05,.12))*i/(count-1))).toFixed(3));
   if(i&&sec<=out.at(-1).sec)continue;
   const ready=eventOnce('seeked');video.currentTime=sec;await ready;
   ctx.drawImage(video,0,0,c.width,c.height);
   const jpg=c.toDataURL('image/jpeg',.73).split(',')[1];
   if(!jpg||jpg.length>265000)reason('화면 해상도를 줄여 주세요.');
   out.push({sec,jpg});
  }
  return out;
 }
 $('extractReel').onclick=()=>{
  if(!media||!$('extractOK').checked||!($('voice').checked||$('visual').checked))return say('mediaStatus','추출할 항목과 비용 동의를 확인하세요.');
  if((($('voice').checked&&val('spoken'))||($('visual').checked&&(val('subtitle')||val('action'))))&&
      !confirm('선택한 항목의 원문을 새로 추출한 내용으로 교체할까요?'))return;
  run('mediaStatus','선택한 자료를 준비하고 있습니다…',async()=>{
   video.pause();
   const body={consent:true};
   if($('voice').checked){
    try{body.audio=await monoWav(media)}catch{reason('음성을 읽지 못했습니다. 음성 대사를 해제하고 화면만 추출하거나 대사를 직접 입력하세요.')}
   }
   if($('visual').checked)body.frames=await frames();
   say('mediaStatus','원문 추출 중…');
   const r=await api('reference/extract',body);
   for(const k of ['spoken','subtitle','action'])if(typeof r[k]==='string')$(k).value=r[k];
   showTranscript();updateNext();
   if(r.spoken)resetTextStatus();
   say('mediaStatus',[...r.warnings,'추출한 원문을 확인하고 수정하세요.',body.frames?'화면은 '+body.frames.length+'개 시점만 확인했습니다.':''].filter(Boolean).join('\n'));
  });
 };

 function sourceData(){
  const common={caption:val('refCaption'),signal:val('signal')};
  if(loadedPlatform&&val('publicTitle'))Object.assign(common,{platform:loadedPlatform,publicTitle:val('publicTitle')});
  const keys=src==='cards'?['slides','cardScenes']:['spoken','subtitle','action'];
  if(!keys.some(val)){
   if(common.publicTitle)return {...common,kind:'metadata'};
   if(common.caption)return {...common,kind:'caption'};
  }
  if(src==='cards')return {...common,kind:'cards',slides:val('slides'),scenes:val('cardScenes')};
  return {...common,kind:'reel',spoken:val('spoken'),subtitle:val('subtitle'),action:val('action')};
 }
 function infoLabel(r){
  return r.caption?'게시 정보만':r.platform==='youtube'?'제목만':'게시 문구만';
 }
 function updateNext(){
  sourceOptions();
  const r=sourceData(),spoken=val('spoken');
  toggle('cleanTimes',!!spoken&&/(?:^|\n)\s*\[?(?:\d{1,2}:)?\d{1,2}:[0-5]\d(?:\]|\s|$)/.test(spoken)&&!!stripTimestamps(spoken));
  say('refNext',r.kind==='metadata'?infoLabel(r)+'으로 기획하기':r.kind==='caption'?'캡션만으로 각색하기':'원문 확인하고 각색하기');
 }
 function platform(){return loadedPlatform||(src==='link'?parseReferenceLink(val('reelUrl'))?.platform:'')||''}
 function destination(){
  return val('refFormat')==='cardnews'?'':val('refChannel')||platform();
 }
 function goSettings(revise){
  const r=sourceData();
  if(stale&&hasCopy()&&!confirm('새 링크와 입력한 원문이 다를 수 있습니다. 지금 보이는 원문으로 계속할까요?'))return;
  stale=false;
  const snippet=r.kind==='metadata'?r.publicTitle:r.kind==='caption'?r.caption:r.slides||r.scenes||r.spoken||r.subtitle||r.action;
  if(!snippet){
   if(src==='link'&&!linkChecked&&!media)return say('sourceNotice','링크를 넣고 ‘원본 불러오기’를 누르세요.');
   if(src==='text'||media||(src==='link'&&parseReferenceLink(val('reelUrl'))))showTranscript();
   return say('sourceNotice',src==='cards'?'사진 문구·설명을 추출하거나 직접 입력하세요.':'대사를 추출하거나 대사·자막·동작 또는 게시물 캡션을 입력하세요.');
  }
  say('sourceNotice','');video.pause();
  const label=src==='cards'?'카드뉴스':loadedPlatform?networks[loadedPlatform]:src==='text'?'직접 입력':
   src==='file'?'영상 파일':$('openOriginal').href.includes('/reel/')?'릴스':networks[platform()]||'게시물';
  const scope=r.kind==='metadata'?' '+infoLabel(r):r.kind==='caption'?' 캡션만':'';
  say('refSummary',label+scope+' · '+r.signal+' 기준\n'+snippet.slice(0,110)+(snippet.length>110?'…':''));
  $('refChannel').options[0].textContent=platform()?'자동 · '+channels[platform()]:'자동';
  toggle('reviseRow',revise);
  $('refChanges').value='';
  say('adaptScript',revise?'AI 수정안 만들기':'AI 기획 대본 만들기');
  showStep(2);
 }
 $('refNext').onclick=()=>goSettings(false);
 $('editSource').onclick=()=>showStep(1);
 $('backToBrief').onclick=()=>goSettings(false);
 $('refRevise').onclick=()=>goSettings(true);
 $('refImport').onclick=()=>{
  const c=getClient();
  if(!c||!(c.target||c.tone))return say('adaptStatus','등록된 타겟과 말투가 없습니다.');
  if((val('refTarget')||val('refTone'))&&!confirm('직접 입력한 타겟과 말투를 바꿀까요?'))return;
  $('refTarget').value=(c.target||'').slice(0,200);
  $('refTone').value=(c.tone||'').slice(0,200);
  $('adaptOK').checked=false;
 };
 panel.oninput=e=>{
  if(step===1){
   updateNext();
   if(['reelUrl','spoken','subtitle','action','slides','cardScenes','refCaption','publicTitle'].includes(e.target.id))say('sourceNotice','');
  }
  if(e.target===$('spoken'))resetTextStatus();
  if(e.target!==$('cardOK'))$('cardOK').checked=false;
  if(e.target!==$('adaptOK'))$('adaptOK').checked=false;
  if(e.target!==$('extractOK'))$('extractOK').checked=false;
  if(e.target===$('refHead'))markChoice();
  if(step===3&&current&&fields.includes(e.target.id)){
   current.edited=true;showQuality('refQuality',current.plan.quality,true);
  }
  if(step===3&&current?.saved){
   current.saved=false;current.id=crypto.randomUUID();
   say('refSaved','수정한 대본은 새 내부 초안으로 저장됩니다.');controls();
  }
 };
 const stars=n=>'★'.repeat(n)+'☆'.repeat(5-n);
 function markChoice(){
  for(const [i,b] of [...$('choices').children].entries())b.setAttribute('aria-pressed',String(val('refHead')===current.plan.headlines[i].text));
 }
 function render(){
  const {plan,values,client,type,format}=current;
  for(const k of fields)$(k).value=values[k];
  say('refLabel',client.name+' · '+type+' · '+(current.infoOnly?'공개 문구 기반 · 영상 미확인 · ':'')+(format==='cardnews'?'카드뉴스 8장':(channels[current.channel]||'숏폼')+' '+current.seconds+'초'));
  $('choices').replaceChildren(...plan.headlines.map((h,i)=>{
   const el=document.createElement('button');
   el.textContent=(i===plan.recommended?'추천 · ':'')+h.text+'\n공감 '+stars(h.empathy)+'   이기심 '+stars(h.benefit)+'   호기심 '+stars(h.curiosity)+'\n'+h.reason;
   el.onclick=()=>{$('refHead').value=h.text;$('refHead').dispatchEvent(new Event('input',{bubbles:true}));$('alternatives').open=false};
   return el;
  }));
  markChoice();
  const a=plan.analysis;
  $('observations').replaceChildren(...[[current.infoOnly?'참고한 공개 정보':'첫 장면',a.hook],['시청자 고민',a.need],['해결책이 등장하는 순간',a.transition],['전개 순서',a.rhythm],['새 대본의 타겟',plan.target],['연출 지시',plan.directions]].map(([label,content])=>{
   const p=document.createElement('p'),b=document.createElement('strong');b.textContent=label;p.append(b,'\n'+content);return p;
  }));
  showQuality('refQuality',plan.quality,current.edited);
  say('refReview',plan.review);
  say('refSaved',current.saved?'저장한 초안입니다.':'고객에게 공유되지 않습니다.');
  toggle('refRestore',!!prior);showStep(3);controls();
  panel.scrollIntoView({block:'start'});
 }
 $('adaptScript').onclick=()=>run('adaptStatus','원문의 전개를 분석하고 대본을 쓰고 있습니다…',async()=>{
  const client=getClient();
  if(!client)reason('거래처를 먼저 선택하세요.');
  if(!val('refTopic'))reason('각색할 주제 또는 상품을 입력하세요.');
  if(!$('adaptOK').checked)reason('전송 전에 비용 동의를 확인하세요.');
  const b={reference:sourceData(),topic:val('refTopic'),target:val('refTarget'),tone:val('refTone'),facts:val('refFacts'),
   channel:destination(),route:val('refRoute'),presentation:val('refStyle'),format:val('refFormat'),duration:Number(val('refDuration')),goal:val('refGoal'),type:val('refType'),consent:true};
  if(!$('reviseRow').hidden){
   if(!val('refChanges'))reason('수정 요청을 입력하세요.');
   b.revision={request:val('refChanges'),head:val('refHead'),body:val('refBody'),cta:val('refCTA')};
  }
  const plan=await api('reference/plan',b);
  if(client.id!==getClient()?.id)reason('거래처를 다시 확인하세요.');
  prior=current?{...current,values:read()}:null;
  const cards=b.format==='cardnews';
  const values={refTitle:b.revision?val('refTitle'):b.topic.slice(0,200),refHead:plan.headlines[plan.recommended].text,
   refBody:plan.body.map((v,i)=>cards?(i+2)+'장 · '+v:v).join('\n\n'),refCTA:plan.cta,refPost:plan.caption};
  current={id:crypto.randomUUID(),plan,values,client:{id:client.id,name:client.name},type:b.type,infoOnly:b.reference.kind==='metadata',channel:b.channel,format:b.format,seconds:b.duration,saved:false};
  render();
 });
 $('refRestore').onclick=()=>{
  const retained={...current,values:read()};
  current=prior;prior=retained;render();
 };
 function script(){
  const cards=current.format==='cardnews';
  return ['【헤드카피】', (cards?'1장 · ':'')+val('refHead'),'【본문】',val('refBody'),'【행동문구】',(cards?'8장 · ':'')+val('refCTA')].join('\n\n');
 }
 $('copyScript').onclick=async()=>{
  try{await navigator.clipboard.writeText(script());say('refSaved','헤드카피·본문·행동문구를 복사했습니다.')}
  catch{say('refSaved','복사할 수 없습니다. 대본을 직접 선택해 주세요.')}
 };
 $('refSave').onclick=()=>run('refSaved','저장 중…',async()=>{
  if(!current||current.saved||getClient()?.id!==current.client.id)reason('거래처와 대본을 확인하세요.');
  if(!val('refTitle')||!val('refHead')||!val('refBody')||!val('refCTA'))reason('제목과 대본을 확인하세요.');
  await api('contents',{id:current.id,clientId:current.client.id,type:current.type,stage:'기획',shared:false,
   title:val('refTitle'),hook:val('refHead'),script:script(),caption:val('refPost')});
  current.saved=true;say('refSaved','내부 기획으로 저장했습니다. 참고 원문은 저장하지 않았습니다.');
 });
 const back=document.createElement('button');
 back.textContent='작성한 대본 보기';back.hidden=true;
 $('adaptPanel').append(back);back.onclick=()=>showStep(3);
 const back2=back.cloneNode(true);$('sourcePanel').append(back2);back2.onclick=()=>showStep(3);
 controls();
 return {reset:wipe,dirty:()=>hasPhotos()||!!media||!!current||!!val('reelUrl')||inputs.some(val),busy:()=>busy,
  configure:ready=>{available=ready;controls()}};
}
