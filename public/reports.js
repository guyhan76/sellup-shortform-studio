import {$,api,node,options,show,busy} from './studio-common.js';
const nf=new Intl.NumberFormat('ko-KR');
const metricNames={views:'조회수',impressions:'노출수',starts:'재생 시작',threeSeconds:'3초 이상 재생',completes:'완료 재생',likes:'좋아요',comments:'댓글',saves:'저장',shares:'공유',clicks:'클릭',inquiries:'문의',orders:'주문',newCustomers:'신규 고객',spend:'광고비 (원)',revenue:'매출 (원)'};
let latestReport=null;
const fmt=v=>v==null?'미측정':nf.format(v);
function stat(label,v,cover){const d=node('div',null,'stat');d.append(node('span',label),node('strong',v),node('span',cover));return d}
async function load(){
 const month=$('reportMonth').value,clientId=$('reportClient').value;
 const r=await api('performance-report?'+new URLSearchParams({month,clientId}));
 latestReport=r;
 const m=$('metrics');
 m.replaceChildren(
  ...['views','clicks','inquiries','orders','saves','comments'].map(k=>stat(metricNames[k],fmt(r.summary[k]),`${r.coverage[k].reported}/${r.count}개 기록`)),
  ...Object.entries({retention3s:'3초 유지율',completion:'완료율',ctr:'클릭률',cac:'신규 고객 획득비',roas:'광고비 대비 매출'}).map(([k,t])=>{
   const a=r.ratios[k];
   return stat(t,a.value==null?'미측정':fmt(a.value)+(k==='cac'?'원':k==='roas'?'배':'%'),`${a.reported}/${r.count}개 기록`);
  })
 );
 $('reportRows').replaceChildren(...r.rows.map(x=>{
  const tr=node('tr');
  for(const t of [x.title,x.platform,fmt(x.views),fmt(x.clicks),fmt(x.inquiries),fmt(x.orders),x.source==='export'?'내보내기 자료':'직접 입력'])tr.append(node('td',t));
  return tr;
 }));
 $('insight').textContent=!r.count?'등록된 성과가 없습니다.':`총 ${r.count}개 콘텐츠·플랫폼 기록. 조회수는 노출·시청 지표이며 매출 전환의 증거가 아닙니다. 클릭·문의·주문과 같은 기간의 광고비를 함께 확인하세요. 일부만 보고된 지표는 보고 범위가 표시됩니다.`;
}

function enableRecording(state,month){
 const form=$('metricForm');
 form.elements.month.value=month;
 options($('metricContent'),state.contents.filter(c=>['납품 완료','게시 완료'].includes(c.stage)&&c.published)
  .map(c=>[c.id,`${state.clients.find(x=>x.id===c.clientId)?.name||''} · ${c.title}`]));
 for(const [k,t] of Object.entries(metricNames)){
  const label=node('label',t),i=node('input');
  i.name=k;i.type='number';i.min='0';i.max='1000000000000';i.step='1';i.placeholder='미측정';
  label.append(i);$('metricInputs').append(label);
 }
 form.addEventListener('submit',e=>{
  e.preventDefault();
  busy(e.submitter,async()=>{
   const f=Object.fromEntries(new FormData(form));
   f.shared=f.shared==='on';
   for(const k of Object.keys(metricNames))f[k]=f[k]===''?null:Number(f[k]);
   if(latestReport?.rows.some(r=>r.contentId===f.contentId&&r.platform===f.platform&&r.month===f.month)&&!confirm('기존 같은 월 성과를 정정하시겠습니까?'))return;
   await api('performance',f);
   $('reportMonth').value=f.month;await load();show('성과 기록을 저장했습니다.');
  });
 });
 form.hidden=false;
}

async function init(){
 const state=await api('state');
 const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit'}).format(new Date());
 $('reportMonth').value=month;
 if(state.user.role==='admin'){
  options($('reportClient'),[['','전체 거래처'],...state.clients.map(c=>[c.id,c.name])]);
  enableRecording(state,month);
 }else{
  options($('reportClient'),[[state.user.clientId,state.clients[0]?.name||'내 거래처']]);
  $('title').textContent='월간 성과 보고서';
  $('intro').hidden=false;$('clientFilterLabel').hidden=true;
  $('metricForm').remove();
 }
 $('loadReport').addEventListener('click',()=>busy($('loadReport'),load));
 $('printReport').addEventListener('click',()=>window.print());
 $('reports').hidden=false;
 await load();
}
init().catch(show);
