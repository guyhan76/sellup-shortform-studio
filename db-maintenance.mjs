// Online SQLite backup; offline restore into a NEW destination only.
// Neither command uploads files or outputs data/credentials.
import { DatabaseSync, backup } from 'node:sqlite';
import { openSync, closeSync, chmodSync, existsSync, linkSync, unlinkSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
const tables=['clients','contents','events','users','sessions','invites','audit'];
function validate(db){
 const result=db.prepare('PRAGMA integrity_check').all();
 if(result.length!==1||Object.values(result[0])[0]!=='ok')throw Error('SQLite integrity check failed.');
 if(db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Foreign key check failed.');
 const names=new Set(db.prepare("SELECT name FROM sqlite_schema WHERE type='table'").all().map(r=>r.name));
 if(tables.some(t=>!names.has(t)))throw Error('Not a Shortform Studio database.');
 if(!db.prepare("SELECT 1 FROM users WHERE role='admin' AND active=1 LIMIT 1").get())throw Error('No active administrator in snapshot.');
}
async function run(){
 const [mode,input,output,...rest]=process.argv.slice(2);
 if(!['backup','restore'].includes(mode)||!input||!output||rest.length)throw Error('Usage: node db-maintenance.mjs backup|restore SOURCE.sqlite NEW_DESTINATION.sqlite');
 const source=resolve(input),dest=resolve(output);
 if(!existsSync(source)||!statSync(source).isFile())throw Error('Source file not found.');
 if(existsSync(dest)||existsSync(dest+'-wal')||existsSync(dest+'-shm')||existsSync(dest+'-journal'))throw Error('Destination or sidecar already exists; choose a NEW path.');
 // Temporary working file on destination filesystem. Hard link publishes without overwriting.
 const dir=mkdtempSync(join(dirname(dest),'.studio-maintenance-'));
 const temp=join(dir,'snapshot.sqlite');
 let original,copy;
 try{
  const fd=openSync(temp,'wx',0o600);closeSync(fd);
  original=new DatabaseSync(source,{readOnly:true});
  await backup(original,temp);
  original.close();original=undefined;
  copy=new DatabaseSync(temp);copy.exec('PRAGMA foreign_keys=ON;');validate(copy);
  if(mode==='restore'){
   // Old backups can predate customer revocation or invite usage. Do not revive them.
   // The operator must verify customer permissions and deliberately re-enable accounts.
   copy.exec('BEGIN IMMEDIATE; DELETE FROM sessions; UPDATE invites SET used=1; UPDATE users SET active=0 WHERE role=\'client\'; COMMIT;');
   // Restoring a snapshot must not revive already used recovery codes.
   for(const row of copy.prepare("SELECT id,pwd FROM users WHERE role='admin'").all()){
    if(row.pwd.includes(':rc1:'))copy.prepare('UPDATE users SET pwd=? WHERE id=?').run(row.pwd.split(':rc1:')[0],row.id);
   }
   validate(copy);
  }
  copy.exec('PRAGMA journal_mode=DELETE;');copy.close();copy=undefined;
  chmodSync(temp,0o600);linkSync(temp,dest);unlinkSync(temp);
  console.log(mode==='backup'?'Verified backup created. Store securely off-server.':'Verified recovery candidate created. Sessions invalidated; invites disabled; all customer accounts blocked pending manual review.');
 }finally{copy?.close();original?.close();rmSync(dir,{recursive:true,force:true});}
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
