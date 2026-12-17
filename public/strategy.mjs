// Shared by the two editors and the generator. The agency's sales copy never enters a brief.
export const objectives={
 '노출형':'익숙한 불편이나 예상 밖의 차이를 첫 화면에 보여 주고 바로 쓸 수 있는 답을 줍니다.',
 '인간미형':'일하는 사람이 어떤 선택을 왜 하는지 말과 행동으로 보여 줍니다. 고객 경험을 꾸미지 않습니다.',
 '전문가형':'구매 전 누구나 궁금해할 질문에 답하고, 스스로 고를 기준을 직접 시연합니다.',
 '매출전환형':'구매나 상담을 망설이는 이유 하나를 실제 과정과 확인된 근거로 해소합니다.',
 'CTA형':'행동 직전에 생기는 질문에 답하고, 선택한 행동 하나로 마칩니다.'
};

const profiles={
 자동:'의뢰의 주제에 맞춰 서비스는 상담 과정, 제품은 사용 장면을 보여 주세요.',
 퍼스널:'대표자나 전문가가 상담 때 먼저 확인하는 점을 일상어로 설명하고 직접 보여 주세요. 실제 고객의 신상과 꾸며 낸 후기는 제외하세요.',
 브랜드:'고객이 제품을 고르는 순간을 잡고, 같은 조건에서 사용법과 차이를 손동작으로 보여 주세요.'
};

// Order is an editorial aid, not a quota, calendar or posting schedule.
export const lineup=[
 ['노출형','일상의 불편','고객이 한 번쯤 겪은 실수 직전의 순간으로 시작하세요.'],
 ['노출형','눈에 보이는 차이','같은 상황에서 두 선택이 어떻게 달라지는지 나란히 보여 주세요.'],
 ['노출형','의외의 함정','당연하게 여긴 선택에서 놓치기 쉬운 한 가지를 먼저 짚으세요.'],
 ['인간미형','일을 준비하는 모습','일을 시작하기 전 준비하는 손과 그 이유를 담으세요.'],
 ['인간미형','먼저 묻는 질문','처음 만난 고객에게 가장 먼저 묻고 싶은 질문과 그 이유로 시작하세요.'],
 ['인간미형','고객을 위한 배려','고객이 말하기 어려운 불편을 어떻게 살피는지 한 장면으로 보여 주세요.'],
 ['전문가형','나에게 맞는 기준','선택 전에 내 상황을 직접 확인하는 방법을 보여 주세요.'],
 ['전문가형','비교하는 방법','두 대안을 같은 기준으로 대조하고 어느 상황에 무엇을 고를지 알려 주세요.'],
 ['전문가형','따라 하는 순서','실제로 따라 할 순서를 시연하고 마지막에 무엇을 확인할지 짚으세요.'],
 ['매출전환형','결정의 마지막 장벽','가격·시간·사용 난이도 중 실제 고민에 맞는 한 가지에 답하고 신청 또는 주문 과정을 보여 주세요.']
];
const indicators={
 노출형:'신규 도달 · 프로필 방문',인간미형:'시청 유지 · 공감 댓글',
 전문가형:'저장 · 자료 요청',매출전환형:'유효 상담 · 예약 확정 · 결제',CTA형:'목표 행동 완료'
};

export function strategyFields(f,type){
 const profile=f.profile??'자동',slot=f.slot??'',conversion=f.conversion??'';
 if(typeof profile!=='string'||!Object.hasOwn(profiles,profile)||
    !['string','number'].includes(typeof slot)||!/^(?:[1-9]|10)?$/.test(String(slot))||
    (slot!==''&&lineup[Number(slot)-1]?.[0]!==type)||
    typeof conversion!=='string'||conversion.length>120)
  throw Object.assign(Error('기획 대상과 3331 편성, 최종 상품과 목표를 확인하세요.'),{status:400});
 return {profile,slot:String(slot),conversion:conversion.trim()};
}
export function direction(b){
 return [lineup[Number(b.slot)-1]?.[2]||objectives[b.type],profiles[b.profile||'자동']].join(' ');
}
export function measure(type,goal){
 if(type==='전문가형'&&goal==='댓글')return '키워드 댓글 · 자료 요청 · 실제 전달';
 if(type==='매출전환형')return ({상담:'유효 상담',예약:'예약 확정',구매:'결제 완료'})[goal]||'목표 행동 완료';
 if(type==='전문가형'&&goal==='저장')return '저장 · 재시청';
 return indicators[type];
}
export function strategyGuide(b){
 const slot=lineup[Number(b.slot)-1];
 return [
  '셀업랩스 3331 기획 원칙. 월 10편은 노출형 3편, 인간미형 3편, 전문가형 3편, 매출전환형 1편으로 연결한다. 지금은 선택한 한 편만 작성한다.',
  '최종 상품과 고객의 결정을 먼저 정하고, 그 전에 필요한 신뢰와 관심을 거꾸로 설계한다. '+(b.conversion?'conversion은 전체 기획의 도착점이다. 이번 주제와 연결할 때만 참고하고 근거나 혜택으로 쓰지 않는다.':'미확인 상품과 조건은 만들지 않는다.'),
  (slot?b.slot+'편 · '+slot[1]+'. ':'개별 기획. ')+direction(b),
  '광고주의 고객에게 말한다. 대행사 영업 제안, 기획 유형 이름, 편수와 성과 지표는 원고에 넣지 않는다. 조회수나 광고비를 문의·예약·매출 실적으로 바꾸거나 성과를 보장하지 않는다.',
  '이번 편 마지막 행동은 '+b.goal+' 하나다. 댓글·자료 요청은 구매와 다르다. 매 편에 판매 문구를 덧붙이지 않는다. 실제 CTA는 마지막에만 둔다.',
  b.goal==='댓글'?'확인된 키워드 한 개, 실제로 받을 자료, 전달 경로를 쓴다. 자료 안의 상담 단계까지 시청자에게 요구하지 않는다.':'',
  '자동 DM이나 즉시 발송을 약속하지 않는다. 전달 경로와 제공 자료는 이번 의뢰에서 확인한 것만 쓴다. 이전 원고, 레퍼런스, 예시에서 가져오지 않는다.'
 ].filter(Boolean).join('\n');
}
