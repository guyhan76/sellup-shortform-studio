import {businessForms} from './business-forms.mjs';
import {statementAction} from './statements.mjs';
import {assignLegacyNumbers,registrationFields} from './client-register.mjs';
import {timeline,teamAt,teamReport,currentMonth,updateTeam} from './account-team.mjs';
import {clientFiles,fileCounts} from './client-files.mjs';
import {documentAction,documentSummary,folderMap} from './script-documents.mjs';
import {capture,decisionFor,summary,readBook,changeBook,scriptEditions} from './production.mjs';
import http from 'node:http';
import {adapt,extract,extractCards,referenceBrief} from './reference.mjs';
import {parseReferenceLink} from './public/link-tools.mjs';
import {fetchReel,writeVideoWithCaption} from './reel-source.mjs';
import {reelSpeech,speechReady} from './supadata.mjs';
import {prepareReader,readPublicReel} from './instagram-reader.mjs';
import {issueRecovery,validRecovery} from './admin-recovery.mjs';
import {serveBrand} from './brand-assets.mjs';
import { initialAdminCredentials } from './admin-config.mjs';
import { normalizeDriveLink } from './drive-links.mjs';
import { financeState, financeAction, deliveryDate } from './finance.mjs';
import { brief, generatePlan, aiEnabled, objectives } from './planning.mjs';
import { saveMetric, report } from './performance.mjs';
import { openDatabase } from './db-adapter.mjs';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, resolve, relative, isAbsolute, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
const ROOT=dirname(fileURLToPath(import.meta.url));
const PORT=Number(process.env.PORT||4173),HOST=process.env.HOST||'127.0.0.1',production=process.env.NODE_ENV==='production';
const DB_MODE=process.env.STUDIO_DB_MODE||'sqlite';
const ORIGIN=process.env.APP_ORIGIN||process.env.RENDER_EXTERNAL_URL||`http://${HOST}:${PORT}`;
function productionConfig(){
 let origin;try{origin=new URL(ORIGIN)}catch{throw Error('Invalid APP_ORIGIN.')}
 if(origin.protocol!=='https:'||origin.origin!==ORIGIN||origin.username||origin.password)throw Error('Production requires a canonical HTTPS APP_ORIGIN (no path or trailing slash).');
 if(DB_MODE==='postgres')return;
 if(DB_MODE!=='sqlite')throw Error('Invalid STUDIO_DB_MODE.');
 const path=process.env.DB_PATH, root=process.env.PERSISTENT_DATA_DIR;
 if(!path||!root||!isAbsolute(path)||!isAbsolute(root))throw Error('Production requires absolute DB_PATH and PERSISTENT_DATA_DIR.');
 // The directory must be provisioned as a durable volume by the operator; a path alone cannot prove persistence.
 if(!statSync(root).isDirectory())throw Error('PERSISTENT_DATA_DIR must be an existing directory.');
 const rel=relative(resolve(root),resolve(path));
 if(!rel||rel==='..'||rel.startsWith('..'+sep)||isAbsolute(rel))throw Error('DB_PATH must be inside PERSISTENT_DATA_DIR.');
 const realRoot=realpathSync(root),realParent=realpathSync(dirname(path)),actual=relative(realRoot,realParent);
 if(actual==='..'||actual.startsWith('..'+sep)||isAbsolute(actual))throw Error('DB_PATH parent must resolve inside the persistent directory.');
}
if(production)productionConfig();
const dbPath=resolve(process.env.DB_PATH||resolve(ROOT,'data','studio.sqlite'));
const sqliteSchema=`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS clients(id TEXT PRIMARY KEY, payload TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS contents(id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), shared INTEGER NOT NULL, payload TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, client_id TEXT NOT NULL REFERENCES clients(id), shared INTEGER NOT NULL, payload TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_contents_client ON contents(client_id,shared);
CREATE INDEX IF NOT EXISTS idx_events_client ON events(client_id,shared);
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,pwd TEXT NOT NULL,role TEXT CHECK(role IN ('admin','client')) NOT NULL,client_id TEXT REFERENCES clients(id),active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS invites(token_hash TEXT PRIMARY KEY,client_id TEXT NOT NULL REFERENCES clients(id),email TEXT NOT NULL,expires INTEGER NOT NULL,used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,user_id TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,ts INTEGER NOT NULL,detail TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS review_history(id INTEGER PRIMARY KEY, content_id TEXT NOT NULL REFERENCES contents(id), version TEXT NOT NULL, decision TEXT NOT NULL CHECK(decision IN ('approve','changes')), feedback TEXT NOT NULL, ts INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_review_history_content ON review_history(content_id,id);
CREATE TABLE IF NOT EXISTS contracts(id TEXT PRIMARY KEY,client_id TEXT NOT NULL REFERENCES clients(id),month TEXT NOT NULL,payload TEXT NOT NULL,created INTEGER NOT NULL,UNIQUE(client_id,month));
CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY,client_id TEXT NOT NULL REFERENCES clients(id),contract_id TEXT NOT NULL REFERENCES contracts(id),payload TEXT NOT NULL,created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_payments_contract ON payments(contract_id);
CREATE TABLE IF NOT EXISTS performance(id TEXT PRIMARY KEY,client_id TEXT NOT NULL REFERENCES clients(id),content_id TEXT NOT NULL REFERENCES contents(id),month TEXT NOT NULL,shared INTEGER NOT NULL,payload TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_performance_month ON performance(month,client_id);`;
let db;try{db=await openDatabase({mode:DB_MODE,dbPath,sqliteSchema,production})}catch(e){console.error('Database initialization failed:',e.code||e.name);process.exit(1)};
const rand=()=>randomBytes(32).toString('hex');const hash=s=>createHash('sha256').update(s).digest('hex');
function passwordHash(p){const salt=randomBytes(16).toString('hex');return `${salt}:${scryptSync(p,salt,64).toString('hex')}`}
function checkPassword(p,h){try{const [salt,want]=h.split(':');return timingSafeEqual(Buffer.from(want,'hex'),scryptSync(p,salt,64))}catch{return false}}
const emailOK=s=>typeof s==='string'&&s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const passOK=s=>typeof s==='string'&&s.length>=12&&s.length<=200;
await db.transaction(async()=>{
 await assignLegacyNumbers(db);
 if(!await db.prepare("SELECT id FROM users WHERE role='admin' LIMIT 1").get()){
 const {email:em,password:pw}=initialAdminCredentials(process.env,emailOK,passOK);
 await db.prepare('INSERT INTO users(id,email,pwd,role) VALUES(?,?,?,?)').run(rand(),em,passwordHash(pw),'admin');
}});
const dummyHash=passwordHash(rand());
const stages=['기획','촬영','편집','고객 검수','수정 요청','승인 완료','납품 완료','게시 완료'],types=Object.keys(objectives),eventTypes=['회의','기획서 전달','촬영','편집 마감','고객 검수','최종 납품','게시'];
function fail(status,message){throw Object.assign(Error(message),{status})}
const assert=(ok,msg='입력값을 확인하세요.')=>{if(!ok)fail(400,msg)};
function txt(v,max=2000){assert(v==null||typeof v==='string','문자열 입력이 필요합니다.');const s=(v||'').trim();assert(s.length<=max,'입력 길이를 줄여 주세요.');return s}
function uid(v){const s=txt(v,100);assert(/^[A-Za-z0-9_-]{1,100}$/.test(s),'잘못된 ID입니다.');return s}
function url(v,drive=false){const s=txt(v,2048);if(!s)return '';try{if(drive)return normalizeDriveLink(s,typeof drive==='string'?drive:'any');const u=new URL(s);assert(u.protocol==='https:'&&!u.username&&!u.password,'허용된 HTTPS 링크를 입력하세요.');return u.href}catch{fail(400,drive?'Google Drive의 실제 파일 또는 폴더 링크를 확인하세요.':'올바른 HTTPS 링크를 입력하세요.')}}
function safeStoredDrive(v,kind='any'){try{return normalizeDriveLink(v,kind)}catch{return ''}}
const reviewFields=['title','type','hook','script','caption','reviewUrl'];
const reviewVersion=c=>c.reviewVersion||hash(JSON.stringify([c.id,...reviewFields.map(k=>c[k]||''),c.stage,c.shared]));
function date(v,required=false){const s=txt(v,10);if(!s&&!required)return '';assert(/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s,'올바른 날짜를 입력하세요.');return s}
function select(v,arr){assert(arr.includes(v),'선택값을 확인하세요.');return v}
async function getRow(kind,id){const r=await db.prepare(`SELECT payload FROM ${kind} WHERE id=?`).get(id);return r?JSON.parse(r.payload):null}
const pick=(x,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(x,k)).map(k=>[k,x[k]]));
async function audit(user,action,target,detail=''){await db.prepare('INSERT INTO audit(user_id,action,target,ts,detail) VALUES(?,?,?,?,?)').run(user.id,action,target,Date.now(),detail)}
async function replaceAdminPassword(user,next,action,output){
 assert(passOK(next)&&next.trim().length>=12,'새 비밀번호는 앞뒤 공백 제외 12~200자로 입력하세요.');
 assert(!checkPassword(next,user.pwd),'현재와 다른 비밀번호를 입력하세요.');
 await db.prepare("UPDATE users SET pwd=? WHERE id=? AND role='admin' AND active=1").run(passwordHash(next),user.id);
 await db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
 await audit(user,action,user.id);
 output.setHeader('Set-Cookie',`sl_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${production?'; Secure':''}`);
}
async function sessionUser(req){const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('sl_session='))?.slice(11);if(!token||!/^[a-f0-9]{64}$/.test(token))return null;return await db.prepare('SELECT u.id,u.email,u.role,u.client_id AS clientId FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>? AND u.active=1').get(hash(token),Date.now())||null}
async function setSession(res,user){await db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());const t=rand();await db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(hash(t),user.id,Date.now()+7*864e5);res.setHeader('Set-Cookie',`sl_session=${t}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${production?'; Secure':''}`)}
async function requireUser(req){const u=await sessionUser(req);if(!u)fail(401,'로그인이 필요합니다.');return u}
function requireAdmin(u){if(u.role!=='admin')fail(403,'관리자 권한이 필요합니다.')}
const optionsForContent=['script','video','final','post'];
const finishedContent=c=>['납품 완료','게시 완료'].includes(c.stage);
function publicPost(raw){
 try{
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.username||u.password||/(^|\.)(drive|docs)\.google\.com$/.test(u.hostname))return '';
  return u.href;
 }catch{return ''}
}
function visibleParts(c){
 if(!c.shared)return [];
 const requested=Array.isArray(c.shareParts)?c.shareParts:optionsForContent;
 return requested.filter(k=>k==='script'?!!(c.script||c.hook||c.caption):
  k==='video'?!!safeStoredDrive(c.reviewUrl,'file')&&!finishedContent(c):
  k==='final'?!!safeStoredDrive(c.final,'file')&&finishedContent(c):
  k==='post'?!!publicPost(c.published):false);
}
function readParts(f,old){
 if(!Object.hasOwn(f,'shareParts'))return old?.shareParts;
 assert(Array.isArray(f.shareParts)&&f.shareParts.every(x=>optionsForContent.includes(x)),'공유 항목을 확인하세요.');
 return [...new Set(f.shareParts)];
}
function publicContent(c){
 const parts=visibleParts(c);
 const x=pick(c,['id','clientId','title','type','stage','shared','due','deliveredOn']);
 if(parts.includes('script'))Object.assign(x,pick(c,['hook','script','caption']));
 if(parts.includes('video'))x.reviewUrl=safeStoredDrive(c.reviewUrl,'file');
 if(parts.includes('final'))x.final=safeStoredDrive(c.final,'file');
 if(parts.includes('post'))x.published=publicPost(c.published);
 const progress=summary(c,false,reviewVersion(c),[]);
 if(!parts.includes('script')){delete progress.script;delete progress.scriptEdition}
 if(!parts.includes('video')&&!parts.includes('final'))delete progress.video;
 if(!parts.includes(progress.reviewKind)){progress.reviewKind='';progress.reviewNumber=null}
 return {...x,progress};
}
async function state(u){
 const admin=u.role==='admin';
 const clientRows=admin?await db.prepare('SELECT payload FROM clients ORDER BY created DESC').all():await db.prepare('SELECT payload FROM clients WHERE id=?').all(u.clientId);
 const clients=clientRows.map(r=>JSON.parse(r.payload));
 const rows=async k=>(admin?await db.prepare(`SELECT payload FROM ${k} ORDER BY created DESC`).all():await db.prepare(`SELECT payload FROM ${k} WHERE client_id=? AND shared=1 ORDER BY created DESC`).all(u.clientId)).map(r=>JSON.parse(r.payload)).filter(c=>admin||(c.clientId===u.clientId&&c.shared===true));
 const contents=await rows('contents'),events=await rows('events'),clientOutput=[],contentOutput=[];
 const user={role:u.role,clientId:u.clientId,email:u.email};
 if(!admin){
  const visible=contents.map(publicContent);
  const reportAccess=!!await db.prepare('SELECT 1 FROM performance p JOIN contents c ON c.id=p.content_id AND c.client_id=p.client_id WHERE p.client_id=? AND p.shared=1 AND c.shared=1 LIMIT 1').get(u.clientId);
  return {...await financeState(db,u,visible),user,reportAccess,clients:clients.map(c=>pick(c,['id','name'])),contents:visible,events:events.map(x=>pick(x,['id','clientId','title','type','date','time','shared']))};
 }
 const accounts=await db.prepare('SELECT client_id,active,email,role FROM users').all();
 const byClient=new Map(accounts.filter(a=>a.client_id).map(a=>[a.client_id,a]));
 const byEmail=new Map(accounts.map(a=>[a.email,a]));
 const pending=await db.prepare('SELECT client_id,expires FROM invites WHERE used=0 AND expires>?').all(Date.now());
 const pendingById=new Map(pending.map(a=>[a.client_id,Number(a.expires)]));
 for(const c of clients){
  const acct=byClient.get(c.id),other=byEmail.get(c.email);
  const inviteIssue=acct?'':!emailOK(c.email)?'missing':other?.role==='admin'?'admin':other?'taken':'';
  const {privateFiles,privateForms,...profile}=c;
  if(privateForms)profile.formCount=privateForms.filter(row=>!row.archived).length;
  const teamHistory=timeline(c);
  clientOutput.push({...profile,teamHistory,team:teamAt(teamHistory,currentMonth()),fileCounts:fileCounts(c),access:acct?(acct.active?'active':'blocked'):'none',inviteIssue,inviteExpires:pendingById.get(c.id)||null});
 }
 const historySql='SELECT content_id,version,decision,feedback,ts FROM (SELECT h.content_id,h.version,h.decision,h.feedback,h.ts,h.id,ROW_NUMBER() OVER(PARTITION BY h.content_id ORDER BY h.id DESC) AS rn FROM review_history h) recent WHERE rn<=50 ORDER BY id DESC';
 const histories=await db.prepare(historySql).all(),byContent=new Map();
 for(const h of histories){const list=byContent.get(h.content_id)||[];list.push({version:h.version,decision:h.decision,feedback:h.feedback,ts:Number(h.ts)});byContent.set(h.content_id,list)}
 for(const c of contents){
  const {production:journal,scriptPair,...x}=c;
  const history=byContent.get(c.id)||[],version=reviewVersion(c);
  contentOutput.push({...x,visibleParts:visibleParts(c),productionToken:journal?.token||version,reviewVersion:version,reviewHistory:history,progress:summary(c,true,version,history)});
 }
 return {...await financeState(db,u,contents),user,clients:clientOutput,contents:contentOutput,events};
}
const limits=new Map();function rate(req,scope){const key=scope+':'+req.socket.remoteAddress;const now=Date.now();if(limits.size>10000)for(const [k,v] of limits)if(v.until<now)limits.delete(k);if(limits.size>20000)fail(429,'잠시 후 다시 시도하세요.');let v=limits.get(key);if(!v||v.until<now){v={n:0,until:now+15*60e3};limits.set(key,v)}if(++v.n>20)fail(429,/^(reference|planning):/.test(scope)?'기획 요청이 많습니다. 잠시 후 다시 시도하세요.':'로그인 시도가 많습니다. 잠시 후 다시 시도하세요.')}
async function body(req,limit=150000){assert(req.headers['content-type']?.split(';')[0]==='application/json','JSON 요청이 필요합니다.');let size=0,chunks=[];for await(const c of req){size+=c.length;if(size>limit)fail(413,'요청이 너무 큽니다.');chunks.push(c)}try{const x=JSON.parse(Buffer.concat(chunks).toString()||'{}');assert(x&&typeof x==='object'&&!Array.isArray(x));return x}catch{fail(400,'잘못된 JSON 요청입니다.')}}
function json(res,status,obj){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(obj))}
async function saveRecord(kind,f,u){const id=uid(f.id),old=await getRow(kind,id),base={id};let x;
 if(kind==='clients'){
  const email=txt(f.email,254).toLowerCase(),name=txt(f.name,100),quota=f.quota;assert(name,'거래처명을 입력하세요.');assert(!email||emailOK(email),'이메일을 확인하세요.');assert(Number.isInteger(quota)&&quota>=0&&quota<=10000,'월 제작 수량을 확인하세요.');assert(typeof f.active==='boolean');
  const account=await db.prepare('SELECT email FROM users WHERE client_id=?').get(id);if(account&&account.email!==email)fail(409,'활성화된 고객 계정의 이메일은 이 화면에서 변경할 수 없습니다.');
  // Older forms omit private fields. An explicit empty string clears a saved value.
  // Only email is an account identifier. Billing edits must leave invitations intact.
  const taxInvoiceEmail=txt(f.taxInvoiceEmail??old?.taxInvoiceEmail,254);
  assert(!taxInvoiceEmail||emailOK(taxInvoiceEmail),'세금계산서 전용 이메일을 확인하세요.');
  const profiles=(await db.prepare('SELECT payload FROM clients').all()).map(r=>JSON.parse(r.payload));
  x={...base,...registrationFields(old,f,profiles,{txt,date}),name,email,quota,active:f.active,instagram:url(f.instagram),target:txt(f.target),color:txt(f.color),
   companyPhone:txt(f.companyPhone??old?.companyPhone,50),contactPhone:txt(f.contactPhone??old?.contactPhone,50),
   kakaoId:txt(f.kakaoId??old?.kakaoId,100),companyAddress:txt(f.companyAddress??old?.companyAddress,300),taxInvoiceEmail,
   homepage:url(f.homepage??old?.homepage),intro:txt(f.intro??old?.intro,1000),tone:txt(f.tone??old?.tone,200),
   reviewFolder:url(f.reviewFolder??old?.reviewFolder,'folder'),raw:url(f.raw,'folder'),final:url(f.final,'folder')};
  // Only the separate admin archive endpoint may mutate document records.
  if(old?.privateFiles)x.privateFiles=old.privateFiles;
  if(old?.privateForms)x.privateForms=old.privateForms;
  x.teamHistory=updateTeam(old,f.assignment);
  if(f.assignment!==undefined)await audit(u,'assign_team',id,f.assignment.month);
  if([x.raw,x.reviewFolder,x.final].some(Boolean)){
   const folders=new Set(profiles.flatMap(profile=>{const box=profile.privateFiles;return [box?.folderId,box?.parentId]}).filter(Boolean));
   if([x.raw,x.reviewFolder,x.final].some(link=>folders.has(link?.split('?')[0].split('/').at(-1))))fail(409,'거래처 서류 보관 폴더는 콘텐츠 폴더로 사용할 수 없습니다.');
  }
  await db.prepare('INSERT INTO clients VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload').run(id,JSON.stringify(x),Date.now());if(old&&old.email!==email)await db.prepare('UPDATE invites SET used=1 WHERE client_id=?').run(id);
 }else{
  const clientId=uid(f.clientId),title=txt(f.title,200);assert(await getRow('clients',clientId),'거래처가 존재하지 않습니다.');assert(title,'제목을 입력하세요.');assert(typeof f.shared==='boolean');
  // Never transfer a shared item or its review record to another client.
  if(old&&old.clientId!==clientId)fail(409,'기존 항목의 거래처는 변경할 수 없습니다. 새 항목을 등록하세요.');
  if(kind==='contents'){
   const stage=select(f.stage,stages);
   x={...base,clientId,title,shared:f.shared,type:select(f.type,types),stage,shoot:date(f.shoot),due:date(f.due),hook:txt(f.hook,2000),script:txt(f.script,20000),caption:txt(f.caption,10000),raw:url(f.raw,true),reviewUrl:url(f.reviewUrl,'file'),final:url(f.final,'file'),published:url(f.published),note:txt(f.note,10000),review:old?.review||'대기',feedback:old?.feedback||''};
   x.deliveredOn=deliveryDate(f,old,x);
   x.shareParts=readParts(f,old);
   if(x.shared&&Array.isArray(x.shareParts)){
    assert(visibleParts(x).length,'공개할 자료가 없습니다. 대본, 검수 영상, 납품한 완성본 또는 게시물을 선택하세요.');
    if(stage==='고객 검수'){
     const allowed=visibleParts(x);
     const target=f.reviewKind||(x.reviewUrl&&allowed.includes('video')?'video':'script');
     assert(allowed.includes(target),'검수할 대본 또는 영상을 공유 항목에서 선택하세요.');
     f.reviewKind=target;
    }
   }
   const changed=!!old&&(reviewFields.some(k=>(old[k]||'')!==(x[k]||''))||!!old.final&&old.final!==x.final);
   const released=['승인 완료','납품 완료','게시 완료'];
   if(changed&&old&&released.includes(old.stage)&&released.includes(stage))fail(409,'승인된 대본 또는 영상이 변경되었습니다. 다시 검수 요청해 주세요.');
   if(old&&scriptFields.some(k=>(old[k]||'')!==(x[k]||''))){
    const previous=readBook(old,reviewVersion(old));
    if(previous.rounds.some(r=>r.kind==='script'&&r.decision==='approve')||
      scriptEditions(previous).get(previous.active.script)?.sealed)
     fail(409,'전달한 대본은 제작 이력에서 교정본 또는 수정본으로 저장하세요.');
   }
   if(old?.scriptPair)x.scriptPair=old.scriptPair;
   const reset=stage==='고객 검수'&&(!old||old.stage!=='고객 검수'||changed||old.shared!==x.shared);
   if(reset||(changed&&old&&released.includes(old.stage))){x.review='대기';x.feedback=''}
   x.reviewVersion=reset||changed||!old||old.shared!==x.shared||old.stage!==stage?rand():reviewVersion(old);
   capture(x,old,f,old?reviewVersion(old):'');
  }else{const time=txt(f.time,5);assert(!time||/^([01]\d|2[0-3]):[0-5]\d$/.test(time),'시간을 확인하세요.');x={...base,clientId,title,type:select(f.type,eventTypes),date:date(f.date,true),time,shared:f.shared}}
  await db.prepare(`INSERT INTO ${kind} VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET shared=excluded.shared,payload=excluded.payload`).run(id,clientId,x.shared?1:0,JSON.stringify(x),Date.now());
 }await audit(u,old?'update_'+kind:'create_'+kind,id);delete x.scriptPair;delete x.privateFiles;delete x.privateForms;
 if(x.production){x.productionToken=x.production.token;delete x.production}
 return x;
}
// One immutable private pair per content. The public script can change independently.
const scriptFields=['title','hook','script','caption'];
async function confirmScripts(f,u){
 const id=uid(f.id),clientId=uid(f.clientId);
 const old=await getRow('contents',id);
 const planned={title:txt(f.title,200),hook:txt(f.hook,2000),script:txt(f.script,20000),caption:txt(f.caption,10000)};
 assert(planned.title&&planned.hook&&planned.script&&f.shared===false&&f.stage==='기획');
 const saved=referenceBrief({reference:f.reference,topic:'원문 보관',type:f.type,goal:f.goal,duration:f.duration,format:f.format});
 const link=f.link?parseReferenceLink(f.link)?.url:'';
 assert(!f.link||link,'원본 주소를 확인하세요.');
 const pair={original:saved.reference,link,planned,goal:saved.goal,duration:saved.duration,format:saved.format};
 if(old){
  if(old.clientId!==clientId||old.shared||old.stage!=='기획'||old.type!==f.type)fail(409,'거래처와 기획 상태를 다시 확인하세요.');
  if(!old.scriptPair&&scriptFields.some(k=>old[k]!==planned[k])){
   changeBook(old,{op:'draft',kind:'script',token:f.productionToken,...planned},reviewVersion(old),{txt,url,select,assert});
   if(scriptFields.some(k=>old[k]!==planned[k]))fail(409,'제작 이력에서 최신 대본을 확인하세요.');
  }
  if(old.scriptPair){
   const {confirmedAt,...existing}=old.scriptPair;
   if(JSON.stringify(existing)!==JSON.stringify(pair))fail(409,'이미 확정한 대본입니다.');
   return {confirmedAt,productionToken:old.production?.token||reviewVersion(old)};
  }
 }else{
  await saveRecord('contents',{id,clientId,...planned,type:f.type,shared:false,stage:'기획',initialPlan:f.initialPlan},u);
 }
 const row=old||await getRow('contents',id);
 const confirmedAt=Date.now();
 row.scriptPair={...pair,confirmedAt};
 if(row.production)row.production.token=rand();
 await db.prepare('UPDATE contents SET payload=? WHERE id=? AND client_id=? AND shared=0').run(JSON.stringify(row),id,clientId);
 await audit(u,'confirm_scripts',id);
 return {confirmedAt,productionToken:row.production?.token||reviewVersion(row)};
}

