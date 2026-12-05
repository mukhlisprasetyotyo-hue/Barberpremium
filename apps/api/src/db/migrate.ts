import { closeDb, getDb } from './client.js';
import { ensureCoreSchema } from './schemaSql.js';

async function main() {
  const db = getDb();
  console.log('[db:migrate] Applying BarberSuite Premium core PostgreSQL schema...');
  await ensureCoreSchema(db);
  console.log('[db:migrate] Done.');
}

main()
  .catch((err) => {
    console.error('[db:migrate] Failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
