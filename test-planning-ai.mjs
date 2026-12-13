import assert from 'node:assert/strict';
import {brief,generatePlan,rulePlan,validatePlan,aiEnabled,speechGuide} from './planning.mjs';
let count=0;
const ok=(v,msg)=>{assert.ok(v,msg);console.log('PASS AI fixture',++count,msg)};
const input={topic:'전시 일정표',target:'첫 관람객',problem:'이번 주 전시, 놓치셨나요?',benefit:'전시 날짜를 한눈에 확인',type:'노출형',goal:'저장',tone:'다정하게',color:'주황색'};
const b=brief(input),rules=rulePlan(b);
ok(!/을\(를\)|\? 때/.test(JSON.stringify(rules)),'No broken particle or question suffix');
ok(rules.headlines[0].empathy!==rulePlan(brief({...input,problem:'전시 일정'})).headlines[0].empathy,'Rule ratings respond to phrasing');
ok(rules.scenes.every(s=>s.edit&&s.direction)&&rules.tips.includes(input.tone),'Separate camera and edit cues');
assert.throws(()=>brief({...input,type:'other'}));
assert.throws(()=>brief({...input,revision:{request:'더 짧게'}}));
ok(true,'Invalid objective and incomplete revision rejected');
const env={STUDIO_AI_ENABLED:'1',STUDIO_AI_API_KEY:'fixture',STUDIO_AI_MODEL:'fixture',STUDIO_AI_ORGANIZATION_ID:'org-test',STUDIO_AI_PROJECT_ID:'proj_test'};
ok(!aiEnabled({...env,STUDIO_AI_ENABLED:'0'})&&!aiEnabled({...env,STUDIO_AI_API_KEY:''}),'Switch and dedicated key required');
ok(aiEnabled(env),'Dedicated server-side organization and project accepted');
let unexpected=0;
for(const broken of [
 {STUDIO_AI_PROJECT_ID:undefined},{STUDIO_AI_ORGANIZATION_ID:''},
 {STUDIO_AI_PROJECT_ID:'org-wrong'},{STUDIO_AI_PROJECT_ID:'proj_test\r\nOther: injected'},
 {STUDIO_AI_ORGANIZATION_ID:'proj_wrong'},{STUDIO_AI_API_KEY:' '}
]){
 const cfg={...env,...broken};
 assert.equal(aiEnabled(cfg),false);
 await assert.rejects(generatePlan(b,'ai',cfg,async()=>{unexpected++}),e=>e.status===503);
}
ok(unexpected===0,'Missing or malformed scope stops before any network request');
ok((await generatePlan(b,'rules',{},async()=>{unexpected++})).mode==='rules'&&unexpected===0,'Free drafts work without project configuration');
const parts={audience:'첫 관람객',number:'1컷',gain:'전시 날짜',verb:'확인'};
const design={points:['지도에서 동선 파악','달력에서 일정 확인'],selection:'날짜를 확인한다',proof:['전시 날짜'],path:'',item:'',reward:''};
const mock={...rules,design,headlines:rules.headlines.map((h,i)=>({...h,parts:{...parts,verb:['확인','비교','볼까요?'][i]},text:'첫 관람객 전시 날짜 1컷 '+['확인','비교','볼까요?'][i]})),concept:'첫 화면은 달력',review:'날짜 표기 확인',recommended:1};
const request=brief({...input,organization_id:'org-private',project_id:'proj_private',clientId:'private-id',email:'private@example.test',intro:'private-intro',raw:'private-drive',revision:{request:'첫 문장 압축',script:'전시회',hook:'달력',caption:'저장',note:'private-note'}});
let calls=0;
const result=await generatePlan(request,'ai',env,async(url,init)=>{
 calls++;
 const body=JSON.parse(init.body);
 const spec=body.text.format.schema;
 assert.equal(Object.keys(spec.properties).at(-1),'design');
 assert.deepEqual(spec.properties.headlines.items.properties.parts.required,['audience','gain','number','verb']);
 assert.equal('text' in spec.properties.headlines.items.properties,false);
 ok(['인트로 6~14자','문제 해결 36~60자','상품 전환 9~15자','문장 3개','화면 없이 대사만'].every(part=>body.instructions.includes(part)),'Korean dialogue budgets and spoken demonstration in the request');
 ok(init.headers['OpenAI-Project']==='proj_test'&&init.headers['OpenAI-Organization']==='org-test','Provider scope comes only from server configuration');
 ok(!init.body.includes('proj_test')&&!init.body.includes('org-test'),'Billing scope stays out of the prompt');
 ok(url==='https://api.openai.com/v1/responses'&&init.redirect==='error'&&!body.store&&body.text.format.strict,'Fixed endpoint and strict nonstored request');
 ok(!init.body.includes('private')&&body.input.includes(input.tone)&&body.input.includes('첫 문장 압축'),'Explicit brand fields and revision only');
 ok(['1차 강의','2차 강의','이문공호','A형','노출형','최종안','숙제 1','숙제 2','design.proof'].every(t=>body.instructions.includes(t)),'Both lecture guides, objective and review included');
 return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(mock)}]}]})};
});
ok(result.speechGuide.length===5&&result.speechGuide[2].start===8&&result.speechGuide[2].end===11&&result.speechGuide[3].end===23,'Authoritative 30-second guide returned for editor checks');
ok(speechGuide(20)[3].min===24&&speechGuide(15)[3].max===25&&speechGuide(15)[4].min<=speechGuide(15)[4].max,'Shorter plans use their own dialogue budgets');
ok(calls===1&&result.mode==='ai'&&result.review===mock.review,'One request with in-response review');
ok(result.scenes[0].dialogue===mock.scenes[0].dialogue&&result.scenes[0].dialogue!==result.headlines[result.recommended].text&&result.scenes[0].subtitle===result.headlines[result.recommended].text&&result.recommended===0&&result.scenes[4].dialogue===result.cta,'Recommended subtitle and CTA aligned without overwriting the opening line');
for(const [key,patch] of Object.entries({
 duplicate:{headlines:Array(3).fill(mock.headlines[0])},missing:{review:''},editing:{scenes:mock.scenes.map(s=>({...s,edit:''}))},
 price:{caption:'지금 9,900원'},promise:{cta:'무조건 성공'},wrongFormat:{cards:[{}]}
})){
 assert.throws(()=>validatePlan({...mock,...patch},b),e=>e.status===502);ok(true,key+' rejected');
}
const {cards,scenes:cardScenes}=rulePlan(brief({...input,format:'cardnews'}));
ok(validatePlan({...mock,cards,scenes:cardScenes,caption:'지금 9,900원'},{...b,format:'cardnews',offer:'9900원'}).cards.length===8,'Verified price and eight cards accepted');
let attempts=0;
for(const status of [401,403,429,500]){
 await assert.rejects(generatePlan(b,'ai',env,async()=>{attempts++;return {ok:false,status,json:()=>({error:'private'})}}),e=>e.status>=400&&!e.message.includes('private'));
}
ok(attempts===4,'Provider failures never trigger automatic retry or expose raw errors');
const buy=brief({...input,topic:'접이식 컵',goal:'구매',presentation:'1인 시연형',route:'프로필 링크에서 접이식 컵 주문',evidence:'손잡이를 접고 뚜껑을 끼운다.'});
const demo={...mock,headlines:['캠핑족, 짐 줄이는 2단계 따라 해요','캠핑족, 짐 줄이는 2단계 볼까요?','캠핑족, 짐 줄이는 2단계 확인해요'].map((text,i)=>({...mock.headlines[i],text,parts:{audience:'캠핑족',number:'2단계',gain:'짐 줄이는',verb:['따라 해요','볼까요?','확인해요'][i]}})),
 design:{points:['가방에 컵 수납','손잡이 접어 폭 줄이기'],selection:'짐을 줄이는 두 동작을 보여 준다.',proof:['손잡이를 접고','뚜껑을 끼워요'],path:'프로필 링크',item:'접이식 컵',reward:''},
 scenes:mock.scenes.map((v,i)=>({...v,dialogue:['컵이 또 걸려요?','가방 옆 주머니에 컵 손잡이가 매번 걸려요.','이 접이식 컵을 볼게요.','손잡이를 접고 뚜껑을 끼워요. 아까 옆으로 튀어나왔던 손잡이가 컵 옆에 붙어 있죠? 옆에 넣고 지퍼를 닫으면 가방에 여유가 생겨요.','주문하세요.'][i]})),
 cta:'프로필 링크에서 접이식 컵을 주문하세요.',caption:'프로필 링크에서 접이식 컵을 주문하세요.'};
