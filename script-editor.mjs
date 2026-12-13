import {actionIssues} from './quality.mjs';
import {sameSubject} from './public/link-tools.mjs';

const norm=s=>String(s||'').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
const has=(s,t)=>!!norm(t)&&norm(s).includes(norm(t));
const count=/(\d+|한|두|세|네|다섯)\s*(가지|단계|종류|개(?!월)|곳|동작|포인트|항목|수칙|팁|질문)/g;
const quantity=n=>Number(n)||({한:1,두:2,세:3,네:4,다섯:5})[n];
const claims=s=>Array.from(String(s).matchAll(count),m=>quantity(m[1]));
const ordinal=/^(?:\[(?:진행자|친구)\]\s*)?(?:첫째|둘째|셋째|넷째|다섯째|첫\s*번째|두\s*번째|세\s*번째|\d+[.)])[,.)\s]*/;
const vague=/^(?:이것|이거|이렇게|방법|기준|포인트|두가지|두번째|다음|하나|더|잘|같이|한번|잘보고|을|를|만|먼저|부터)*(?:확인|비교|체크|보|봐|알아보|알아봐|살펴보|살펴봐)(?:하|해|주|보|봐|세|요|죠|면|됩니다|세요|니다|겠습니다|자)*$/;
const stop=()=>{throw Object.assign(Error('원문에 근거한 대본을 완성하지 못했습니다. 기존 원문과 이전 대본은 유지했습니다.'),{status:502})};
const channel=/프로필\s*링크|상담\s*신청란|신청\s*폼|공식몰|스마트스토어|카카오톡|DM|디엠|쪽지|홈페이지|예약\s*페이지/gi;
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
 const topic=b.focus,short=b.duration===15,pair=b.presentation==='2인 대화형';
 const cost=/가격|비용|금액|견적/.test([b.reference.spoken,b.reference.subtitle,b.facts].join(' '));
 const answers=cost?[
  short?'첫째, 기본 비용에 뭐가 포함되나요?':'첫째, 처음 안내받은 금액에 어떤 관리까지 포함되나요?',
  short?'둘째, 추가하면 총 얼마인가요?':'둘째, 별도로 드는 비용까지 더하면 총 얼마인가요?'
 ]:[
  short?'첫째, 웃을 때 어느 쪽이 신경 쓰이나요?':'첫째, 웃을 때 어느 쪽 선이 신경 쓰이는지 거울로 짚어 보세요.',
  short?'둘째, 표정을 풀어도 같은가요?':'둘째, 표정을 풀었을 때도 그 자리가 신경 쓰이는지 살펴보세요.'
 ];
 const hook=cost?'견적이 왜 다르죠?':'웃을 때만 신경 쓰이세요?';
 const intro=short?hook:hook+(cost?' '+topic+' 때문에 알아봤는데 가격만 봐선 모르겠죠.':' 막상 상담할 땐 어디부터 말해야 할지 막막하죠.');
 const transition=cost?(short?'같은 조건으로 비교하세요.':'이렇게 물으면 같은 조건에서 비용을 비교할 수 있어요.'):(short?'그 차이를 설명하세요.':'그 차이를 말하면 어떤 순간이 불편한지 구체적으로 전달할 수 있어요.');
 const heads=cost?[topic+' 상담 전, 총비용 묻는 질문 2개',topic+' 견적이 다르다면? 2가지만 물어보세요',topic+' 비용, 같은 조건으로 비교할 질문 2개']:
 [topic+' 상담 전 거울로 확인할 2가지',topic+' 고민, 표정 2개로 설명해 보세요',topic+' 어디가 고민인지 2단계로 짚어보세요'];
 const cta=cost?'“'+topic+' 관리에 드는 총비용을 알고 싶어요”라고 상담을 신청해 주세요.':
  '신경 쓰이는 표정을 알려주고 '+topic+' 관리 방법을 상담해 보세요.';
 return {
  title:topic+(cost?' 관리 견적을 같은 조건으로 비교하는 법':' 상담에서 내 고민을 정확히 설명하는 법'),
  target:topic+' 관리 상담을 앞둔 분',headlines:heads.map((h,i)=>candidate(h,
   ['상담에서 바로 쓸 질문으로 시작합니다.','고객이 느끼는 막막함을 짚습니다.','비교할 기준을 먼저 보여줍니다.'][i],i)),
  recommended:0,body:[pair?'[친구] '+hook:intro,answers.map(s=>pair?'[진행자] '+s:s).join('\n'),
   pair?'[친구] '+(cost?'그럼 총액을 적어서 비교해야겠다.':'두 표정부터 보여줘야겠다.'):transition],
  cta,caption:topic+(cost?' 상담에서 견적을 비교할 땐 기본 항목과 추가 비용을 나눠 물어보세요.':' 상담에서 웃을 때와 무표정일 때의 차이를 설명해 보세요.')+'\n\n'+cta,
  directions:cost?'비용표의 포함 항목에 밑줄을 긋고 추가 비용을 더한 합계를 보여줍니다.':'거울 앞에서 웃을 때와 표정을 풀었을 때를 차례로 보여줍니다.',
  analysis:{hook:'원문의 '+topic+' 고민',need:cost?'비용 비교':'상담 준비',transition:'고민에서 상담으로 연결',rhythm:'질문과 답변'},
  editorial:true,goal:b.goal
 };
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
 const validCounts=s=>claims(s).every(v=>v===n);
 const text=[p.title,...p.headlines.map(h=>h.text),...p.body,p.caption,p.cta].join('\n');
 if(b.focus&&(/(?:발자국?|팔자국|팔짜)\s*주름|인형처럼|얼굴\s*비율|완전\s*제거|효과\s*보장/.test(text)||
    !has(p.title,b.focus)||!has(p.body.join(' ')+p.cta,b.focus)))stop();
 if(!validCounts(p.title)||!validCounts(p.caption)||!validCounts(p.body[0]))stop();
 if(!subject&&b.topic===sameSubject&&raw.subject)stop();
 if(subject&&!has(p.title,subject)&&!has(p.body.join(' '),subject))stop();
 const validHead=h=>validCounts(h.text)&&(!b.focus||has(h.text,b.focus))&&
  !/(댓글|구매|주문|상담 신청).{0,12}(남겨|하세요|해요|신청해)/.test(h.text);
 const options=p.headlines.map((h,i)=>({h,i})).filter(({h})=>validHead(h));
 if(!options.length)stop();
 const preferred=options.find(({i})=>i===p.recommended)||options[0];
 const finalHeads=options.map(({h})=>h);
 const last=p.caption.split('\n').filter(l=>l.trim()&&!l.trim().startsWith('#')).at(-1)||'';
 if(actionIssues(p.cta,b.goal)||unverified(p.cta,b)||unverified(p.caption,b))stop();
 if(b.goal==='상담'&&(norm(p.cta).length<13||/상담(?:을)?신청하세요$/.test(norm(p.cta))&&norm(p.cta).length<18))stop();
 if(p.quality.issues.some(s=>/본문의 전환 요청|마지막 친구|한 사람의 시연/.test(s)))stop();
 const caption=actionIssues(last,b.goal)?p.caption.slice(0,p.caption.lastIndexOf(last)).trimEnd()+'\n'+p.cta:p.caption;
 return {title:p.title,headlines:finalHeads,recommended:finalHeads.indexOf(preferred.h),body:p.body,
  target:p.target,analysis:p.analysis,cta:p.cta,caption,directions:p.directions,goal:b.goal};
}
export function finalizeScript(raw,b,inspect){
 try{return prepare(raw,b,inspect)}
 catch(e){
  if(b.focus&&b.goal==='상담'&&b.format==='shortform'&&!b.route&&!b.revision&&e.status===502)
   return consultation(b);
  throw e;
 }
}
