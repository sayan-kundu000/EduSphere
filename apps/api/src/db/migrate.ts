import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { logger } from '../config/logger.js';
import { closeDb, execRawSql, getDb, queryRaw } from './index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_MIGRATIONS = path.resolve(__dirname, 'migrations');
const SRC_MIGRATIONS = path.resolve(__dirname, '../../src/db/migrations');
const MIGRATIONS_DIR = fs.existsSync(DIST_MIGRATIONS) ? DIST_MIGRATIONS : SRC_MIGRATIONS;

export async function runMigrations(): Promise<string[]> {
  await getDb();
  await execRawSql(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const appliedRows = await queryRaw<{ version: string }>('SELECT version FROM schema_migrations');
  const applied = new Set(appliedRows.map((r) => r.version));

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const newlyApplied: string[] = [];
  for (const file of files) {
    if (applied.has(file)) continue;
    const sqlText = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf-8');
    await execRawSql(sqlText);
    await queryRaw('INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING', [file]);
    newlyApplied.push(file);
    logger.info('migration_applied', { version: file });
  }

  return newlyApplied;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  runMigrations()
    .then((applied) => {
      logger.info('migrations_complete', { applied });
      return closeDb();
    })
    .catch((err) => {
      logger.error('migration_failed', { error: err instanceof Error ? err.message : String(err) });
      process.exit(1);
    });
}
