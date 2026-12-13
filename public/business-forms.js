// Private business document library, only mounted in authenticated admin views.
const businessFormsView=(()=>{
 const types=Object.keys(formTypes);
 const filters={clientId:'',type:'',status:'active',query:''};
 let items=[],editor=null,busy=false;
 const dateTime=ts=>new Date(ts+32400000).toISOString().slice(0,16).replace('T',' ');
 const request=async body=>{
  const json=JSON.stringify(body);
  const r=await fetch('/api/business-forms',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:json,
   keepalive:body.op==='save'&&new Blob([json]).size<60000});
  const result=await r.json();
  if(!r.ok)throw Object.assign(Error(result.error||'처리할 수 없습니다.'),{status:r.status});
  return result;
 };
 const ref=r=>({clientId:r.clientId,id:r.id,revision:r.revision});
 const option=(v,label,active)=>`<option value="${e(v)}" ${v===active?'selected':''}>${e(label)}</option>`;
 const action=(key,label,cls='secondary tiny',extra='')=>`<button type="button" class="${cls}" data-sf="${key}" ${extra}>${e(label)}</button>`;
 const status=row=>row.archived?'보관함':row.final?'확정':'작성 중';
 const savedHint=(msg,failed=false)=>{
  const box=$('#sf-state');
  if(box){box.textContent=msg;box.classList.toggle('sf-fail',failed)}
 };
 const permission=()=>!demo&&data.user?.role==='admin'&&!portalId;
 function visible(){
  const q=filters.query.trim().toLowerCase();
  return items.filter(r=>(!filters.clientId||r.clientId===filters.clientId)&&(!filters.type||r.type===filters.type)&&
   (filters.status==='archive'?r.archived:!r.archived&&(filters.status==='active'||(filters.status==='final'?r.final:!r.final)))&&
   (!q||[r.no,r.title,r.clientName,formTypes[r.type],r.source,r.day].join(' ').toLowerCase().includes(q)));
 }
 function listRows(){
  const box=$('#sf-results');if(!box)return;
  const rows=visible();
  $('#sf-count').textContent=rows.length+'건';
  box.innerHTML=!rows.length?`<div class="empty">${items.length?'조건에 맞는 문서가 없습니다.':'위에서 작성할 서식을 선택하세요. 문서는 거래처별로 자동 저장됩니다.'}</div>`:
  `<div class="sf-grid sf-labels"><span>문서명 · 관리번호</span><span>거래처</span><span>구분</span><span>합계액</span><span>최근 수정</span><span>상태</span></div>`+
  rows.map(r=>`<button type="button" class="sf-grid sf-row" data-sf="read" data-id="${e(r.id)}">
   <span class="sf-name"><b>${e(r.title||'제목 없음')}</b><small>${e(r.no)}　·　저장본 ${r.versions}개</small></span>
   <span>${e(r.clientName)}</span><span>${formTypes[r.type]}</span><span>${r.amount===null?'—':money(r.amount)}</span>
   <span class="sf-date">${dateTime(r.changed)}</span><span>${tag(status(r))}</span></button>`).join('');
 }
 async function fetchList(){
  const el=$('#sf-results');if(!el||!permission())return;
  try{
   const result=await request({op:'list'});
   if(!el.isConnected)return;
   items=result.items;
   listRows();
  }catch(err){if(el.isConnected)el.innerHTML=`<div class="empty">${e(err.message)} ${action('refresh','다시 시도')}</div>`}
 }
 function view(){
  queueMicrotask(fetchList);
  return `<div id="sf-library"><div class="pagehead"><div><h1>서식자료</h1><p>거래처별 문서 작성과 수정 이력을 관리합니다.</p></div>
  <div class="sf-actions">${action('refresh','목록 새로고침')}${button('거래처 등록','new-client','secondary tiny')}</div></div>
  <div class="sf-cards">${types.map((t,i)=>`<button type="button" class="panel sf-start" data-sf="new" data-type="${t}"><span>${icon('file')}<strong>${formTypes[t]} 작성</strong>${icon('plus')}</span><small>${['목표 · 제작 범위 · 일정','수량 · 단가 · 부가세','계약 기간 · 납품 · 지급 조건'][i]}</small></button>`).join('')}</div>
  <section class="panel"><div class="sf-list-top"><div class="row"><h2>문서 목록　<small id="sf-count"></small></h2><span class="small muted">관리자 전용</span></div>
  <div class="sf-filters"><input type="search" id="sf-search" placeholder="문서명, 번호, 거래처 검색" aria-label="서식자료 검색" value="${e(filters.query)}">
  <select data-sfilter="clientId" aria-label="거래처 필터">${clientOpts(filters.clientId,true)}</select>
  <select data-sfilter="type" aria-label="문서 종류">${option('','전체 서식',filters.type)}${types.map(t=>option(t,formTypes[t],filters.type)).join('')}</select>
  <select data-sfilter="status" aria-label="문서 상태">${[['active','전체 상태'],['draft','작성 중'],['final','확정'],['archive','보관함']].map(([v,n])=>option(v,n,filters.status)).join('')}</select>
  ${action('reset','초기화')}</div></div><div id="sf-results"><p class="empty">목록을 불러오는 중입니다.</p></div></section></div>`;
 }
 function start(type){
  if(!data.clients.length){editClient();return}
  const requestId=id();
  modal(formTypes[type]+' 작성',`<label>거래처<select name="clientId" required>${clientOpts(filters.clientId||(data.clients.length===1?data.clients[0].id:''))}</select></label><p class="muted small">선택한 거래처에 새 문서를 만듭니다. 입력 내용은 자동 저장됩니다.</p>`,async f=>{
   const row=await request({op:'create',requestId,type,clientId:f.clientId});
   if(!$('#dlg').open)return false;
   $('#dlg').close();newRow(row);return false;
  },'작성 시작');
 }
 function newRow(row){
  Object.assign(filters,{clientId:row.clientId,type:'',status:'active',query:''});
  render();openEditor(row);
 }
 function party(title,k,p){
  return `<details class="sf-party"><summary>${title}　<span>${e(p.name||'정보 입력')}</span></summary><div class="sf-pair">${formPartyFields.map(([key,label,max])=>field(label,k+'_'+key,p[key],'text','maxlength="'+max+'"')).join('')}</div></details>`;
 }
 const historyMenu=(r,v)=>`<select aria-label="수정 이력" id="sf-history">${option('','현재 문서',v)}${[...r.history].reverse().map(h=>option(String(h.version),h.version+'판 · '+h.reason+' · '+dateTime(h.day),String(v))).join('')}</select>`;
 function setup(r){
  const d=r.doc,t=r.type;
  const pricing=d.pricing?pricingForm({breakdown:d.pricing,quota:0},false):'';
  return `<form id="sf-body" autocomplete="off">
   <section><h3>기본 정보</h3>${field('문서명','title',d.title,'text','maxlength="120"')}
   <div class="sf-pair">${field('작성일','day',d.day,'date')}
    ${t==='quote'?field('견적 유효기간','validUntil',d.validUntil,'date'):''}
    ${t==='contract'?field('계약 시작일','start',d.start,'date')+field('계약 종료일','end',d.end,'date'):''}</div>
   ${party(t==='contract'?'위탁자':'수신 거래처','buyer',d.buyer)}
   ${party(t==='contract'?'수탁자':'공급자','seller',d.seller)}</section>
   ${pricing?`<section>${pricing}</section>`:''}
   <section><h3>${t==='contract'?'합의 내용':t==='quote'?'견적 조건':'제안 내용'}</h3>
   ${[...formSections[t],['remarks','비고','문서에 표시할 내용']].map(([k,label,hint])=>`<label>${label}<textarea name="${k}" rows="3" maxlength="${k==='remarks'?2000:4000}" placeholder="${e(hint)}">${e(d[k])}</textarea></label>`).join('')}
   </section></form>`;
 }
 function readForm(){
  const form=$('#sf-body'),fd=Object.fromEntries(new FormData(form));
  for(const party of ['buyer','seller']){
   fd[party]={};
   for(const [k] of formPartyFields){fd[party][k]=fd[party+'_'+k];delete fd[party+'_'+k]}
  }
  const mode=form.querySelector('#bill-mode');
  if(mode)fd.pricing={mode:mode.value,items:[...form.querySelectorAll('.bill-line')].map(line=>Object.fromEntries([...line.querySelectorAll('[data-bill]')].map(el=>[el.dataset.bill,el.value])))};
  return fd;
 }
 function totals(){
  const form=$('#sf-body');
  if(!form?.querySelector('#bill-mode'))return;
  const rows=[...form.querySelectorAll('.bill-line')];
  rows.forEach(line=>{line.querySelector('[data-drop-item]').hidden=rows.length===1;line.querySelector('[data-bill-result]').textContent=''});
  form.querySelector('#bill-add').disabled=rows.length>=24;
  const box=form.querySelector('#bill-total');
  try{
   const b=collectPricing(form);
   b.items.forEach((i,k)=>{rows[k].querySelector('[data-bill-result]').textContent='공급 '+money(i.supply)+' · 세액 '+money(i.vat)+' · 합계 '+money(i.amount)});
   box.innerHTML=slipTotals(b);
  }catch(err){box.textContent=err.message}
 }
 // Coalesce keystrokes. Only one request can be in flight. A response never
 // replaces the editor's DOM or marks a newer keystroke as saved.
 function changed(){
  const x=editor;if(!x||x.locked||x.viewing)return;
  x.typed++;savedHint('입력 중…');clearTimeout(x.timer);
  x.timer=setTimeout(()=>flush(x).catch(()=>{}),650);
 }
 function failSave(x,err){
  if(x!==editor)return;
  savedHint('저장되지 않음 · '+err.message,true);
  $('#sf-retry').hidden=false;
  $('#sf-rescue').hidden=false;
  $('#sf-reload').hidden=false;
 }
 async function flush(x){
  clearTimeout(x.timer);
  if(x.pending)return x.pending;
  x.pending=(async()=>{
   while(x===editor&&x.saved<x.typed){
    savedHint('저장 중…');
    const job=x.job||{seq:x.typed,body:{op:'save',...ref(x.row),requestId:id(),session:x.session,doc:readForm()}};
    x.job=job;
    try{
     const next=await request(job.body);
     if(x!==editor)return;
     x.row=next;x.saved=job.seq;x.job=null;
     $('#sf-retry').hidden=$('#sf-rescue').hidden=$('#sf-reload').hidden=true;
     $('#sf-history').outerHTML=historyMenu(next,'');
     if(x.saved===x.typed)savedHint('자동 저장 완료 · '+dateTime(next.changed).slice(-5));
    }catch(err){if(err.status)x.job=null;failSave(x,err);throw err}
   }
  })();
  try{await x.pending}finally{x.pending=null}
 }
 function openEditor(row){
  if(editor)clearTimeout(editor.timer);
  editor={row,session:id(),saved:0,typed:0,viewing:false,locked:false};
  if(!$('#sf-dialog').open)$('#sf-dialog').showModal();
  if(row.archived||row.final)return preview().catch(err=>{closeEditor();toast(err.message)});
  paintEditor();
 }
 function head(x){
  const r=x.row;
  return `<div class="sf-top"><div><b>${e(r.clientName)} · ${formTypes[r.type]}</b><small>${e(r.no)}${r.source?'　원본 '+e(r.source):''}</small></div>
  <div class="sf-actions">${historyMenu(r,x.version||'')}${action('close','목록으로')}</div></div>`;
 }
 function paintEditor(){
  const x=editor,r=x.row;
  x.version=null;x.viewing=false;
  $('#sf-dialog').innerHTML=head(x)+`<div class="sf-scroll">${setup(r)}</div>
   <div class="sf-bottom"><div id="sf-state" role="status">저장됨 · ${dateTime(r.changed)}</div><div class="sf-actions">
   ${action('retry','저장 재시도','secondary tiny','id="sf-retry" hidden')}
   ${action('rescue','사본으로 저장','secondary tiny','id="sf-rescue" hidden')}
   ${action('reload','최신본 열기','secondary tiny','id="sf-reload" hidden')}
   ${action('checkpoint','버전 저장')}${action('preview','미리보기 · 내보내기','primary tiny')}</div></div>`;
  const form=$('#sf-body');
  form.onsubmit=ev=>ev.preventDefault();
  form.oninput=ev=>{if(ev.target.closest('.bill-editor'))totals();changed()};
  form.onchange=ev=>{
   if(ev.target.matches('select,input[type=date]')){totals();changed()}
   if(ev.target.name?.endsWith('_name'))ev.target.closest('details').querySelector('summary span').textContent=ev.target.value||'정보 입력';
  };
  form.onclick=ev=>{
   const lines=form.querySelector('#bill-lines');
   if(ev.target.closest('#bill-add')&&lines.children.length<24){
    lines.insertAdjacentHTML('beforeend',billLine({quantity:1,unit:'식',label:'',price:'',size:''}));totals();changed();lines.lastElementChild.querySelector('input').focus();
   }else if(ev.target.closest('[data-drop-item]')&&lines.children.length>1){
    ev.target.closest('.bill-line').remove();totals();changed();
   }
  };
  totals();
 }

 function printBlocks(blocks){
  return blocks.map(block=>{
   if(block.style!=='grid')return `<div class="sf-doc-${block.style}">${e(block.text)}</div>`;
   const tableRow=(row,cell)=>'<tr>'+row.map(v=>'<'+cell+'>'+e(v)+'</'+cell+'>').join('')+'</tr>';
   return `<table class="sf-doc-table ${block.widths.length===7?'sf-doc-prices':''}"><colgroup>${block.widths.map(w=>`<col style="width:${w}%">`).join('')}</colgroup>
    <thead>${tableRow(block.rows[0],'th')}</thead><tbody>${block.rows.slice(1).map(r=>tableRow(r,'td')).join('')}</tbody></table>`;
  }).join('');
 }
 async function preview(version){
  const x=editor,r=x.row;
  const out=await request({op:'preview',...ref(r),version});
  if(editor!==x)return;
  x.viewing=true;x.version=version;x.fileName=out.fileName;
  const source=version||r.versions;
  const drive=out.final?`<a class="secondary tiny" id="sf-drive" target="_blank" rel="noopener" href="${filesLink(r.clientId)}&amp;form=${encodeURIComponent(r.id)}&amp;version=${source}">Drive 보관 ↗</a>`:'';
  const next={proposal:'quote',quote:'contract'}[r.type];
  const current=r.archived?action('unarchive','보관함에서 꺼내기'):(r.final?action('revise','수정본 작성','primary tiny'):action('edit','계속 수정')+action('finalize','문서 확정','primary tiny'));
  $('#sf-dialog').innerHTML=head(x)+`<div class="sf-scroll sf-view"><article class="sf-paper">${printBlocks(out.blocks)}</article></div>
  <div class="sf-bottom"><div id="sf-state" role="status">${version?version+'판 · ':''}${out.final?'확정본':'초안'}${r.type==='contract'?' · 서명은 별도 진행':''}</div>
   <div class="sf-actions">${action('word','Word 저장')}${action('print','인쇄 · PDF')}${drive}
   ${version?(r.archived?'':action('restore','이 버전 복원')):(!r.archived?action('duplicate','복사')+(next?action('convert',formTypes[next]+'로 이어 쓰기'):'')+action('archive','보관함 이동'):'')}
   ${version?action('current','현재 문서'):current}</div></div>`;
 }
 function printDoc(){
  const stage=$('#sf-print'),original=document.title;
  stage.replaceChildren($('#sf-dialog .sf-paper').cloneNode(true));
  document.body.classList.add('sf-printing');document.title=editor.fileName;
  const cleanup=()=>{document.title=original;document.body.classList.remove('sf-printing');stage.replaceChildren()};
  window.addEventListener('afterprint',cleanup,{once:true});
  try{window.print()}catch(err){cleanup();throw err}
 }
 async function downloadWord(){
  const x=editor;
  const f=await request({op:'word',...ref(x.row),version:x.version});
  const blob=new Blob([Uint8Array.from(atob(f.bytes),c=>c.charCodeAt(0))],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  const link=document.createElement('a');link.href=URL.createObjectURL(blob);link.download=f.name;link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),5000);
 }
 function closeEditor(){
  if(editor)clearTimeout(editor.timer);
  editor=null;$('#sf-dialog').close();$('#sf-dialog').replaceChildren();$('#sf-print').replaceChildren();
  if(page==='forms')fetchList();
 }
 async function doEditor(key,v){
  const x=editor;if(!x||x.locked)return;
  if(key==='print'){printDoc();return}
  x.locked=true;const dlg=$('#sf-dialog');
  dlg.inert=true;
  try{
   if(key==='rescue'||key==='reload'){
    if(x.pending)await x.pending.catch(()=>{});
    if(key==='reload'&&!confirm('저장되지 않은 이 화면의 입력을 버리고 최신 문서를 열까요?'))return;
    const row=key==='reload'?await request({op:'read',...ref(x.row)}):
     await request({op:'create',type:x.row.type,clientId:x.row.clientId,requestId:id(),rescue:readForm()});
    openEditor(row);return;
   }
   await flush(x);if(x!==editor)return;
   const r=x.row;
   if(key==='retry')return;
   if(key==='close'){closeEditor();return}
   if(key==='history'||key==='current'||key==='preview'||key==='edit'){
    if(key==='history'&&v)return await preview(Number(v));
    if(key==='preview'||r.archived||r.final)return await preview();
    paintEditor();return;
   }
   if(key==='word')return await downloadWord();
   if(key==='duplicate'||key==='convert'){
    const type=key==='duplicate'?r.type:r.type==='proposal'?'quote':'contract';
    const row=await request({op:'create',type,clientId:r.clientId,origin:r.id,sourceRevision:r.revision,requestId:id()});
    newRow(row);return;
   }
   if(key==='restore'&&!confirm('현재 내용을 보존하고 선택한 버전을 새 초안으로 불러올까요?'))return;
   if(key==='finalize'&&!confirm('현재 문서를 확정본으로 보관할까요? 확정 후에는 수정본을 별도로 작성할 수 있습니다. 고객에게 자동 발송되지 않습니다.'))return;
   const op=key==='unarchive'?'archive':key;
   const row=await request({op,...ref(r),requestId:id(),archived:key==='archive',version:x.version});
   x.row=row;
   if(op==='archive'){closeEditor();return}
   if(op==='checkpoint'){
    $('#sf-history').outerHTML=historyMenu(row,'');savedHint('버전 저장 완료 · '+row.versions+'판');
   }else if(op==='finalize')await preview();
   else paintEditor();
  }catch(err){
   if(x===editor){
    savedHint(err.message,true);
    if($('#sf-history'))$('#sf-history').value=x.version||'';
    if(!x.viewing&&err.status===409)failSave(x,err);
   }
  }finally{dlg.inert=false;x.locked=false}
 }
 function mount(){
  if($('#sf-dialog'))return;
  const dlg=document.createElement('dialog');dlg.id='sf-dialog';dlg.setAttribute('aria-label','서식 문서');
  const print=document.createElement('div');print.id='sf-print';
  document.body.append(dlg,print);
  dlg.addEventListener('cancel',ev=>{ev.preventDefault();doEditor('close')});
  dlg.addEventListener('change',ev=>{if(ev.target.id==='sf-history')doEditor('history',ev.target.value)});
 }
 document.addEventListener('input',ev=>{if(ev.target.id==='sf-search'){filters.query=ev.target.value;listRows()}});
 document.addEventListener('change',ev=>{const k=ev.target.dataset.sfilter;if(k){filters[k]=ev.target.value;listRows()}});
 document.addEventListener('click',async ev=>{
  const b=ev.target.closest('[data-sf],[data-forms-for]');
  if(!b||!permission())return;
  if(b.dataset.formsFor){
   $('#dlg').close();Object.assign(filters,{clientId:b.dataset.formsFor,type:'',status:'active',query:''});navigate('forms');return;
  }
  const key=b.dataset.sf;
  if(b.closest('#sf-dialog')){await doEditor(key);return}
  if(page!=='forms'||busy)return;
  if(key==='refresh')return fetchList();
  if(key==='reset'){Object.assign(filters,{clientId:'',type:'',status:'active',query:''});render();return}
  mount();
  if(key==='new')return start(b.dataset.type);
  if(key==='read'){
   const row=items.find(r=>r.id===b.dataset.id);if(!row)return;
   busy=true;
   try{const current=await request({op:'read',...ref(row)});if(b.isConnected&&permission())await openEditor(current)}
   catch(err){toast(err.message)}finally{busy=false}
  }
 });
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden&&editor&&!editor.viewing&&editor.typed>editor.saved)flush(editor).catch(()=>{});
 });
 window.addEventListener('beforeunload',ev=>{
  if(editor&&(editor.locked||editor.saved<editor.typed)){ev.preventDefault();ev.returnValue=''}
 });
 window.addEventListener('online',()=>{if(editor&&!editor.viewing&&editor.saved<editor.typed)flush(editor).catch(()=>{})});
 if('BroadcastChannel' in window){
  const changes=new BroadcastChannel('studio-script-sync');
  changes.onmessage=ev=>{if(ev.data==='logout'&&page==='forms'){if(editor)closeEditor();location.replace('/')}};
 }
 return view;
})();
