// Operator-only CLI. Never imported by the web server. No credentials in argv or logs.
import {execFileSync} from 'node:child_process';
import {createCipheriv,createDecipheriv,randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync,statSync,writeFileSync,mkdtempSync,linkSync,rmSync,copyFileSync,constants} from 'node:fs';
import {resolve,dirname,join,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
const header=Buffer.from('SELLUP-STUDIO-PG-1\n');
const limit=128*1024*1024;
function requireSafe(value){if(!value)throw Error('Invalid backup parameters or archive');}
export function seal(archive,key){
 requireSafe(archive.length<=limit&&archive.subarray(0,5).toString()==='PGDMP'&&key.length===32);
 const nonce=randomBytes(12);
 const enc=createCipheriv('aes-256-gcm',key,nonce);
 enc.setAAD(header);
 const data=Buffer.concat([enc.update(archive),enc.final()]);
 return Buffer.concat([header,nonce,enc.getAuthTag(),data]);
}
export function unseal(packet,key){
 const n=header.length;
 requireSafe(packet.length>n+28&&packet.length<=limit+n+28&&packet.subarray(0,n).equals(header)&&key.length===32);
 const dec=createDecipheriv('aes-256-gcm',key,packet.subarray(n,n+12));
 dec.setAAD(header);dec.setAuthTag(packet.subarray(n+12,n+28));
 // Authenticate the complete archive before sending a byte to pg_restore.
 const first=dec.update(packet.subarray(n+28));
 try{
  const data=Buffer.concat([first,dec.final()]);
  requireSafe(data.subarray(0,5).toString()==='PGDMP');
  return data;
 }finally{first.fill(0)}
}
export function publish(path,archive,key){
 const dir=mkdtempSync(join(dirname(path),'.studio-backup-'));
 try{
  const temp=join(dir,'candidate');
  writeFileSync(temp,seal(archive,key),{mode:0o600,flag:'wx'});
  const check=unseal(readFileSync(temp),key);
  try{requireSafe(timingSafeEqual(check,archive))}finally{check.fill(0)}
  // Restricted Windows volumes may disallow hard links. Keep exclusive
  // creation on both paths and reauthenticate the actual copied bytes.
  try{linkSync(temp,path)}catch(err){
   if(!['EPERM','ENOTSUP','EOPNOTSUPP','EXDEV'].includes(err.code))throw err;
   copyFileSync(temp,path,constants.COPYFILE_EXCL);
   const copied=unseal(readFileSync(path),key);
   try{requireSafe(timingSafeEqual(copied,archive))}finally{copied.fill(0)}
  }
 }finally{rmSync(dir,{recursive:true,force:true})}
}
const marker="SELECT app FROM studio_private.installation WHERE id=1";
export const quarantine=`BEGIN;
DELETE FROM studio_private.sessions;
UPDATE studio_private.invites SET used=1;
UPDATE studio_private.users SET active=0 WHERE role='client';
UPDATE studio_private.users SET pwd=split_part(pwd,':rc1:',1) WHERE role='admin';
COMMIT;`;
function psql(run,database,query){
 return run(['psql','-X','-w','-v','ON_ERROR_STOP=1','-At','-d',database,'-c',query]).toString().trim();
}
export function dumpStudio(run,database){
 requireSafe(psql(run,database,marker)==='sellup-shortform-studio-v1');
 const data=run(['pg_dump','-w','-Fc','--strict-names','--schema=studio_private','-d',database]);
 run(['pg_restore','--list'],data);
 return data;
}
export function isolatedRestore(run,data){
 const database='studio_restore_'+randomBytes(8).toString('hex');
 run(['createdb','-w','--template=template0',database]);
 run(['pg_restore','-w','--exit-on-error','--single-transaction','-d',database],data);
 requireSafe(psql(run,database,marker)==='sellup-shortform-studio-v1');
 psql(run,database,quarantine);
 requireSafe(psql(run,database,"SELECT count(*) FROM pg_tables WHERE schemaname='studio_private' AND rowsecurity")==='12');
 requireSafe(psql(run,database,"SELECT has_schema_privilege('studio_app','studio_private','USAGE') AND NOT has_schema_privilege('anon','studio_private','USAGE') AND NOT has_schema_privilege('authenticated','studio_private','USAGE')")==='t');
 return database;
}
export function connection(mode,env){
 const {PGHOST,PGPORT,PGUSER,PGPASSFILE,PGSSLROOTCERT,STUDIO_BACKUP_PROJECT_REF:ref}=env;
 const common={PATH:env.PATH,SystemRoot:env.SystemRoot,PGCONNECT_TIMEOUT:'10',PGAPPNAME:'studio-offline-backup'};
 if(mode==='verify')return common;
 requireSafe(PGPASSFILE&&isAbsolute(PGPASSFILE));
 if(mode==='restore-local'){
  requireSafe(PGHOST==='127.0.0.1'&&PGUSER==='postgres'&&/^\d{2,5}$/.test(PGPORT||''));
  return {...common,PGHOST,PGPORT,PGUSER,PGPASSFILE,PGDATABASE:'postgres'};
 }
 requireSafe(mode==='backup'&&/^[a-z0-9]{20}$/.test(ref||'')&&PGSSLROOTCERT&&isAbsolute(PGSSLROOTCERT));
 requireSafe((PGHOST==='db.'+ref+'.supabase.co'&&PGUSER==='postgres')||
  (/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(PGHOST||'')&&PGUSER==='postgres.'+ref));
 requireSafe(PGPORT==='5432');
 return {...common,PGHOST,PGPORT,PGUSER,PGPASSFILE,PGDATABASE:'postgres',PGSSLMODE:'verify-full',PGSSLROOTCERT,PGOPTIONS:'-c default_transaction_read_only=on'};
}
function main(){
 const [mode,path,...rest]=process.argv.slice(2);
 requireSafe(['backup','verify','restore-local'].includes(mode)&&!rest.length&&isAbsolute(path)&&path.endsWith('.studioenc'));
 const env=connection(mode,process.env);
 const keyPath=process.env.STUDIO_BACKUP_KEY_FILE;
 requireSafe(keyPath&&isAbsolute(keyPath)&&statSync(keyPath).size===32);
 const key=readFileSync(keyPath);
 const run=([tool,...args],input)=>execFileSync(tool,args,{input,env,timeout:180000,maxBuffer:limit,stdio:['pipe','pipe','pipe'],windowsHide:true});
 let archive;
 try{
  if(mode==='backup'){
   archive=dumpStudio(run,'postgres');
   publish(path,archive,key);
   console.log('Encrypted studio_private archive verified and saved.');
  }else{
   requireSafe(statSync(path).size<=limit+header.length+28);
   archive=unseal(readFileSync(path),key);
   run(['pg_restore','--list'],archive);
   if(mode==='verify')console.log('Archive authentication and PostgreSQL catalog passed.');
   else console.log('Quarantined local recovery candidate:',isolatedRestore(run,archive));
  }
 }finally{archive?.fill(0);key.fill(0)}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{main()}catch{console.error('Backup operation stopped. Check the operator guide, isolated target, TLS, archive and key.');process.exitCode=1}
}
