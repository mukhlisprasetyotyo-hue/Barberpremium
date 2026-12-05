import { closeDb, getDb } from './client.js';
import { ensureCoreSchema } from './schemaSql.js';
import { seedCoreData } from './seed.js';

async function main() {
  const db = getDb();
  console.log('[db:seed] Ensuring schema & seeding BarberSuite Premium core data...');
  await ensureCoreSchema(db);
  await seedCoreData(db);
  console.log('[db:seed] Seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('[db:seed] Failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDb();
  });
