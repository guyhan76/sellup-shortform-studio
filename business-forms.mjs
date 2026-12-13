import {randomUUID} from 'node:crypto';
import {formTypes,formPartyFields,formSections} from './public/form-fields.mjs';
import {calculateStatement} from './public/statement-math.mjs';
import {businessNumber} from './statements.mjs';
import {formBlocks,wordFile} from './form-output.mjs';

const today=()=>new Date(Date.now()+32400000).toISOString().slice(0,10);
const names={proposal:'제작 제안서',quote:'제작 견적서',contract:'제작 대행 계약서'};
const code={proposal:'P',quote:'Q',contract:'C'};
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function check(test,message,status=400){if(!test)throw Object.assign(Error(message),{status})}
function clean(v,max,multi=false){
 v=v??'';
 check(typeof v==='string'&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(v),'입력 내용과 길이를 확인하세요.');
 check(multi||!/[\r\n]/.test(v),'한 줄로 입력해 주세요.');
 return v.replace(/\r\n?/g,'\n');
}
const party=p=>Object.fromEntries(formPartyFields.map(([k,,max])=>[k,clean(p?.[k],max)]));
function calculate(pricing){
 const items=pricing.items.map(i=>({...i,price:i.price===''?NaN:Number(i.price),quantity:i.quantity===''?NaN:Number(i.quantity)}));
 return calculateStatement({mode:pricing.mode,items});
}
// Allow incomplete fields during autosave. Only complete, validated content can be finalized.
function normalize(type,input,date){
 check(input&&typeof input==='object','문서를 확인하세요.');
 const out={title:clean(input.title,120),day:date(input.day),seller:party(input.seller),buyer:party(input.buyer),remarks:clean(input.remarks,2000,true)};
 for(const [key] of formSections[type])out[key]=clean(input[key],4000,true);
 if(type==='quote')out.validUntil=date(input.validUntil);
 if(type==='contract'){out.start=date(input.start);out.end=date(input.end)}
 if(type!=='proposal'){
  const p=input.pricing;
  check(['net','gross'].includes(p?.mode)&&Array.isArray(p.items)&&p.items.length>=1&&p.items.length<=24,'금액표의 품목과 단가 기준을 확인하세요.');
  const numeric=v=>{check(typeof v==='string'||typeof v==='number','수량 또는 단가를 확인하세요.');return clean(String(v),32)};
  out.pricing={mode:p.mode,items:p.items.map(item=>{
   check(item&&typeof item==='object','청구 품목을 확인하세요.');
   return {label:clean(item.label,48),size:clean(item.size,20),unit:clean(item.unit,6),price:numeric(item.price),quantity:numeric(item.quantity)};
  })};
  try{out.bill=calculate(out.pricing)}catch{out.bill=null}
 }
 return out;
}
function validate(type,doc){
 check(doc.title.trim()&&doc.day,'문서명과 작성일을 입력하세요.');
 for(const p of [doc.seller,doc.buyer]){
  check(p.name.trim(),'양쪽 상호를 입력하세요.');
  businessNumber(p.businessNo);
 }
 if(type==='proposal')check(doc.goal.trim()&&doc.scope.trim(),'제안 목적과 제작 범위를 입력하세요.');
 else{
  calculate(doc.pricing);
  if(type==='quote')check(doc.validUntil&&doc.validUntil>=doc.day,'견적 유효기간을 확인하세요.');
  if(type==='contract'){
   check(doc.start&&doc.end&&doc.end>=doc.start,'계약 시작일과 종료일을 확인하세요.');
   check(doc.scope.trim()&&doc.payment.trim(),'업무 범위와 지급 조건을 입력하세요.');
  }
 }
}
function initial(type,client,seller){
 return {title:client.name+' 숏폼 '+names[type],day:today(),seller:seller||{name:'셀업랩스 주식회사'},
  buyer:{name:client.name,representative:client.representative,businessNo:client.businessNo,phone:client.companyPhone,address:client.companyAddress},
  pricing:{mode:'net',items:[{label:'숏폼 콘텐츠 제작',price:'',unit:'편',size:'',quantity:String(client.quota||1)}]}};
}
const info=(row,client)=>({id:row.id,clientId:client.id,clientName:client.name,type:row.type,no:row.no,
 title:row.doc.title,day:row.doc.day,amount:row.doc.bill?.amount??null,changed:row.changed,revision:row.revision,
 archived:row.archived,final:row.final,versions:row.history.length,source:row.source||''});
const describe=(row,client)=>({...info(row,client),doc:row.doc,
 history:row.history.map(({version,day,reason,final,doc})=>({version,day,reason,final,title:doc.title}))});
