import {actionIssues} from './quality.mjs';
import {sameSubject} from './public/link-tools.mjs';

const norm=s=>String(s||'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const has=(s,t)=>!!norm(t)&&norm(s).includes(norm(t));
const count=/(\d+|(?<![가-힣])(?:한|두|세|네|다섯))\s*(가지|단계|종류|개(?!월|인|선)|곳|동작|포인트|항목|수칙|팁|질문)/g;
const quantity=n=>Number(n)||({한:1,두:2,세:3,네:4,다섯:5})[n];
const claims=s=>Array.from(String(s).matchAll(count),m=>quantity(m[1]));
const ordinal=/^(?:\[(?:진행자|친구)\]\s*)?(?:첫째|둘째|셋째|넷째|다섯째|첫\s*번째|두\s*번째|세\s*번째|\d+[.)])[,.)\s]*/;
const vague=/^(?:이것|이거|이렇게|방법|기준|포인트|두가지|두번째|다음|하나|더|잘|같이|한번|잘보고|을|를|만|먼저|부터)*(?:확인|비교|체크|보|봐|알아보|알아봐|살펴보|살펴봐)(?:하|해|주|보|봐|세|요|죠|면|됩니다|세요|니다|겠습니다|자)*$/;
const stop=()=>{throw Object.assign(Error('원문에 근거한 대본을 완성하지 못했습니다. 기존 원문과 이전 대본은 유지했습니다.'),{status:502})};
const channel=/프로필\s*링크|상담\s*신청란|신청\s*폼|공식몰|스마트스토어|카카오톡|(?<![A-Za-z])DM(?![A-Za-z])|디엠|쪽지|홈페이지|예약\s*페이지/gi;
const unverified=(s,b)=>(s.match(channel)||[]).some(x=>!has(b.route+' '+b.facts,x));
function coreSubject(raw,b){
 if(b.focus)return b.focus;
 const r=b.reference,topic=b.topic===sameSubject?
  ([r.title,r.spoken,r.subtitle,r.slides,r.publicTitle].filter(Boolean).join(' ')||r.caption||r.scenes||r.action):b.topic;
 const subject=raw.subject?.trim();
 if(subject&&subject.length<=45&&has(topic,subject))return subject;
 if(b.topic!==sameSubject&&b.topic.length<=35)return b.topic;
 return '';
}
function candidate(copy,reason,i){
 return {text:copy,reason,empathy:[5,4,4][i],benefit:[5,5,4][i],curiosity:[4,4,5][i],parts:{audience:'',gain:'',number:'',verb:''}};
}
// A conservative, editable consultation script if the returned draft drifts.
// Never infer a procedure, diagnosis, offer or conversion channel from the reference.
function consultation(b){
 const topic=b.focus,short=b.duration!==30,pair=b.presentation==='2인 대화형';
 const cost=/가격|비용|금액|견적/.test([b.reference.spoken,b.reference.subtitle,b.facts].join(' '));
 const answers=cost?[
  short?'첫째, 제게 맞는 방법은요?':'첫째, 제 '+topic+'에는 어떤 관리가 맞고, 왜 그런가요?',
  short?'둘째, 총 얼마인가요?':'둘째, 안내받은 금액에 추가 비용까지 합치면 총 얼마인가요?'
 ]:[
  short?'첫째, 웃으며 입가를 짚어요.':'첫째, 거울을 보고 웃으며 입가에서 신경 쓰이는 곳을 짚어 보세요.',
  short?'둘째, 힘을 빼고 비교해요.':'둘째, 표정을 풀었을 때도 같은 부분이 눈에 띄는지 비교하세요.'
 ];
 const hook=pair&&cost?'상담 때 뭘 물어볼까?':'웃을 때만 신경 쓰이세요?';
 const intro=short||!cost?hook:hook+'\n표정을 풀어도 보이세요? 상담에선 이렇게 물어보세요.';
 const transition=cost?(short?'방법과 비용을 비교하세요.':'그래야 내게 맞는 방법과 실제 드는 비용을 함께 비교할 수 있어요.'):
  (short?'그 차이를 기억하세요.':'그 차이를 말하면 어느 순간이 고민인지 정확히 설명할 수 있어요.');
 const heads=cost?[topic+' 고민, 질문 2개로 방법과 비용을 비교하세요',topic+' 상담이 막막하면 이 2가지를 물어보세요',topic+' 관리, 가격 보기 전 던질 질문 2개']:
  [topic+' 고민, 표정 2개로 설명해 보세요',topic+' 상담 전 거울로 확인할 2가지',topic+' 어디가 고민인지 2단계로 짚어보세요'];
 const cta=short?topic+' 관리법을 상담해 보세요.':
  topic+'이 신경 쓰이는 순간을 적어 상담을 신청해 주세요.';
 const reaction=cost?'그럼 방법과 총액을 같이 물어볼래.':'두 표정부터 보여줘야겠다.';
 return {
  title:topic+(cost?' 상담에서 관리 방법과 비용을 비교하는 법':' 상담에서 내 고민을 정확히 설명하는 법'),
  target:topic+' 관리 상담을 앞둔 분',headlines:heads.map((h,i)=>candidate(h,
   ['상담에서 바로 쓸 방법을 제안합니다.','고객이 느끼는 막막함을 짚습니다.','비교할 기준을 먼저 보여줍니다.'][i],i)),
  recommended:0,body:[pair?'[친구] '+hook:intro,answers.map(s=>pair?'[진행자] '+s:s).join('\n'),
   pair?'[친구] '+reaction:transition],
  cta,caption:topic+(cost?' 상담을 앞두고 있다면 내게 맞는 관리 방법과 그 이유, 추가 비용을 포함한 총액을 함께 물어보세요.':' 상담에서 웃을 때와 무표정일 때의 차이를 설명해 보세요.')+'\n\n'+cta,
  directions:cost?'거울 속 입가를 짚고 메모장에 관리 방법과 총비용을 두 줄로 적습니다.':'거울 앞에서 웃을 때와 표정을 풀었을 때를 차례로 보여줍니다.',
  analysis:{hook:'원문의 '+topic+' 고민',need:cost?'관리 방법과 비용 비교':'상담 준비',transition:'고민에서 상담으로 연결',rhythm:'질문과 답변'},
  editorial:true,goal:b.goal
 };
}

