// Ensure the ordinary test command cannot inherit an actual PostgreSQL connection.
import { spawnSync } from 'node:child_process';
const env={...process.env,STUDIO_DB_MODE:'sqlite',STUDIO_TEST_USE_POSTGRES:'0'};
for(const key of ['SUPADATA_API_KEY','STUDIO_DATABASE_URL','STUDIO_DB_TEST_INSECURE','STUDIO_DB_CA_FILE','STUDIO_TEST_DATABASE_ADMIN_URL'])delete env[key];
for(const file of ['test.mjs','test-persistence.mjs','test-review.mjs','test-finance.mjs','test-studio-tools.mjs','test-planning-ai.mjs','test-strategy.mjs','test-reference.mjs','test-public-reader.mjs','test-supadata.mjs','test-render-start.mjs','test-admin-config.mjs','test-brand.mjs','test-drive-ui.mjs','test-documents.mjs','test-client-files.mjs','test-ledger.mjs','test-workflow.mjs','test-backup.mjs']){
 const result=spawnSync(process.execPath,[file],{env,stdio:'inherit',timeout:90000});
 if(result.status!==0){process.exitCode=1;break}
}
