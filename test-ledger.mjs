import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { assignLegacyNumbers, registrationFields } from './client-register.mjs';
import { summarizeContract } from './finance.mjs';

const m=runInNewContext(readFileSync(new URL('./public/ledger-model.js',import.meta.url),'utf8')+'\nledgerMath');
const clients=[
 {id:'a',name:'피부 병원',industry:'병원',businessType:'보건업',specialty:'피부과',firstContractOn:'2026-01-20',team:{sales:'홍길동',manager:'강대표'},privateFiles:[{secret:1}],fileCounts:{contract:1,business:2}},
 {id:'b',name:'치과',industry:' 병원 ',businessType:'보건업',specialty:'치과',managementNo:'SL-0007'},
 {id:'c',name:'변호사 사무실',industry:'법률',businessType:'전문서비스업',active:false},
 {id:'d',name:'미입력 예시'}
];
let writes=0;
const db={prepare:q=>q.startsWith('SELECT')?{all:()=>clients.map(c=>({payload:JSON.stringify(c)}))}:{run:(value,id)=>{writes++;clients[clients.findIndex(x=>x.id===id)]=JSON.parse(value)}}};
await assignLegacyNumbers(db);await assignLegacyNumbers(db);
assert.equal(writes,3);
assert.equal(clients.map(c=>c.managementNo).join(','),'SL-0008,SL-0007,SL-0009,SL-0010');
assert.equal(clients[0].privateFiles[0].secret,1);
const clean={txt:v=>(v||'').trim(),date:v=>v||''};
assert.equal(registrationFields(null,{managementNo:'SL-0007'},clients,clean).managementNo,'SL-0011');
assert.equal(registrationFields(clients[0],{managementNo:'SL-0007'},clients,clean).managementNo,'SL-0008');
assert.equal(registrationFields(clients[0],{},clients,clean).specialty,'피부과');
assert.equal(registrationFields(clients[0],{industry:''},clients,clean).industry,'');
const contents=[
 {clientId:'a',title:'피부 상담',stage:'고객 검수',deliveredOn:'2026-02-10'},
 {clientId:'a',title:'보류 중',stage:'제작 중'},
 {clientId:'b',title:'치과 소개',deliveredOn:'2026-01-17'}
];
const payments=[
 {id:'r1',kind:'receipt',contractId:'1',amount:40},
 {id:'r2',kind:'receipt',contractId:'1',amount:10},
 {id:'v1',kind:'void',contractId:'1',ref:'r2'}
];
const contracts=[
 ['1','a','2026-01','Ad-1',100,'2026-01-09'],
 ['2','a','2026-02',' ad-1 ',200,'2026-01-09'],
 ['3','b','2026-01','AD-1',300,'2025-12-21'],
 ['4','c','2026-01','',30,''],
 ['5','c','2026-02','',20,''],
 ['6','a','2026-03','next',999,'2026-02-21']
].map(([id,clientId,month,agreementNo,amount,contractDate])=>summarizeContract({id,clientId,month,agreementNo,amount,contractDate,quota:4},payments,contents));
const source={clients,contents,contracts},rows=m.build(source,'','2026-02');
const [a,b,c,d]=rows;
assert.equal(a.first,'2026-01-09');assert.equal(a.last,'2026-02-21');
assert.equal(b.first,'2025-12-21');assert.equal(c.first,'');assert.equal(d.last,'');
assert.equal(a.supply,'');assert.equal(a.vat,'');
const [priced]=m.build({...source,contracts:[{...contracts[0],breakdown:{supply:91,vat:9},statementCount:2}]},'','2026-02');
assert.equal(priced.billed,100);assert.equal(priced.supply,91);assert.equal(priced.vat,9);assert.equal(priced.issued,2);
assert.equal(a.months,2);assert.equal(a.contracts,1);assert.equal(a.files,3);
assert.equal(a.contentCount,2);assert.equal(a.reviews,1);assert.equal(a.delivered,1);
const t=m.totals(rows);
assert.equal(t.clients,4);assert.equal(t.contracts,4);assert.equal(t.unlinked,2);
assert.equal(t.billed,650);assert.equal(t.paid,40);assert.equal(t.balance,610);assert.equal(t.units,20);
const feb=m.totals(m.build(source,'2026-02','2026-02'));
assert.equal(feb.contracts,2);assert.equal(feb.delivered,1);assert.equal(feb.paid,0);assert.equal(feb.billed,220);
const hospital=m.group(rows,'industry').find(x=>x.id==='병원');
assert.equal(hospital.clients,2);assert.equal(hospital.contracts,2);assert.equal(hospital.billed,600);
assert.equal(m.group(rows,'businessType').length,3);assert.equal(m.group(rows,'specialty').length,3);
assert.equal(m.filter(rows,{industry:'v:병원',manager:'v:강대표',query:'상담 AD-1 sl-0008'}).length,1);
assert.equal(m.filter(rows,{specialty:'v:치과',businessType:'v:보건업'})[0].id,'b');
assert.equal(m.filter(rows,{industry:'missing',gap:'classification'})[0].id,'d');
assert.equal(m.filter(rows,{status:'종료',gap:'unpaid'})[0].id,'c');
assert.equal(m.filter(rows,{gap:'missing'}).length,1);
assert.equal(m.sort(rows,'billed','desc').map(r=>r.id).join(''),'bacd');
assert.equal(m.sort(rows,'first','desc')[0].id,'a');
assert.equal(m.sort(rows,'contracts','desc')[0].id,'c');
const ranks=m.ranks(rows,'billed');
assert.equal(ranks.get('a'),1);assert.equal(ranks.get('b'),1);assert.equal(ranks.get('c'),3);assert.equal(ranks.has('d'),false);
const csv=m.csv(['거래처명','매출액'],[[' =2+2',300],['@cmd, "이름"',0]]);
assert.ok(csv.startsWith('\ufeff')&&csv.includes("' =2+2")&&csv.includes("'@cmd, \"\"이름\"\""));
console.log('PASS permanent client IDs, private fields, agreement counting, linked receipts, industry roll-ups, filters, tied ranks and safe CSV');
