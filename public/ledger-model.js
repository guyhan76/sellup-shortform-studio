// Pure functions over the authenticated administrator snapshot. Finance already
// supplies contract totals net of voids. Never sum receipts or count file copies here.
const ledgerMath=(()=>{
 const collator=new Intl.Collator('ko',{numeric:true,sensitivity:'base'});
 const clean=x=>String(x??'').normalize('NFC').trim().replace(/\s+/g,' ');
 const key=x=>clean(x).toLocaleLowerCase('ko-KR');
 const groupLabels={industry:'업종',businessType:'업태',specialty:'세부 분야'};
 const measurable=['clients','contracts','billed','paid','balance','units','delivered','contentCount','reviews','files','unlinked'];
 function totals(rows){
  const result=Object.fromEntries(measurable.map(k=>[k,0]));
  for(const row of rows)for(const k of measurable)result[k]+=row[k]||0;
  return result;
 }
 function build(state,from,until){
  const inPeriod=m=>!!m&&(!from||m>=from)&&m<=until;
  const entries=new Map();
  for(const c of state.clients){
   const row={id:c.id,managementNo:c.managementNo||'',name:c.name,industry:clean(c.industry),businessType:clean(c.businessType),
    specialty:clean(c.specialty),active:c.active!==false,status:c.active!==false?'진행 중':'종료',
    sales:c.team?.sales||'',manager:c.team?.manager||'',contactName:c.contactName||'',phone:c.contactPhone||c.companyPhone||'',
    memo:c.clientMemo||'',files:Object.values(c.fileCounts||{}).reduce((a,b)=>a+b,0),
    first:c.firstContractOn||'',last:c.firstContractOn||'',clients:1,agreements:new Set(),
    contracts:0,months:0,billed:0,supply:0,vat:0,issued:0,paid:0,balance:0,units:0,unlinked:0,contentCount:0,delivered:0,reviews:0,
    searchable:[c.name,c.managementNo,c.industry,c.businessType,c.specialty,c.contactName,c.contactPhone,c.companyPhone,
     c.companyAddress,c.businessNo,c.representative,c.email,c.taxInvoiceEmail,c.kakaoId,c.target,c.clientMemo,c.team?.sales,c.team?.manager]};
   entries.set(c.id,row);
  }
  for(const contract of state.contracts||[]){
   const row=entries.get(contract.clientId);
   if(!row)continue;
   const d=contract.contractDate;
   if(d&&(!row.first||d<row.first))row.first=d;
   if(d&&d>row.last)row.last=d;
   if(contract.agreementNo)row.searchable.push(contract.agreementNo);
   if(!inPeriod(contract.month))continue;
   const no=key(contract.agreementNo);
   row.agreements.add(no?'number:'+no:'month:'+contract.month);
   if(!no)row.unlinked++;
   row.months++;
   row.units+=contract.quota;
   row.billed+=contract.amount;
   row.issued+=contract.statementCount||0;
   if(!contract.breakdown)row.supply=row.vat='';
   else if(row.supply!==''){row.supply+=contract.breakdown.supply;row.vat+=contract.breakdown.vat}
   row.paid+=contract.paid;
   row.balance+=contract.balance;
  }
  for(const x of state.contents||[]){
   const row=entries.get(x.clientId);
   if(!row)continue;
   row.contentCount++;
   row.searchable.push(x.title,x.type);
   if(x.stage==='고객 검수')row.reviews++;
   if(inPeriod(x.deliveredOn?.slice(0,7)))row.delivered++;
  }
  for(const row of entries.values()){
   row.contracts=row.agreements.size;
   delete row.agreements;
   row.searchable=key(row.searchable.filter(Boolean).join(' '));
  }
  return [...entries.values()];
 }
 function filter(rows,f){
  const terms=key(f.query).split(' ').filter(Boolean);
  return rows.filter(row=>terms.every(term=>row.searchable.includes(term))&&
   ['industry','businessType','specialty','sales','manager'].every(k=>!f[k]||(key(row[k])?'v:'+key(row[k]):'missing')===f[k])&&
   (!f.status||f.status===row.status)&&(!f.gap||(
    f.gap==='classification'?(!row.industry||!row.businessType):
    f.gap==='missing'?row.contracts===0:f.gap==='signed'?row.contracts>0:
    f.gap==='unpaid'?row.balance>0:f.gap==='files'?row.files===0:!row.first)));
 }
 function group(rows,column){
  const groups=new Map();
  for(const row of rows){
   const label=clean(row[column]),id=key(label);
   let group=groups.get(id);
   if(!group){group={id,label:label||'미분류',rows:[]};groups.set(id,group)}
   group.rows.push(row);
  }
  return [...groups.values()].map(g=>({...g,...totals(g.rows)}));
 }
 function sort(rows,column,direction){
  const mult=direction==='asc'?1:-1;
  return [...rows].sort((a,b)=>{
   const x=a[column],y=b[column];
   if((x==='')!==(y===''))return x===''?1:-1;
   const n=typeof x==='number'?x-y:collator.compare(x??'',y??'');
   return mult*n||collator.compare(a.managementNo||a.label,b.managementNo||b.label);
  });
 }
 function ranks(rows,column){
  let last,place=0;
  const byId=new Map();
  sort(rows.filter(row=>row[column]>0),column,'desc').forEach((row,i)=>{
   if(last!==row[column]){last=row[column];place=i+1}
   byId.set(row.id,place);
  });
  return byId;
 }
 function csv(headers,rows){
  const cell=v=>{
   const t=String(v??'');
   const safe=/^[\s\u0000-\u001F]*[=+\-@＝＋－＠]/.test(t)||/^[\r\n\t]/.test(t)?"'"+t:t;
   return '"'+safe.replace(/"/g,'""')+'"';
  };
  return '\ufeff'+[headers,...rows].map(row=>row.map(cell).join(',')).join('\r\n');
 }
 return {build,key,filter,totals,group,groupLabels,sort,ranks,csv,collator};
})();
