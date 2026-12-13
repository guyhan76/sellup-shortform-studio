import {createHash} from 'node:crypto';
import {calculateStatement} from './public/statement-math.mjs';

const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const currentDay=()=>new Date(Date.now()+32400000).toISOString().slice(0,10);
const requireValue=(ok,msg,status=400)=>{if(!ok)throw Object.assign(new Error(msg),{status})};

export function businessNumber(value){
 const raw=value??'';
 requireValue(typeof raw==='string'&&raw.length<=20,'사업자등록번호를 확인하세요.');
 const n=raw.trim();
 if(!n)return '';
 requireValue(/^\d{3}-?\d{2}-?\d{5}$/.test(n),'사업자등록번호는 숫자 10자리로 입력하세요.');
 return n.replace(/-/g,'').replace(/^(\d{3})(\d{2})(\d{5})$/,'$1-$2-$3');
}
function party(p,txt,seller){
 requireValue(p&&typeof p==='object','공급자와 공급받는 자를 확인하세요.');
 const result={name:txt(p.name,100),businessNo:businessNumber(p.businessNo),representative:txt(p.representative,50),
  address:txt(p.address,300),businessType:txt(p.businessType,80),industry:txt(p.industry,80),phone:txt(p.phone,50)};
 requireValue(result.name,'상호를 입력하세요.');
 requireValue(!seller||result.businessNo&&result.representative&&result.address,'공급자 사업자등록번호, 대표자, 주소를 입력하세요.');
 for(const s of Object.values(result))requireValue(!/[\u0000-\u001f]/.test(s),'당사자 정보에 줄바꿈을 사용할 수 없습니다.');
 return result;
}
const keyOf=c=>hash([c.id,c.clientId,c.month,c.amount,c.agreementNo,c.breakdown]);
export function publicSummary(c){
 const {issuedStatements=[],...summary}=c;
 return {...summary,statementCount:issuedStatements.length,statementChanged:!!issuedStatements.length&&issuedStatements.at(-1).basis!==keyOf(c)};
}
function recipient(client){
 return {name:client.name,businessNo:client.businessNo,representative:client.representative,address:client.companyAddress,
  businessType:client.businessType,industry:client.industry,phone:client.companyPhone};
}
// Admin only. Issuance and contract writes share the same transaction lock.
// Keep immutable issued copies inside the contract for existing backups and recovery.
export async function statementAction(db,f,u,{uid,getRow,txt,date,audit}){
 requireValue(u.role==='admin','관리자만 거래명세서를 발급할 수 있습니다.',403);
 const c=await getRow('contracts',uid(f.contractId));
 requireValue(c&&c.clientId===f.clientId,'거래처와 계약을 확인하세요.',404);
 const issued=c.issuedStatements||[];
 const describe=()=>issued.map(({no,created,document:d},index)=>({no,created,date:d.issueDate,amount:d.bill.amount,version:index+1}));
 if(f.op==='read'){
  const index=issued.findIndex(s=>s.no===f.no);
  requireValue(index>=0,'발급 이력을 찾을 수 없습니다.',404);
  return {...issued[index],older:index<issued.length-1};
 }
 if(f.op==='history')return describe();
 const client=await getRow('clients',c.clientId);
 requireValue(client?.managementNo,'거래처 관리번호를 확인하세요.',409);
 requireValue(c.breakdown,'먼저 계약 수정에서 품목과 단가를 확인하고 저장하세요.',409);
 const bill=calculateStatement(c.breakdown);
 requireValue(bill.amount===c.amount,'계약 합계액과 품목 합계가 다릅니다.',409);
 const basis=keyOf(c),target=recipient(client);
 if(f.op==='draft'){
  let latest;
  for(const row of await db.prepare('SELECT payload FROM contracts').all()){
   const last=JSON.parse(row.payload).issuedStatements?.at(-1);
   if(last&&(!latest||last.created>latest.created))latest=last;
  }
  const prev=issued.at(-1)?.document;
  return {basis,version:issued.length,issueDate:currentDay(),tradeDate:prev?.tradeDate||currentDay(),
   supplier:latest?.document.supplier||{name:'셀업랩스 주식회사'},recipient:prev?.recipient||target,
   currentRecipient:target,remarks:prev?.remarks||'',bill};
 }
 requireValue(['preview','issue'].includes(f.op),'잘못된 거래명세서 요청입니다.');
 requireValue(f.basis===basis,'계약 정보가 변경됐습니다. 새로고침 후 다시 확인하세요.',409);
 const issueDate=currentDay(),tradeDate=date(f.tradeDate,true);
 requireValue(tradeDate<=issueDate,'거래일은 오늘까지 지정할 수 있습니다.');
 const document={issueDate,tradeDate,month:c.month,agreementNo:c.agreementNo||'',managementNo:client.managementNo,
  supplier:party(f.supplier,txt,true),recipient:party(f.recipient,txt,false),remarks:txt(f.remarks,180),bill};
 requireValue(!/[\u0000-\u001f]/.test(document.remarks),'비고는 한 줄로 입력하세요.');
 const digest=hash(document);
 const last=issued.at(-1);
 if(f.op==='issue'&&last&&hash(last.document)===digest&&last.proof===f.proof)return {...last,reused:true};
 requireValue(f.version===issued.length,'그 사이 발급된 명세서가 있습니다. 발급 내역을 확인하세요.',409);
 if(last&&hash(last.document)===digest)return {...last,reused:true};
 const version=issued.length+1;
 const no=client.managementNo+'-'+c.month.replace('-','')+'-'+String(version).padStart(2,'0');
 const proof=hash([basis,version,no,digest]);
 const slip={no,version,basis,document,proof};
 if(f.op==='preview')return slip;
 requireValue(f.proof===proof,'미리보기와 발급 내용이 다릅니다. 다시 확인하세요.',409);
 slip.created=Date.now();
 c.issuedStatements=[...issued,slip];
 await db.prepare('UPDATE contracts SET payload=? WHERE id=?').run(JSON.stringify(c),c.id);
 await audit(u,'issue_statement',c.id,no);
 return slip;
}
