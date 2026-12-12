import { DatabaseSync } from 'node:sqlite';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Only application-owned, static SQL is passed here; request values are bound separately.
export function pgQuery(query) {
  let index = 0;
  return query.replace(/\?/g, () => '$' + (++index))
    .replace(/\bAS clientId\b/g, 'AS "clientId"');
}
const context = new AsyncLocalStorage();
const TABLES = ['clients','contents','events','users','sessions','invites','audit','review_history','contracts','payments','performance'];
export async function openDatabase({mode, dbPath, sqliteSchema, production, env=process.env}) {
  if(mode === 'sqlite') {
    mkdirSync(dirname(dbPath), {recursive:true, mode:0o700});
    const db = new DatabaseSync(dbPath);
    db.exec(sqliteSchema);
    let queue = Promise.resolve();
    return {
      prepare: q => db.prepare(q),
      transaction(fn) {
        const task = queue.then(async () => {
          db.exec('BEGIN IMMEDIATE');
          try { const result = await fn(); db.exec('COMMIT'); return result; }
          catch(error) { db.exec('ROLLBACK'); throw error; }
        });
        queue=task.catch(()=>{});
        return task;
      },
      async health(){db.prepare('SELECT 1').get()},
      async close(){await queue; db.close()}
    };
  }
  if(mode !== 'postgres') throw Error('Invalid STUDIO_DB_MODE.');
  // Explicit configuration: never fall back to temporary storage if PostgreSQL fails.
  const url = new URL(env.STUDIO_DATABASE_URL || '');
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.username || !url.password || !url.pathname || url.search || url.hash) throw Error('Set a plain STUDIO_DATABASE_URL (no connection query parameters).');
  // A dedicated server login is required, not the Supabase project owner.
  const login=decodeURIComponent(url.username).split('.')[0];
  if(production && login !== 'studio_app') throw Error('Production PostgreSQL requires the dedicated studio_app login.');
  const {default: postgres} = await import('postgres');
  const ssl = production ? {rejectUnauthorized:true, ...(env.STUDIO_DB_CA_FILE ? {ca:readFileSync(env.STUDIO_DB_CA_FILE,'utf8')} : {})} : (env.STUDIO_DB_TEST_INSECURE === '1' ? false : {rejectUnauthorized:true});
  const sql = postgres(url.toString(), {ssl, max:4, prepare:false, connect_timeout:10, idle_timeout:20, max_lifetime:300, onnotice:()=>{}, connection:{application_name:'sellup-shortform-studio'}});
  async function transaction(fn) {
    return sql.begin(async tx => {
      await tx.unsafe('SET LOCAL search_path = studio_private, pg_catalog');
      await tx.unsafe("SET LOCAL statement_timeout = '15s'");
      // Short transactions serialize cross-instance review/version/invite/access changes.
      await tx.unsafe('SELECT pg_advisory_xact_lock(724152061, 4)');
      return context.run(tx, fn);
    });
  }
  const prepare=q=>{
    const query=pgQuery(q);
    const execute=(...args)=>{const tx=context.getStore();if(!tx)throw Error('Database operation outside transaction.');return tx.unsafe(query,args)};
    return {get:async(...args)=>(await execute(...args))[0],all:async(...args)=>Array.from(await execute(...args)),run:async(...args)=>{await execute(...args)}};
  };
  try {
    await transaction(async()=>{
      const role=await context.getStore().unsafe("SELECT current_user AS login, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication FROM pg_catalog.pg_roles WHERE rolname=current_user");
      if(role[0]?.login!=='studio_app'||['rolsuper','rolbypassrls','rolcreaterole','rolcreatedb','rolreplication'].some(k=>role[0][k]))throw Error('Restricted studio_app role required.');
      const rows=await context.getStore().unsafe("SELECT tablename, rowsecurity FROM pg_catalog.pg_tables WHERE schemaname='studio_private'");
      if(TABLES.some(t=>!rows.some(r=>r.tablename===t&&r.rowsecurity)))throw Error('Install the dedicated studio schema with RLS before starting.');
      const marker=await context.getStore().unsafe('SELECT app FROM studio_private.installation WHERE id=1');
      if(marker[0]?.app!=='sellup-shortform-studio-v1')throw Error('Database installation marker mismatch.');
      for(const table of TABLES)await context.getStore().unsafe(`SELECT 1 FROM studio_private.${table} LIMIT 1`);
    });
  }catch(error){await sql.end({timeout:2});throw error}
  return {prepare, transaction, async health(){const r=await sql.unsafe("SELECT 1 FROM studio_private.installation WHERE id=1 AND app='sellup-shortform-studio-v1'");if(r.length!==1)throw Error('Installation marker unavailable.')}, async close(){await sql.end({timeout:5})}};
}
