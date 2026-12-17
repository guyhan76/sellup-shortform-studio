// Editing limits for the first frame, not a measured reading time.
export const headLimit=16, speechLimit=14;
const flatten=s=>String(s??'').normalize('NFC').replace(/\s+/gu,' ').trim();
const key=s=>flatten(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const width=s=>Array.from(flatten(s).replace(/\s/gu,'')).length;
const size=s=>Array.from(key(s)).length;
const contains=(s,v)=>!!key(v)&&key(s).includes(key(v));
const keys=['audience','gain','number','verb'];
const unit='가지|단계|종류|곳|동작|포인트|항목|수칙|질문|팁|장면|컷|개(?!월|인|선)';
const quantity=new RegExp('^(\\d{1,2})\\s*('+unit+')(?:만|로|부터|를|으로)?$');
const countWords=new RegExp('(\\d+)\\s*('+unit+')','g');
const action=/보세요|볼까|봐요|보자|봐봐|따라|짚|비교|확인|고르|골라|체크|점검|찾|계산|물어|묻|살펴|바꿔|바꾸|재보|재요|줄여|줄이|아껴|아끼|잡아|접어|담아|정리|피해|피하|챙|나눠|적어|따져|보기|구별|구분|준비|맞춰|비워|열어|꺼내|펴봐|입어|해봐|해보|실천|막아|막기|알아|알려|읽어|선택|보면|검토|보시|세어|설명|기록|체험|검색|테스트|연습|보실|살펴|채워|짐싸|듣기|듣고|들어봐/;
const sales=/(?:댓글|상담|예약|구매|문의|주문|팔로우|저장|디엠|dm)(?:을|를|에|바로|지금|으로|로)?(?:신청|남|하|해|보내|달|누|적|받아|링크)|프로필링크|신청하|신청해|클릭하|클릭해/;
const refuse=message=>{throw Object.assign(Error(message+' 기존 입력은 유지했습니다.'),{status:502})};

export function hookGuide(){
 return [
  '첫 3초 편집 기준. 이문공호의 우선순위는 이익 > 문제 제기와 해결 > 공감 > 호기심. 고객이 느끼는 순서는 내 얘기 → 얻을 이익 → 어떻게? 막연한 호기심, 공포, 훈계는 금지한다.',
  '정확히 3개 모두 A형이다. 같은 약속을 이익 직설형, 상황 공감형, 궁금증형으로 각각 다르게 쓴다. 공백 제외 문장부호 포함 12~14자 권장, 최대 '+headLimit+'자. 한 줄에 읽힐 어절만 쓴다.',
  'parts의 네 표현은 겹치지 않게 원문 그대로 발췌한다. audience=짧은 호칭 또는 고민 상황, gain=돈·시간·수고 등 달라지는 구체적 이익, number=실제로 답하는 개수(아라비아 숫자와 단위), verb=비교·계산·확인 등 지금 볼 동작. 예시 "첫차족 유지비 2가지 계산해요". 이 예시의 소재를 옮기지 않는다.',
  '예산·효능·나이·영상 길이를 답의 개수로 쓰지 않는다. 첫 화면은 볼 이유를 주고 실제 주문·댓글 등 최종 요청은 CTA에서만 한다. 첫 대사는 자막을 읽지 않는 독립된 한마디로 화자·공백·문장부호 제외 최대 '+speechLimit+'자.',
  '본문 순서는 인트로 → 문제 제기 → 상품 전환 → 문제 해결 → CTA. 해결부터 쓰지 않는다. 고객이 겪는 손해를 말하고 그때 필요한 상품·서비스·도구를 꺼낸 뒤, 어떻게 달라지는지 항목별로 시연한다. 자료가 없으면 판단 기준이나 질문으로 연결한다.'
 ].join('\n');
}

// Each fragment must occupy its own visible span. A repeated substring (e.g.
// using "비교" as both the benefit and the action) cannot pass by double counting.
function spans(copy,parts){
 let remaining=key(copy);
 for(const part of Object.values(parts).sort((a,b)=>size(b)-size(a))){
  if(!key(part)||!remaining.includes(key(part)))return false;
  remaining=remaining.replace(key(part),'|');
 }
 return true;
}
function useful(p){
 return size(p.audience)>=2&&!/^(누구나|여러분|모두|고객|당신|사람들|이거|이것|타겟|시청자)$/.test(key(p.audience))&&
  size(p.gain)>=2&&!/^(꿀팁|방법|혜택|이익|비법|정보|비교|비교할|확인|선택|해결|이것|좋은|좋은점|핵심|포인트|궁금|중요한|질문|팁|이유|기준|비밀|필수|추천|도움|좋아요|좋을|이거|차이|정답)$/.test(key(p.gain))&&
  action.test(key(p.verb))&&new Set(Object.values(p).map(key)).size===4;
}
function valid(copy,parts,n,focus){
 const counts=[...copy.matchAll(countWords)];
 return width(copy)<=headLimit&&Array.from(copy).length<=22&&counts.length===1&&Number(counts[0][1])===n&&
  !sales.test(key(copy))&&!/하지마|방치하면|안하면손해|무조건|완치|효과보장/.test(key(copy))&&
  (!focus||contains(copy,focus))&&useful(parts)&&spans(copy,parts);
}
function score(h){
 return h.benefit*4+h.empathy*2+h.curiosity-Math.max(0,width(h.text)-14);
}
function repaired(h,parts){
 const text=keys.map(k=>parts[k]).join(' ');
 return {...h,parts,text,reason:parts.audience+'에게 ‘'+parts.gain+'’에 필요한 '+parts.number+'를 먼저 보여줍니다.'};
}
export function selectHooks(plan,n,focus='',subject=''){
 if(!Number.isInteger(n)||n<1||n>12)refuse('본문에서 서로 다른 해결 항목을 확인할 수 없습니다.');
 const choices=[],seen=new Set();
 const compactVerbs=['확인','체크','보기'];
 function add(h,index){
  if(!valid(h.text,h.parts,n,focus)||seen.has(key(h.text)))return;
  seen.add(key(h.text));choices.push({h,index});
 }
 for(const [index,h] of plan.headlines.entries()){
  const parts=Object.fromEntries(keys.map(k=>[k,flatten(h.parts?.[k])]));
  const copy=flatten(h.text);
  const matched=parts.number.match(quantity)||
   (/^\d{1,2}$/.test(parts.number)&&[...copy.matchAll(countWords)].find(m=>m[1]===parts.number));
  if(!matched)continue;
  const correct=Number(matched[1])===n;
  parts.number=n+matched[2];
  if(correct&&valid(copy,parts,n,focus))add({...h,text:copy,parts},index);
  else if(!sales.test(key(parts.verb))&&['audience','gain','verb'].every(k=>contains(copy,parts[k]))){
   // Recompose whole words only, never cut a Korean sentence or a factual figure.
   add(repaired(h,parts),index);
   if(!choices.some(x=>x.index===index)&&useful(parts)&&size(parts.verb)>2){
    add(repaired(h,{...parts,verb:compactVerbs[index]}),index);
   }
  }
 }
 if(!choices.length)refuse('3초 헤드에 넣을 짧은 타겟과 구체적인 이익을 확인해 주세요.');
 // Use the strongest intact proposal instead of recommending an invalid first choice.
 const ranked=[...choices].sort((a,b)=>{
  const rank=x=>score(x.h)+Number(x.index===plan.recommended)+2*Number(contains(x.h.text,subject));
  return rank(b)-rank(a);
 });
 const best=ranked[0].h;
 // If an alternative is incomplete, reuse verified fragments, never a new claim.
 for(const verb of ['볼까요?','확인해요',...compactVerbs]){
  if(choices.length>=3)break;
  const alt=repaired(best,{...best.parts,verb});
  add({...alt,curiosity:verb.includes('?')?5:Math.min(4,best.curiosity)},-1);
 }
 if(choices.length!==3)refuse('세 후보를 만들 수 있도록 타겟과 이익을 조금 더 짧게 적어 주세요.');
 return {headlines:choices.map(x=>x.h),recommended:choices.findIndex(x=>x.h===best)};
}

export function checkOpening(intro,heads){
 const voice=intro.trim().replace(/^\[(친구|진행자)\]\s*/,'');
 if(voice.split(/\r?\n/).every(x=>/^\s*\[(자막|동작|화면)\]/.test(x)))return;
 if(!key(voice)||size(voice)>speechLimit||/[\r\n]/.test(voice)||/^\[(자막|동작|화면)\]/.test(voice)||
   heads.some(h=>key(h.text)===key(voice)))refuse('인트로는 첫 화면과 다른 짧은 한마디로 작성해야 합니다.');
}
export function checkBody(lines){
 if(lines.some(s=>typeof s!=='string'||!key(s))||new Set(lines.map(key)).size!==lines.length)
  refuse('인트로, 문제 제기, 상품 전환, 해결 대사를 각각 구분해 주세요.');
}
// A resource request is not a sale. Keep promises tied to the current order.
export function checkPromises(p,b){
 const visible=[p.cta,p.caption,...(p.body||[]),...(p.scenes||[]).flatMap(s=>[s.dialogue,s.subtitle]),
  ...(p.cards||[]).flatMap(c=>[c.title,c.body]),...(p.headlines||[]).map(h=>h.text)];
 for(const line of visible){
  const s=key(line);
  if(/(?:자동|즉시|바로)(?:으로)?(?:dm|디엠|쪽지)|(?:dm|디엠|쪽지)(?:으로|로|을|를)?(?:자동|즉시)(?:으로)?(?:발송|전송|보내|받)/.test(s))
   refuse('자동 발송을 약속하지 말고 실제 전달 방식만 안내해 주세요.');
  if(/(?:조회수|문의|상담|예약|매출|수익|결제)(?:수|액|건수|증가|상승)?(?:을|를|은|는)?(?:무조건|최소|최대)?(?:[0-9]+(?:건|명|만원|배)?)?(?:을|를)?보장(?:해|합|드|됩|된|$)/.test(s))
   refuse('문의와 매출을 보장하는 표현을 빼 주세요.');
 }
 if(b.goal==='댓글'){
  const delivery=key([p.cta,p.caption].join(' '));
  const facts=[b.route,b.offer,b.facts,b.evidence].filter(Boolean).join(' ');
  if(/dm|디엠|쪽지/.test(delivery)&&(!/dm|디엠|쪽지/.test(key(facts))||
      !contains(facts,p.design?.item)||!contains(facts,p.design?.reward)))
   refuse('댓글 키워드와 보낼 자료, 전달 경로를 먼저 확인해 주세요.');
 }
}

export function checkCTA(p,b,issues){
 const s=key(p.cta);
 if(issues.some(x=>/본문의 전환 요청|마지막 친구|한 사람의 시연|행동문구에서|메시지 전달 약속/.test(x))||
    /^(지금|바로|꼭)?(구매|주문|예약|상담|문의|댓글|저장|팔로우|dm)(을|를|에)?(신청|남겨|해|하|달아|보내)*(주|세|셔|봐|하|해|요|시|오|보|주세요|세요)*$/.test(s))
  refuse('마지막에 얻을 정보나 대상을 밝히고 '+b.goal+' 한 가지로 마쳐 주세요.');
 const d=p.design,goal=b.goal;
 const facts=[b.route,b.offer,b.facts,b.evidence,b.topic].filter(Boolean).join(' ');
 const channels=s=>key(s).match(/프로필링크|상담신청란|신청폼|홈페이지|카카오톡|공식몰|스마트스토어|디엠|dm|쪽지|예약페이지/g)||[];
 if(channels(p.cta+' '+p.caption).some(x=>!contains(facts,x))||
   (b.route&&channels(b.route).length&&!channels(b.route).some(x=>contains(p.cta,x)))||
   (goal==='댓글'&&(!contains(facts,d.item)||!contains(facts,d.reward))))
  refuse('전환 경로와 제공할 정보를 입력 내용과 맞춰 주세요.');
 const required={구매:['item'],예약:['item'],DM:['item','reward'],상담:['item','reward'],댓글:['item','reward']}[goal]||[];
 if(required.some(k=>!contains(p.cta,d[k]))||
   (b.route&&['구매','예약','댓글','상담'].includes(goal)&&d.path&&!contains(p.cta,d.path)))
  refuse('마지막 '+goal+' 문구에 필요한 내용과 제공할 답을 명확히 적어 주세요.');
}
