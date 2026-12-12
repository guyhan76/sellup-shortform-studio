import {setupReferences} from './reference.js';
const $=id=>document.getElementById(id),status=$('status'),nf=new Intl.NumberFormat('ko-KR');
const metricNames={views:'조회수',impressions:'노출수',starts:'재생 시작',threeSeconds:'3초 이상 재생',completes:'완료 재생',likes:'좋아요',comments:'댓글',saves:'저장',shares:'공유',clicks:'클릭',inquiries:'문의',orders:'주문',newCustomers:'신규 고객',spend:'광고비 (원)',revenue:'매출 (원)'};
let state,latestReport=null,draft=null,previous=null,aiReady=false,working=false;
const form=$('planForm'),consent=form.elements.consent;
async function api(p,body){const r=await fetch('/api/'+p,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',...(body===undefined?{}:{body:JSON.stringify(body)})});const x=await r.json();if(!r.ok)throw Error(x.error||'요청 실패');return x}
function node(tag,text,cls){const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n}
function options(select,items){select.replaceChildren(...items.map(([value,label])=>{const o=node('option',label);o.value=value;return o}))}
function setTab(report){$('planner').hidden=report;$('reports').hidden=!report;$('planTab').setAttribute('aria-selected',String(!report));$('reportTab').setAttribute('aria-selected',String(report));if(report)load().catch(show)}
function openTab(report){
 const hash=report?'#report':'#plan';
 if(location.hash!==hash)history.pushState(null,'',hash);
 setTab(report);
}
window.addEventListener('hashchange',()=>{if(state?.user?.role==='admin')setTab(location.hash==='#report')});
function show(e){status.textContent=e instanceof Error?e.message:String(e)}
async function busy(button,fn){status.textContent='';button.disabled=true;try{await fn()}catch(e){show(e)}finally{button.disabled=false}}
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
 form.reset();$('planClient').value=activeClient=id;
 draft=previous=null;references?.reset();
 for(const key of draftFields)$(key).value='';
 $('result').hidden=true;$('planOutput').replaceChildren();$('planFeedback').textContent='';
 updateBrandGuide();updateMode();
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
  '【본문】',...p.scenes.slice(1,3).map(scene),'【CTA】',scene(p.scenes[3]),'촬영 팁',p.tips,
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
  const hint=chars>max?'대사를 줄여 보세요.':chars<min&&role==='해결·근거'?'시연 과정과 결과를 대사로 들려주세요.':chars<min?'전달할 내용을 조금 더 구체화해 보세요.':'';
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
 for(const el of [...form.elements,...$('result').querySelectorAll('input,textarea,button')])el.disabled=value;
 $('savePlan').disabled=value||!!draft?.saved;
}
$('mode').addEventListener('change',updateMode);
$('rewrite').addEventListener('change',updateMode);
form.addEventListener('input',e=>{if(e.target!==consent)consent.checked=false});
$('result').addEventListener('input',()=>{
 consent.checked=false;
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
  draft={id:crypto.randomUUID(),clientId:f.clientId,clientName:client.name,type:f.type,fields,mode:plan.mode,speechGuide:plan.speechGuide,review:plan.review,quality:plan.quality,warnings:plan.warnings,saved:false};
  feedback.textContent='';displayDraft();
 }catch(err){feedback.textContent=err.message}
 finally{consent.checked=false;lock(false)}
});
$('savePlan').addEventListener('click',async()=>{
 if(!draft||draft.saved||working||draft.clientId!==$('planClient').value)return;
 const v=values();lock(true);
 try{
  await api('contents',{id:draft.id,clientId:draft.clientId,title:v.draftTitle,type:draft.type,stage:'기획',shared:false,hook:v.draftHook,script:v.draftScript,caption:v.draftCaption});
  draft.saved=true;$('saveFeedback').textContent='내부 기획으로 저장했습니다. 관리센터에서 확인하세요.';
 }catch(e){$('saveFeedback').textContent=e.message}
 finally{lock(false)}
});
const fmt=v=>v==null?'미측정':nf.format(v);
function stat(label,v,cover){const d=node('div',null,'stat');d.append(node('span',label),node('strong',v),node('span',cover));return d}
async function load(){const month=$('reportMonth').value,clientId=$('reportClient').value;const r=await api('performance-report?'+new URLSearchParams({month,clientId}));latestReport=r;const m=$('metrics');m.replaceChildren(...['views','clicks','inquiries','orders','saves','comments'].map(k=>stat(metricNames[k],fmt(r.summary[k]),`${r.coverage[k].reported}/${r.count}개 기록`)),...Object.entries({retention3s:'3초 유지율',completion:'완료율',ctr:'클릭률',cac:'신규 고객 획득비',roas:'광고비 대비 매출'}).map(([k,t])=>{const a=r.ratios[k];return stat(t,a.value==null?'미측정':fmt(a.value)+(k==='cac'?'원':k==='roas'?'배':'%'),`${a.reported}/${r.count}개 기록`)}));$('reportRows').replaceChildren(...r.rows.map(x=>{const tr=node('tr');for(const t of [x.title,x.platform,fmt(x.views),fmt(x.clicks),fmt(x.inquiries),fmt(x.orders),x.source==='export'?'내보내기 자료':'직접 입력'])tr.append(node('td',t));return tr}));$('insight').textContent=!r.count?'등록된 성과가 없습니다.':`총 ${r.count}개 콘텐츠·플랫폼 기록. 조회수는 노출·시청 지표이며 매출 전환의 증거가 아닙니다. 클릭·문의·주문과 같은 기간의 광고비를 함께 확인하세요. 일부만 보고된 지표는 보고 범위가 표시됩니다.`}
$('metricForm').addEventListener('submit',e=>{e.preventDefault();busy(e.submitter,async()=>{const f=Object.fromEntries(new FormData(e.target));f.shared=f.shared==='on';for(const k of Object.keys(metricNames))f[k]=f[k]===''?null:Number(f[k]);if(latestReport?.rows.some(r=>r.contentId===f.contentId&&r.platform===f.platform&&r.month===f.month)&&!confirm('기존 같은 월 성과를 정정하시겠습니까?'))return;await api('performance',f);$('reportMonth').value=f.month;await load();show('성과 기록을 저장했습니다.')})});
$('loadReport').addEventListener('click',()=>busy($('loadReport'),load));$('printReport').addEventListener('click',()=>window.print());$('planTab').addEventListener('click',()=>openTab(false));$('reportTab').addEventListener('click',()=>openTab(true));
async function init(){state=await api('state');const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit'}).format(new Date());$('reportMonth').value=month;$('metricForm').elements.month.value=month;const admin=state.user.role==='admin';options($('reportClient'),admin?[['','전체 거래처'],...state.clients.map(c=>[c.id,c.name])]:[[state.user.clientId,state.clients[0]?.name||'내 거래처']]);if(!admin){$('title').textContent='월간 성과 보고서';$('intro').textContent='공유된 콘텐츠의 성과를 확인하세요.';$('clientFilterLabel').hidden=true;setTab(true);return}$('tabs').hidden=false;$('metricForm').hidden=false;options($('planClient'),state.clients.map(c=>[c.id,c.name]));activeClient=$('planClient').value;updateBrandGuide();references=setupReferences({api,showQuality,getClient:()=>state.clients.find(c=>c.id===activeClient),legacyBusy:()=>working});options($('metricContent'),state.contents.filter(c=>['납품 완료','게시 완료'].includes(c.stage)&&c.published).map(c=>[c.id,`${state.clients.find(x=>x.id===c.clientId)?.name||''} · ${c.title}`]));for(const [k,t] of Object.entries(metricNames)){const label=node('label',t),i=node('input');i.name=k;i.type='number';i.min='0';i.max='1000000000000';i.step='1';i.placeholder='미측정';label.append(i);$('metricInputs').append(label)}
 setTab(location.hash==='#report');
 try{
  aiReady=(await api('planning-config')).ai;
  references.configure(aiReady);
  if(aiReady){const o=node('option','AI 기획·대본');o.value='ai';$('mode').append(o);$('revisePlan').hidden=!draft}
  updateMode();
 }catch{$('aiStatus').textContent='AI 연결 확인 실패 · 강의 공식 초안을 사용할 수 있습니다.'}
}
init().catch(show);
