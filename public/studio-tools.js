import {$,api,node,options,show} from './studio-common.js';
import {setupStrategy,setupSales} from './planner-tools.mjs';
import {setupReferences} from './reference.js';
let state,draft=null,previous=null,aiReady=false,working=false;
const form=$('planForm'),consent=form.elements.consent;
const resetSales=setupSales($('salesGuide'));
const strategy=setupStrategy({profile:$('planProfile'),slot:$('planSlot'),type:form.elements.type,
 goal:form.elements.goal,hint:$('planHint')});
function star(n){return '★'.repeat(n)+'☆'.repeat(5-n)}
function updateBrandGuide(){
 const client=state.clients.find(c=>c.id===$('planClient').value);
 const lines=[['타겟',client?.target],['컬러',client?.color],['말투',client?.tone],['소개 · 내부 참고',client?.intro]].filter(([,value])=>value);
 const guide=$('brandGuide');
 $('brandReference').hidden=!lines.length;
 $('copyBrand').hidden=!(client?.target||client?.tone||client?.color);
 guide.textContent=lines.map(([label,value])=>label+' · '+value).join('\n');
}
let activeClient='',references;
const draftFields=['draftTitle','draftHook','draftScript','draftCaption'];
const values=()=>Object.fromEntries(draftFields.map(key=>[key,$(key).value]));
// Findings refer only to the original generation. Editing never starts a paid review.
function showQuality(id,q,edited){
 const root=$(id);root.replaceChildren();
 if(!q)return;
 const box=node('details',null,'quality');
 const heading=edited?'편집 전 원안':q.goal+' 목표';
 box.append(node('summary',heading+' · '+(q.issues.length?'확인할 항목 '+q.issues.length+'개':'헤드와 본문 근거 보기')));
 box.open=q.issues.length>0&&!edited;
 if(q.issues.length)box.append(node('p',q.issues.join('\n'),'issue'));
 box.append(node('strong','선택한 이익'),node('p',q.selection),node('p',q.points.join('\n')),
  node('strong','후보별 네 요소'),...q.heads.map((h,i)=>node('p',(i+1)+' · '+h)),
  node('strong','본문 근거'),node('p',q.proof.join('\n')||'근거 확인 필요'),
  node('p','문구와 개수를 확인한 결과입니다. 실제 시연과 제공 약속은 게시 전에 확인하세요.'));
 root.append(box);
}
function updateStyle(){ $('styleRow').hidden=form.elements.format.value==='cardnews' }
form.elements.format.addEventListener('change',updateStyle);
function updateMode(){
 updateStyle();
 const ai=$('mode').value==='ai';
 $('aiOptions').hidden=!ai;
 $('rewriteBox').hidden=!ai||!draft;
 const revise=ai&&!!draft&&$('rewrite').checked;
 $('changesRow').hidden=!revise;
 $('changes').required=revise;
 consent.required=ai;
 consent.checked=false;
 $('generatePlan').textContent=revise?'AI 수정안 생성':ai?'AI 기획·대본 생성':'기획 초안 생성';
 $('aiStatus').textContent=ai?'개인정보와 비공개 자료는 입력하지 마세요. 요청 한 번당 한 건을 생성합니다.':
  aiReady?'강의 공식 초안은 외부로 전송되지 않습니다.':'AI 미연결 · 강의 공식 초안은 사용할 수 있습니다.';
}
$('copyBrand').addEventListener('click',()=>{
 const c=state.clients.find(c=>c.id===$('planClient').value);
 if(!c)return;
 const keys=['target','tone','color'].filter(k=>c[k]);
 if(keys.some(k=>form.elements[k].value&&form.elements[k].value!==c[k])&&!confirm('입력한 타겟·말투·색상을 브랜드 가이드로 바꿀까요?'))return;
 if(keys.some(k=>c[k].length>form.elements[k].maxLength)&&!confirm('긴 항목은 입력 한도까지만 불러옵니다. 계속할까요?'))return;
 for(const key of keys)form.elements[key].value=c[key].slice(0,form.elements[key].maxLength);
 consent.checked=false;
 $('brandReference').open=false;
 form.elements.target.focus();
});
$('planClient').addEventListener('change',()=>{
 const id=$('planClient').value;
 if(id===activeClient)return;
 if(working||references?.busy()){$('planClient').value=activeClient;return}
 if((references?.dirty()||draft&&!draft.saved||[...form.querySelectorAll('input:not([type=checkbox]),textarea')].some(el=>el.value))&&!confirm('거래처를 바꾸면 작성 중인 내용이 초기화됩니다. 계속할까요?')){
  $('planClient').value=activeClient;return;
 }
 form.reset();strategy.reset();resetSales();$('planClient').value=activeClient=id;
 draft=previous=null;references?.reset();
 for(const key of draftFields)$(key).value='';
 $('result').hidden=true;$('planOutput').replaceChildren();$('planFeedback').textContent='';
 closeArchive();updateBrandGuide();updateMode();
});
function formatPlan(p){
 const scene=s=>[
  s.start+'–'+s.end+'초 · '+s.role,'대사: “'+s.dialogue+'”',s.subtitle&&'[자막] '+s.subtitle,
  '촬영: '+s.direction,'편집: '+s.edit
 ].filter(Boolean).join('\n');
 return [
  '【헤드카피】',
  ...p.headlines.map((h,i)=>(i===p.recommended?'✅추천 ':'')+h.text+'\n공감 '+star(h.empathy)+' · 이기심 '+star(h.benefit)+' · 호기심 '+star(h.curiosity)+'\n'+h.reason),
  '【타겟】',p.target,p.concept,'【인트로】',scene(p.scenes[0]),
  '【본문】',...p.scenes.slice(1,-1).map(scene),'【CTA】',scene(p.scenes.at(-1)),'촬영 팁',p.tips,
  ...(p.cards.length?['【카드뉴스 · 8장 4:5】',...p.cards.map(c=>c.title+'\n'+c.body+'\n디자인: '+c.direction)]:[])
 ].filter(Boolean).join('\n\n');
}
// Re-check only the spoken lines as the editor changes them. No network request.
const paceNote=node('p','','review');
paceNote.id='paceNote';
paceNote.hidden=true;
$('draftScript').closest('label').before(paceNote);
function checkPacing(){
 const issues=[];
 const script=$('draftScript').value.replaceAll('\r','');
 for(const {start,end,min,max,role} of draft?.speechGuide||[]){
  const label=start+'–'+end+'초';
  const marker=label+' · '+role+'\n대사: ';
  const at=script.indexOf('\n'+marker);
  if(at<0)continue;
  const line=script.slice(at+marker.length+1).split(/\n(?:\[자막\]|촬영:|편집:|\n)/,1)[0].trim();
  const chars=Array.from(line.replace(/\[(친구|진행자)\]/g,'').replace(/[^\p{L}\p{N}]/gu,'')).length;
  const unfinished=/(?:하면|두면|보면|라면|는데|니까|하고|해서|다가|지만|려면)[\s….,'”"]*$/u.test(line);
  const hint=chars>max?'대사를 줄여 보세요.':chars<min&&['문제 해결','해결·근거'].includes(role)?'시연 과정과 결과를 대사로 들려주세요.':chars<min?'전달할 내용을 조금 더 구체화해 보세요.':'';
  if(hint||unfinished)issues.push(label+' · '+chars+'자 (권장 '+min+'~'+max+'자) '+[unfinished?'문장 끝을 확인하세요.':'',hint].filter(Boolean).join(' '));
 }
 paceNote.textContent=issues.join('\n');
 paceNote.style.whiteSpace='pre-line';
 paceNote.hidden=!issues.length;
}
$('draftScript').addEventListener('input',checkPacing);
function displayDraft(){
 $('result').hidden=false;
 $('modeLabel').textContent=[draft.clientName,draft.type,draft.mode==='ai'?'AI 초안 · 검수 필요':'강의 공식 기반 초안 · AI 호출 없음'].join(' · ');
 for(const key of draftFields)$(key).value=draft.fields[key];
 checkPacing();
 showQuality('planQuality',draft.quality,draft.edited);
 $('planOutput').replaceChildren(...(draft.review?[node('p',draft.review,'review')]:[]),...draft.warnings.map(w=>node('p',w,'note')));
 $('saveFeedback').textContent=draft.saved?'이미 저장한 초안입니다.':'';
 $('savePlan').disabled=draft.saved;
 $('revisePlan').hidden=!aiReady;$('restorePlan').hidden=!previous;
 $('rewrite').checked=false;$('changes').value='';updateMode();
 $('result').scrollIntoView({block:'start',behavior:'smooth'});
}
function lock(value){
 working=value;
 $('backToText').disabled=value;
 for(const el of [...form.elements,...$('result').querySelectorAll('input,textarea,button')])el.disabled=value;
 $('savePlan').disabled=value||!!draft?.saved;
}
$('mode').addEventListener('change',updateMode);
$('rewrite').addEventListener('change',updateMode);
form.addEventListener('input',e=>{if(e.target!==consent)consent.checked=false});
$('result').addEventListener('input',()=>{
 consent.checked=false;
 if(draft?.saved){draft.saved=false;$('savePlan').disabled=false;$('saveFeedback').textContent='수정본은 같은 콘텐츠의 제작 이력에 보관됩니다.'}
 if(draft&&!draft.edited){draft.edited=true;showQuality('planQuality',draft.quality,true)}
});
$('revisePlan').addEventListener('click',()=>{
 $('mode').value='ai';$('rewrite').checked=true;updateMode();$('changes').focus();
});
$('restorePlan').addEventListener('click',()=>{
 if(!previous||working)return;
 const current={...draft,fields:values()};
 draft=previous;previous=current;displayDraft();
});
form.addEventListener('submit',async e=>{
 e.preventDefault();
 if(working)return;
 const feedback=$('planFeedback');
 try{
  const f=Object.fromEntries(new FormData(form));
  const client=state.clients.find(c=>c.id===f.clientId);
  if(!client)throw Error('관리센터에서 거래처를 먼저 등록하세요.');
  if(f.clientId!==activeClient)throw Error('거래처를 다시 선택해 주세요.');
  f.consent=consent.checked;
  if(f.mode==='ai'&&draft&&$('rewrite').checked){
   const v=values();
   f.revision={request:$('changes').value,hook:v.draftHook,script:v.draftScript,caption:v.draftCaption};
  }
  lock(true);feedback.textContent=f.mode==='ai'?'AI가 대본을 작성하고 검토하고 있습니다…':'초안을 만들고 있습니다…';
  const plan=await api('plan',f);
  const fields={draftTitle:f.revision?$('draftTitle').value:f.topic,draftHook:plan.headlines[plan.recommended].text,draftScript:formatPlan(plan),draftCaption:plan.caption};
  if(fields.draftScript.length>20000)throw Error('대본이 저장 한도를 넘었습니다. 분량을 줄여 주세요.');
  previous=draft?{...draft,fields:values()}:null;
  const series=f.revision?draft.series:{id:crypto.randomUUID(),initial:{title:fields.draftTitle,hook:fields.draftHook,script:fields.draftScript,caption:fields.draftCaption}};
  draft={id:series.id,series,clientId:f.clientId,clientName:client.name,type:f.type,fields,mode:plan.mode,speechGuide:plan.speechGuide,review:plan.review,quality:plan.quality,warnings:plan.warnings,saved:false};
  feedback.textContent='';displayDraft();
 }catch(err){feedback.textContent=err.message}
 finally{consent.checked=false;lock(false)}
});
$('savePlan').addEventListener('click',async()=>{
 if(!draft||draft.saved||working||draft.clientId!==$('planClient').value)return;
 const v=values();lock(true);
 try{
  const {series}=draft;
  const item={id:draft.id,clientId:draft.clientId,title:v.draftTitle,hook:v.draftHook,script:v.draftScript,caption:v.draftCaption};
  const stored=series.token?await api('production',{...item,op:'draft',kind:'script',token:series.token}):
   await api('contents',{...item,type:draft.type,stage:'기획',shared:false,initialPlan:series.initial});
  series.token=stored.productionToken;
  draft.saved=true;refreshArchive();$('saveFeedback').textContent='내부 기획으로 저장했습니다. 관리센터에서 확인하세요.';addHistoryLink($('saveFeedback'),draft.id);
 }catch(e){$('saveFeedback').textContent=e.message}
 finally{lock(false)}
});

function addHistoryLink(target,id){
 const a=document.createElement('a');a.href='/#production='+encodeURIComponent(id);a.textContent='제작 이력 열기 ↗';a.target='_blank';a.rel='noopener';target.append(' ',a);
 const client=activeClient;
 const drive=node('button','대본 자동 저장 ↗');
 drive.type='button';drive.onclick=()=>window.open('/drive-sync#client='+encodeURIComponent(client),'_blank','noopener');
 target.append(' ',drive);
}

let generation=0,archiveItems=[],filter='all',viewing=null;
const archiveDate=t=>new Intl.DateTimeFormat('ko-KR',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(t);
const originalText=r=>[['제목',r.title],['게시 문구',r.publicTitle],['본문',r.spoken||r.slides],['화면 자막',r.subtitle],['동작·장면',r.action],['사진 설명',r.scenes],['캡션',r.caption]].filter(([,v])=>v).map(([k,v])=>'【'+k+'】\n'+v).join('\n\n');
function clearView(){
 viewing=null;$('archiveView').hidden=true;$('archiveText').textContent=$('archiveTitle').textContent=$('archiveCopyState').textContent='';
 $('archiveLink').removeAttribute('href');
}
function closeArchive(){
 generation++;archiveItems=[];filter='all';$('archiveQuery').value='';$('archiveList').replaceChildren();clearView();
 $('archive').hidden=true;$('archiveToggle').setAttribute('aria-expanded','false');
}
function showArchived(original){
 const item=viewing;if(!item)return;
 original=!!original&&!!item.original;
 $('viewOriginal').hidden=!item.original;
 $('viewOriginal').setAttribute('aria-pressed',String(original));$('viewFinal').setAttribute('aria-pressed',String(!original));
 $('archiveCopyState').textContent='';
 $('archiveLink').hidden=!original||!item.link;
 if(original&&item.link)$('archiveLink').href=item.link;else $('archiveLink').removeAttribute('href');
 $('archiveText').textContent=original?originalText(item.original):[item.planned.title,item.planned.script||item.planned.hook,item.planned.caption&&'【캡션】\n'+item.planned.caption].filter(Boolean).join('\n\n');
}
function renderArchive(){
 clearView();
 const key=$('archiveQuery').value.trim().toLowerCase();
 for(const b of $('archiveFilters').children)b.setAttribute('aria-pressed',String(b.dataset.filter===filter));
 const matches=archiveItems.filter(row=>(filter==='all'||(filter==='pair')===!!row.original)&&
  [row.link,archiveDate(row.confirmedAt||row.created),...Object.values(row.planned),...Object.values(row.original||{})].join(' ').toLowerCase().includes(key));
 $('archiveCount').textContent=matches.length?'대본 '+matches.length+'건':'일치하는 대본이 없습니다.';
 $('archiveList').replaceChildren(...matches.map(item=>{
  const button=node('button',item.planned.title);
  button.append(node('small',archiveDate(item.confirmedAt||item.created)+' · '+(item.original?'확정본 · '+item.goal:'저장 대본 · 원문 없음')));
  button.setAttribute('aria-pressed','false');
  button.onclick=()=>{
   for(const b of $('archiveList').children)b.setAttribute('aria-pressed',String(b===button));
   viewing=item;$('archiveTitle').textContent=item.planned.title;addHistoryLink($('archiveTitle'),item.id);$('archiveView').hidden=false;
   showArchived(false);$('archiveView').scrollIntoView({block:'nearest'});
  };
  return button;
 }));
}
async function openArchive(){
 closeArchive();
 const id=activeClient,version=generation;
 $('archiveToggle').setAttribute('aria-expanded','true');$('archive').hidden=false;
 $('archiveClient').textContent=($('planClient').selectedOptions[0]?.textContent||'거래처')+' · 대본 보관함';
 $('archiveCount').textContent='불러오는 중…';
 try{
  const data=await api('script-archive',{clientId:id});
  if(version!==generation||activeClient!==id||data.clientId!==id)return;
  archiveItems=data.items;renderArchive();
 }catch(e){if(version===generation)$('archiveCount').textContent=e.message}
}
$('archiveToggle').onclick=()=>$('archive').hidden?openArchive():closeArchive();
$('archiveClose').onclick=closeArchive;
$('archiveQuery').oninput=renderArchive;
for(const b of $('archiveFilters').children)b.onclick=()=>{filter=b.dataset.filter;renderArchive()};
$('viewOriginal').onclick=()=>showArchived(true);
$('viewFinal').onclick=()=>showArchived(false);
$('archiveCopy').onclick=async()=>{
 const content=$('archiveText').textContent;
 try{await navigator.clipboard.writeText(content);if(content===$('archiveText').textContent)$('archiveCopyState').textContent=' 복사했습니다.'}
 catch{$('archiveCopyState').textContent=' 본문을 선택해 복사하세요.'}
};
function refreshArchive(){if(!$('archive').hidden)openArchive()}
async function init(){
 state=await api('state');
 if(state.user.role!=='admin'){location.replace('/reports');return}
 options($('planClient'),state.clients.map(c=>[c.id,c.name]));
 activeClient=$('planClient').value;
 updateBrandGuide();
 references=setupReferences({api,refreshArchive,addHistoryLink,getClient:()=>state.clients.find(c=>c.id===activeClient),legacyBusy:()=>working});
 $('planner').hidden=false;
 try{
  aiReady=(await api('planning-config')).ai;
  references.configure(aiReady);
  if(aiReady){const o=node('option','AI 기획·대본');o.value='ai';$('mode').append(o);$('revisePlan').hidden=!draft}
  updateMode();
 }catch{$('aiStatus').textContent='AI 연결 확인 실패 · 강의 공식 초안을 사용할 수 있습니다.'}
}

// The fragment on older bookmarks is visible only to the browser.
function redirectOldReport(){
 if(location.hash!=='#report')return false;
 location.replace('/reports');return true;
}
window.addEventListener('hashchange',redirectOldReport);
if(!redirectOldReport())init().catch(show);
