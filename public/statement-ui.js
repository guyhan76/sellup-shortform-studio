// Pricing editor. Contracted production quota and charge units can differ.
const slipKRW=n=>n==null?'':n.toLocaleString('ko-KR');
const slipDay=()=>new Date(Date.now()+32400000).toISOString().slice(0,10);
const slipMode=mode=>mode==='gross'?'부가세 포함':'부가세 별도';
const slipTotals=b=>`<div class="bill-totals">${[['공급가액',b.supply],['부가세',b.vat],['합계액',b.amount]].map(([k,v])=>`<div>${k}<strong>${money(v)}</strong></div>`).join('')}</div>`;
function contractPricing(c){
 const b=c.breakdown;
 if(!b)return `<div class="row"><span>합계액 ${money(c.amount)}</span><span class="small muted">기존 계약 · 품목 확인 필요</span></div>`;
 return `<div class="bill-list"><div class="muted small">단가 ${slipMode(b.mode)} · 단위 원</div>
 <div class="bill-scroll"><table><thead><tr><th>품명·규격</th><th>수량</th><th>단가</th><th>공급가액</th><th>부가세</th><th>합계액</th></tr></thead>
 <tbody>${b.items.map(i=>`<tr><td>${e(i.label)}${i.size?' · '+e(i.size):''}</td><td>${slipKRW(i.quantity)}${e(i.unit)}</td><td>${slipKRW(i.price)}</td><td>${slipKRW(i.supply)}</td><td>${slipKRW(i.vat)}</td><td>${slipKRW(i.amount)}</td></tr>`).join('')}</tbody></table></div>
 ${slipTotals(b)}${c.statementChanged?'<p class="small bill-alert">계약이 발급 후 변경됐습니다. 기존 명세서는 발급 당시 금액으로 보관됩니다.</p>':''}</div>`;
}
function billLine(row){
 const input=(label,k,max,type='text',min=0)=>`<label>${label}<input data-bill="${k}" type="${type}" value="${e(row[k])}" ${type==='text'?'maxlength="'+max+'"':'step="1" inputmode="numeric" min="'+min+'" max="'+max+'"'} ${k==='size'?'':'required'}></label>`;
 return `<div class="bill-line"><div class="bill-pair">${input('품명','label',48)}${input('규격 (선택)','size',20)}</div>
 <div class="bill-three">${input('수량','quantity',10000,'number',1)}${input('단위','unit',6)}${input('단가 (원)','price',1000000000,'number')}</div>
 <div class="row"><span class="small muted" data-bill-result></span><button type="button" class="linkbutton" data-drop-item>삭제</button></div></div>`;
}
function pricingForm(c,editing){
 const legacy=editing&&!c.breakdown;
 const qty=legacy&&(!c.quota||c.amount%c.quota)?1:c.quota||1;
 const b=c.breakdown||{mode:legacy?'gross':'net',items:[{label:'숏폼 콘텐츠 제작',size:'',quantity:qty,unit:legacy&&qty!==c.quota?'식':'편',price:legacy?c.amount/qty:''}]};
 return `<div class="span2 bill-editor"><div class="row"><b>청구 품목</b><select id="bill-mode" aria-label="단가 기준">${['net','gross'].map(m=>`<option value="${m}" ${m===b.mode?'selected':''}>단가 ${slipMode(m)}</option>`).join('')}</select></div>
 ${legacy?`<p class="small bill-alert">기존 합계액 ${money(c.amount)}을 유지했습니다. 저장 전 품명·수량·단가를 확인하세요.</p>`:''}
 ${c.statementCount?'<p class="small bill-alert">수정해도 이미 발급된 명세서는 바뀌지 않습니다.</p>':''}
 <div id="bill-lines">${b.items.map(billLine).join('')}</div>
 <button type="button" class="secondary tiny" id="bill-add">＋ 품목 추가</button>
 <div id="bill-total" aria-live="polite"></div>
 <div class="small muted" id="bill-policy"></div></div>`;
}
function collectPricing(form){
 const items=Array.from(form.querySelectorAll('.bill-line'),line=>Object.fromEntries(Array.from(line.querySelectorAll('[data-bill]'),input=>[input.dataset.bill,input.type==='number'?input.valueAsNumber:input.value])));
 return calculateStatement({mode:form.querySelector('#bill-mode').value,items});
}
function bindPricing(form,editing){
 const find=q=>form.querySelector(q),lines=find('#bill-lines'),quota=form.elements.quota;
 let independent=editing;
 function refreshPrices(){
  const rows=Array.from(lines.children);
  find('#bill-add').disabled=rows.length>=24;
  find('#bill-policy').textContent=find('#bill-mode').value==='net'?'공급가액 합계의 10%를 부가세로 계산합니다. 원 미만은 버립니다.':'합계액에서 공급가액을 역산해 원 단위로 반올림합니다. 차액은 부가세입니다.';
  rows.forEach(row=>{row.querySelector('[data-drop-item]').hidden=rows.length===1;row.querySelector('[data-bill-result]').textContent=''});
  try{
   const b=collectPricing(form);
   b.items.forEach((item,i)=>{rows[i].querySelector('[data-bill-result]').textContent='공급 '+money(item.supply)+' · 세액 '+money(item.vat)+' · 합계 '+money(item.amount)});
   find('#bill-total').innerHTML=slipTotals(b);
  }catch(err){find('#bill-total').innerHTML=`<p class="small muted">${e(err.message)}</p>`}
 }
 form.addEventListener('input',ev=>{
  if(ev.target.dataset.bill==='quantity'||ev.target.dataset.bill==='unit')independent=true;
  if(ev.target===quota&&!independent&&quota.valueAsNumber>0)find('[data-bill=quantity]').value=quota.value;
  if(ev.target===quota||ev.target.closest('.bill-editor'))refreshPrices();
 });
 form.elements.clientId.onchange=()=>{
  if(editing)return;
  const client=data.clients.find(x=>x.id===form.elements.clientId.value);
  if(client){quota.value=client.quota;if(!independent)find('[data-bill=quantity]').value=client.quota||1;refreshPrices()}
 };
 find('#bill-mode').onchange=refreshPrices;
 find('#bill-add').onclick=()=>{
  if(lines.children.length>=24)return;
  lines.insertAdjacentHTML('beforeend',billLine({label:'',size:'',quantity:1,unit:'식',price:''}));
  independent=true;refreshPrices();lines.lastElementChild.querySelector('input').focus();
 };
 lines.onclick=ev=>{if(ev.target.closest('[data-drop-item]')&&lines.children.length>1){ev.target.closest('.bill-line').remove();refreshPrices()}};
 refreshPrices();
}

