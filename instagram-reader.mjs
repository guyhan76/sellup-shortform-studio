// Optional, pinned Instagram extractor. The normal link reader and startup never depend on it.
import {createHash} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';

const run=promisify(execFile);
const helper=fileURLToPath(new URL('./instagram-reader.py',import.meta.url));
const wheel='https://files.pythonhosted.org/packages/c8/b0/648ddb4e9c0a03af66f85e363f8034def1ca281c48e73118238e00676299/yt_dlp-2026.12.12-py3-none-any.whl';
const sha='76b13e5485f34841bf10807be1103bb9d8e0551c0aef9aedbfd0e8eb69d9d974';
const max=4*1024*1024;
let ready;

export async function verifiedWheel(fetcher){
 const res=await fetcher(wheel,{redirect:'error',credentials:'omit',signal:AbortSignal.timeout(10000)});
 if(!res.ok||Number(res.headers.get('content-length'))>max){
  await res.body?.cancel();throw Error('package unavailable');
 }
 const chunks=[];
 let size=0;
 for await(const chunk of res.body){
  size+=chunk.length;
  if(size>max)throw Error('package too large');
  chunks.push(chunk);
 }
 const bytes=Buffer.concat(chunks,size);
 if(createHash('sha256').update(bytes).digest('hex')!==sha)throw Error('package checksum');
 return bytes;
}

async function invoke(dir,code,signal){
 // No inherited app credentials, proxy, home, cookies, config, or user-supplied CLI switches.
 const {stdout}=await run('python3',['-I','-S','-B','-X','utf8',helper,code],{
  cwd:dir,env:{PATH:process.env.PATH,HOME:dir},encoding:'utf8',timeout:10500,signal,
  maxBuffer:128*1024,windowsHide:true,killSignal:'SIGKILL'
 });
 return JSON.parse(stdout);
}

export function prepareReader(){
 if(!ready)ready=(async()=>{
  const dir=await mkdtemp(join(tmpdir(),'studio-ig-'));
  try{
   await writeFile(join(dir,'reader.whl'),await verifiedWheel(fetch),{mode:0o400,flag:'wx'});
   const result=await invoke(dir,'--self-test');
   if(!result.ok)throw Error('self-test');
   console.log('Instagram public reader ready (yt-dlp 2026.12.12)');
   return dir;
  }catch(e){
   await rm(dir,{recursive:true,force:true});
   // Only synthetic setup failures, never live extractor diagnostics.
   if(process.env.GITHUB_ACTIONS==='true')console.error((e.stderr||e.message).slice(-1600));
   throw e;
  }
 })().catch(()=>{console.warn('Instagram optional reader unavailable; using built-in public reader.');return null});
 return ready;
}

export async function readPublicReel(code,signal){
 if(!/^[A-Za-z0-9_-]{4,28}$/.test(code)||code==='--self-test'||signal.aborted)return;
 const dir=await prepareReader();
 if(!dir||signal.aborted)return;
 try{
  const result=await invoke(dir,code,signal);
  if(result?.code===code&&Array.isArray(result.urls))return result;
 }catch{} // Never propagate stderr, links or signed URLs to logs or the client.
}
