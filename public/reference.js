'use strict';
function setupReferences({api,getClient,legacyBusy}){
 const $=id=>document.getElementById(id);
 const val=id=>$(id).value.trim();
 const panel=$('reference'),video=$('preview');
 const inputs=['spoken','subtitle','action','slides','refCaption','question','refTopic','refFacts','refTarget','refTone','refChanges'];
 const fields=['refTitle','refHead','refBody','refCTA','refPost'];
 const read=()=>Object.fromEntries(fields.map(k=>[k,val(k)]));
 let src='file',media=null,mediaURL='',busy=false,available=false,step=1,current=null,prior=null;
 const toggle=(id,visible)=>{$(id).hidden=!visible};
 const say=(id,msg)=>{$(id).textContent=msg};
 const reason=(msg)=>{throw Error(msg)};
 function showStep(n){
  step=n;back.hidden=back2.hidden=!current;
  ['sourcePanel','adaptPanel','refResult'].forEach((id,i)=>{
   toggle(id,n===i+1);
   const el=$('stages').children[i];
   if(n===i+1)el.setAttribute('aria-current','step');else el.removeAttribute('aria-current');
  });
  $('adaptOK').checked=$('extractOK').checked=false;
  if(n===2)say('adaptStatus',available?'':'AI를 사용할 수 없습니다. 직접 기획에서 무료 초안을 만들 수 있습니다.');
  if(!busy)panel.scrollIntoView({block:'start'});
 }
 function selectMode(reference){
  if(busy||legacyBusy())return;
  toggle('reference',reference);toggle('legacyPlanner',!reference);
  $('refMode').setAttribute('aria-pressed',String(reference));
  $('basicMode').setAttribute('aria-pressed',String(!reference));
  $('adaptOK').checked=$('extractOK').checked=false;
 }
 $('refMode').onclick=()=>selectMode(true);
 $('basicMode').onclick=()=>selectMode(false);
 function controls(){
  for(const b of panel.querySelectorAll('button,input,select,textarea'))b.disabled=busy;
  $('planClient').disabled=busy||legacyBusy();
  $('refSave').disabled=busy||!!current?.saved;
  $('adaptScript').disabled=busy||!available;
  $('extractReel').disabled=busy||!available;
  video.controls=!busy;
 }
 async function run(status,progress,fn){
  if(busy||legacyBusy())return;
  busy=true;controls();say(status,progress);
  try{await fn()}catch(e){say(status,e.message||'처리하지 못했습니다. 입력을 확인하세요.')}
  finally{busy=false;controls();$('extractOK').checked=$('adaptOK').checked=false}
 }
 function clearVideo(){
  video.pause();video.removeAttribute('src');video.load();
  if(mediaURL)URL.revokeObjectURL(mediaURL);
  media=null;mediaURL='';$('reelFile').value='';$('extractOK').checked=false;
  toggle('previewBox',false);say('mediaStatus','');
 }
 function wipe(){
  clearVideo();
  for(const key of [...inputs,...fields,'reelUrl'])$(key).value='';
  for(const key of ['signal','refFormat','refType','refGoal','refDuration'])$(key).selectedIndex=0;
  for(const id of ['choices','observations','sourceNotice','refSaved','refReview','refSummary','refLabel','adaptStatus'])say(id,'');
  for(const d of panel.querySelectorAll('details'))d.open=false;
  current=prior=null;toggle('reviseRow',false);toggle('refRestore',false);
  source('file',true);showStep(1);controls();
 }
 function source(kind,force=false){
  if(!force&&src===kind)return;
  if(!force&&(media||['spoken','action','subtitle','slides','refCaption','question','reelUrl'].some(val))&&
    !confirm('참고 자료를 바꾸면 현재 영상과 레퍼런스 원문이 초기화됩니다. 계속할까요?'))return;
  clearVideo();
  for(const k of ['spoken','action','subtitle','slides','refCaption','question','reelUrl'])$(k).value='';
  $('reelText').open=false;src=kind;updateLink();updateNext();
  for(const b of panel.querySelectorAll('[data-source]'))b.setAttribute('aria-pressed',String(b.dataset.source===kind));
  toggle('fileRow',kind==='file');toggle('linkRow',kind==='link');
  toggle('reelInput',kind!=='cards');toggle('slidesRow',kind==='cards');
  $('refFormat').value=kind==='cards'?'cardnews':'shortform';
  toggle('durationRow',kind!=='cards');say('sourceNotice','');
 }
 for(const b of panel.querySelectorAll('[data-source]'))b.onclick=()=>source(b.dataset.source);
 $('refFormat').onchange=()=>toggle('durationRow',val('refFormat')==='shortform');
 $('removeReel').onclick=()=>{clearVideo();toggle('fileRow',true)};
 function updateLink(){
  const link=$('openOriginal');
  link.hidden=true;link.removeAttribute('href');
  try{
   const u=new URL(val('reelUrl'));
   const m=u.pathname.match(/^\/(?:[\w.]+\/)?(reel|reels|p)\/([a-zA-Z0-9_-]{4,80})\/?$/);
   if(!m||u.protocol!=='https:'||u.port||u.username||u.password||!['instagram.com','www.instagram.com','m.instagram.com'].includes(u.hostname))return;
   link.href='https://www.instagram.com/'+(m[1]==='p'?'p':'reel')+'/'+m[2]+'/';link.hidden=false;
  }catch{}
 }
 $('reelUrl').oninput=()=>{
  updateLink();
  if(media)clearVideo();
  say('mediaStatus','');toggle('fileRow',false);
  if(['refCaption','spoken','subtitle','action','question'].some(val))say('mediaStatus','기존 원문을 유지했습니다. 새 링크의 내용과 일치하는지 확인하세요.');
 };
 function eventOnce(event){
  return new Promise((resolve,reject)=>{
   const fail=()=>finish(Error('영상을 읽을 수 없습니다. MP4로 변환하거나 직접 입력해 주세요.'));
   const ok=()=>finish();
   const timer=setTimeout(fail,12000);
   function finish(error){
    clearTimeout(timer);
    video.removeEventListener('error',fail);video.removeEventListener(event,ok);
    if(error)reject(error);else resolve();
   }
   video.addEventListener(event,ok,{once:true});video.addEventListener('error',fail,{once:true});
  });
 }
 async function preview(blob){
  if(!blob||!blob.size||blob.size>120*1024*1024)reason('120MB 이하의 영상을 선택하세요.');
  if(['spoken','action','subtitle'].some(val)&&!confirm('기존 대사와 화면 기록을 지우고 새 영상을 사용할까요?')){ $('reelFile').value='';return }
  clearVideo();
  try{
   mediaURL=URL.createObjectURL(blob);
   const ready=eventOnce('loadedmetadata');video.src=mediaURL;video.load();await ready;
   if(video.duration===Infinity){
    const done=eventOnce('seeked');video.currentTime=1e6;await done;
   }
   if(!video.videoWidth||!Number.isFinite(video.duration)||video.duration<=0||video.duration>180)
    reason('재생 가능한 3분 이하 영상을 선택하세요.');
   if(video.videoWidth*video.videoHeight>10000000)reason('해상도를 낮춘 뒤 다시 선택하세요.');
   media=blob;
   for(const id of ['spoken','subtitle','action'])$(id).value='';
   say('videoMeta',Math.ceil(video.duration)+'초 · '+(blob.size/1048576).toFixed(1)+'MB');
   toggle('previewBox',true);cost();say('mediaStatus',available?'':'AI 설정을 확인하거나 대본을 직접 입력하세요.');
  }catch(e){clearVideo();throw e}
 }
 $('reelFile').onchange=()=>{
  const file=$('reelFile').files[0];
  if(file)run('mediaStatus','영상을 확인하고 있습니다…',()=>preview(file));
 };
 $('loadReel').onclick=()=>run('mediaStatus','공개 영상을 확인하고 있습니다…',async()=>{
  try{
   const res=await fetch('/api/reference/link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:val('reelUrl'),allowCaption:true})});
   if(!res.ok)reason((await res.json()).error);
   if(res.headers.get('content-type')?.includes('application/json')){
    const data=await res.json();
    if(data.kind!=='caption'||!data.caption)reason('공개 캡션을 확인할 수 없습니다.');
    if(val('refCaption')&&!confirm('기존 캡션을 불러온 공개 캡션으로 교체할까요?')){
     say('mediaStatus','기존 캡션을 유지했습니다.');return;
    }
    $('refCaption').value=data.caption;
    toggle('fileRow',!media);updateNext();
    say('mediaStatus','공개 캡션만 불러왔습니다. 대사·자막을 추출하려면 영상을 선택하세요.');
    return;
   }
   await preview(await res.blob());
   toggle('fileRow',!media);updateNext();
  }catch(e){
   $('reelText').open=true;toggle('fileRow',!media);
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
   $('reelText').open=true;updateNext();
   say('mediaStatus',[...r.warnings,'추출한 원문을 확인하고 수정하세요.',body.frames?'화면은 '+body.frames.length+'개 시점만 확인했습니다.':''].filter(Boolean).join('\n'));
  });
 };

 function captionOnly(){
  return src!=='cards'&&val('refCaption')&&!['spoken','subtitle','action'].some(val);
 }
 function updateNext(){
  say('refNext',captionOnly()?'캡션만으로 각색하기':'원문 확인하고 각색하기');
 }
 function sourceData(){
  const common={caption:val('refCaption'),signal:val('signal'),question:val('question')};
  if(src==='cards')return {...common,kind:'cards',slides:val('slides')};
  if(captionOnly())return {...common,kind:'caption'};
  return {...common,kind:'reel',spoken:val('spoken'),subtitle:val('subtitle'),action:val('action')};
 }
 function goSettings(revise){
  const r=sourceData();
  const snippet=r.kind==='caption'?r.caption:r.slides||r.spoken||r.subtitle||r.action;
  if(!snippet){
   if(src!=='cards')$('reelText').open=true;
   return say('sourceNotice',src==='cards'?'사진 속 문구를 입력하세요.':'대사를 추출하거나 대사·자막·동작 또는 게시물 캡션을 입력하세요.');
  }
  say('sourceNotice','');video.pause();
  say('refSummary',(src==='cards'?'카드뉴스':r.kind==='caption'?'릴스 캡션만':'릴스')+' · '+r.signal+' 기준\n'+snippet.slice(0,110)+(snippet.length>110?'…':''));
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
  if(step===1)updateNext();
  if(e.target!==$('adaptOK'))$('adaptOK').checked=false;
  if(e.target!==$('extractOK'))$('extractOK').checked=false;
  if(e.target===$('refHead'))markChoice();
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
  say('refLabel',client.name+' · '+type+' · '+(format==='cardnews'?'카드뉴스 8장':'릴스 '+current.seconds+'초'));
  $('choices').replaceChildren(...plan.headlines.map((h,i)=>{
   const el=document.createElement('button');
   el.textContent=(i===plan.recommended?'추천 · ':'')+h.text+'\n공감 '+stars(h.empathy)+'   이기심 '+stars(h.benefit)+'   호기심 '+stars(h.curiosity)+'\n'+h.reason;
   el.onclick=()=>{$('refHead').value=h.text;$('refHead').dispatchEvent(new Event('input',{bubbles:true}));$('alternatives').open=false};
   return el;
  }));
  markChoice();
  const a=plan.analysis;
  $('observations').replaceChildren(...[['첫 장면',a.hook],['시청자 고민',a.need],['해결책이 등장하는 순간',a.transition],['전개 순서',a.rhythm],['새 대본의 타겟',plan.target],['연출 지시',plan.directions]].map(([label,content])=>{
   const p=document.createElement('p'),b=document.createElement('strong');b.textContent=label;p.append(b,'\n'+content);return p;
  }));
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
   format:val('refFormat'),duration:Number(val('refDuration')),goal:val('refGoal'),type:val('refType'),consent:true};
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
  current={id:crypto.randomUUID(),plan,values,client:{id:client.id,name:client.name},type:b.type,format:b.format,seconds:b.duration,saved:false};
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
 return {reset:wipe,dirty:()=>!!media||!!current||!!val('reelUrl')||inputs.some(val),busy:()=>busy,
  configure:ready=>{available=ready;controls()}};
}
