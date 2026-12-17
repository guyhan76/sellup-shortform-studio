import {lineup,direction,measure} from './strategy.mjs';

// Topic and reference forms have separate state. Changing a goal never rewrites the topic.
export function setupStrategy({slot,profile,type,goal,hint}){
 lineup.forEach(([role,label],i)=>slot.add(new Option((i+1)+'편 · '+role+' · '+label,String(i+1))));
 let manual=false;
 function refresh(){
  const row=lineup[Number(slot.value)-1];
  hint.textContent=[
   direction({type:type.value,profile:profile.value,slot:slot.value}),
   '확인 지표 · '+measure(type.value,goal.value),
   goal.value==='댓글'?'자료를 제공하면 키워드, 자료명, 전달 경로를 입력하세요. 자동 DM은 계정 연결과 실제 수신을 먼저 확인하세요.':'',
   row&&slot.value!=='10'&&['상담','구매','예약'].includes(goal.value)?'이번 편에도 판매를 요청할지 확인하세요. 지정한 행동을 우선합니다.':''
  ].filter(Boolean).join('\n');
 }
 function suggest(){
  if(!manual){
   const next={노출형:'팔로우',인간미형:'저장',전문가형:'저장',매출전환형:profile.value==='퍼스널'?'상담':'구매'}[type.value];
   if(next)goal.value=next;
  }
  refresh();
 }
 slot.addEventListener('change',()=>{
  const row=lineup[Number(slot.value)-1];
  if(row)type.value=row[0];
  suggest();
 });
 type.addEventListener('change',()=>{
  if(lineup[Number(slot.value)-1]?.[0]!==type.value)slot.value='';
  suggest();
 });
 profile.addEventListener('change',suggest);
 goal.addEventListener('change',()=>{manual=true;refresh()});
 refresh();
 return {refresh,reset(){manual=false;refresh()}};
}

// Admin-only, offline meeting notes. No customer lookup, model request, storage or send.
export function salesExample(channel,profile){
 const personal=profile==='퍼스널';
 const title=personal?'원장님':'담당자님';
 const subject=personal?'첫 방문을 고민하는 분':'제품을 처음 고르는 분';
 const action=personal?'첫 방문 상담':'첫 구매';
 const question=personal?'방문 전에 무엇을 준비하면 좋을까요?':'비슷해 보이는 두 제품 중 제게 맞는 건 뭘까요?';
 const scene=personal?'평소 상담에서 먼저 묻는 질문에 직접 답하는 모습':'같은 조건에서 제품을 써 보고 차이를 짚는 모습';
 const greeting=title+', 안녕하세요. 셀업랩스입니다.';
 return {
  문의:[greeting+' 릴스 제작 문의 주셔서 감사합니다. 이번 영상에서 가장 늘리고 싶은 게 '+action+'일까요? 잠깐 통화 가능한 시간을 알려주시면 맞춰 연락드리겠습니다.',
   '메타·인스타그램에서 문의한 분에게만 사용하세요. 부재중이면 통화 가능한 시간만 여쭤보세요.'],
  전화:[title+', 지금 잠깐 통화 괜찮으세요? 숏폼 제작 문의 주셔서 연락드린 셀업랩스입니다. 고객이 '+action+' 전에 가장 많이 묻는 게 뭔가요?\n\n[답을 듣고] 그 질문을 첫 장면에 담고, '+scene+'을 보여주면 어떨까요? 짧은 화상 미팅에서 예시를 같이 보실 수 있을까요?',
   '답변을 먼저 듣고 고객이 실제로 이용하는 신청·주문 경로와 미팅 시간을 확인하세요.'],
  스레드:['“'+question+'”\n이런 질문을 자주 듣는다면 다음 릴스는 이 질문으로 시작해 보세요. '+scene+'을 바로 이어 붙이면 '+subject+'이 자기 상황에 대입할 수 있어요. 요즘 가장 많이 듣는 질문은 뭔가요?',
   '광고주가 자주 듣는 질문으로 바꾸고, 허락받은 작업 예시 한 장면을 덧붙이세요.'],
  이메일:['제목 — [업체명] '+action+'을 위한 릴스 두 편 제안\n\n'+greeting+'\n[직접 본 게시물의 구체적인 장면]을 보고 '+subject+'의 입장에서 “'+question+'”라는 주제를 떠올렸습니다.\n'+scene+'을 담은 대본 두 편을 보내드려도 될까요?',
   '맞춤 대본 두 편을 준비한 뒤 대괄호를 확인한 내용으로 바꾸세요. 최초 제안에 문의 답변처럼 쓰지 마세요.'],
  미팅:[[
   '1. 소개  “셀업랩스는 영상을 보고 '+action+'까지 이어지는 과정을 기획합니다.”',
   '2. 예시  “'+question+' 이 질문 다음에 '+scene+'을 보여드리겠습니다.”',
   '3. 성과  공개에 동의한 실적만 기간과 집계 기준을 붙여 설명합니다. 집행 전이면 측정 계획을 제시합니다.',
   '4. 비교  외부 레퍼런스와 직접 제작한 시안을 구분해 첫 장면과 마지막 행동을 비교합니다.',
   '5. 목표  “'+action+'을 망설이는 이유는 뭔가요? 고객은 어디에서 신청하거나 주문할 수 있나요?”',
   '6. 구성  “열 편이라면 관심을 끄는 세 편, 일하는 모습을 담은 세 편, 선택 기준을 알려주는 세 편, '+action+'을 안내하는 한 편으로 기획합니다.”',
   '7. 견적  “직접 촬영하실 부분과 저희가 맡을 부분을 나눠 견적을 정리하겠습니다. 첫 시안은 언제 필요하세요?”'
  ].join('\n\n'),'출연·촬영 장소와 시간, 기획·대본, 편집·썸네일·캡션, 자료 제작과 DM 운영 범위, 승인 담당자를 확인하세요. 견적은 마지막에 촬영 방식, 기간, 출장비, 부가세와 함께 안내하세요.'],
  후속:[title+', 오늘 말씀하신 우선 목표는 [합의한 목표]였습니다. 첫 영상은 [고객 질문]으로 시작해 [행동 하나]로 연결하겠습니다. [협의한 날짜]까지 [보낼 자료]를 전달드리겠습니다. [확인할 한 가지]만 회신 부탁드립니다.',
   '미팅에서 합의한 내용만 채우세요. 문의, 자료 전달, 예약 확정, 실제 결제는 따로 집계하세요.']
 }[channel];
}

export function setupSales(root){
 const select=id=>root.querySelector('#'+id);
 const channel=select('salesChannel'),profile=select('salesProfile');
 function render(){
  const [example,tip]=salesExample(channel.value,profile.value);
  select('salesExample').textContent=example;
  select('salesTip').textContent=tip;
 }
 channel.addEventListener('change',render);
 profile.addEventListener('change',render);
 render();
 return ()=>{root.open=false;channel.selectedIndex=profile.selectedIndex=0;render()};
}
