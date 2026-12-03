import { closePool, prepareDatabase } from '../lib/db/connection';

/**
 * Standalone database initialization script for PostgreSQL.
 * Also runs automatically when the server starts. It takes the same path as the
 * server (#355): it refuses a database a later release upgraded, backs up one
 * it would upgrade, and records the schema version.
 */

async function main() {
  if (!process.env.DATABASE_URL) {
    console.log('DATABASE_URL not set, skipping database initialization');
    process.exit(0);
  }

  console.log('Initializing PostgreSQL database schema...');
  try {
    await prepareDatabase();
  } finally {
    await closePool();
  }
  console.log('Database initialization complete!');
}

main().catch((error) => {
  console.error('Database initialization failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