async function scriptArchive(f){
 const clientId=uid(f.clientId);
 assert(await getRow('clients',clientId),'거래처가 존재하지 않습니다.');
 const rows=await db.prepare('SELECT created,payload FROM contents WHERE client_id=? ORDER BY created DESC').all(clientId);
 const items=[];
 for(const row of rows){
  const c=JSON.parse(row.payload);
  if(c.clientId!==clientId)continue;
  if(c.scriptPair)items.push({id:c.id,...c.scriptPair});
  else if(c.script||c.hook)items.push({id:c.id,created:Number(row.created),planned:pick(c,scriptFields)});
 }
 return {clientId,items:items.sort((a,b)=>(b.confirmedAt||b.created)-(a.confirmedAt||a.created))};
}

async function productionAction(f,u){
 const id=uid(f.id),c=await getRow('contents',id);
 if(!c||c.clientId!==uid(f.clientId))fail(404,'거래처와 콘텐츠를 확인하세요.');
 const version=reviewVersion(c);
 if(f.op==='read'){
  const history=await db.prepare('SELECT version,decision,feedback,ts FROM review_history WHERE content_id=? ORDER BY id DESC').all(id);
  const book=readBook(c,version);
  const linked=new Set(book.rounds.map(r=>r.version));
  const clients=(await db.prepare('SELECT payload FROM clients').all()).map(row=>JSON.parse(row.payload));
  const {folders}=folderMap(clients.find(x=>x.id===c.clientId),clients);
  const docs=documentSummary(c,book,folders);
  const {cloud,...publicBook}=book;
  const editions=scriptEditions(book);
  return {...publicBook,docs,versions:book.versions.map(v=>({...v,...editions.get(v.key)})),legacy:history.filter(h=>!linked.has(h.version)).map(h=>({...h,ts:Number(h.ts)})),
   title:c.title,progress:summary(c,true,version,[]),stage:c.stage,shared:c.shared};
 }
 if(f.op==='deliver'){
  const progress=summary(c,true,version,[]);
  const book=readBook(c,version);
  if(f.token!==book.token||book.active.video!==f.key||!progress.video?.approved||
    c.stage!=='승인 완료'||!c.reviewUrl||!c.shared||f.share!==true)
   fail(409,'고객이 승인한 영상과 납품 여부를 다시 확인하세요.');
  const saved=await saveRecord('contents',{...c,stage:'납품 완료',final:c.reviewUrl,shareParts:[...visibleParts(c).filter(k=>k==='script'||k==='post'),'final'],
   deliveredOn:c.deliveredOn||new Date(Date.now()+9*3600000).toISOString().slice(0,10)},u);
  await audit(u,'production_deliver',id);
  return {productionToken:saved.productionToken};
 }
 changeBook(c,f,version,{txt,url,select,assert});
 await db.prepare('UPDATE contents SET shared=?,payload=? WHERE id=? AND client_id=?').run(c.shared?1:0,JSON.stringify(c),id,c.clientId);
 await audit(u,'production_'+f.op,id);
 return {productionToken:c.production.token};
}

