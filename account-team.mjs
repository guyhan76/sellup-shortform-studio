// Staff labels are internal reporting dimensions. They never confer login privileges.
const start='2026-12';
export const currentMonth=()=>new Date(Date.now()+32400000).toISOString().slice(0,7);
const validMonth=m=>typeof m==='string'&&/^\d{4}-(0[1-9]|1[012])$/.test(m);
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
const representative=month=>({month,sales:'대표이사',manager:'대표이사'});
export const timeline=client=>client?.teamHistory||[representative(client?start:currentMonth())];
export function teamAt(history,month){
 let selected={month:'',sales:'',manager:''};
 for(const change of history)if(change.month<=month&&change.month>=selected.month)selected=change;
 return selected;
}
function person(v){
 if(typeof v!=='string'||v.length>60||/[\u0000-\u001f\u007f]/.test(v))fail('담당자 이름은 60자 이내로 입력하세요.');
 return v.trim().normalize('NFC').replace(/\s+/g,' ');
}
export function updateTeam(old,change){
 const history=timeline(old);
 if(change===undefined)return history;
 if(!change||!validMonth(change.month)||change.month<currentMonth())fail('담당자 적용월은 이번 달부터 선택하세요.');
 if(old&&change.version!==history.length)fail('담당자 정보가 변경되었습니다. 새로고침 후 다시 확인하세요.',409);
 const next={month:change.month,sales:person(change.sales),manager:person(change.manager)};
 const curr=teamAt(history,change.month);
 if(next.sales===curr.sales&&next.manager===curr.manager)return history;
 const previous=!old&&next.month===currentMonth()?[]:history;
 return [...previous,{...next,ts:Date.now()}];
}
function summarize(rows,key){
 const groups=new Map();
 for(const row of rows){
  const name=row[key];
  const group=groups.get(name)||{name,count:0,contracts:0,amount:0,paid:0,balance:0,quota:0,delivered:0};
  group.count++;
  if(row.contracted)group.contracts++;
  for(const metric of ['amount','paid','balance','quota','delivered'])group[metric]+=row[metric];
  groups.set(name,group);
 }
 const order=key==='sales'?'amount':'delivered';
 return [...groups.values()].sort((a,b)=>b[order]-a[order]||a.name.localeCompare(b.name,'ko'));
}
// Contract amounts and non-voided receipts refer to the same contract month.
// Deliveries use their immutable actual date, including those without a contract.
export function teamReport({clients,contracts,contents},month){
 if(!validMonth(month))fail('조회 월을 확인하세요.');
 const byClient=new Map(contracts.filter(c=>c.month===month).map(c=>[c.clientId,c]));
 const delivered=new Map();
 for(const item of contents)if(item.deliveredOn?.startsWith(month+'-'))delivered.set(item.clientId,(delivered.get(item.clientId)||0)+1);
 const rows=[];
 for(const c of clients){
  const contract=byClient.get(c.id),done=delivered.get(c.id)||0;
  const team=teamAt(timeline(c),month);
  if(!contract&&!done&&(!c.active||!team.month))continue;
  rows.push({id:c.id,name:c.name,sales:team.sales,manager:team.manager,
   amount:contract?.amount||0,paid:contract?.paid||0,balance:contract?.balance||0,
   contracted:!!contract,quota:contract?.quota||0,delivered:done});
 }
 return {month,rows,sales:summarize(rows,'sales'),managers:summarize(rows,'manager')};
}