// Estimate Korean reading time on the exact spoken copy, including the CTA.
// Do not truncate a sentence, remove a solution or count stage directions.
function fitsTake(p,b){
 if(b.format!=='shortform')return true;
 const lines=p.body.join('\n').split('\n').map(s=>s.trim()).filter(s=>s&&!/^\[(자막|동작|화면|촬영|편집)\]/.test(s));
 if(!lines.length)return true;
 const speech=lines.join('\n').replace(/\[(친구|진행자)\]/g,'');
 const opening=norm(speech.split(/[?？!！。.\n]/)[0]);
 const cta=norm(p.cta);
 if(norm(speech+p.cta).length>Math.floor(b.duration*4.5)||cta.length>({15:17,20:22,30:32})[b.duration])return false;
 if(b.goal==='상담'&&(/물어볼수있게|상담할지|도와드릴게요/.test(cta)||opening.length>16))return false;
 return true;
}

function prepare(raw,b,inspect){
 const card=b.format==='cardnews';
 const subject=coreSubject(raw,b);
 let answers=[],body=raw.body,design=raw.design;
 if(!card){
  if(!Array.isArray(body?.solution)||!body.solution.length||body.solution.length>12)stop();
  const seen=new Set();
  for(const line of body.solution){
   if(typeof line!=='string')stop();
   const key=norm(line.replace(ordinal,''));
   if(key.length<3||vague.test(key)||seen.has(key))stop();
   seen.add(key);answers.push(line.trim());
  }
  body={...body,solution:answers.join('\n')};
  if(design)design={...design,proof:answers.map(line=>line.replace(ordinal,'').slice(0,100))};
 }
 const heads=raw.headlines?.map(h=>({...h,text:h.copy?.trim()||h.text}));
 const p=inspect({...raw,body,design,headlines:heads},b);
 const n=card?p.quality.proof.length:answers.length;
 // Only change list counts, never prices, measurements, durations or verified facts.
 const align=s=>n?s.replace(count,(match,k,unit)=>quantity(k)===n?match:n+unit):s;
 if(!card){
  p.title=align(p.title);
  p.headlines=p.headlines.map(h=>({...h,text:align(h.text)}));
  p.caption=align(p.caption);
 }
 const validCounts=s=>claims(s).every(v=>v===n);
 const text=[p.title,...p.headlines.map(h=>h.text),...p.body,p.caption,p.cta].join('\n');
 if(b.focus&&(/(?:발자국?|팔자국|팔짜)\s*주름|인형처럼|얼굴\s*비율|완전\s*제거|효과\s*보장/.test(text)||
    !has(p.title,b.focus)||!has(p.body.join(' ')+p.cta,b.focus)))stop();
 if(!validCounts(p.title)||!validCounts(p.caption)||!validCounts(p.body[0]))stop();
 if(!card&&answers.some((a,i)=>/^(첫째|둘째|셋째|넷째|다섯째)/.test(a)&&!a.startsWith(['첫째','둘째','셋째','넷째','다섯째'][i])))stop();
 if(!subject&&b.topic===sameSubject&&raw.subject)stop();
 if(subject&&!has(p.title,subject)&&!has(p.body.join(' '),subject))stop();
 const validHead=h=>validCounts(h.text)&&(!b.focus||has(h.text,b.focus))&&norm(h.text).length<=36&&
  !/(댓글|구매|주문|상담 신청).{0,12}(남겨|하세요|해요|신청해)/.test(h.text);
 const options=p.headlines.map((h,i)=>({h,i})).filter(({h},i)=>validHead(h)&&p.headlines.findIndex(x=>norm(x.text)===norm(h.text))===i);
 if(!options.length)stop();
 const relevant=options.filter(({h})=>has(h.text,subject));
 const candidates=relevant.length?relevant:options;
 const concise=candidates.filter(({h})=>norm(h.text).length<=22);
 const ranked=concise.length?concise:candidates;
 const preferred=ranked.find(({i})=>i===p.recommended)||ranked[0];
 const finalHeads=options.map(({h})=>h);
 const last=p.caption.split('\n').filter(l=>l.trim()&&!l.trim().startsWith('#')).at(-1)||'';
 if(actionIssues(p.cta,b.goal)||unverified(p.cta,b)||unverified(p.caption,b))stop();
 if(b.focus&&(!claims(preferred.h.text).length||!card&&answers.length<2&&claims(raw.headlines[p.recommended].copy).some(n=>n>1)))stop();
 if(b.goal==='상담'&&(norm(p.cta).length<13||/상담(?:을)?신청하세요$/.test(norm(p.cta))&&norm(p.cta).length<18))stop();
 if(p.quality.issues.some(s=>/본문의 전환 요청|마지막 친구|한 사람의 시연/.test(s)))stop();
 const caption=actionIssues(last,b.goal)?(p.caption.slice(0,p.caption.lastIndexOf(last)).trimEnd()+'\n'+p.cta).trim():p.caption;
 if(caption.length>2000||p.headlines.some(h=>h.text.length>200)||p.title.length>200)stop();
 return {title:p.title,headlines:finalHeads,recommended:finalHeads.indexOf(preferred.h),body:p.body,
  target:p.target,analysis:p.analysis,cta:p.cta,caption,directions:p.directions,goal:b.goal};
}
export function finalizeScript(raw,b,inspect){
 try{
  const compact=raw?.shortTake;
  const alternative=b.format==='shortform'&&Array.isArray(compact?.solution)&&compact.solution.length===raw.body?.solution?.length;
  try{
   const plan=prepare(raw,b,inspect);
   if(fitsTake(plan,b))return plan;
  }catch(e){if(e.status!==502||!alternative)throw e}
  if(!alternative)stop();
  // Both takes belong to this same response. Never retry the API in the editor.
  const {cta,...body}=compact;
  const shorter=prepare({...raw,body,cta},b,inspect);
  if(b.goal==='상담'&&/도와드릴게요|상담할지|물어볼 수 있게/.test(shorter.caption))
   shorter.caption=shorter.title+'\n\n'+shorter.cta;
  if(!fitsTake(shorter,b))stop();
  return shorter;
 }
 catch(e){
  if(b.focus&&b.goal==='상담'&&b.format==='shortform'&&!b.route&&!b.revision&&e.status===502)
   return consultation(b);
  throw e;
 }
}