function snapshot(row,reason){
 const last=row.history.at(-1);
 if(last&&last.final===row.final&&equal(last.doc,row.doc))return;
 row.history.push({version:row.history.length+1,doc:row.doc,day:Date.now(),reason,final:row.final});
}
function picked(row,version){
 if(version===undefined)return {doc:row.doc,final:row.final,version:row.final?row.history.length:null};
 check(Number.isSafeInteger(version)&&version>0&&version<=row.history.length,'저장된 버전을 찾을 수 없습니다.',404);
 return row.history[version-1];
}
export async function businessForms(db,f,user,{getRow,uid,date,audit}){
 check(user.role==='admin','관리자 전용입니다.',403);
 const all=async()=>(await db.prepare('SELECT payload FROM clients').all()).map(x=>JSON.parse(x.payload));
 if(f.op==='list'){
  const items=(await all()).flatMap(c=>(c.privateForms||[]).map(row=>info(row,c)));
  return {items:items.sort((a,b)=>b.changed-a.changed)};
 }
 const client=await getRow('clients',uid(f.clientId));
 check(client?.managementNo,'거래처를 확인하세요.',404);
 const rows=client.privateForms??=[];
 const find=id=>rows.find(row=>row.id===id);
 const persist=async row=>{
  row.revision++;row.changed=Date.now();
  await db.prepare('UPDATE clients SET payload=? WHERE id=?').run(JSON.stringify(client),client.id);
  await audit(user,'form_'+f.op,client.id,row.no+'/r'+row.revision);
  return describe(row,client);
 };
 if(f.op==='create'){
  check(typeof f.type==='string'&&Object.hasOwn(formTypes,f.type),'서식 종류를 선택하세요.');
  const requestId=uid(f.requestId),retry=rows.find(r=>r.requestId===requestId);
  if(retry){check(retry.type===f.type&&(retry.origin||'')===(f.origin||''),'요청 번호를 확인하세요.',409);return describe(retry,client)}
  let seller;
  if(!f.origin){
   const recent=(await all()).flatMap(c=>c.privateForms||[]).filter(row=>row.final).sort((a,b)=>b.changed-a.changed)[0];
   seller=recent?.doc.seller;
   if(!seller){
    const last=(await db.prepare('SELECT payload FROM contracts').all()).map(x=>JSON.parse(x.payload).issuedStatements?.at(-1)).filter(Boolean).sort((a,b)=>b.created-a.created)[0];
    seller=last?.document.supplier;
   }
  }
  const type=f.type,input=initial(type,client,seller);
  const row={id:randomUUID(),requestId,type,no:client.managementNo+'-'+code[type]+'-'+String(1+rows.filter(r=>r.type===type).length).padStart(3,'0'),
   revision:0,final:false,archived:false,history:[]};
  if(f.origin){
   const src=find(uid(f.origin));check(src,'같은 거래처에서 원본을 선택하세요.',404);
   check(src.revision===f.sourceRevision,'원본이 변경되었습니다. 목록을 새로고침하세요.',409);
   row.origin=src.id;row.source=src.no;
   for(const k of ['seller','buyer','scope','schedule','pricing'])if(src.doc[k])input[k]=src.doc[k];
   if(src.type===type)Object.assign(input,src.doc,{title:(src.doc.title+' (사본)').slice(0,120),day:today()});
   else if(src.type==='quote'&&type==='contract')input.payment=src.doc.payment;
  }
  row.doc=normalize(type,f.rescue||input,date);
  rows.push(row);return persist(row);
 }
 const row=find(uid(f.id));check(row,'문서를 찾을 수 없습니다.',404);
 if(f.op==='read')return describe(row,client);
 if(f.op==='preview'||f.op==='word'){
  if(f.version===undefined)check(f.revision===row.revision,'문서가 변경되었습니다. 다시 열어 주세요.',409);
  const part=picked(row,f.version);
  const blocks=formBlocks(row,part);
  const fileName=row.no+'_'+formTypes[row.type]+'_'+(part.version?'v'+part.version:'r'+row.revision)+(part.final?'_확정':'_초안');
  if(f.op==='preview')return {blocks,fileName,final:part.final};
  return {name:fileName+'.docx',type:row.type,final:part.final,bytes:wordFile(blocks).toString('base64')};
 }
 const requestId=uid(f.requestId);
 if(row.lastRequest===requestId&&row.lastOp===f.op)return describe(row,client);
 check(f.revision===row.revision,'다른 화면에서 수정한 문서입니다. 내 입력을 사본으로 남기거나 최신본을 다시 열어 주세요.',409);
 row.lastRequest=requestId;row.lastOp=f.op;
 if(f.op==='archive'){
  check(typeof f.archived==='boolean','보관 상태를 확인하세요.');
  row.archived=f.archived;
  return persist(row);
 }
 check(!row.archived,'보관함에서 꺼낸 후 수정하세요.',409);
 if(f.op==='restore'){
  const part=picked(row,f.version);check(f.version,'복원할 버전을 선택하세요.');
  snapshot(row,'복원 전');row.doc=part.doc;row.final=false;
  snapshot(row,f.version+'판 복원');
 }else if(f.op==='revise'){
  check(row.final,'이미 수정 중인 문서입니다.',409);
  row.final=false;
 }else{
  check(!row.final,'확정본은 수정본을 만들어 편집하세요.',409);
  if(f.op==='save'){
   const session=uid(f.session),doc=normalize(row.type,f.doc,date);
   if(equal(row.doc,doc))return describe(row,client);
   if(row.session&&row.session!==session)snapshot(row,'수정 전');
   row.session=session;row.doc=doc;
  }else if(f.op==='checkpoint')snapshot(row,'버전 저장');
  else if(f.op==='finalize'){validate(row.type,row.doc);row.final=true;snapshot(row,'문서 확정')}
  else check(false,'지원하지 않는 처리입니다.');
 }
 return persist(row);
}
