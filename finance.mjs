import {calculateStatement} from './public/statement-math.mjs';
import {publicSummary} from './statements.mjs';
// Monthly contracts and an append-only manual receipt ledger. No payment processing.
const integer=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const idOK=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v);
const monthOK=v=>typeof v==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(v);
const dateOK=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
function assert(v,msg,status=400){if(!v)throw Object.assign(Error(msg),{status})}
function text(v,max){assert(v==null||typeof v==='string','문자열을 입력하세요.');const s=(v||'').trim();assert(s.length<=max,'입력 길이를 줄여 주세요.');return s}
const load=r=>JSON.parse(r.payload);
const completed=c=>['납품 완료','게시 완료'].includes(c.stage);
export function deliveryDate(f,old,c){
 // Existing delivered items without actual dates stay uncounted until corrected.
 const date=Object.hasOwn(f,'deliveredOn')?text(f.deliveredOn,10):(old?.deliveredOn||'');
 if(old?.deliveredOn){assert(old.deliveredOn===date,'기록된 납품일은 변경할 수 없습니다. 관리자 이력 정정 절차가 필요합니다.',409);return date;}
 if(date){assert(dateOK(date),'실제 납품일을 확인하세요.');assert(date<=new Date(Date.now()+9*3600000).toISOString().slice(0,10),'미래 납품일은 기록할 수 없습니다.');assert(completed(c)&&c.final,'실제 납품일은 납품 완료 상태와 완성본 링크가 필요합니다.');}
 return date;
}
export function summarizeContract(c,receipts,contents){
 const ledger=receipts.filter(p=>p.contractId===c.id),voided=new Set(ledger.filter(p=>p.kind==='void').map(p=>p.ref));
 const paid=ledger.filter(p=>p.kind==='receipt'&&!voided.has(p.id)).reduce((s,p)=>s+p.amount,0);
 const delivered=contents.filter(x=>x.clientId===c.clientId&&dateOK(x.deliveredOn)&&x.deliveredOn.startsWith(c.month+'-')).length;
 return {...c,paid,balance:c.amount-paid,delivered,remaining:Math.max(0,c.quota-delivered),excess:Math.max(0,delivered-c.quota),status:paid===c.amount?'완납':paid?'부분 입금':'미입금'};
}
async function readRows(db,table,clientId){return (clientId?await db.prepare(`SELECT payload FROM ${table} WHERE client_id=? ORDER BY created DESC`).all(clientId):await db.prepare(`SELECT payload FROM ${table} ORDER BY created DESC`).all()).map(load)}
export async function financeState(db,u,contents){
 const admin=u.role==='admin',contracts=await readRows(db,'contracts',admin?null:u.clientId),payments=await readRows(db,'payments',admin?null:u.clientId);
 // Customer totals count only content actually shared with that customer; internal ledger never leaves server.
 const summaries=contracts.filter(c=>admin||c.shared).map(c=>summarizeContract(c,payments,contents));
 return {contracts:admin?summaries.map(publicSummary):summaries.map(({id,clientId,month,quota,amount,due,paid,balance,delivered,remaining,excess,status,shared})=>({id,clientId,month,quota,amount,due,paid,balance,delivered,remaining,excess,status,shared})),payments:admin?payments:[]};
}
export async function financeAction(db,action,f,u,audit){
 assert(u.role==='admin','관리자 권한이 필요합니다.',403);
 assert(idOK(f.id),'잘못된 ID입니다.');
 if(action==='contracts'){
  assert(idOK(f.clientId)&&monthOK(f.month),'거래처와 계약월을 확인하세요.');assert(integer(f.quota,0,10000)&&integer(f.amount,0,1000000000),'편수와 원화 금액을 확인하세요.');assert(dateOK(f.due),'결제 예정일을 입력하세요.');assert(typeof f.shared==='boolean','공유 여부를 확인하세요.');
  assert(await db.prepare('SELECT id FROM clients WHERE id=?').get(f.clientId),'거래처가 존재하지 않습니다.');
  const row=await db.prepare('SELECT payload FROM contracts WHERE id=?').get(f.id),old=row?load(row):null;
  assert(!old||(old.clientId===f.clientId&&old.month===f.month),'기존 계약의 거래처와 계약월은 변경할 수 없습니다.',409);
  const duplicate=await db.prepare('SELECT id FROM contracts WHERE client_id=? AND month=?').get(f.clientId,f.month);assert(!duplicate||duplicate.id===f.id,'이미 해당 월의 계약이 있습니다.',409);
  const contractDate=text(f.contractDate??old?.contractDate,10);
  assert(!contractDate||dateOK(contractDate),'계약일을 확인하세요.');
  const agreementNo=text(f.agreementNo??old?.agreementNo,80).normalize('NFC');
  const c={id:f.id,clientId:f.clientId,month:f.month,quota:f.quota,amount:f.amount,due:f.due,shared:f.shared,note:text(f.note,2000),contractDate,agreementNo};
  if(f.breakdown!==undefined){
   c.breakdown=calculateStatement(f.breakdown);
   assert(c.breakdown.amount===f.amount,'합계액이 품목 계산과 일치하지 않습니다. 금액을 다시 확인하세요.',409);
  }else if(old?.breakdown){
   assert(old.amount===f.amount,'품목이 있는 계약은 단가와 수량을 함께 수정하세요.',409);
   c.breakdown=old.breakdown;
  }
  if(old?.issuedStatements)c.issuedStatements=old.issuedStatements;
  const ledger=await readRows(db,'payments',f.clientId);assert(summarizeContract(c,ledger,[]).balance>=0,'입금 합계보다 낮은 계약 금액으로 변경할 수 없습니다.',409);
  await db.prepare('INSERT INTO contracts(id,client_id,month,payload,created) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(c.id,c.clientId,c.month,JSON.stringify(c),Date.now());await audit(u,old?'update_contract':'create_contract',c.id);return publicSummary(c);
 }
 assert(idOK(f.contractId),'계약을 선택하세요.');const cr=await db.prepare('SELECT payload FROM contracts WHERE id=?').get(f.contractId);assert(cr,'계약을 찾을 수 없습니다.',404);const c=load(cr);
 const existing=await db.prepare('SELECT payload FROM payments WHERE id=?').get(f.id);const ledger=await readRows(db,'payments',c.clientId);
 let p;
 if(action==='payments'){
  assert(integer(f.amount,1,1000000000)&&dateOK(f.date)&&f.date<=new Date(Date.now()+9*3600000).toISOString().slice(0,10),'입금액과 실제 입금일을 확인하세요.');assert(['계좌이체','카드','기타'].includes(f.method),'결제 수단을 확인하세요.');
  p={id:f.id,clientId:c.clientId,contractId:c.id,kind:'receipt',amount:f.amount,date:f.date,method:f.method,note:text(f.note,1000)};
 }else if(action==='payment-void'){
  assert(idOK(f.ref),'취소할 입금을 선택하세요.');const original=ledger.find(x=>x.id===f.ref&&x.contractId===c.id&&x.kind==='receipt');assert(original,'입금 기록을 찾을 수 없습니다.',404);const note=text(f.note,1000);assert(note,'정정 사유를 입력하세요.');
  p={id:f.id,clientId:c.clientId,contractId:c.id,kind:'void',ref:f.ref,amount:original.amount,note};
 }else assert(false,'지원하지 않는 요청입니다.',404);
 if(existing){assert(JSON.stringify(load(existing))===JSON.stringify(p),'이미 사용된 기록 ID입니다.',409);return p;}
 if(p.kind==='receipt')assert(p.amount<=summarizeContract(c,ledger,[]).balance,'미수금보다 많은 입금을 등록할 수 없습니다.',409);
 else assert(!ledger.some(x=>x.kind==='void'&&x.ref===p.ref),'이미 정정된 입금입니다.',409);
 await db.prepare('INSERT INTO payments(id,client_id,contract_id,payload,created) VALUES(?,?,?,?,?)').run(p.id,p.clientId,p.contractId,JSON.stringify(p),Date.now());await audit(u,p.kind==='receipt'?'record_payment':'void_payment',p.id);return p;
}
