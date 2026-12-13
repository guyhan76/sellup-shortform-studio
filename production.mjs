// One private journal per content. Immutable version payloads and review targets.
// Kept inside the existing transactional JSON row, including backups. Never trust
// client-posted journals and never include a journal in the general state query.
import {randomUUID} from 'node:crypto';

const fields=['title','hook','script','caption'];
const snapshot=c=>Object.fromEntries(fields.map(k=>[k,c[k]||'']));
const same=(a,b)=>fields.every(k=>(a[k]||'')===(b[k]||''));
const assetField={video:'reviewUrl',raw:'raw',final:'final'};
const hasScript=x=>!!(x.script||x.hook||x.caption);
const now=()=>Date.now();
const conflict=msg=>{throw Object.assign(new Error(msg),{status:409})};
const stale=()=>conflict('다른 창에서 내용이 바뀌었습니다. 이력을 다시 열어 주세요.');
const entry=(b,key)=>b.versions.find(v=>v.key===key);
const latest=(b,kind)=>b.versions.findLast(v=>v.kind===kind);
const tagFor=(kind,n)=>kind+'-'+n;
function add(b,kind,value,ts,extra={}){
 const n=(latest(b,kind)?.n||0)+1;
 const v={kind,n,key:tagFor(kind,n),ts,...value,...extra};
 b.versions.push(v);
 return v.key;
}
// n/key identify each immutable internal snapshot. Edition numbers identify
// documents across saves. Only publication, not an internal save, seals a draft.
function markShared(b,c){
 if(!c?.shared||c.shareParts&&!c.shareParts.includes('script'))return;
 const current=entry(b,b.active.script);
 if(current)current.sharedOnce=true;
}
export function scriptEditions(b){
 const sent=new Set(b.rounds.map(r=>r.kind==='script'?r.key:r.scriptKey));
 const approvals=new Set(b.rounds.filter(r=>r.kind==='script'&&r.decision==='approve').map(r=>r.key));
 let major=1,minor=0,previous;
 const out=new Map();
 for(const v of b.versions){
  if(v.kind!=='script')continue;
  const start=!!previous?.sealed;
  if(start){
   if(v.change==='correction')minor++;
   else{major++;minor=0}
  }
  const edition='V'+major+'.'+minor;
  previous={edition,sealed:!!v.sharedOnce||sent.has(v.key),final:approvals.has(v.key),first:start||!previous};
  out.set(v.key,previous);
 }
 return out;
}
function record(b,c,ts){
 const s=snapshot(c),existing=entry(b,b.active.script);
 if(!hasScript(s))delete b.active.script;
 else if(!existing||!same(existing,s))b.active.script=add(b,'script',s,ts);
 for(const kind of ['raw','video','final']){
  const url=c[assetField[kind]]||'';
  if(!url){delete b.active[kind];continue}
  const last=entry(b,b.active[kind]);
  if(last?.url!==url||kind==='final'&&last.videoKey!==b.active.video&&last.url===c.reviewUrl){
   const info=kind==='raw'?{}:{scriptKey:b.active.script};
   if(kind==='final')info.videoKey=b.active.video;
   b.active[kind]=add(b,kind,{url},ts,info);
  }
 }
}
function markReview(b,c,kind,version,ts){
 const key=b.active[kind];
 if(kind==='video'&&b.rounds.some(r=>r.kind==='script')&&!approved(b,'script'))conflict('대본 검수를 먼저 마쳐 주세요.');
 if(!key)conflict(kind==='script'?'검수할 대본을 입력하세요.':'검수할 영상 파일을 선택하세요.');
 const round={kind,key,version,ts,scriptKey:b.active.script};
 b.rounds.push(round);
}
function init(c,version){
 if(c?.production){markShared(c.production,c);return c.production}
 const b={active:{},versions:[],rounds:[],notes:[]};
 if(c){
  // Capture only records still available. No guessed earlier rounds or dates.
  if(c.scriptPair)b.active.script=add(b,'script',snapshot(c.scriptPair.planned),c.scriptPair.confirmedAt);
  record(b,c,null);markShared(b,c);
  if(c.shared&&c.stage==='고객 검수'&&b.active[c.reviewUrl?'video':'script'])
   markReview(b,c,c.reviewUrl?'video':'script',version,null);
 }
 return b;
}
function currentRound(b,kind){
 const r=b.rounds.findLast(x=>x.kind===kind);
 return r&&r.key===b.active[kind]&&r.scriptKey===b.active.script?r:null;
}
function approved(b,kind){return currentRound(b,kind)?.decision==='approve'}
function validateRelease(b,c){
 if(!['납품 완료','게시 완료'].includes(c.stage)||!b.rounds.length)return;
 for(const kind of ['script','video']){
  if(b.rounds.some(r=>r.kind===kind)&&!approved(b,kind))
   conflict(kind==='video'?'최신 영상 승인을 먼저 받아 주세요.':'최신 대본 승인을 먼저 받아 주세요.');
 }
 if(latest(b,'video')&&!approved(b,'video'))conflict('대본 승인과 영상 승인은 별도입니다. 검수할 영상을 먼저 요청하세요.');
 const final=entry(b,b.active.final);
 if(final&&final.videoKey!==b.active.video&&b.active.video)
  conflict('이전 납품본이 연결되어 있습니다. 이번 승인 영상에 맞는 납품 파일을 확인하세요.');
}
// Normal content edits are journaled too, including edits outside the new dialog.
export function capture(c,old,f,oldVersion){
 if(old&&f.productionToken!==undefined&&f.productionToken!==(old.production?.token||oldVersion))stale();
 const b=init(old,oldVersion);
 const previous=old&&b.rounds.findLast(r=>r.version===oldVersion);
 if(!old&&f.initialPlan&&hasScript(c)){
  const initial=snapshot(f.initialPlan);
  const limits={title:200,hook:2000,script:20000,caption:10000};
  if(!initial.title||!initial.script||fields.some(k=>typeof initial[k]!=='string'||initial[k].length>limits[k]))
   conflict('최초 기획안의 길이를 확인하세요.');
  if(!same(initial,c))b.active.script=add(b,'script',initial,now());
 }
 record(b,c,now());markShared(b,c);
 const isOpen=c.shared&&c.stage==='고객 검수';
 if(isOpen){
  const kind=['script','video'].includes(f.reviewKind)?f.reviewKind:
   (previous&&c.reviewVersion===oldVersion?previous.kind:c.reviewUrl?'video':'script');
  if(previous&&previous.kind!==kind&&c.reviewVersion===oldVersion)c.reviewVersion=randomUUID();
  if(!previous||c.reviewVersion!==oldVersion)markReview(b,c,kind,c.reviewVersion,now());
 }
 if(previous&&!previous.decision&&!previous.closedAt&&(!isOpen||c.reviewVersion!==oldVersion))previous.closedAt=now();
 if(c.stage==='승인 완료'&&b.rounds.length){
  const r=b.rounds.at(-1);
  if(!approved(b,r.kind)||r.decision!=='approve')conflict('고객이 승인한 버전만 승인 완료로 표시할 수 있습니다.');
 }
 validateRelease(b,c);
 b.token=randomUUID();
 c.production=b;
}
export function decisionFor(c,version,decision,feedback,ts){
 const b=init(c,version);
 const r=b.rounds.findLast(row=>row.version===version);
 if(!r||r.closedAt||r.decision||r.key!==b.active[r.kind]||r.scriptKey!==b.active.script)stale();
 Object.assign(r,{decision,feedback,respondedAt:ts});
 b.token=randomUUID();
 c.production=b;
}
export function summary(c,admin,version,history){
 const b=init(c,version);
 const byVersion=new Map(b.rounds.map(r=>[r.version,r]));
 const editions=scriptEditions(b);
 for(const h of history){
  const r=byVersion.get(h.version);
  if(r){
   h.kind=r.kind;h.n=entry(b,r.key)?.n;
   if(r.kind==='script')h.edition=editions.get(r.key)?.edition;
  }
 }
 const r=byVersion.get(version);
 const result={reviewKind:r?.kind||'',reviewNumber:r?entry(b,r.key)?.n:null};
 const edition=editions.get(b.active.script);
 if(edition){
  result.scriptEdition=edition.edition;
  if(admin)result.scriptSealed=edition.sealed||!!b.rounds.find(r=>r.kind==='script');
 }
 for(const kind of ['script','video']){
  const active=entry(b,b.active[kind]);
  if(active)result[kind]={n:active.n,approved:approved(b,kind)};
  const last=latest(b,kind);
  if(admin&&last&&last.key!==b.active[kind]&&!b.rounds.some(r=>r.key===last.key))result[kind+'Draft']=last.n;
 }
 return result;
}
export function readBook(c,version){
 const b=init(c,version);
 return {...b,token:b.token||version,pair:c.scriptPair||null};
}
// Private work never changes the client-facing copy. Submitting is explicit.
export function changeBook(c,f,version,{txt,url,select,assert}){
 const b=init(c,version);
 if(f.token!==(b.token||version))stale();
 const ts=now();
 const op=select(f.op,['draft','restore','send','note','source']);
 const v=entry(b,f.key);
 if(op==='source'){
  const link=url(f.link),script=txt(f.script,20000);
  assert(link||script,'원문이나 레퍼런스 링크를 입력하세요.');
  add(b,'source',{link,script},ts);
 }else if(op==='note'){
  const feedback=txt(f.feedback,3000);
  assert(v&&feedback,'대상 버전과 요청 내용을 확인하세요.');
  const via=select(f.via,['카카오톡','전화','이메일','회의','기타']);
  b.notes.push({key:v.key,via,feedback,ts});
  if(f.request===true){
   const r=b.rounds.at(-1);
   if(!c.shared||c.stage!=='고객 검수'||!r||r.key!==v.key||r.version!==version||r.decision||r.closedAt)stale();
   r.closedAt=ts;r.externalRequest=true;
   c.stage='수정 요청';c.review='수정 요청';c.feedback='';c.reviewVersion=randomUUID();
  }
 }else if(op==='draft'||op==='restore'){
  const kind=select(f.kind,['script','video']);
  if(op==='restore')assert(v?.kind===kind,'복원할 버전을 확인하세요.');
  const old=latest(b,kind);
  const from=op==='restore'?v:f;
  const meta={memo:txt(f.memo,1000),from:op==='restore'?v.key:old?.key};
  if(kind==='script'){
   const s={title:txt(from.title,200),hook:txt(from.hook,2000),script:txt(from.script,20000),caption:txt(from.caption,10000)};
   assert(s.title&&s.script,'제목과 대본을 입력하세요.');
   if(old&&same(old,s))conflict('이미 같은 내용의 최신 대본이 있습니다.');
   const previous=old&&scriptEditions(b).get(old.key);
   if(f.change!==undefined)select(f.change,['correction','revision','edit']);
   if(f.change==='correction'&&!previous?.sealed)conflict('공유 전 대본은 같은 버전에서 수정하세요.');
   meta.change=previous?.sealed&&f.change==='correction'?'correction':previous?.sealed?'revision':'edit';
   const key=add(b,kind,s,ts,meta);
   if(!c.shared&&['기획','촬영','편집'].includes(c.stage)&&!b.rounds.length&&!b.active.video&&!b.versions.some(x=>x.kind==='script'&&x.sharedOnce)){
    Object.assign(c,s);b.active.script=key;c.reviewVersion=randomUUID();
   }
  }else{
   const file=url(from.url,'file');
   assert(file&&file.startsWith('https://drive.google.com/file/'),'Drive 개별 영상 파일을 선택하세요.');
   if(op==='draft'&&b.versions.some(a=>a.kind==='video'&&a.url.split('?')[0]===file.split('?')[0]))
    conflict('기존 영상은 그대로 두고 새 파일을 선택하세요. 예전 영상은 이력에서 복원할 수 있습니다.');
   add(b,kind,{url:file,scriptKey:b.active.script},ts,meta);
  }
 }else{
  assert(v&&['script','video'].includes(v.kind)&&f.share===true,'검수본과 공유 여부를 확인하세요.');
  if(latest(b,v.kind)!==v)conflict('이전 버전은 새 수정본으로 복원한 뒤 요청하세요.');
  if(v.kind==='video'&&v.scriptKey!==b.active.script)conflict('대본이 변경됐습니다. 최신 대본에 맞는 영상으로 다시 등록하세요.');
  if(v.kind==='video'&&b.rounds.some(r=>r.kind==='script')&&!approved(b,'script'))
   conflict('대본 검수를 먼저 마쳐 주세요.');
  if(c.shared&&c.stage==='고객 검수'){
   const open=b.rounds.at(-1);
   if(f.replacePending!==true||v.kind!=='script'||!open||open.kind!=='script'||open.key===v.key||open.closedAt||open.decision||open.version!==version)
    conflict('진행 중인 검수를 먼저 마치거나 교체에 동의해 주세요.');
   open.closedAt=ts;
  }
  if(v.kind==='script'&&b.rounds.some(r=>r.kind==='script'&&r.key===v.key&&r.decision==='approve'))
   conflict('승인본은 잠겨 있습니다. 새 수정본으로 요청하세요.');
  // A new review must never silently re-publish a past delivery.
  if(c.final&&(c.deliveredOn||['납품 완료','게시 완료'].includes(c.stage))){
   c.final='';delete b.active.final;
  }
  if(v.kind==='script'){
   Object.assign(c,snapshot(v));
   if(v.key!==b.active.script){c.reviewUrl='';delete b.active.video}
  }else c.reviewUrl=v.url;
  b.active[v.kind]=v.key;
  c.reviewVersion=randomUUID();
  const retainScript=c.shared&&(!c.shareParts||c.shareParts.includes('script'));
  c.shareParts=v.kind==='script'?['script']:retainScript?['script','video']:['video'];
  c.review='대기';c.feedback='';c.shared=true;c.stage='고객 검수';
  markShared(b,c);markReview(b,c,v.kind,c.reviewVersion,ts);
 }
 b.token=randomUUID();
 c.production=b;
}
