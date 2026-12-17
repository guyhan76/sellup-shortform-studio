import assert from 'node:assert/strict';
import {brief,rulePlan,instructions} from './planning.mjs';
import {referenceBrief,referencePrompt} from './reference.mjs';
import {lineup,measure,strategyFields} from './public/strategy.mjs';
import {salesExample} from './public/planner-tools.mjs';
import {checkPromises} from './shortform-copy.mjs';

const topic={topic:'첫 커트 상담',problem:'아침마다 손질이 어려워요.',benefit:'손질 시간을 줄이는 길이 고르기',
 evidence:'머리를 묶는 위치 확인',target:'출근하는 직장인',goal:'저장',format:'shortform',duration:30,
 profile:'퍼스널',conversion:'첫 커트 상담 신청',salesExample:'비공개 영업 문구',salesPrice:12345,
 reference:{kind:'reel',spoken:'머리를 묶어 볼까요?',signal:'조회수'}};
const revision={request:'말투만 짧게',hook:'처음',head:'처음',body:'기존 본문',script:'기존 본문',cta:'저장해요'};
assert.deepEqual(lineup.map(([type])=>type),[...Array(3).fill('노출형'),...Array(3).fill('인간미형'),...Array(3).fill('전문가형'),'매출전환형']);
const shots=new Set();
for(const [index,[type,angle]] of lineup.entries()){
 const f={...topic,type,slot:String(index+1),goal:index===9?'상담':'저장'};
 for(const edit of [undefined,revision]){
  for(const [parse,guide] of [[brief,instructions],[referenceBrief,referencePrompt]]){
   const b=parse({...f,revision:edit});
   const rules=guide(b);
   assert.equal(b.conversion,topic.conversion);
   assert.equal(b.slot,f.slot);
   for(const text of ['3331',angle,'대표자','이문공호','A형','3초','숙제 2','이번 편 마지막 행동은 '+f.goal])assert.ok(rules.includes(text),text);
   assert.doesNotMatch(rules+JSON.stringify(b),/비공개 영업 문구|salesPrice|12345|만원|미팅 제안|원장님, 안녕하세요/);
  }
 }
 const plan=rulePlan(brief(f));
 shots.add(plan.scenes[0].direction);
 assert.equal(plan.scenes.length,5);
 assert.doesNotMatch(plan.cta,/자동|DM|미팅/);
}
assert.equal(shots.size,10);
const brand={...topic,type:'전문가형',slot:8,profile:'브랜드',format:'cardnews'};
assert.match(referencePrompt(referenceBrief(brand)),/손동작으로 보여/);
assert.equal(rulePlan(brief(brand)).cards.length,8);
assert.equal(brief({...topic,type:'CTA형'}).slot,'');
assert.equal(measure('매출전환형','예약'),'예약 확정');
assert.match(measure('전문가형','댓글'),/자료 요청/);
for(const bad of [{slot:3},{slot:11},{slot:'07'},{slot:[]},{slot:' __proto__'},{profile:'toString'},{profile:'영업자료'},{conversion:'가'.repeat(121)}]){
 for(const parse of [brief,referenceBrief])assert.throws(()=>parse({...brand,...bad}),{status:400});
}
assert.equal(strategyFields({},'CTA형').profile,'자동');
const reply={cta:'댓글에 사진을 남기면 체크리스트를 DM으로 보내드립니다.',design:{item:'사진',reward:'체크리스트'}};
const verified={goal:'댓글',route:'사진 댓글에 체크리스트 DM 전달'};
checkPromises(reply,verified);
assert.throws(()=>checkPromises(reply,{goal:'댓글',conversion:verified.route,reference:{caption:verified.route}}),{status:502});
for(const caption of ['댓글로 남기면 자동 DM 발송','예약 100건 보장합니다','매출을 보장해요']){
 assert.throws(()=>checkPromises({...reply,caption},verified),{status:502});
}
for(const channel of ['문의','전화','스레드','이메일','미팅','후속']){
 const [copy,tip]=salesExample(channel,'브랜드');
 assert.ok(copy&&tip);
 assert.doesNotMatch(copy,/만원|건 보장|자동 DM/);
}
assert.match(salesExample('미팅','퍼스널')[0],/첫 방문 상담[\s\S]*7\. 견적/);
assert.match(salesExample('이메일','브랜드')[0],/첫 구매[\s\S]*두 편/);
console.log('PASS 3331, profiles, 10 distinct shots, revisions, confidentiality and sales guidance');