function slipActions(c){
 const btn=(act,title)=>`<button type="button" class="secondary tiny" data-slip="${act}" data-id="${e(c.id)}">${title}</button>`;
 return btn('draft',c.statementCount?'명세서 재발급':'거래명세서 발급')+(c.statementCount?btn('history','발급 내역 '+c.statementCount+'건'):'');
}
const slipRequest=(c,op,body={})=>api('statements','POST',{...body,op,contractId:c.id,clientId:c.clientId});
const partyKeys=[['name','상호',100],['representative','대표자',50],['businessNo','사업자등록번호',12],['phone','전화번호',50],['businessType','업태',80],['industry','종목',80],['address','사업장 주소',300]];
function partyInputs(title,key,party){
 return `<div class="section-label span2">${title}</div>`+partyKeys.map(([k,label,max])=>{
  const req=k==='name'||key==='supplier'&&['representative','businessNo','address'].includes(k);
  return `<label class="${k==='address'?'span2':''}">${label}${req?' *':''}<input name="${key}_${k}" value="${e(party[k])}" maxlength="${max}" ${req?'required':''} ${k==='businessNo'?'placeholder="000-00-00000"':''}></label>`;
 }).join('');
}
function slipEditor(c,d){
 const readParty=(f,key)=>Object.fromEntries(partyKeys.map(([k])=>[k,f[key+'_'+k]]));
 modal('거래명세서 작성',`<div class="form-grid"><div class="span2"><b>${e(cn(c.clientId))} · ${e(c.month)}</b>${slipTotals(d.bill)}</div>
 ${field('거래일','tradeDate',d.tradeDate,'date','required max="'+d.issueDate+'"')}
 <div class="small muted">발급일<br>${e(d.issueDate)}</div>
 ${partyInputs('공급자','supplier',d.supplier)}
 <p class="small muted span2">공급자 정보는 발급 후 다음 명세서에 자동으로 채워집니다.</p>
 ${partyInputs('공급받는 자','recipient',d.recipient)}
 <div class="span2"><button type="button" class="linkbutton" id="bill-client">현재 거래처 정보 불러오기</button></div>
 <label class="span2">명세서 비고<input name="remarks" maxlength="180" value="${e(d.remarks)}" placeholder="인쇄할 내용만 입력하세요"></label>
 <p class="small muted span2">* 필수 입력 · 고객에게 자동 발송되지 않습니다.</p></div>`,async f=>{
  const fields={supplier:readParty(f,'supplier'),recipient:readParty(f,'recipient'),remarks:f.remarks,tradeDate:f.tradeDate,version:d.version,basis:d.basis};
  const preview=await slipRequest(c,'preview',fields);
  if(!$('#dlg').open||!$('#bill-client'))return false;
  $('#dlg').close();
  showSlip(preview,preview.reused?null:{c,fields,draft:{...d,...fields}});
  if(preview.reused)toast('동일한 명세서가 있어 기존 발급본을 열었습니다.');
  return false;
 },'미리보기');
 $('#bill-client').onclick=()=>{for(const [k] of partyKeys)$('#modal-form').elements['recipient_'+k].value=d.currentRecipient[k]||''};
}
async function slipHistory(c){
 const rows=await slipRequest(c,'history');
 modal('거래명세서 발급 내역',`<p>${e(cn(c.clientId))} · ${e(c.month)}</p><div class="stack">${rows.reverse().map((s,i)=>`<div class="bill-issued"><div><strong>${e(s.no)}</strong><p class="small muted">${e(s.date)} · ${money(s.amount)} · ${i?'이전 발급본':'최근 발급본'}</p></div>
 <button class="secondary tiny" type="button" data-slip="read" data-id="${e(c.id)}" data-no="${e(s.no)}">열기</button></div>`).join('')}</div>`);
}
document.addEventListener('click',async ev=>{
 const b=ev.target.closest('[data-slip]');
 if(!b||demo||data.user?.role!=='admin'||portalId)return;
 const c=data.contracts.find(x=>x.id===b.dataset.id);
 b.disabled=true;
 try{
  if(b.dataset.slip==='blank'){showSlip(null);return}
  if(!c)return;
  if(b.dataset.slip==='draft'){
   if(!c.breakdown){editContract(c.id);toast('품목과 단가를 확인하고 저장한 뒤 발급하세요.');return}
   const d=await slipRequest(c,'draft');if(b.isConnected)slipEditor(c,d);
  }else if(b.dataset.slip==='history')await slipHistory(c);
  else if(b.dataset.slip==='read'){
   const issued=await slipRequest(c,'read',{no:b.dataset.no});
   if(b.isConnected){$('#dlg').close();showSlip(issued)}
  }
 }catch(err){toast(err.message)}finally{b.disabled=false}
});

