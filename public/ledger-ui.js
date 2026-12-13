// The same period and roll-up feed both the dashboard and the searchable register.
const ledgerColumns=[
 ['managementNo','관리번호'],['name','거래처명'],['industry','업종'],['businessType','업태'],['specialty','세부 분야'],
 ['first','최초 계약일'],['contracts','계약 수','건'],['billed','누적 매출액','원'],['paid','실입금','원'],['balance','미수금','원'],
 ['contentCount','전체 콘텐츠','편'],['delivered','납품','편'],['units','계약 편수','편'],['reviews','검수 대기','편'],['supply','공급가액','원'],['vat','부가세','원'],['issued','명세서 발급','건'],
 ['status','상태'],['sales','영업담당자'],['manager','관리담당자'],['contactName','거래처 담당자'],['phone','연락처'],
 ['last','최근 계약일'],['months','월 계약 기록','건'],['files','서류','건'],['memo','기타 정보']
];
const ledgerGroups=[['label','구분'],['clients','거래처 수','곳'],...ledgerColumns.filter(c=>['contracts','billed','paid','balance','contentCount','delivered','units'].includes(c[0]))];
const ledgerMeasures={clients:'거래처 수',contracts:'계약 수',billed:'매출액',paid:'실입금',delivered:'납품 편수'};
const ledgerState={period:'all',month:'',measure:'clients',tab:'clients',sort:'managementNo',dir:'asc',filters:{},page:1};
const ledgerValue=(value,unit)=>typeof value==='number'?value.toLocaleString('ko-KR')+(unit||''):value||'—';
const ledgerCols=()=> (ledgerState.tab==='clients'?ledgerColumns:ledgerGroups).map(([k,label,unit])=>[k,k==='billed'&&ledgerState.period!=='all'?'매출액':k==='label'?ledgerMath.groupLabels[ledgerState.tab]:label,unit]);
function ledgerRows(){
 const s=ledgerState,current=koreanMonth(),end=s.period==='choice'?(s.month||current):current;
 const from=s.period==='all'?'':s.period==='year'?end.slice(0,4)+'-01':end;
 return ledgerMath.build(data,from,end);
}
const registerFields=(c)=>{
 const suggest=(label,k,examples)=>{const id='register-'+k;
  const values=new Set([...data.clients.map(x=>x[k]).filter(Boolean),...examples]);
  return field(label,k,c[k],'text','list="'+id+'" maxlength="80" autocomplete="off" placeholder="선택 또는 직접 입력"')+
   '<datalist id="'+id+'">'+[...values].map(x=>'<option value="'+e(x)+'"></option>').join('')+'</datalist>';
 };
 return `<div class="section-label span2">거래처 분류 <span class="client-private">${e(c.managementNo||'관리번호 자동 부여')}</span></div>
 ${field('사업자등록번호','businessNo',c.businessNo,'text','maxlength="12" placeholder="000-00-00000"')}
 ${field('대표자명','representative',c.representative,'text','maxlength="50"')}
 ${suggest('업종','industry',['병원','변호사','회계','세무','이사','피부관리','제조','유통','음식점','교육','숙박','인테리어','마케팅'])}
 ${suggest('업태','businessType',['보건업','서비스업','전문서비스업','운수업','제조업','도소매업','숙박 및 음식점업','교육서비스업','건설업'])}
 ${suggest('세부 분야','specialty',['피부과','성형외과','치과','피부관리','개인회생','세무기장','포장이사','기업이사'])}
 ${field('최초 계약일','firstContractOn',c.firstContractOn,'date')}
 ${field('거래처 담당자명','contactName',c.contactName,'text','maxlength="80"')}
 <div class="owner-help small muted">최초 계약일과 계약·정산에 기록한 계약일 중 가장 이른 날짜를 표시합니다.</div>
 <label class="span2">기타 정보 · 관리자 전용<textarea maxlength="1500" name="clientMemo" placeholder="계약 조건, 상담 내용, 주의 사항 등">${e(c.clientMemo)}</textarea></label>`;
};
function ledgerPeriod(){
 const s=ledgerState;
 return `<select aria-label="조회 기간" data-ledger-period>${[['all','누적 · 이번 달까지'],['year','올해 · 이번 달까지'],['current','이번 달'],['choice','월 선택']].map(([v,l])=>`<option value="${v}" ${v===s.period?'selected':''}>${l}</option>`).join('')}</select>
 ${s.period==='choice'?`<input type="month" aria-label="조회 월" data-ledger-month value="${e(s.month||koreanMonth())}">`:''}`;
}
function ledgerKpis(rows){
 const t=ledgerMath.totals(rows);
 const entries=[['거래처',t.clients,'곳'],['계약 수',t.contracts,'건'],[ledgerState.period==='all'?'누적 매출액':'매출액',t.billed,'원'],['실입금',t.paid,'원'],['미수금',t.balance,'원']];
 return `<div class="lg-kpis">${entries.map(([l,v,u])=>`<div><small>${l}</small><b>${ledgerValue(v,u)}</b></div>`).join('')}</div>`;
}
const ledgerScopeNote='매출은 계약월별 청구액 합계(부가세 포함) · 실입금은 해당 계약의 누적 수금액(취소 제외)';
function ledgerCriteria(rows){
 const n=ledgerMath.totals(rows).unlinked;
 return `<div class="lg-info">${ledgerScopeNote}<br>같은 거래처의 동일 계약번호는 1건으로 계산합니다. ${n?'번호 없는 월별 기록 '+n+'건은 각각 1건으로 포함했습니다.':'번호가 없으면 월별로 1건씩 계산합니다.'}</div>`;
}
function ledgerRankBox(rows,by){
 const grouped=by!=='clients',title=grouped?ledgerMath.groupLabels[by]:'거래처';
 const measure=!grouped&&ledgerState.measure==='clients'?'billed':ledgerState.measure;
 const unit=measure==='clients'?'곳':measure==='contracts'?'건':measure==='delivered'?'편':'원';
 const pool=grouped?ledgerMath.group(rows,by).filter(g=>g.id):rows;
 const values=ledgerMath.sort(pool.filter(x=>x[measure]>0),measure,'desc').slice(0,5);
 const ranks=ledgerMath.ranks(values,measure);
 const all=`<button class="linkbutton" aria-label="${title}별 ${ledgerMeasures[measure]} 전체 보기" data-lg="open" data-tab="${by}" data-metric="${measure}">전체 보기 ↗</button>`;
 const line=row=>`<button class="lg-rank" data-lg="${grouped?'drill':'detail'}" data-key="${by}" data-value="${e(row.id)}">
   <span class="lg-place">${ranks.get(row.id)}</span><span class="lg-title">${e(grouped?row.label:row.name)}</span>
   <strong>${ledgerValue(row[measure],unit)}</strong><span class="lg-bar"><i style="width:${Math.max(.5,100*row[measure]/values[0][measure])}%"></i></span></button>`;
 return `<div class="lg-box"><div class="row"><h3>${title}별 ${ledgerMeasures[measure]}</h3>${all}</div>
  ${values.map(line).join('')||`<p class="lg-empty">${grouped&&!pool.length?'거래처에서 '+title+'을 입력해 주세요.':'집계할 '+ledgerMeasures[measure]+' 기록이 없습니다.'}</p>`}</div>`;
}
function insightsMarkup(){
 const rows=ledgerRows(),missing=rows.filter(x=>!x.industry||!x.businessType).length;
 return `<section class="panel lg-panel" id="business-insights">
  <div class="lg-heading"><h2>거래처 분석</h2><div class="lg-tools">${ledgerPeriod()}
  <select aria-label="순위 기준" data-lg-measure>${Object.entries(ledgerMeasures).map(([k,l])=>`<option value="${k}" ${ledgerState.measure===k?'selected':''}>${l} 순</option>`).join('')}</select>
  <button class="primary tiny" data-lg="open">거래처 관리대장 ↗</button></div></div>
  ${ledgerKpis(rows)}
  <div class="lg-boxes">${ledgerRankBox(rows,'industry')}${ledgerRankBox(rows,'businessType')}${ledgerRankBox(rows,'specialty')}${ledgerRankBox(rows,'clients')}</div>
  ${missing?`<button class="linkbutton lg-fix" data-lg="missing">업종·업태 입력 필요 ${missing}곳 →</button>`:''}
  <div class="lg-info">상위 5개 · 미분류 제외 · 거래처 수는 전체 등록 기준</div>
  ${ledgerCriteria(rows)}</section>`;
}
function ledgerTab(tab,metric){
 const s=ledgerState;
 s.tab=tab;s.sort=metric||(tab==='clients'?'managementNo':'clients');
 s.dir=s.sort==='managementNo'?'asc':'desc';s.page=1;
}
function openLedger(tab='clients',metric,filters={}){
 ledgerState.filters=filters;ledgerTab(tab,metric);
 navigate('register');
}
function ledgerFilters(rows){
 const f=ledgerState.filters;
 function menu(k,label,items){
  return `<select data-lg-filter="${k}" aria-label="${label} 필터"><option value="">${label} 전체</option>${items.map(([v,l])=>`<option value="${e(v)}" ${f[k]===v?'selected':''}>${e(l)}</option>`).join('')}</select>`;
 }
 const names={...ledgerMath.groupLabels,sales:'영업담당자',manager:'관리담당자'};
 const menus=Object.entries(names).map(([k,label])=>{
  const values=new Map(rows.filter(row=>row[k]).map(row=>['v:'+ledgerMath.key(row[k]),row[k]]));
  if(rows.some(row=>!row[k]))values.set('missing','미입력');
  if(f[k]&&!values.has(f[k]))values.set(f[k],f[k]==='missing'?'미입력':f[k].slice(2));
  return menu(k,label,[...values].sort((a,b)=>ledgerMath.collator.compare(a[1],b[1])));
 }).join('');
 return `<div class="lg-filters"><input type="search" id="lg-search" aria-label="대장 검색" placeholder="거래처명, 번호, 담당자, 콘텐츠 검색" value="${e(f.query)}">
 ${menus}${menu('status','상태',[['진행 중','진행 중'],['종료','종료']])}
 ${menu('gap','조건',[['signed','계약 있음'],['missing','계약 미등록'],['unpaid','미수금 있음'],['classification','업종·업태 미입력'],['first','계약일 미입력'],['files','서류 없음']])}
 <button data-lg="reset" class="secondary tiny">초기화</button></div>`;
}
function ledgerView(){
 const s=ledgerState;
 return `<div class="pagehead"><div><h1>거래처 관리대장</h1><p>거래처명을 누르면 계약·콘텐츠·서류를 함께 확인할 수 있습니다.</p></div>
 <div class="lg-tools">${button('거래처 목록','team-back','secondary tiny')}${button('거래처 등록','new-client','primary tiny')}</div></div>
 <section class="panel lg-panel"><div class="lg-heading"><div class="lg-tabs">
 ${Object.entries({clients:'거래처별',industry:'업종별',businessType:'업태별',specialty:'세부 분야별'}).map(([k,l])=>`<button class="${s.tab===k?'primary':'secondary'} tiny" aria-pressed="${s.tab===k}" data-lg="tab" data-tab="${k}">${l}</button>`).join('')}</div>
 <div class="lg-tools">${ledgerPeriod()}<button data-lg="csv" class="secondary tiny">CSV 저장</button></div></div>
 ${ledgerFilters(ledgerRows())}
 <div id="lg-result">${ledgerResults()}</div></section>`;
}
function ledgerSlice(){
 const s=ledgerState,rows=ledgerMath.filter(ledgerRows(),s.filters),isClient=s.tab==='clients';
 const list=isClient?rows:ledgerMath.group(rows,s.tab);
 const ranked=ledgerMeasures[s.sort]?s.sort:'billed';
 const ranks=ledgerMath.ranks(isClient?list:list.filter(row=>row.id),ranked);
 return {rows,list:ledgerMath.sort(list,s.sort,s.dir),ranks,ranked,isClient};
}
function ledgerResults(){
 const s=ledgerState,{rows,list,ranks,ranked,isClient}=ledgerSlice(),cols=ledgerCols(),per=30;
 const max=Math.max(1,Math.ceil(list.length/per));
 s.page=Math.min(s.page,max);
 const offset=(s.page-1)*per;
 const labelFor=key=>cols.find(c=>c[0]===key)?.[1];
 const header=([k,label,unit])=>{
  const active=s.sort===k;
  return `<th scope="col" class="${unit?'lg-number':''}" aria-sort="${active?(s.dir==='asc'?'ascending':'descending'):'none'}"><button data-lg="sort" data-key="${k}">${label} <span>${active?(s.dir==='asc'?'↑':'↓'):'↕'}</span></button></th>`;
 };
 function cell(row,[key,label,unit]){
  const text=e(ledgerValue(row[key],unit));
  if(key==='name'||key==='label'){
   const rank=ranks.get(row.id);
   const badge=rank?`<small class="lg-position">${ledgerMeasures[ranked]} ${rank}위</small>`:'';
   return `<td class="lg-name"><button data-lg="${isClient?'detail':'drill'}" data-key="${s.tab}" data-value="${e(row.id)}">${text}</button>${badge}</td>`;
  }
  if(key==='contentCount'&&isClient)return `<td class="lg-number"><button class="linkbutton" data-lg="contents" data-value="${e(row.id)}">${text}</button></td>`;
  if(key==='files'&&isClient)return `<td class="lg-number"><a href="${filesLink(row.id)}">${text}</a></td>`;
  return `<td class="${unit?'lg-number ':''}${key==='billed'?'lg-sales':''}"><span class="lg-clip" title="${text}">${text}</span></td>`;
 }
 const renderRow=(row,i)=>`<tr><td>${offset+i+1}</td>${cols.map(c=>cell(row,c)).join('')}</tr>`;
 return `${ledgerKpis(rows)}
 <div class="lg-heading"><strong>${isClient?'조회 결과':'분류별 합계'} ${list.length}${isClient?'곳':'개'}</strong>
 <div class="lg-tools"><select aria-label="정렬 항목" id="lg-sort">${cols.map(([k,l])=>`<option value="${k}" ${s.sort===k?'selected':''}>${l} 순</option>`).join('')}</select>
 <button class="secondary tiny" data-lg="direction">${s.dir==='asc'?'오름차순 ↑':'내림차순 ↓'}</button></div></div>
 ${list.length?`<div class="lg-scroll" tabindex="0" role="region" aria-label="거래처 통합 표"><table class="lg-table ${isClient?'lg-clients':''}">
 <thead><tr><th scope="col">목록번호</th>${cols.map(header).join('')}</tr></thead>
 <tbody>${list.slice(offset,offset+per).map(renderRow).join('')}</tbody></table></div>`:'<div class="empty">조회 조건에 맞는 거래처가 없습니다.</div>'}
 <div class="lg-heading"><span class="muted small">${e(labelFor(s.sort))} ${s.dir==='asc'?'오름':'내림'}차순 · 좌우로 스크롤해 더 보기</span>
 ${max>1?`<div class="lg-tools"><button class="secondary tiny" data-lg="prev" ${s.page===1?'disabled':''}>이전</button>${s.page} / ${max}<button class="secondary tiny" data-lg="next" ${s.page===max?'disabled':''}>다음</button></div>`:''}</div>
 ${ledgerCriteria(rows)}
 <div class="lg-info">거래처 수·담당자·전체 콘텐츠·검수 대기는 현재 기준입니다. 납품은 선택 기간의 실제 납품일 기준입니다.</div>`;
}
function exportLedger(){
 const {list,ranks,ranked}=ledgerSlice(),columns=ledgerCols();
 if(!list.length){toast('저장할 결과가 없습니다.');return}
 const csv=ledgerMath.csv(['목록번호',...columns.map(c=>c[1]),ledgerMeasures[ranked]+' 순위'],
  list.map((r,i)=>[i+1,...columns.map(c=>r[c[0]]),ranks.get(r.id)||'']));
 const href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8;'}));
 const a=document.createElement('a');a.download='거래처관리대장_'+(ledgerMath.groupLabels[ledgerState.tab]||'거래처')+'_'+(ledgerState.period==='choice'?ledgerState.month:ledgerState.period+'_'+koreanMonth())+'.csv';
 a.href=href;a.click();setTimeout(()=>URL.revokeObjectURL(href),2000);
}
function ledgerDetail(id){
 const c=data.clients.find(x=>x.id===id),row=ledgerRows().find(x=>x.id===id);
 if(!c||!row)return;
 const items=data.contents.filter(x=>x.clientId===id);
 const contracts=(data.contracts||[]).filter(x=>x.clientId===id).sort((a,b)=>b.month.localeCompare(a.month));
 const info=(label,val)=>`<div><small>${label}</small><div>${e(val||'—')}</div></div>`;
 const vals=Object.entries(c.fileCounts||{}).map(([k,n])=>({business:'사업자등록증',proposal:'제안서',quote:'견적서',contract:'계약서'}[k]||'')+' '+n+'건').join(' · ');
 modal('거래처 상세',`<div class="stack lg-details"><div class="row"><h2>${e(c.name)}</h2>${tag(row.status)}</div>
 <p class="muted small">${e(row.managementNo)} · ${e([c.industry,c.businessType,c.specialty].filter(Boolean).join(' / ')||'분류 미입력')}</p>
 <div class="lg-tools">${button('정보 수정','edit-client','secondary tiny','data-id="'+e(id)+'"')}
 <button type="button" class="secondary tiny" data-lg="contract" data-value="${e(id)}">월 계약 등록</button>
 <button type="button" class="secondary tiny" data-forms-for="${e(id)}">서식자료</button><a class="secondary tiny" href="${filesLink(id)}">서류 관리 ↗</a></div>
 <div class="lg-grid">
 ${info('영업담당자',row.sales)}${info('관리담당자',row.manager)}
 ${info('최초 계약일',row.first)}${info('최근 계약일',row.last)}
 ${info('사업자등록번호',c.businessNo)}${info('대표자명',c.representative)}
 ${info('거래처 담당자',c.contactName)}${info('담당자 연락처',c.contactPhone)}
 ${info('회사 전화번호',c.companyPhone)}${info('카카오톡 ID',c.kakaoId)}
 ${info('고객 이메일',c.email)}${info('세금계산서 이메일',c.taxInvoiceEmail)}</div>
 ${info('회사 주소',c.companyAddress)}${info('기타 정보',c.clientMemo)}${info('관리서류',vals)}
 <details open><summary>전체 월 계약 기록 ${contracts.length}건</summary>
 ${contracts.map(t=>`<div class="lg-item"><b>${e(t.month)} · ${money(t.amount)}</b><p>${e(t.agreementNo||'계약번호 미입력')} · ${e(t.contractDate||'계약일 미입력')} · ${t.quota}편 · 미수 ${money(t.balance)}</p>
 ${button('계약 수정','edit-contract','linkbutton','data-id="'+e(t.id)+'"')} ${slipActions(t)}</div>`).join('')||'<p class="lg-info">월 계약을 등록하면 매출과 입금액이 집계됩니다.</p>'}</details>
 <div class="row"><b>전체 콘텐츠 ${items.length}편</b><button type="button" class="linkbutton" data-lg="contents" data-value="${e(id)}">콘텐츠 보기 →</button></div>
 ${items.slice(0,5).map(x=>`<div class="lg-item">${tag(x.stage)} ${e(x.title)}<p>${e(x.type)} · ${x.deliveredOn?'납품 '+e(x.deliveredOn):x.due?'예정 '+e(x.due):'일정 미정'}</p></div>`).join('')}</div>`);
}
function updateLedger(){
 if($('#lg-result'))$('#lg-result').innerHTML=ledgerResults();
}
document.addEventListener('input',ev=>{
 if(ev.target.id!=='lg-search'||page!=='register')return;
 ledgerState.filters.query=ev.target.value;ledgerState.page=1;updateLedger();
});
document.addEventListener('change',ev=>{
 if(data.user?.role!=='admin'||portalId||demo)return;
 const el=ev.target,s=ledgerState;
 if(el.hasAttribute('data-ledger-period'))s.period=el.value;
 else if(el.hasAttribute('data-ledger-month'))s.month=/^\d{4}-\d\d$/.test(el.value)?el.value:koreanMonth();
 else if(el.hasAttribute('data-lg-measure'))s.measure=el.value;
 else if(el.dataset.lgFilter){s.filters[el.dataset.lgFilter]=el.value;s.page=1;updateLedger();return}
 else if(el.id==='lg-sort'){s.sort=el.value;s.dir=ledgerCols().find(x=>x[0]===s.sort)?.[2]?'desc':'asc';s.page=1;updateLedger();return}
 else return;
 if(s.period==='choice'&&!s.month)s.month=koreanMonth();
 s.page=1;render();
});
document.addEventListener('click',ev=>{
 const el=ev.target.closest('[data-lg]');
 if(!el||demo||portalId||data.user?.role!=='admin')return;
 const {lg,tab,metric,key,value}=el.dataset,s=ledgerState;
 switch(lg){
  case 'open':openLedger(tab,metric);return;
  case 'missing':openLedger('clients','managementNo',{gap:'classification'});return;
  case 'drill':openLedger('clients',page==='dashboard'?(s.measure==='clients'?'billed':s.measure):(s.sort!=='clients'&&ledgerMeasures[s.sort]?s.sort:'billed'),{...(page==='register'?s.filters:{}),[key]:value?'v:'+value:'missing'});return;
  case 'tab':ledgerTab(tab);render();return;
  case 'reset':s.filters={};s.period='all';ledgerTab(s.tab);render();return;
  case 'sort':s.dir=s.sort===key?(s.dir==='asc'?'desc':'asc'):ledgerCols().find(x=>x[0]===key)?.[2]?'desc':'asc';s.sort=key;s.page=1;break;
  case 'direction':s.dir=s.dir==='asc'?'desc':'asc';s.page=1;break;
  case 'next':s.page++;break;
  case 'prev':s.page=Math.max(1,s.page-1);break;
  case 'detail':ledgerDetail(value);return;
  case 'contents':$('#dlg').close();navigate('contents');filterClient=value;render();return;
  case 'contract':$('#dlg').close();editContract(null,value);return;
  case 'csv':exportLedger();return;
  default:return;
 }
 const left=$('.lg-scroll')?.scrollLeft||0;updateLedger();
 if($('.lg-scroll'))$('.lg-scroll').scrollLeft=left;
});
