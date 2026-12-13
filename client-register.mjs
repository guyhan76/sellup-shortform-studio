import {businessNumber} from './statements.mjs';
// Allocated only within the existing SQLite write transaction / PostgreSQL
// advisory lock. The display number belongs to a client, independent of sorting.
const format=n=>'SL-'+String(n).padStart(4,'0');
const serial=c=>Number(/^SL-(\d+)$/.exec(c.managementNo||'')?.[1]||0);
const highest=clients=>clients.reduce((n,c)=>Math.max(n,serial(c)),0);
export async function assignLegacyNumbers(db){
 const clients=(await db.prepare('SELECT payload FROM clients ORDER BY created ASC,id ASC').all()).map(r=>JSON.parse(r.payload));
 let next=highest(clients);
 for(const c of clients){
  if(c.managementNo)continue;
  c.managementNo=format(++next);
  await db.prepare('UPDATE clients SET payload=? WHERE id=?').run(JSON.stringify(c),c.id);
 }
}
export function registrationFields(old,f,clients,{txt,date}){
 const result={managementNo:old?.managementNo||format(highest(clients)+1)};
 for(const field of ['industry','businessType','specialty','contactName']){
  result[field]=txt(f[field]??old?.[field],80).normalize('NFC').replace(/\s+/g,' ');
 }
 result.businessNo=businessNumber(f.businessNo??old?.businessNo);
 result.representative=txt(f.representative??old?.representative,50);
 result.firstContractOn=date(f.firstContractOn??old?.firstContractOn);
 result.clientMemo=txt(f.clientMemo??old?.clientMemo,1500);
 return result;
}