function slipParty(p,title){
 const cell=(k)=>`<td>${e(p?.[k])}</td>`;
 return `<table class="sl-party"><colgroup><col style="width:22%"><col style="width:32%"><col style="width:15%"><col style="width:31%"></colgroup>
 <thead><tr><th colspan="4">${title}</th></tr></thead><tbody>
 <tr><th>등록번호</th><td colspan="3"><b>${e(p?.businessNo)}</b></td></tr>
 <tr><th>상호</th>${cell('name')}<th>대표자</th>${cell('representative')}</tr>
 <tr><th>주소</th><td colspan="3">${e(p?.address)}</td></tr>
 <tr><th>업태</th>${cell('businessType')}<th>종목</th>${cell('industry')}</tr>
 <tr><th>전화번호</th><td colspan="3">${e(p?.phone)}</td></tr></tbody></table>`;
}
function slipPaper(s,copy,draft){
 const d=s?.document,b=d?.bill,lines=b?.items||[],per=6,count=Math.max(1,Math.ceil(lines.length/per));
 const total=b?money(b.amount):'금　　　　　　　　　원';
 const cells=i=>i?`<td>${e(i.label)}</td><td>${e(i.size)}</td><td>${slipKRW(i.quantity)} ${e(i.unit)}</td><td>${slipKRW(i.price)}</td><td>${slipKRW(i.supply)}</td><td>${slipKRW(i.vat)}</td><td>${slipKRW(i.amount)}</td>`:'<td></td>'.repeat(7);
 return Array.from({length:count},(_,n)=>{
  const list=lines.slice(n*per,n*per+per);
  const sum=k=>b?slipKRW(list.reduce((t,i)=>t+i[k],0)):'';
  const rows=Array.from({length:per},(_,j)=>`<tr><td>${n*per+j+1}</td>${cells(list[j])}</tr>`).join('');
  const parties=[d?.supplier,d?.recipient];
  const extended=parties.some(p=>p&&(p.name.length>28||p.address.length>64||p.industry.length>16||p.businessType.length>16||p.representative.length>12));
  return `<article class="sl-paper${extended?' sl-dense':''}">
   <header class="sl-head"><div><b>${draft?'미리보기 · 미발급':s?.older?'이전 발급본 · '+copy:copy}</b><h1>거래명세서</h1></div>
    <div class="sl-meta"><div>명세서 번호 <b>${e(s?.no||'　　　　　　　　　')}</b></div><div>발급일　${e(d?.issueDate||'　　　 년　 월　 일')}</div>
    <div>거래일　${e(d?.tradeDate||'　　　 년　 월　 일')}</div></div></header>
   <div class="sl-to"><strong>${e(d?.recipient.name||'　　　　　　　　　')} 귀중</strong><span>${d?e(d.month)+' 거래분':''}${d?.agreementNo?'　계약번호 '+e(d.agreementNo):''}</span></div>
   <div class="sl-parties">${slipParty(d?.supplier,'공급자')}${slipParty(d?.recipient,'공급받는 자')}</div>
   <div class="sl-grand"><b>합계액 <small>부가세 포함</small></b><strong>${total}</strong></div>
   <div class="sl-caption"><span>아래와 같이 거래 내역을 확인합니다.</span><span>단위 원${b?'　·　단가 '+slipMode(b.mode):''}</span></div>
   <table class="sl-items"><colgroup>${[4,20,10,9,13,15,13,16].map(w=>`<col style="width:${w}%">`).join('')}</colgroup>
    <thead><tr>${['순번','품명','규격','수량','단가','공급가액','부가세','합계액'].map(x=>`<th>${x}</th>`).join('')}</tr></thead>
    <tbody>${rows}</tbody><tfoot><tr><th colspan="5">${count>1?'이 페이지 소계':'합계'}</th><td>${sum('supply')}</td><td>${sum('vat')}</td><td>${sum('amount')}</td></tr></tfoot></table>
   <div class="sl-summary"><div>공급가액<b>${b?money(b.supply):'　　　원'}</b></div><div>부가세<b>${b?money(b.vat):'　　　원'}</b></div><div>총 합계액<b>${total}</b></div></div>
   <div class="sl-notes"><b>비고</b><span>${e(d?.remarks)}</span></div>
   <div class="sl-sign"><div>공급자 확인　　　　　　　　 (인)</div><div>인수자 확인　　　　　　　　 (인)</div></div>
   <footer><span>${d?e(d.supplier.name)+'　·　':''}거래 내역 확인용　·　세금계산서 별도</span><b>${n+1} / ${count}</b></footer>
  </article>`;
 }).join('');
}
// Use the actual rendered Korean font metrics. Long party names and item
// descriptions must stay on their own sheet, including multi-page copies.
function fitSlipPages(){
 const pages=$('#sl-pages');
 if(!pages)return;
 for(const sheet of pages.children){
  const height=sheet.offsetHeight,width=sheet.offsetWidth;
  if(!height||!width)continue;
  const scale=Math.min(1,width*293/210/height);
  sheet.style.setProperty('--sl-print-zoom',String(scale));
 }
}
function showSlip(s,pending=null){
 const draw=copy=>slipPaper(s,copy,!!pending);
 const initial='공급받는 자 보관용';
 $('#app').innerHTML=`<div class="sl-view"><div class="sl-toolbar"><div class="sl-buttons">
 <button class="secondary tiny" id="sl-back">← 돌아가기</button><strong>${pending?'발급 전 확인':s?'발급한 거래명세서':'거래명세서 빈 서식'}</strong></div>
 <div class="sl-buttons">${pending?`<button class="secondary tiny" id="sl-edit">정보 수정</button><button class="primary tiny" id="sl-confirm">${s.version>1?'새 버전 발급':'발급 확정'}</button>`:
 `<select aria-label="보관용 구분" id="sl-copy"><option>${initial}</option><option>공급자 보관용</option></select><button class="primary tiny" id="sl-print">인쇄 · PDF 저장</button>`}</div></div>
 <div id="sl-status" role="status">${pending?'발급 후에는 원본을 보관합니다. 고객에게 자동 발송되지 않습니다.':s?.older?'이전 발급본입니다. 최근 발급 내역을 확인하세요.':'A4 세로 · 인쇄 설정에서 머리글과 바닥글을 꺼 주세요.'}</div>
 <div class="sl-scroll"><div id="sl-pages">${draw(initial)}</div></div></div>`;
 window.scrollTo(0,0);
 fitSlipPages();
 document.fonts?.ready.then(fitSlipPages);
 $('#sl-back').onclick=()=>{render();window.scrollTo(0,0)};
 if(pending){
  const {c,draft,fields}=pending;
  $('#sl-edit').onclick=()=>{render();slipEditor(c,draft)};
  $('#sl-confirm').onclick=async ev=>{
   const btn=ev.currentTarget,status=$('#sl-status');
   btn.disabled=true;$('#sl-back').disabled=true;$('#sl-edit').disabled=true;
   try{
    const issued=await slipRequest(c,'issue',{...fields,proof:s.proof});
    if(!btn.isConnected)return;
    c.statementCount=issued.version;c.statementChanged=false;
    showSlip(issued);toast(issued.reused?'기존 발급본을 열었습니다.':'거래명세서를 발급했습니다.');
   }catch(err){
    status.textContent=err.message;btn.disabled=false;
    if(btn.isConnected){$('#sl-back').disabled=false;$('#sl-edit').disabled=false}
   }
  };
 }else{
  $('#sl-copy').onchange=ev=>{$('#sl-pages').innerHTML=draw(ev.target.value);fitSlipPages()};
  $('#sl-print').onclick=()=>{
   const title=document.title;
   document.title='거래명세서_'+(s?.no||'빈서식')+'_'+$('#sl-copy').value;
   try{window.print()}finally{document.title=title}
  };
 }
}
