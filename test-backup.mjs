import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {seal,unseal,publish,connection} from './postgres-backup.mjs';
const tmp=mkdtempSync(join(tmpdir(),'studio-archive-'));
let n=0;
function ok(v,label){assert.ok(v,label);console.log('PASS backup',++n,label)}
try{
 const key=randomBytes(32),data=Buffer.concat([Buffer.from('PGDMP'),randomBytes(128)]);
 const file=join(tmp,'test.studioenc');
 publish(file,data,key);
 const packet=readFileSync(file);
 ok(!packet.includes(data)&&unseal(packet,key).equals(data),'Recovery round trip');
 assert.throws(()=>publish(file,data,key));
 ok(packet.equals(readFileSync(file)),'Existing backup never overwritten');
 assert.throws(()=>unseal(packet,randomBytes(32)));
 packet[packet.length-1]^=1;
 assert.throws(()=>unseal(packet,key));
 ok(!packet.equals(seal(data,key)),'Wrong key and altered packet rejected');
 const config={PGUSER:'postgres',PGHOST:'db.abcdefghijklmnopqrst.supabase.co',STUDIO_BACKUP_PROJECT_REF:'abcdefghijklmnopqrst',PGPORT:'5432',PGSSLROOTCERT:join(tmp,'ca'),PGPASSFILE:join(tmp,'pgpass'),PGPASSWORD:'fixture',PGSERVICE:'ignored',PGHOSTADDR:'ignored'};
 const source=connection('backup',config);
 ok(source.PGSSLMODE==='verify-full'&&source.PGOPTIONS.includes('read_only=on')&&!source.PGPASSWORD&&!source.PGSERVICE&&!source.PGHOSTADDR,'Read-only verified TLS and isolated child environment');
 assert.throws(()=>connection('restore-local',config));
 assert.throws(()=>connection('backup',{...config,PGHOST:'db.unlisted.supabase.co'}));
 assert.throws(()=>connection('backup',{...config,PGPORT:'6543'}));
 ok(connection('restore-local',{...config,PGHOST:'127.0.0.1'}).PGHOST==='127.0.0.1','Restore only targets loopback');
 console.log(n+' encrypted backup checks passed.');
}finally{rmSync(tmp,{recursive:true,force:true})}
