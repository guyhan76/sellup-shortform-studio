// Render setup gate: never use ephemeral SQLite for customer data.
import http from 'node:http';
import {serveBrand} from './brand-assets.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
export function databaseUrl(env) {
  if(env.STUDIO_DATABASE_URL) return env.STUDIO_DATABASE_URL;
  const host=env.STUDIO_DB_POOLER_HOST, ref=env.STUDIO_DB_PROJECT_REF, password=env.STUDIO_DB_PASSWORD;
  if(!host||!ref||!password) return '';
  if(!/^aws-[0-9]+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(host)||!(/^[a-z0-9]{20}$/).test(ref)) throw Error('Invalid pooler configuration');
  return 'postgresql://studio_app.'+ref+':'+encodeURIComponent(password)+'@'+host+':5432/postgres';
}
const setupHtml='<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SELLUP LABS · 초기 설정</title><link rel="icon" type="image/png" href="/brand/icon-192.png?v=1"><link rel="apple-touch-icon" href="/brand/icon-192.png?v=1"><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#22231e"><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f5f6f8;color:#181b20;font-family:system-ui,sans-serif;padding:22px}main{width:min(100%,480px);border:1px solid #e4e6eb;background:white;border-radius:20px;padding:32px}p{line-height:1.7;color:#626975}a{display:block;text-decoration:none;text-align:center;border-radius:10px;background:#181b20;color:white;padding:14px;margin-top:20px;font-weight:600}</style><main><img src="/brand/sellup-logo.png?v=1" alt="Sellup Labs" width="220" style="height:auto;max-width:100%"><p>SHORTFORM STUDIO · v0.9</p><h1>운영 연결 설정 중</h1><p>고객 정보 보호를 위해 전용 데이터베이스 연결이 확인되기 전에는 로그인 및 실제 자료 등록을 허용하지 않습니다.</p><a href="/demo">예시 데이터로 화면 보기</a><p>체험판은 브라우저에서만 동작합니다. 실제 고객 정보는 입력하지 마세요.</p></main></html>';
export function setupServer(){
 const demo=readFileSync(new URL('./public/index.html',import.meta.url),'utf8');
 const hash=createHash('sha256').update(demo.split('<script>')[1].split('</script>')[0]).digest('base64');
 return http.createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'sha256-"+hash+"'; style-src 'unsafe-inline'; img-src 'self' data:; manifest-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  if(serveBrand(req,res,path))return;
  if(req.method==='GET'&&(path==='/'||path==='/demo')){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(path==='/'?setupHtml:demo);return}
  res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false,error:'운영 DB 연결 설정이 필요합니다.'}));
 });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const url=databaseUrl(process.env);
 if(url){process.env.STUDIO_DATABASE_URL=url;process.env.STUDIO_DB_MODE='postgres';process.env.NODE_ENV='production';await import('./server.mjs')}
 else if(process.env.STUDIO_SETUP_MODE==='1'){setupServer().listen(Number(process.env.PORT||10000),'0.0.0.0',()=>console.log('Setup-only mode: customer data and APIs disabled'))}
 else throw Error('Database connection is required');
}
