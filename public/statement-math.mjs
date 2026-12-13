// Shared by the browser calculator and server. Integer KRW only.
// Cumulative tax allocation keeps all line amounts equal to the document total.
export function calculateStatement(spec){
 const requireValue=(ok,message)=>{if(!ok)throw Object.assign(new Error(message),{status:400})};
 const field=(v,n,required=false)=>{
  requireValue(typeof v==='string'&&v.trim().length<=n&&!/[\u0000-\u001f]/.test(v),'품목의 글자 수와 줄바꿈을 확인하세요.');
  const s=v.trim();
  requireValue(!required||s,'품명과 단위를 입력하세요.');
  return s;
 };
 requireValue(spec&&['net','gross'].includes(spec.mode),'단가 기준을 확인하세요.');
 requireValue(Array.isArray(spec.items)&&spec.items.length>=1&&spec.items.length<=24,'품목은 1개에서 24개까지 등록할 수 있습니다.');
 let supply=0,vat=0,amount=0;
 const items=spec.items.map(item=>{
  requireValue(item&&Number.isSafeInteger(item.quantity)&&item.quantity>=1&&item.quantity<=10000,'수량은 1~10,000 사이의 정수로 입력하세요.');
  requireValue(Number.isSafeInteger(item.price)&&item.price>=0&&item.price<=1000000000,'단가는 0원 이상의 정수로 입력하세요.');
  const label=field(item.label,48,true),unit=field(item.unit,6,true),size=field(item.size??'',20);
  const {quantity,price}=item;
  const input=quantity*price;
  const nextSupply=spec.mode==='net'?supply+input:Math.round((amount+input)*10/11);
  const nextVat=spec.mode==='net'?Math.floor(nextSupply/10):amount+input-nextSupply;
  const nextTotal=nextSupply+nextVat;
  requireValue(nextTotal<=1000000000,'합계액은 계약당 10억 원까지 등록할 수 있습니다.');
  const line={label,unit,size,quantity,price,supply:nextSupply-supply,vat:nextVat-vat,amount:nextTotal-amount};
  supply=nextSupply;vat=nextVat;amount=nextTotal;
  return line;
 });
 return {mode:spec.mode,items,supply,vat,amount};
}