// Bundle first-party scripts before calculating the existing inline CSP hash.
const asset=name=>readFileSync(resolve(ROOT,'public',name),'utf8');
const html=Buffer.from(asset('index.html')
 .replace('/* business form styles */',()=>asset('business-forms.css'))
 .replace('/* business form scripts */',()=>asset('form-fields.mjs').replaceAll('export const ','const ')+'\n'+asset('business-forms.js'))
 .replace('/* statement styles */',()=>asset('statement.css'))
 .replace('/* statement scripts */',()=>asset('statement-math.mjs').replace('export function calculateStatement','function calculateStatement')+'\n'+asset('statement-ui.js'))
 .replace('/* ledger styles */',()=>asset('ledger.css'))
 .replace('/* ledger scripts */',()=>asset('ledger-model.js')+'\n'+asset('ledger-ui.js')));
const driveConfig=()=>{
 const {GOOGLE_PICKER_CLIENT_ID:clientId='',GOOGLE_PICKER_API_KEY:apiKey='',GOOGLE_PICKER_APP_ID:appId=''}=process.env;
 const enabled=/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)&&/^[A-Za-z0-9_-]{20,100}$/.test(apiKey)&&/^\d{5,20}$/.test(appId);
 return enabled?{enabled,clientId,apiKey,appId}:{enabled:false};
};
function referenceConnections(){
 const id=process.env.STUDIO_YOUTUBE_CLIENT_ID||'';
 // The optional YouTube client is never inferred from Drive credentials.
 const youtubeClientId=/^[A-Za-z0-9_-]{1,150}\.apps\.googleusercontent\.com$/.test(id)&&id!==process.env.GOOGLE_PICKER_CLIENT_ID?id:'';
 return {drive:driveConfig().enabled,youtubeClientId,...(speechReady()?{supadata:true}:{})};
}
let mediaBusy=false,speechBusy=false;
const studioAssets=new Map([
 ['/studio-tools',['public/studio-tools.html','text/html; charset=utf-8']],
 ['/strategy.mjs',['public/strategy.mjs','text/javascript; charset=utf-8']],
 ['/planner-tools.mjs',['public/planner-tools.mjs','text/javascript; charset=utf-8']],
 ['/studio-tools.js',['public/studio-tools.js','text/javascript; charset=utf-8']],
 ['/link-tools.mjs',['public/link-tools.mjs','text/javascript; charset=utf-8']],
 ['/reference.js',['public/reference.js','text/javascript; charset=utf-8']],
 ['/studio-common.js',['public/studio-common.js','text/javascript; charset=utf-8']],
 ['/studio.css',['public/studio.css','text/css; charset=utf-8']],
 ['/reports',['public/reports.html','text/html; charset=utf-8']],
 ['/reports.js',['public/reports.js','text/javascript; charset=utf-8']]
]);
const plannerOnly=new Set(['/studio-tools','/strategy.mjs','/planner-tools.mjs','/studio-tools.js','/reference.js','/link-tools.mjs']);
const pickerAssets=new Map([
 ['/client-files',['public/client-files.html','text/html; charset=utf-8']],
 ['/client-files.js',['public/client-files.js','text/javascript; charset=utf-8']],
 ['/client-file-formats.mjs',['public/client-file-formats.mjs','text/javascript; charset=utf-8']],
 ['/client-file-drive.mjs',['public/client-file-drive.mjs','text/javascript; charset=utf-8']],
 ['/drive-sync',['public/drive-sync.html','text/html; charset=utf-8']],
 ['/drive-sync.js',['public/drive-sync.js','text/javascript; charset=utf-8']],
 ['/document-drive.mjs',['public/document-drive.mjs','text/javascript; charset=utf-8']],
 ['/import-tools.mjs',['public/import-tools.mjs','text/javascript; charset=utf-8']],
 ['/youtube-captions',['public/youtube-captions.html','text/html; charset=utf-8']],
 ['/youtube-captions.js',['public/youtube-captions.js','text/javascript; charset=utf-8']],
 ['/drive-picker', ['public/drive-picker.html','text/html; charset=utf-8']],['/drive-picker.js',['public/drive-picker.js','text/javascript; charset=utf-8']],['/drive-selection.mjs',['public/drive-selection.mjs','text/javascript; charset=utf-8']],['/drive-links.mjs',['drive-links.mjs','text/javascript; charset=utf-8']]]);