const qa=(patch={})=>validatePlan({...demo,...patch},buy).quality;
ok(qa().issues.length===0&&qa().heads.every(x=>x.includes('2단계')),'One-person order has all four spans, both demonstrations and purchase route');
ok(qa({design:{...demo.design,proof:['손잡이를 접고','손잡이를 접고']}}).issues.some(x=>x.includes('근거 1개')),'Repeated demonstration does not pay off two promises');
ok(qa({cta:'프로필 링크에서 주문하세요.'}).issues.some(x=>x.includes('상품명')),'Product must appear in order CTA');
ok(qa({caption:'저장해 주세요.'}).issues.some(x=>x.includes('캡션')),'Caption stays on goal');
ok(qa({headlines:demo.headlines.map(h=>({...h,text:h.text.replace('캠핑족','누구나')}))}).issues.some(x=>x.includes('타겟')),'Invented target evidence cannot validate missing copy');
assert.throws(()=>brief({...input,presentation:'fake'}));
assert.throws(()=>brief({...input,route:'a'.repeat(401)}));
assert.throws(()=>qa({design:{...demo.design,points:[]}}),e=>e.status===502);
ok(true,'Reject invalid presentation, oversized routing input and malformed outline');
const fragments=demo.headlines.map(({text,...h})=>h);
const composed=validatePlan({...demo,headlines:fragments},buy);
ok(composed.headlines[0].text==='캠핑족, 짐 줄이는 2단계 따라 해요'&&composed.scenes[0].subtitle===composed.headlines[1].text&&composed.scenes[0].dialogue==='컵이 또 걸려요?','One canonical short headline built from fragments and separate opening');
ok(qa({design:{...demo.design,path:'프로필 링크를 눌러서'}}).issues.length===0,'An exact shared profile link outranks a paraphrased evidence label');
const unmatched=qa({design:{...demo.design,proof:['통을 접고 고정한다','뚜껑 장착']}});
ok(unmatched.issues.some(x=>x.includes('대조하지 못했습니다'))&&!unmatched.issues.some(x=>x.includes('근거 0개'))&&!unmatched.proof.length,'Unmatched input excerpts are not zero demonstrations');
ok(qa({scenes:demo.scenes.map(x=>({...x,dialogue:'짧아요.'}))}).issues.some(x=>x.includes('30초')),'Short spoken draft marked even when visual cues are long');
const paidFixture=patch=>generatePlan(buy,'ai',env,async()=>({ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({...demo,...patch})}]}]})}));
const plan=await paidFixture({headlines:fragments});
ok(plan.scenes.map(s=>s.role).join('/')==='인트로/문제 제기/상품 전환/문제 해결/CTA'&&plan.scenes[0].subtitle===plan.headlines[plan.recommended].text,'Direct AI uses five stages and a checked opening');
for(const patch of [
 {cta:'프로필 링크에서 주문하세요.'},
 {cta:'프로필 링크에서 접이식 컵을 주문하고 댓글을 남겨 주세요.'},
 {design:{...demo.design,proof:['이 접이식 컵을 볼게요.']}},
 {scenes:demo.scenes.map((s,i)=>i?s:{...s,dialogue:'오늘은 캠핑을 떠날 때 짐을 줄이는 방법을 자세히 알려 드릴게요.'})}
])await assert.rejects(paidFixture(patch),e=>e.status===502);
ok(true,'Direct AI checks CTA, proof outside solution and first spoken line before publishing a draft');
for(const duration of [15,20,30]){
 const p=rulePlan(brief({...input,duration,target:'전시 일정이 궁금한 첫 관람객',benefit:'전시 날짜와 입장 가능 시간을 한눈에 비교할 수 있어요.'}));
 ok(p.headlines.every(h=>Array.from(h.text.replace(/\s/g,'')).length<=16)&&p.scenes.length===5&&p.scenes.at(-1).end===duration&&p.scenes[0].dialogue!==p.scenes[0].subtitle,duration+'s free draft has compact first frame and separate hook');
}
const reply=rulePlan(brief({...input,goal:'댓글',offer:'달력'}));
ok(reply.cta==='댓글에 ‘달력’ 남겨 주세요.'&&reply.scenes.at(-1).dialogue===reply.cta&&!reply.cta.includes('DM'),'Free CTA uses supplied keyword only and does not promise delivery');
const updated=await paidFixture({caption:'가방 옆 칸이 좁다면?\n저장하세요.\n#캠핑'});
ok(updated.caption==='가방 옆 칸이 좁다면?\n'+updated.cta+'\n#캠핑','CTA repair keeps existing caption and hashtags');
const firstCar=brief({topic:'월 유지비 계산표',target:'첫차족',problem:'할부금만 계산하면 매달 나갈 돈을 놓쳐요.',benefit:'숨은 비용 확인',evidence:'보험료와 예상 정비비를 월 단위로 나눠서 할부금에 더해요.',goal:'저장'});
const free=rulePlan(firstCar);
ok(free.headlines[0].text==='첫차족, 숨은 비용 2개 찾기'&&free.headlines.every(h=>h.parts.number==='2개')&&free.scenes[3].subtitle==='보험료 · 예상 정비비'&&free.scenes[3].dialogue===firstCar.evidence,'Count only the two named expenses and keep the complete spoken explanation');
ok(free.scenes[0].dialogue==='이 금액이 전부일까요?'&&!free.scenes[0].dialogue.includes('어떻게 가능'),'Cost hook asks the customer question');
for(const [evidence,number] of [['1. 출입구\n2. 주차장\n3. 안내소','3개'],['비용\n비용','1가지'],['1,000원','1가지'],['','1가지']]){
 const outline=rulePlan({...firstCar,evidence});
 ok(outline.headlines.every(h=>h.parts.number===number&&!h.text.includes('1컷')),'Only distinct supplied items can increase the promise to '+number);
}
console.log(count+' AI fixture checks passed.');
