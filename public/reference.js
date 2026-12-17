import {speechContext,sameSubject,parseReferenceLink,networks,transcriptText,stripTimestamps,pastedTranscript} from './link-tools.mjs';
import {setupStrategy} from './planner-tools.mjs';
export function setupReferences({api,refreshArchive,addHistoryLink,getClient,legacyBusy}){
 const $=id=>document.getElementById(id);
 const val=id=>$(id).value.trim();
 const panel=$('reference');
 const strategy=setupStrategy({slot:$('refSlot'),profile:$('refProfile'),type:$('refType'),goal:$('refGoal'),hint:$('refHint')});
 let video=$('preview');
 const channels={instagram:'인스타그램 릴스',youtube:'유튜브 쇼츠',tiktok:'틱톡'};
 const inputs=['originalTitle','publicTitle','spoken','subtitle','action','slides','cardScenes','refCaption','refTopic','refFacts','refConversion','refRoute','refTarget','refTone','refChanges'];
 const fields=['refTitle','refHead','refIntro','refProblem','refTransition','refBody','refCTA','refPost'];
 const read=()=>Object.fromEntries(fields.map(k=>[k,val(k)]));
 let connections={},cancelImport=null,undoText=null;
 let loadedUrl='',loadedPlatform='',stale=false;
 let autoCaption=false,manualGoal=false;
 function clearCorrection(){
  toggle('speechCompare',false);say('rawSpeech','');$('speechCompare').open=false;
 }
 function correctSpeech(){
  clearCorrection();
  const input=sourceData();
  if(!input.spoken)return;
  const {corrected}=speechContext(input);
  if(corrected!==input.spoken){
   say('rawSpeech',input.spoken);$('spoken').value=corrected;toggle('speechCompare',true);
  }
 }
 $('restoreSpeech').onclick=()=>{
  $('spoken').value=$('rawSpeech').textContent;
  $('spoken').dispatchEvent(new Event('input',{bubbles:true}));
 };
 let webReel='';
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

 };
 function showStep(n){
  stopPlayer();
  step=n;
  const place=n===1&&src==='text'?'directPlace':'originalPlace';
  if($('originalCopy').parentElement!==$(place))$(place).append($('originalCopy'));
  sourceOptions();
  back.hidden=back2.hidden=!current;
  ['sourcePanel','adaptPanel','refResult'].forEach((id,i)=>{
   toggle(id,n===i+1);
   const el=$('stages').children[i];
   if(n===i+1)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
  });
  $('reviseOK').checked=$('cardOK').checked=$('adaptOK').checked=$('extractOK').checked=false;
  if(n===2)say('adaptStatus',available?'':'AI를 사용할 수 없습니다. ‘대본 직접 입력’에서 주제로 무료 초안을 만들 수 있습니다.');
  panel.scrollIntoView({block:'start'});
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
  if(!$('captureActions').hidden)$('captureEnd').disabled=$('captureCancel').disabled=false;
  $('planClient').disabled=busy||legacyBusy();
  $('refSave').disabled=busy||!!current?.saved;
  $('refConfirm').disabled=busy||!!current?.confirmed;
  $('refConfirm').textContent=current?.series?.paired?'같은 콘텐츠에 수정본 저장':'레퍼런스·기획 대본 확정 저장';
  $('adaptScript').disabled=busy||!available;
  $('runRevision').disabled=busy||!available;
  $('extractReel').disabled=busy||!available||!media;
  $('extractCards').disabled=busy||!available||!hasPhotos();
  video.controls=!busy;
  sourceOptions();
 }
 async function run(status,progress,fn){
  if(busy||legacyBusy())return;
  busy=true;controls();say(status,progress);
  try{await fn()}catch(e){say(status,e.message||'처리하지 못했습니다. 입력을 확인하세요.')}
  finally{busy=false;controls();$('reviseOK').checked=false;$('cardOK').checked=$('extractOK').checked=$('adaptOK').checked=false}
 }
 let photos=[],captionImage=null;
 const hasPhotos=()=>!!photos.length||!!captionImage;
 function paintCards(){
  $('cardOK').checked=false;
  toggle('cardTools',hasPhotos());toggle('captionProof',!!captionImage);toggle('clearCards',!!photos.length);
  if(captionImage)$('captionPreview').src=captionImage;else $('captionPreview').removeAttribute('src');
  const summary=[photos.length?'사진 '+photos.length+'장':'',captionImage?'캡션 캡처 1장':''].filter(Boolean).join(' · ');
  say('cardCount',summary);
  say('cardConsent',summary+' · OpenAI 전송 및 추출 비용 1건에 동의합니다.');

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
  $('originalTitle').value=$('slides').value=$('cardScenes').value='';updateNext();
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
   if(photos.length){$('originalTitle').value=result.title||'';$('slides').value=result.slides;$('cardScenes').value=result.scenes}
   if(captionImage&&result.caption){$('refCaption').value=result.caption;autoCaption=false}
   say('cardStatus',captionImage&&!result.caption?'캡션을 읽지 못했습니다. 기존 캡션은 유지됩니다.':'추출 완료 · 원문과 사진 설명을 확인하세요.');
   say('sourceNotice','');updateNext();
   goSettings(captionImage&&!result.caption?'캡션은 확인되지 않았습니다.':'');
  });
 };

 const hasTranscript=()=>['spoken','subtitle','action'].some(val);
 function clearVideo(){
  video.pause();video.removeAttribute('src');video.load();
  if(mediaURL)URL.revokeObjectURL(mediaURL);
  media=null;mediaURL='';$('reelFile').value='';$('extractOK').checked=false;
  toggle('previewBox',false);say('mediaStatus','');

 }
 function wipe(){
  clearVideo();
  for(const key of [...inputs,...fields,'reelUrl'])$(key).value='';
  for(const key of ['signal','refFormat','refChannel','refType','refGoal','refDuration','refStyle','refProfile','refSlot'])$(key).selectedIndex=0;
  strategy.reset();
  for(const id of ['choices','observations','sourceNotice','refSaved','refSummary','refLabel','adaptStatus'])say(id,'');
  for(const d of panel.querySelectorAll('details'))d.open=false;
  toggle('topicPlanner',false);toggle('reference',true);
  current=prior=null;toggle('reviseRow',false);toggle('refRestore',false);
  source('link',true);showStep(1);controls();
 }
 function source(kind,force=false,keepLink=false){
  if(!force&&src===kind)return true;
  const linked=keepLink||(['link','cards'].includes(src)&&['link','cards'].includes(kind));
  const clear=['originalTitle','publicTitle','spoken','action','subtitle','slides','cardScenes',...(linked?[]:['refCaption','reelUrl'])];
  if(!force&&(media||hasPhotos()||clear.some(val))&&
    !confirm('참고 자료를 바꾸면 현재 사진·영상과 장별 원문이 초기화됩니다. 계속할까요?'))return false;
  clearVideo();resetCards();
  moreSources(kind==='text');$('sourceNotes').open=kind==='text';
  if(!linked)autoCaption=false;
  clearCorrection();manualGoal=false;
  for(const k of clear)$(k).value='';
  loadedUrl=loadedPlatform='';stale=false;toggle('publicInfo',false);
  $('textFile').value='';resetTextStatus();
  $('voice').checked=$('visual').checked=true;cost();
  src=kind;
  $(kind==='text'?'directPlace':'originalPlace').append($('originalCopy'));
  $('originalTitleRow').after($('publicInfo'));
  updateLink();updateNext();
  for(const b of panel.querySelectorAll('[data-source]'))b.setAttribute('aria-pressed',String(b.dataset.source===kind));
  toggle('openTopic',kind==='text');
  toggle('fileRow',kind==='file');toggle('linkRow',kind==='link');toggle('switchCards',false);
  toggle('reelInput',kind!=='cards');
  for(const id of ['cardInput','slidesRow','scenesRow'])toggle(id,kind==='cards');
  $('refFormat').value='shortform';$('refFormat').onchange();say('sourceNotice','');
  return true;
 }
 $('switchCards').onclick=()=>source('cards');
 for(const b of panel.querySelectorAll('[data-source]'))b.onclick=()=>source(b.dataset.source);
 $('refFormat').onchange=()=>{for(const id of ['durationRow','refStyleRow','channelRow'])toggle(id,val('refFormat')==='shortform')};
 $('removeReel').onclick=()=>{clearVideo();if(src==='link')offerFiles();else toggle('fileRow',true);sourceOptions()};
 function moreSources(open){
  toggle('morePanel',open);
  $('moreSources').setAttribute('aria-expanded',String(open));
  if(!open)stopPlayer();
 }
 $('moreSources').onclick=()=>moreSources($('morePanel').hidden);
 function sourceOptions(){
  const link=src==='link',cards=src==='cards',direct=src==='text';
  speechOptions();
  const tiktok=loadedPlatform==='tiktok'&&!$('publicInfo').hidden;
  toggle('importDrive',connections.drive===true&&!cards);
  toggle('textImport',!cards);
  toggle('captionUpload',cards);toggle('manualCards',cards);
  toggle('originalTitleRow',loadedPlatform!=='youtube'||$('publicInfo').hidden);
  toggle('captionRow',!tiktok);
  toggle('videoNotes',!cards);
  toggle('reelText',!cards);
  toggle('sourceNotes',direct||cards||hasTranscript()||step===2);
  $('sourceNotes').querySelector('summary').textContent=cards?'이미지 설명':'화면 자막·장면';
  toggle('loadReel',link&&!media);
  toggle('extractReel',!!media||src==='file');
  toggle('extractCards',cards);
  const copy=hasTranscript()||val('slides')||val('cardScenes')||val('publicTitle')||val('refCaption');
  toggle('refNext',direct||!!copy);
  $('refNext').classList.toggle('primary',direct&&!media);
  $('spoken').placeholder=direct?'대사를 입력하거나 붙여넣으세요.':'확인된 대사가 없습니다. 직접 보완할 수 있습니다.';
 }
 $('refCaption').oninput=()=>{autoCaption=false};
 function setCaption(text){
  $('refCaption').value=typeof text==='string'?text.slice(0,3000):'';
  autoCaption=!!val('refCaption');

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
  const original=$('openOriginal');
  if(show)$('mediaStatus').after(original);
  else $('platformLabel').after(original);
  toggle('reelGuide',show);
  toggle('tabCapture',show&&!!tabMime());
  say('videoFileLabel',show?'영상 또는 녹화본 첨부':'영상 첨부');
 }
 function offerFiles(){
  const p=parseReferenceLink(val('reelUrl'));

  const ig=src==='link'&&p?.platform==='instagram';
  const reel=ig&&p.url.includes('/reel/');
  toggle('fileRow',src!=='cards'&&!media);
  toggle('switchCards',ig&&!reel);
  recovery(ig&&!media);

 }
 function currentReel(){
  const p=src==='link'&&parseReferenceLink(val('reelUrl'));
  return p?.platform==='instagram'?p.url:'';
 }
 function speechOptions(){
  const url=currentReel();
  say('speechHint',url.includes('/p/')?'공개 영상이 확인되고 자막이 없으면 릴스 주소만 Supadata에 보내 무료 한도에서 음성을 추출합니다.':'공개 자막이 없으면 릴스 주소만 Supadata에 보내 무료 한도에서 음성을 추출합니다.');
  toggle('speechHint',!!url&&connections.supadata===true&&!media&&!hasTranscript()&&!stale);
  const help=$('speechHelp');
  const anchor=step===2?$('refSummary'):$('mediaStatus');
  if(help.previousElementSibling!==anchor)anchor.after(help);
  toggle('speechHelp',!!url&&url===webReel&&!val('spoken')&&!busy&&step!==3);
 }
 $('speechSite').onclick=event=>{
  const url=currentReel();
  if(!url||url!==webReel||busy||val('spoken')){event.preventDefault();return}
  if(stale&&hasCopy()&&!confirm('기존 원문과 같은 릴스인가요?')){event.preventDefault();return}
  stale=false;loadedUrl=url;
  let copy;
  try{copy=navigator.clipboard?.writeText(url)}catch{}
  goSettings('무료 추출기의 대사를 본문에 붙여넣으세요.',true);
  $('spoken').focus();
  const manual=()=>{if(currentReel()===url&&step===2&&!val('spoken'))describeSource('링크를 직접 복사해 무료 추출기에 붙여넣으세요.')};
  if(copy)copy.catch(manual);else manual();
 };
 // Called only by the link button after the public lookup. Keep the original
 // caption and video available even if the optional provider is unavailable.
 async function addSpeech(url,enabled,videoVerified=false){
  if(url!==currentReel()||val('spoken')||url.includes('/p/')&&!videoVerified)return '';
  // A post URL can identify an album. Only use the Reel form after a playable video was received.
  const reelURL=url.replace('/p/','/reel/');
  webReel=url;
  if(!enabled||stale||hasTranscript())return '';
  say('mediaStatus','릴스 음성을 추출하고 있습니다…');
  let data;
  try{data=await api('reference/speech',{url:reelURL,consent:true})}
  catch(e){return e instanceof TypeError?'연결이 끊겼습니다. 자동 재시도하지 않았습니다.':e.message}
  if(data?.provider!=='supadata'||data.kind!=='transcript'||typeof data.spoken!=='string'||!data.spoken.trim()||data.spoken.length>9000)
   return '음성 대사를 확인하지 못했습니다.';
  if(url!==currentReel()||hasTranscript())return '입력한 원문을 유지했습니다.';
  loadedUrl=url;webReel='';
  replaceText(data.spoken.trim());correctSpeech();
  $('voice').checked=false;cost();recovery(false);
  toggle('fileRow',false);say('mediaStatus','');
  const note=data.spoken.trim().length<40?'짧은 대사만 감지됐습니다. 원본과 비교해 주세요.':'릴스 음성에서 대사를 추출했습니다.';
  goSettings(note+(media?' 화면 분석은 자료 변경에서 선택할 수 있습니다.':''));
  return null;
 }
 function updateLink(){
  webReel='';
  recovery(false);say('loadReel','대본 추출하기');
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
  $('originalTitle').value='';clearCorrection();manualGoal=false;
  if(autoCaption)setCaption('');
  resetTextStatus();
  if(media)clearVideo();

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
  clearCorrection();$('spoken').value=text;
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
    clearCorrection();
    $('originalTitle').value='';
    resetTextStatus();
    for(const id of ['spoken','subtitle','action'])$(id).value='';
   }
   if(keep&&val('spoken'))$('voice').checked=false;
   say('videoMeta',Math.ceil(video.duration)+'초 · '+(blob.size/1048576).toFixed(1)+'MB');
   toggle('previewBox',true);cost();updateNext();say('mediaStatus',available?'':'AI 설정을 확인하거나 대본을 직접 입력하세요.');
   return true;
  }finally{
   $('reelFile').value='';
   if(mediaURL!==selected){candidate.removeAttribute('src');candidate.load();URL.revokeObjectURL(selected)}
  }
 }
 // A local alternative only when the public Reel could not be loaded.
 // The browser owns tab selection. Never ask for a microphone or site credentials.
 const tabMime=()=>navigator.mediaDevices?.getDisplayMedia&&
  ['video/webm;codecs=vp8,opus','video/webm;codecs=vp9,opus'].find(t=>window.MediaRecorder?.isTypeSupported?.(t));
 async function recordReelTab(mimeType){
  let stream,timer,discarded=false;
  const release=()=>stream?.getTracks().forEach(track=>track.stop());
  const discard=()=>{discarded=true;release()};
  window.addEventListener('pagehide',discard);
  try{
   try{
    stream=await navigator.mediaDevices.getDisplayMedia({
     video:{displaySurface:'browser',width:{ideal:1280},frameRate:{ideal:12}},audio:true,
     systemAudio:'exclude',selfBrowserSurface:'exclude',monitorTypeSurfaces:'exclude',surfaceSwitching:'exclude'
    });
   }catch(e){
    if(e.name==='NotAllowedError'||e.name==='AbortError')return null;
    reason('이 브라우저에서 탭을 녹화할 수 없습니다. 영상이나 녹화본을 첨부하세요.');
   }
   if(discarded)return null;
   const [track]=stream.getVideoTracks();
   if(track?.getSettings().displaySurface!=='browser')reason('전체 화면이나 창은 녹화하지 않습니다. 릴스가 열린 탭을 선택하세요.');
   if(!stream.getAudioTracks().some(t=>t.readyState==='live'))reason('탭 오디오 공유를 켜고 릴스 탭을 다시 선택하세요.');
   const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:2000000});
   const chunks=[];
   let bytes=0;
   const done=new Promise((resolve,reject)=>{
    const stop=()=>{if(recorder.state!=='inactive')recorder.stop();release()};
    const cancel=()=>{discarded=true;stop()};
    recorder.ondataavailable=event=>{
     bytes+=event.data.size;
     if(bytes>120*1024*1024){stop();reject(Error('녹화 용량이 120MB를 넘었습니다. 짧게 녹화해 주세요.'))}
     else if(!discarded&&event.data.size)chunks.push(event.data);
    };
    recorder.onerror=()=>reject(Error('녹화하지 못했습니다. 영상 파일을 첨부하세요.'));
    recorder.onstop=()=>resolve(discarded?null:new Blob(chunks,{type:mimeType}));
    track.onended=stop;
    $('captureEnd').onclick=stop;
    $('captureCancel').onclick=cancel;
    recorder.start(1000);
    timer=setTimeout(stop,175000);
   });
   toggle('captureStart',false);toggle('captureHint',false);toggle('captureActions',true);
   $('captureEnd').disabled=$('captureCancel').disabled=false;
   say('mediaStatus','녹화 중 · 릴스를 재생한 뒤 공유 중지 또는 녹화 완료를 누르세요. 최대 2분 55초');
   return await done;
  }finally{
   clearTimeout(timer);release();window.removeEventListener('pagehide',discard);
   $('captureEnd').onclick=$('captureCancel').onclick=null;
   toggle('captureActions',false);toggle('captureStart',true);toggle('captureHint',true);
  }
 }
 $('captureStart').onclick=()=>run('mediaStatus','릴스가 열린 탭을 선택하세요.',async()=>{
  const p=parseReferenceLink(val('reelUrl')),type=tabMime();
  if(!type||src!=='link'||p?.platform!=='instagram'||!p.url.includes('/reel/')||$('tabCapture').hidden)return;
  const recording=await recordReelTab(type);
  if(!recording)return say('mediaStatus','녹화를 취소했습니다.');
  say('mediaStatus','녹화본을 확인하고 있습니다…');
  if(await preview(recording)){
   loadedUrl=p.url;
   say('mediaStatus','녹화본에 릴스와 소리만 담겼는지 확인한 뒤 추출하세요.');
  }
 });
 $('reelFile').onchange=()=>{
  const file=$('reelFile').files[0];
  if(file)run('mediaStatus','영상을 확인하고 있습니다…',()=>preview(file));
 };
 $('loadReel').onclick=()=>run('mediaStatus','공개 게시물을 확인하고 있습니다…',async()=>{
  try{
   const requested=parseReferenceLink(val('reelUrl'));
   if(!requested)reason('인스타그램·유튜브·틱톡 공유 링크를 확인하세요.');

   const allowTranscript=src==='link'&&requested.platform==='instagram'&&!val('spoken')&&!media;
   const automatic=allowTranscript&&requested.url===currentReel()&&!$('speechHint').hidden;
   const res=await fetch('/api/reference/link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:requested.url,allowCaption:true,includeVideoCaption:true,allowCards:true,allowTranscript})});
   if(!res.ok){
    const failure=await res.json().catch(()=>null);
    if(res.status===422&&requested.url===currentReel()){
     const note=await addSpeech(requested.url,automatic&&failure?.speechFallback===true);
     if(note===null)return;
     if(note)reason(note);
    }
    if(res.status===422&&requested.platform==='instagram'&&requested.url.includes('/p/')&&failure?.speechFallback===true)
     reason('인스타그램에서 로그인을 요청했습니다. 사용 권한이 있는 영상이나 녹화본을 첨부해 주세요.');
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

     $('reelUrl').value=loadedUrl;updateLink();$('publicTitle').value=linkOnly?'':data.title;
     say('titleLabel',p.platform==='youtube'?'제목':'캡션');
     if(p.platform==='tiktok')$('captionRow').before($('publicInfo'));
     else $('originalTitleRow').after($('publicInfo'));
     toggle('publicInfo',!linkOnly);toggle('fileRow',!media);toggle('switchCards',false);
     updateNext();say('sourceNotice','');
     if(linkOnly)return say('mediaStatus','공개 문구가 없습니다. 영상을 보며 대사를 적거나 영상·자막 파일을 선택하세요.');
     say('mediaStatus','');goSettings();
     return;
    }
    if(data.kind==='transcript'){
     if(!allowTranscript||typeof data.spoken!=='string'||!data.spoken.trim()||data.spoken.length>9000)
      reason('공개 자막을 확인할 수 없습니다.');
     if(stale&&hasCopy()&&!confirm('입력한 내용이 같은 영상의 원문인가요? 기존 내용을 유지하고 공개 자막을 추가합니다.'))
      return say('mediaStatus','기존 원문을 유지했습니다.');
     loadedUrl=requested.url;stale=false;
     fillCaption(data.caption);
     replaceText(data.spoken);correctSpeech();
     $('voice').checked=false;cost();
     toggle('fileRow',true);toggle('switchCards',false);recovery(false);
     if(data.hasVideo)say('loadReel','영상도 불러오기');
     say('mediaStatus','');goSettings('공개 자막을 불러왔습니다.');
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
    const issues={
     size:'공개 영상이 48MB를 넘습니다.',expired:'공개 영상 주소가 만료되었습니다.',
     limit:'인스타그램 요청 횟수가 제한되었습니다.',denied:'인스타그램에서 영상 접근을 거절했습니다.',
     timeout:'영상 응답 시간이 초과되었습니다.',format:'재생 가능한 영상 파일을 받지 못했습니다.',
     missing:'공개 영상과 자막을 찾지 못했습니다.',unavailable:'공개 영상을 가져오지 못했습니다.'
    };
    const note=['missing','expired','format'].includes(data.mediaIssue)?await addSpeech(requested.url,automatic):'';
    if(note===null)return;
    say('mediaStatus','');goSettings(note||(Object.hasOwn(issues,data.mediaIssue)?issues[data.mediaIssue]:''));
    return;
   }
   const bundled=res.headers.get('content-type')?.startsWith('multipart/form-data');
   const parts=bundled?await res.formData():null;
   const blob=parts?parts.get('video'):await res.blob();
   if(!(blob instanceof Blob))reason('영상을 확인할 수 없습니다.');
   if(src==='cards'&&!source('link',false,true))return say('mediaStatus','기존 카드뉴스를 유지했습니다.');
   toggle('switchCards',false);
   if(await preview(blob)){
    loadedUrl=requested.url;
    fillCaption(parts?.get('caption'));say('loadReel','대본 추출하기');
    const note=await addSpeech(requested.url,automatic,true);
    if(note===null)return;
    if(note||available)say('mediaStatus',note||'영상 확인 완료 · 추출 비용을 확인해 주세요.');
   }
   toggle('fileRow',!media);updateNext();
  }catch(e){
   if(parseReferenceLink(val('reelUrl')))offerFiles();
   reason(e instanceof TypeError?'연결을 확인하고 다시 시도하세요.':e.message);
  }
 });
 function cost(){
  const calls=Number($('voice').checked)+Number($('visual').checked);
  $('extractOK').checked=false;
  say('extractInfo',calls?'OpenAI 전송 및 추출 비용 '+calls+'건에 동의합니다.':'음성 또는 화면을 선택하세요.');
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
    try{body.audio=await monoWav(media)}catch{ $('readOptions').open=true;reason('음성을 읽지 못했습니다. 음성 대사를 해제하고 화면만 추출하거나 대사를 직접 입력하세요.')}
   }
   if($('visual').checked)body.frames=await frames();
   say('mediaStatus','원문 추출 중…');
   const r=await api('reference/extract',body);
   for(const k of ['spoken','subtitle','action'])if(typeof r[k]==='string')$(k).value=r[k];
   updateNext();
   if(r.spoken)resetTextStatus();
   if(body.frames&&typeof r.title==='string')$('originalTitle').value=r.title;
   if(!val('refCaption')&&(loadedPlatform!=='tiktok'||$('publicInfo').hidden))fillCaption(r.caption);
   say('mediaStatus','');
   if(r.spoken)correctSpeech();
   goSettings([...(r.warnings||[]),body.frames?'화면 '+body.frames.length+'개 시점 분석':''].filter(Boolean).join(' · '));
  });
 };

 function sourceData(){
  const common={title:val('originalTitle'),caption:val('refCaption'),signal:val('signal')};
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
  say('refNext',src==='text'?'원문 확인하기':(r.kind==='metadata'?infoLabel(r):r.kind==='caption'?'캡션만':'원문')+' 다시 보기');
 }
 function platform(){return loadedPlatform||(src==='link'?parseReferenceLink(val('reelUrl'))?.platform:'')||''}
 function destination(){
  return val('refFormat')==='cardnews'?'':val('refChannel')||platform();
 }
 function suggestGoal(){
  if(!manualGoal&&!val('refSlot')&&val('refProfile')==='자동'&&val('refType')==='매출전환형'){
   const topic=val('refTopic'),context=speechContext(sourceData());
   $('refGoal').value=(topic?/상담|팔자\s*주름|진료/.test(topic):context.consult)?'상담':'구매';
  }
  refreshSettings();
 }
 $('refGoal').addEventListener('change',()=>{manualGoal=true});
 function refreshSettings(){
  strategy.refresh();
  const format=val('refFormat')==='cardnews'?'카드뉴스 8장':val('refDuration')+'초';
  $('briefSettings').querySelector('summary').textContent='기획 설정 · '+format+' · '+(val('refSlot')?val('refSlot')+'편 ':'')+val('refType')+' · '+val('refGoal');
 }
 $('briefSettings').addEventListener('change',refreshSettings);
 function describeSource(note=''){
  const r=sourceData();
  const partial=r.kind==='metadata'||r.kind==='caption';
  const scope=r.kind==='metadata'?infoLabel(r):'캡션만';
  const message=partial?scope+' 확인했습니다. '+(note||'원본 대사는 확인할 수 없습니다.'):note;
  say('refSummary',message);
  toggle('refSummary',!!message);
 }
 function goSettings(note='',manual=false){
  const r=sourceData();
  if(stale&&hasCopy()&&!confirm('새 링크와 입력한 원문이 다를 수 있습니다. 지금 보이는 원문으로 계속할까요?'))return;
  stale=false;
  if(!manual&&!(r.publicTitle||r.caption||r.slides||r.scenes||r.spoken||r.subtitle||r.action)){
   return say('sourceNotice','레퍼런스 원문을 먼저 입력하세요.');
  }
  say('sourceNotice','');video.pause();
  suggestGoal();
  $('refChannel').options[0].textContent=platform()?'자동 · '+channels[platform()]:'자동';
  $('sourceNotes').open=!!(!r.spoken&&!r.slides&&(r.subtitle||r.action||r.scenes));
  describeSource(note);
  showStep(2);
 }
 $('manualCards').onclick=()=>{if(src==='cards'){goSettings('',true);$('slides').focus()}};
 $('refNext').onclick=()=>goSettings();
 $('editSource').onclick=()=>{showStep(1);updateNext()};
 $('backToBrief').onclick=()=>goSettings();
 function revise(open){
  $('refRevise').setAttribute('aria-expanded',String(open));
  toggle('reviseRow',open);$('reviseOK').checked=false;say('revisionStatus','');
  if(open)$('refChanges').focus();
 }
 $('refRevise').onclick=()=>revise($('reviseRow').hidden);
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
  if(e.target===$('spoken')){
   clearCorrection();resetTextStatus();
   if(media&&val('spoken')&&$('voice').checked){$('voice').checked=false;cost()}
  }
  if(step===2&&$('originalCopy').contains(e.target)){updateNext();describeSource();suggestGoal()}
  if(e.target===$('refTopic'))suggestGoal();
  if(e.target!==$('reviseOK'))$('reviseOK').checked=false;
  if(e.target!==$('cardOK'))$('cardOK').checked=false;
  if(e.target!==$('adaptOK'))$('adaptOK').checked=false;
  if(e.target!==$('extractOK'))$('extractOK').checked=false;
  if(e.target===$('refHead')||e.target===$('refIntro'))markChoice();
  if(step===3&&current?.saved&&fields.includes(e.target.id)){
   current.saved=current.confirmed=false;
   say('refSaved','수정본은 같은 콘텐츠의 제작 이력에 보관됩니다.');controls();
  }
 };
 const stars=n=>'★'.repeat(n)+'☆'.repeat(5-n);
 function markChoice(){
  const note=$('hookNote'),headline=val('refHead'),opening=val('refIntro').replace(/^\[(친구|진행자)\]\s*/,'');
  const long=Array.from(headline.replace(/\s/gu,'')).length>16;
  const slow=!/^\[(자막|동작|화면)\]/.test(opening)&&Array.from(opening.replace(/[^\p{L}\p{N}]/gu,'')).length>14;
  note.hidden=current.format==='cardnews'||(!long&&!slow);
  note.textContent=note.hidden?'':long?'첫 화면은 공백 제외 16자 이내를 권장합니다.':'첫 대사는 14자 이내를 권장합니다.';
  for(const [i,b] of [...$('choices').children].entries())b.setAttribute('aria-pressed',String(val('refHead')===current.plan.headlines[i].text));
 }
 function render(){
  const {plan,values,client,type,format}=current;
  const cards=format==='cardnews';
  toggle('introRow',!cards);toggle('problemRow',!cards);toggle('transitionRow',!cards);
  say('bodyLabel',cards?'카드 2~7장':'문제 해결');
  $('refBody').maxLength=cards?5000:800;
  $('refBody').rows=cards?10:4;
  revise(false);$('refChanges').value='';
  for(const k of fields)$(k).value=values[k];
  say('refLabel',client.name+' · '+type+' · '+(current.infoOnly?'공개 문구 기반 · 영상 미확인 · ':'')+(format==='cardnews'?'카드뉴스 8장':(channels[current.channel]||'숏폼')+' '+current.seconds+'초'));
  $('choices').replaceChildren(...plan.headlines.map((h,i)=>{
   const el=document.createElement('button');
   el.textContent=(i===plan.recommended?'추천 · ':'')+h.text+'\n공감 '+stars(h.empathy)+'   이기심 '+stars(h.benefit)+'   호기심 '+stars(h.curiosity)+'\n'+h.reason;
   el.onclick=()=>{$('refHead').value=h.text;$('refHead').dispatchEvent(new Event('input',{bubbles:true}));$('alternatives').open=false};
   return el;
  }));
  markChoice();
  $('alternatives').querySelector('summary').textContent='헤드카피 '+plan.headlines.length+'개 비교';
  const a=plan.analysis;
  $('observations').replaceChildren(...[[current.infoOnly?'참고한 공개 정보':'첫 장면',a.hook],['시청자 고민',a.need],['해결책이 등장하는 순간',a.transition],['전개 순서',a.rhythm],['새 대본의 타겟',plan.target],['연출 지시',plan.directions]].map(([label,content])=>{
   const p=document.createElement('p'),b=document.createElement('strong');b.textContent=label;p.append(b,'\n'+content);return p;
  }));
  say('transitionLabel',transitionLabel());
  if(plan.editorial)say('refLabel',$('refLabel').textContent+' · 강의 기준 보완안');
  say('refSaved',current.confirmed?'대본 보관함에 확정 저장했습니다.':current.saved?'저장한 초안입니다.':'확정하면 이 대본에 사용한 원문과 기획 대본이 보관함에 함께 저장됩니다.');
  toggle('refRestore',!!prior);showStep(3);controls();
  panel.scrollIntoView({block:'start'});
 }
 function transitionLabel(){
  return ['상담','예약'].includes(current.brief.goal)?'서비스 전환':'상품 전환';
 }
 function bodyText(){
  return current.format==='cardnews'?val('refBody'):
   ['【인트로】',val('refIntro'),'【문제 제기】',val('refProblem'),'【'+transitionLabel()+'】',val('refTransition'),'【문제 해결】',val('refBody')].join('\n');
 }
 function generate(rewrite){
  const status=rewrite?'revisionStatus':'adaptStatus';
  run(status,'기획 대본을 작성하고 있습니다…',async()=>{
   const client=getClient();
   if(!client)reason('거래처를 먼저 선택하세요.');
   if(!$(rewrite?'reviseOK':'adaptOK').checked)reason('전송 전에 비용 동의를 확인하세요.');
   if(rewrite&&(!current||client.id!==current.client.id))reason('거래처를 다시 확인하세요.');
   const brief=rewrite?current.brief:{
    reference:sourceData(),topic:val('refTopic')||sameSubject,target:val('refTarget'),tone:val('refTone'),facts:val('refFacts'),
    profile:val('refProfile'),slot:val('refSlot'),conversion:val('refConversion'),
    channel:destination(),route:val('refRoute'),presentation:val('refStyle'),format:val('refFormat'),duration:Number(val('refDuration')),goal:val('refGoal'),type:val('refType')};
   const r=brief.reference;
   if(!(r.publicTitle||r.caption||r.slides||r.scenes||r.spoken||r.subtitle||r.action))reason('레퍼런스 원문을 먼저 입력하세요.');
   const b={...brief,consent:true};
   if(rewrite)b.revision={request:val('refChanges')||'같은 주제로 다른 후킹과 전개를 제안하세요.',title:val('refTitle'),caption:val('refPost'),
    head:val('refHead'),body:bodyText(),cta:val('refCTA')};
   const plan=await api('reference/plan',b);
   if(client.id!==getClient()?.id)reason('거래처를 다시 확인하세요.');
   const cards=b.format==='cardnews';
   if(!plan.title||plan.body?.length!==(cards?6:4))reason('새 대본이 불완전해 기존 내용을 유지했습니다.');
   const values={refTitle:plan.title,refHead:plan.headlines[plan.recommended].text,
    refIntro:cards?'':plan.body[0],refProblem:cards?'':plan.body[1],refBody:cards?plan.body.map((v,i)=>(i+2)+'장 · '+v).join('\n\n'):plan.body[3],
    refTransition:cards?'':plan.body[2],refCTA:plan.cta,refPost:plan.caption};
   prior=current?{...current,values:read()}:null;
   const series=rewrite?current.series:{id:crypto.randomUUID()};
   current={id:series.id,series,plan,brief,values,client:{id:client.id,name:client.name},type:b.type,
    link:rewrite?current.link:(src==='link'||src==='cards')&&loadedUrl?parseReferenceLink(loadedUrl)?.url||'':'',
    infoOnly:['metadata','caption'].includes(b.reference.kind),channel:b.channel,format:b.format,seconds:b.duration,saved:false};
   render();
   if(!series.initial)series.initial={title:val('refTitle'),hook:val('refHead'),script:script(),caption:val('refPost')};
  });
 }
 $('adaptScript').onclick=()=>generate(false);
 $('runRevision').onclick=()=>generate(true);
 $('refRestore').onclick=()=>{
  const retained={...current,values:read()};
  current=prior;prior=retained;render();
 };
 function script(){
  const cards=current.format==='cardnews';
  return ['【헤드카피】', (cards?'1장 · ':'')+val('refHead'),'【본문】',bodyText(),cards?'【행동문구】':'【CTA】',(cards?'8장 · ':'')+val('refCTA')].join('\n\n');
 }
 $('copyScript').onclick=async()=>{
  try{await navigator.clipboard.writeText(['【제목】',val('refTitle'),script(),'【캡션】',val('refPost')].join('\n\n'));say('refSaved','제목부터 캡션까지 복사했습니다.')}
  catch{say('refSaved','복사할 수 없습니다. 대본을 직접 선택해 주세요.')}
 };
 function persist(confirmPair){return run('refSaved','저장 중…',async()=>{
  if(!current||current.confirmed||!confirmPair&&current.saved||getClient()?.id!==current.client.id)reason('거래처와 대본을 확인하세요.');
  if(!val('refTitle')||!val('refHead')||!val('refBody')||!val('refCTA')||(current.format!=='cardnews'&&(!val('refIntro')||!val('refProblem')||!val('refTransition'))))reason('제목과 대본을 확인하세요.');
  const {reference,goal,duration,format}=current.brief;
  const series=current.series,linked=!!series.token;
  const item={id:current.id,clientId:current.client.id,type:current.type,stage:'기획',shared:false,
   title:val('refTitle'),hook:val('refHead'),script:script(),caption:val('refPost')};
  let stored;
  if(confirmPair&&!series.paired){
   stored=await api('script-confirm',{...item,reference,goal,duration,format,link:current.link,initialPlan:series.initial,productionToken:series.token});
   series.paired=true;
  }else if(linked){
   stored=await api('production',{...item,token:series.token,op:'draft',kind:'script'});
  }else stored=await api('contents',{...item,initialPlan:series.initial});
  series.token=stored.productionToken;current.saved=true;current.confirmed=!!series.paired;refreshArchive();
  say('refSaved',linked&&stored.confirmedAt==null?'같은 콘텐츠에 내부 수정본을 저장했습니다.':confirmPair?'대본 보관함에 두 대본을 확정 저장했습니다. 고객에게 공유되지 않습니다.':'내부 기획으로 저장했습니다. 참고 원문은 저장하지 않았습니다.');
  addHistoryLink($('refSaved'),current.id);
 })}
 $('refSave').onclick=()=>persist(false);
 $('refConfirm').onclick=()=>persist(true);
 const back=document.createElement('button');
 back.textContent='작성된 기획 대본 보기';back.hidden=true;
 $('adaptPanel').append(back);back.onclick=()=>showStep(3);
 const back2=back.cloneNode(true);$('sourcePanel').append(back2);back2.onclick=()=>showStep(3);
 controls();
 return {reset:wipe,dirty:()=>hasPhotos()||!!media||!!current||!!val('reelUrl')||inputs.some(val),busy:()=>busy,
  configure:ready=>{available=ready;controls()}};
}
