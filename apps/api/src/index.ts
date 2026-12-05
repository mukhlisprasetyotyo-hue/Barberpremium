import fs from 'node:fs';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { type AppDatabase, getDb } from './db/client.js';
import * as schema from './db/schema/index.js';
import { ensureCoreSchema } from './db/schemaSql.js';
import { seedCoreData } from './db/seed.js';
import { getEnv } from './env.js';

async function bootstrap() {
  const env = getEnv();
  let db: AppDatabase;

  if (process.env.USE_LOCAL_PGLITE === 'true') {
    const dataDir = path.resolve(process.cwd(), 'storage/pglite-dev');
    fs.mkdirSync(dataDir, { recursive: true });
    const { PGlite } = await import('@electric-sql/pglite');
    const { drizzle: drizzlePglite } = await import('drizzle-orm/pglite');
    const pglite = new PGlite(dataDir);
    db = drizzlePglite(pglite, { schema }) as unknown as AppDatabase;
    await ensureCoreSchema(db);
    await seedCoreData(db);
    console.log(`[barbersuite-api] Local PostgreSQL (PGlite) ready at ${dataDir}`);
  } else {
    db = getDb();
  }

  const app = createApp(db);

  serve(
    {
      fetch: app.fetch,
      hostname: '0.0.0.0',
      port: env.PORT,
    },
    (info) => {
      console.log(`[barbersuite-api] Listening on http://0.0.0.0:${info.port}`);
    },
  );
}

bootstrap().catch((err) => {
  console.error('[barbersuite-api] Failed to start:', err);
  process.exit(1);
});
