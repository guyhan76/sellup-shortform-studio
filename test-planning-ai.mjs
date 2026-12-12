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
const mock={...rules,concept:'첫 화면은 달력',review:'날짜 표기 확인',recommended:1};
const request=brief({...input,organization_id:'org-private',project_id:'proj_private',clientId:'private-id',email:'private@example.test',intro:'private-intro',raw:'private-drive',revision:{request:'첫 문장 압축',script:'전시회',hook:'달력',caption:'저장',note:'private-note'}});
let calls=0;
const result=await generatePlan(request,'ai',env,async(url,init)=>{
 calls++;
 const body=JSON.parse(init.body);
 ok(['훅 6~14자','해결·근거 45~75자','문장 3개','화면 없이 대사만'].every(part=>body.instructions.includes(part)),'Korean dialogue budgets and spoken demonstration in the request');
 ok(init.headers['OpenAI-Project']==='proj_test'&&init.headers['OpenAI-Organization']==='org-test','Provider scope comes only from server configuration');
 ok(!init.body.includes('proj_test')&&!init.body.includes('org-test'),'Billing scope stays out of the prompt');
 ok(url==='https://api.openai.com/v1/responses'&&init.redirect==='error'&&!body.store&&body.text.format.strict,'Fixed endpoint and strict nonstored request');
 ok(!init.body.includes('private')&&body.input.includes(input.tone)&&body.input.includes('첫 문장 압축'),'Explicit brand fields and revision only');
 ok(['1차 강의','2차 강의','이문공호','A형','노출형','최종안'].every(t=>body.instructions.includes(t)),'Both lecture guides, objective and review included');
 return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(mock)}]}]})};
});
ok(result.speechGuide.length===4&&result.speechGuide[2].start===8&&result.speechGuide[2].end===23,'Authoritative 30-second guide returned for editor checks');
ok(speechGuide(20)[2].min===30&&speechGuide(15)[2].max===35&&speechGuide(15)[3].min<=speechGuide(15)[3].max,'Shorter plans use their own dialogue budgets');
ok(calls===1&&result.mode==='ai'&&result.review===mock.review,'One request with in-response review');
ok(result.scenes[0].dialogue===mock.headlines[1].text&&result.scenes[0].subtitle===mock.headlines[1].text&&result.scenes[3].dialogue===result.cta,'Recommendation and CTA aligned');
for(const [key,patch] of Object.entries({
 duplicate:{headlines:Array(3).fill(mock.headlines[0])},missing:{review:''},editing:{scenes:mock.scenes.map(s=>({...s,edit:''}))},
 price:{caption:'지금 9,900원'},promise:{cta:'무조건 성공'},wrongFormat:{cards:[{}]}
})){
 assert.throws(()=>validatePlan({...mock,...patch},b),e=>e.status===502);ok(true,key+' rejected');
}
const cards=rulePlan(brief({...input,format:'cardnews'})).cards;
ok(validatePlan({...mock,cards,caption:'지금 9,900원'},{...b,format:'cardnews',offer:'9900원'}).cards.length===8,'Verified price and eight cards accepted');
let attempts=0;
for(const status of [401,403,429,500]){
 await assert.rejects(generatePlan(b,'ai',env,async()=>{attempts++;return {ok:false,status,json:()=>({error:'private'})}}),e=>e.status>=400&&!e.message.includes('private'));
}
ok(attempts===4,'Provider failures never trigger automatic retry or expose raw errors');
console.log(count+' AI fixture checks passed.');
