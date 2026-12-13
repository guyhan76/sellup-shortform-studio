// Only these fields are editable. Invoice contacts, notes, links and signatures
// from other workflows are never copied to outward-facing documents.
export const formTypes={proposal:'제안서',quote:'견적서',contract:'계약서'};
export const formSections={
 proposal:[
  ['goal','제안 목적','어떤 문제를 해결하고 무엇을 달성할지 적어 주세요.'],
  ['audience','핵심 타깃','고객층과 주요 채널'],
  ['strategy','콘텐츠 기획 방향','핵심 메시지, 후킹 방식, 시리즈 구성'],
  ['scope','제작 범위와 산출물','기획, 촬영, 편집, 납품 편수와 규격'],
  ['schedule','추진 일정','기획안 전달, 촬영, 검수, 납품 일정'],
  ['benefit','기대 효과와 측정 기준','조회, 문의, 예약 등 확인할 지표'],
  ['payment','예산 및 진행 조건','예산 범위, 비용에 포함되는 업무, 다음 단계']
 ],
 quote:[
  ['scope','제작 범위','기본 제공 항목과 별도 비용이 발생하는 항목'],
  ['schedule','납품 일정','일정과 납품 방식'],
  ['payment','결제 조건','결제 시점과 방법']
 ],
 contract:[
  ['scope','업무 범위와 납품물','제작 편수, 규격, 채널, 각 당사자의 역할'],
  ['schedule','일정 및 납품 방식','자료 전달, 촬영 일정, 납품 기한과 방법'],
  ['payment','계약 금액과 지급 조건','위 금액표의 적용 기간, 지급일과 지급 방식'],
  ['review','검수 및 수정','검수 기간, 수정 횟수와 추가 비용 합의 내용'],
  ['rights','저작권 및 사용 범위','원본과 완성본, 음원·초상 등의 사용에 관한 합의 내용'],
  ['privacy','비밀유지 및 자료 관리','공개 범위, 보관 기간과 자료 반환 등'],
  ['termination','변경·해지 및 정산','변경 절차, 해지와 중도 정산 기준'],
  ['special','특약 사항','당사자가 별도로 합의한 조건']
 ]
};
export const formPartyFields=[['name','상호',100],['representative','대표자',50],['businessNo','사업자등록번호',12],['phone','전화번호',50],['email','이메일',254],['address','주소',300]];