const scriptHash=createHash('sha256').update(html.toString().split('<script>')[1].split('</script>')[0]).digest('base64');
const server=http.createServer(async(req,res)=>{
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
 res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'sha256-${scriptHash}'; style-src 'unsafe-inline'; img-src 'self' data:; manifest-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
 res.setHeader('Cross-Origin-Opener-Policy','same-origin-allow-popups');
 if(production)res.setHeader('Strict-Transport-Security','max-age=31536000');
 try{
  const path=new URL(req.url,'http://localhost').pathname;
  if(serveBrand(req,res,path))return;
  if(req.method==='GET'&&(path==='/studio-tools/'||path==='/reports/')){
   res.writeHead(302,{Location:path.slice(0,-1),'Cache-Control':'no-store'});res.end();return;
  }
  if(req.method==='GET'&&studioAssets.has(path)){
   const user=await db.transaction(async()=>sessionUser(req));
   // A cross-site navigation may arrive without the Strict session cookie.
   // The sign-in page checks it again same-origin. Keep API and asset requests private.
   if(!user&&(path==='/studio-tools'||path==='/reports')&&req.headers.accept?.includes('text/html')){
    res.writeHead(302,{Location:path==='/reports'?'/?next=report':'/?next=studio','Cache-Control':'no-store'});res.end();return;
   }
   if(!user)fail(401,'로그인이 필요합니다.');
   if(user.role!=='admin'&&path==='/studio-tools'){
    res.writeHead(302,{Location:'/reports','Cache-Control':'no-store'});res.end();return;
   }
   if(plannerOnly.has(path))requireAdmin(user);
   const previewFrames=path==='/studio-tools'?' frame-src https://www.tiktok.com/player/v1/;':'';
   res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; media-src blob:; img-src 'self' data:; manifest-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none';"+previewFrames);
   const [file,type]=studioAssets.get(path);res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(readFileSync(resolve(ROOT,file)));return;
  }
  if(req.method==='GET'&&path==='/api/planning-config'){await db.transaction(async()=>requireAdmin(await requireUser(req)));json(res,200,{ai:aiEnabled()});return}
  if(req.method==='GET'&&path==='/api/performance-report'){const q=new URL(req.url,'http://localhost').searchParams;const result=await db.transaction(async()=>report(db,await requireUser(req),q.get('month'),q.get('clientId')));json(res,200,result);return}
  if(req.method==='GET'&&(path==='/api/drive-config'||path==='/api/reference/connections'||pickerAssets.has(path))){
   await db.transaction(async()=>requireAdmin(await requireUser(req)));
   if(path==='/api/drive-config'){json(res,200,driveConfig());return;}
   if(path==='/api/reference/connections'){json(res,200,referenceConnections());return;}
   if(path==='/drive-sync'){
    res.setHeader('Referrer-Policy','strict-origin');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/ https://www.googleapis.com https://docs.googleapis.com; img-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
   }
   if(path==='/youtube-captions'){
    if(!referenceConnections().youtubeClientId)fail(404,'유튜브 자막 연결이 설정되지 않았습니다.');
    res.setHeader('Referrer-Policy','strict-origin');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'unsafe-inline' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/ https://youtube.googleapis.com/youtube/v3/captions https://youtube.googleapis.com/youtube/v3/captions/; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
   }
   // Google Picker requires a website-restricted key to receive the HTTPS origin.
   // Send only the origin on the two authenticated Google popups.
   if(path==='/drive-picker'||path==='/client-files')res.setHeader('Referrer-Policy','strict-origin');
   if(path==='/drive-picker'||path==='/client-files')res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' https://apis.google.com https://accounts.google.com/gsi/client https://www.gstatic.com; style-src 'unsafe-inline' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/ https://docs.google.com https://drive.google.com; connect-src 'self' https://accounts.google.com/gsi/ https://www.googleapis.com https://apis.google.com https://docs.google.com https://drive.google.com; img-src 'self' data: https://*.googleusercontent.com https://www.gstatic.com https://ssl.gstatic.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
   const [file,type]=pickerAssets.get(path);res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'});res.end(readFileSync(resolve(ROOT,file)));return;
  }
  if(req.method==='GET'&&(path==='/'||path==='/client'||path==='/demo')){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end(html);return}
  if(req.method==='GET'&&path==='/health'){try{await db.health();json(res,200,{ok:true})}catch{json(res,503,{ok:false})}return}
  if(path==='/api/state'&&req.method==='GET'){const result=await db.transaction(async()=>state(await requireUser(req)));json(res,200,result);return}
  if(!path.startsWith('/api/')||req.method!=='POST')fail(404,'페이지를 찾을 수 없습니다.');
  if(req.headers.origin!==ORIGIN)fail(403,'요청 출처를 확인할 수 없습니다.');
  if(['/api/reference/link','/api/reference/speech','/api/reference/cards','/api/reference/extract','/api/reference/plan'].includes(path)){
   const admin=async()=>db.transaction(async()=>{const u=await requireUser(req);requireAdmin(u);return u});
   const user=await admin();
   const isPlan=path.endsWith('/plan');
   rate(req,(isPlan?'planning:':'reference:')+user.id);
   if(path.endsWith('/speech')){
    // Long speech jobs do not hold the DB transaction or the video import lock.
    if(speechBusy)fail(429,'다른 릴스의 음성을 추출 중입니다.');
    const owner=new AbortController(),abort=()=>owner.abort();
    speechBusy=true;
    res.once('close',abort);
    try{
     const input=await body(req,4096);
     if((await admin()).id!==user.id)fail(403,'로그인을 확인하세요.');
     const speech=await reelSpeech(input,{signal:owner.signal});
     if((await admin()).id!==user.id)fail(403,'로그인을 확인하세요.');
     json(res,200,speech);return;
    }finally{speechBusy=false;res.off('close',abort)}
   }
   if(!isPlan&&mediaBusy)fail(429,'다른 영상 처리 중입니다. 잠시 후 시도하세요.');
   if(!isPlan)mediaBusy=true;
   try{
    const isCards=path.endsWith('/cards');
    const input=await body(req,isCards||path.endsWith('/extract')?11200000:150000);
    if((await admin()).id!==user.id)fail(403,'로그인을 확인하세요.');
    const result=isPlan?await adapt(input):isCards?await extractCards(input):
     path.endsWith('/link')?await fetchReel(input.url,fetch,{publicReader:readPublicReel,allowCaption:input.allowCaption===true,allowCards:input.allowCards===true,allowTranscript:input.allowTranscript===true,includeVideoCaption:input.includeVideoCaption===true}):await extract(input);
    if((await admin()).id!==user.id)fail(403,'로그인을 확인하세요.');
    if(path.endsWith('/link')&&result.kind==='video'&&Buffer.isBuffer(result.bytes)){
     writeVideoWithCaption(res,result);return;
    }
    if(Buffer.isBuffer(result)){
     res.writeHead(200,{'Content-Type':'video/mp4','Content-Length':result.length,'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin'});
     res.end(result);return;
    }
    json(res,200,result);return;
   }finally{if(!isPlan)mediaBusy=false}
  }
  const action=path.slice(5),f=await body(req,['contents','script-confirm'].includes(action)?320000:150000);
  if(action==='plan'){
   const u=await db.transaction(async()=>{const u=await requireUser(req);requireAdmin(u);return u});
   rate(req,'planning:'+u.id);const b=brief(f);if(!['rules','ai'].includes(f.mode))fail(400,'생성 방식을 선택하세요.');
   if(f.mode==='ai'&&f.consent!==true)fail(400,'외부 AI 전송 및 비용 발생 가능성에 동의해 주세요.');
   const result=await generatePlan(b,f.mode);await db.transaction(async()=>requireAdmin(await requireUser(req)));json(res,200,result);return;
  }
  // Buffer cookies/body until the DB transaction commits successfully.
  const reply=await db.transaction(async()=>{
  const headers={};const output={setHeader:(k,v)=>{headers[k]=v}};
  if(action==='recover-admin'){
   rate(req,'recover-admin');
   const email=txt(f.email,254).toLowerCase();
   const admin=await db.prepare("SELECT id,pwd FROM users WHERE email=? AND role='admin' AND active=1").get(email);
   if(!validRecovery(admin,f.code))fail(403,'이메일과 유효한 복구 코드를 확인하세요.');
   await replaceAdminPassword(admin,f.nextPassword,'admin_password_recovered',output);
   return {body:{ok:true},headers};
  }
  if(action==='login'){
   rate(req,'login');const em=txt(f.email,254).toLowerCase(),p=typeof f.password==='string'&&f.password.length<=200?f.password:'';const u=await db.prepare('SELECT * FROM users WHERE email=? AND active=1').get(em);if(!checkPassword(p,u?.pwd||dummyHash)||!u||f.portal===true&&u.role!=='client')fail(401,'이메일 또는 비밀번호가 올바르지 않습니다.');await setSession(output,u);return {body:{ok:true},headers};
  }
  if(action==='accept'){
   rate(req,'accept');const token=txt(f.token,64),email=txt(f.email,254).toLowerCase();assert(/^[a-f0-9]{64}$/.test(token)&&emailOK(email)&&passOK(f.password),'초대 정보와 12자 이상의 비밀번호를 확인하세요.');const h=hash(token),inv=await db.prepare('SELECT * FROM invites WHERE token_hash=? AND used=0 AND expires>?').get(h,Date.now());if(!inv||inv.email!==email)fail(403,'유효하지 않거나 만료된 초대 링크입니다.');if(await db.prepare('SELECT id FROM users WHERE email=? OR client_id=?').get(email,inv.client_id))fail(409,'이미 활성화된 계정입니다.');const u={id:rand(),email,role:'client',client_id:inv.client_id};await db.prepare('INSERT INTO users(id,email,pwd,role,client_id) VALUES(?,?,?,?,?)').run(u.id,email,passwordHash(f.password),'client',inv.client_id);await db.prepare('UPDATE invites SET used=1 WHERE client_id=?').run(inv.client_id);await audit(u,'accept_invite',inv.client_id);await setSession(output,u);return {body:{ok:true},headers};
  }
  const u=await requireUser(req);
  if(action==='change-password'||action==='issue-recovery'){
   requireAdmin(u);
   rate(req,'reauth:'+u.id);
   const admin=await db.prepare("SELECT id,pwd FROM users WHERE id=? AND active=1 AND role='admin'").get(u.id);
   if(!admin||!passOK(f.currentPassword)||!checkPassword(f.currentPassword,admin.pwd))fail(403,'현재 비밀번호를 확인하세요.');
   if(action==='change-password'){
    await replaceAdminPassword(admin,f.nextPassword,'admin_password_changed',output);
    return {body:{ok:true},headers};
   }
   const {pwd,code,expires}=issueRecovery(admin);
   await db.prepare('UPDATE users SET pwd=? WHERE id=?').run(pwd,admin.id);
   await audit(u,'recovery_code_issued',admin.id);
   return {body:{code,expires},headers};
  }
  if(action==='logout'){const token=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('sl_session='))?.slice(11);if(token)await db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hash(token));output.setHeader('Set-Cookie',`sl_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${production?'; Secure':''}`);return {body:{ok:true},headers}}
  if(action==='review'){
   requireAdmin(u);
   const cid=uid(f.id),clientId=uid(f.clientId);
   const r=await db.prepare('SELECT payload FROM contents WHERE id=? AND client_id=? AND shared=1').get(cid,clientId);
   if(!r)fail(404,'공유된 콘텐츠가 없습니다.');
   const c=JSON.parse(r.payload);
   if(c.stage!=='고객 검수'||!c.shared||c.clientId!==clientId)fail(409,'현재 검수 대기 상태가 아닙니다.');
   const version=reviewVersion(c);
   if(f.reviewVersion!==version)fail(409,'새 검수본이 등록되었을 수 있습니다. 창을 닫고 새로고침한 뒤 확인해 주세요.');
   const decision=select(f.decision,['approve','changes']),feedback=txt(f.feedback,3000);
   const via=select(f.via,['카카오톡','전화','이메일','회의','기타']);
   assert(feedback&&f.confirmed===true,'받은 고객 의견과 확인 여부를 입력해 주세요.');
   const ts=Date.now();
   decisionFor(c,version,decision,feedback,ts);
   const round=c.production.rounds.findLast(x=>x.version===version);
   round.recordedBy='admin';round.via=via;
   c.review=decision==='approve'?'승인':'수정 요청';c.stage=decision==='approve'?'승인 완료':'수정 요청';
   c.feedback=feedback;c.reviewVersion=version;
   await db.prepare('UPDATE contents SET payload=? WHERE id=? AND client_id=? AND shared=1').run(JSON.stringify(c),cid,clientId);
   await db.prepare('INSERT INTO review_history(content_id,version,decision,feedback,ts) VALUES(?,?,?,?,?)').run(cid,version,decision,'[관리자 기록 · '+via+'] '+feedback,ts);
   await audit(u,'record_external_'+decision,cid,via);
   return {body:{ok:true},headers};
  }
  requireAdmin(u);
  if(action==='business-forms')return {body:await businessForms(db,f,u,{getRow,uid,date,audit}),headers};
  if(action==='statements')return {body:await statementAction(db,f,u,{uid,getRow,txt,date,audit}),headers};
  if(action==='team-report')return {body:teamReport(await state(u),f.month),headers};
  if(action==='client-files')return {body:await clientFiles(db,f,u,{getRow,uid,fail,assert,txt,date,audit}),headers};
  if(action==='documents')return {body:await documentAction(db,f,u,{audit,getRow,uid,reviewVersion}),headers};
  if(action==='production')return {body:await productionAction(f,u),headers};
  if(action==='script-confirm')return {body:await confirmScripts(f,u),headers};
  if(action==='script-archive')return {body:await scriptArchive(f),headers};
  if(action==='performance')return {body:await saveMetric(db,f,u,getRow,audit),headers};
  if(['contracts','payments','payment-void'].includes(action))return {body:await financeAction(db,action,f,u,audit),headers};
  if(['clients','contents','events'].includes(action)){return {body:await saveRecord(action,f,u),headers}}
  if(action==='access'){
   const cid=uid(f.clientId);assert(typeof f.active==='boolean');const account=await db.prepare('SELECT id FROM users WHERE client_id=?').get(cid);if(!account)fail(404,'활성화된 고객 계정이 없습니다.');await db.prepare('UPDATE users SET active=? WHERE id=?').run(f.active?1:0,account.id);if(!f.active){await db.prepare('DELETE FROM sessions WHERE user_id=?').run(account.id);await db.prepare('UPDATE invites SET used=1 WHERE client_id=?').run(cid)}await audit(u,f.active?'allow_access':'revoke_access',cid);return {body:{ok:true},headers};
  }
  if(action==='portal-preview'){
   const clientId=uid(f.clientId);
   if(!await getRow('clients',clientId))fail(404,'거래처를 찾을 수 없습니다.');
   return {body:await state({role:'client',clientId}),headers};
  }
  if(action==='revoke-invite'){
   const cid=uid(f.clientId);
   await db.prepare('UPDATE invites SET used=1 WHERE client_id=? AND used=0').run(cid);
   await audit(u,'revoke_invite',cid);return {body:{ok:true},headers};
  }
  if(action==='invite'){
   const cid=uid(f.clientId),c=await getRow('clients',cid);
   if(!c||!emailOK(c.email))fail(400,'고객 이메일을 먼저 등록하세요.');
   if(f.email!==undefined&&txt(f.email,254).toLowerCase()!==c.email)fail(409,'고객 이메일이 변경되었습니다. 새로고침 후 다시 확인하세요.');
   const account=await db.prepare('SELECT role,client_id,active FROM users WHERE email=? OR client_id=?').get(c.email,cid);
   if(account?.role==='admin')fail(409,'관리자 이메일입니다. 고객 전용 이메일로 변경하세요.');
   if(account)fail(409,account.client_id===cid?'이미 활성화된 계정입니다. 고객 로그인 링크를 이용하세요.':'다른 거래처에서 사용하는 이메일입니다.');
   const now=Date.now(),expires=now+48*3600e3;
   const current=await db.prepare('SELECT expires FROM invites WHERE client_id=? AND used=0 AND expires>?').get(cid,now);
   if(current&&f.replaceExpires!==Number(current.expires))fail(409,'유효한 초대가 있습니다. 새로고침 후 재발급을 선택하세요.');
   const token=rand();
   await db.prepare('UPDATE invites SET used=1 WHERE client_id=? AND used=0').run(cid);
   await db.prepare('INSERT INTO invites(token_hash,client_id,email,expires) VALUES(?,?,?,?)').run(hash(token),cid,c.email,expires);
   await audit(u,'invite',cid);
   return {body:{url:`${ORIGIN}/client#invite=${token}`,expires},headers};
  }
  fail(404,'지원하지 않는 요청입니다.');
  });
  for(const [key,value] of Object.entries(reply.headers))res.setHeader(key,value);json(res,200,reply.body);
 }catch(err){if(!res.headersSent)json(res,err.status||500,{error:err.status?err.message:'서버 오류가 발생했습니다.',...(err.loginPage===true||err.speechFallback===true?{speechFallback:true}:{})});else res.end();if(!err.status)console.error('request failed:',err.name)}
});
server.listen(PORT,HOST,()=>console.log(`Sellup Shortform Studio: ${ORIGIN} (demo: ${ORIGIN}/demo)`));
if(production&&process.env.RENDER==='true')void prepareReader();

function shutdown(){server.close(async()=>{await db.close();process.exit(0)});setTimeout(()=>process.exit(1),10000).unref()}
process.once('SIGTERM',shutdown);process.once('SIGINT',shutdown);
