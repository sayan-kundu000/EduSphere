import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { Pool } from 'pg';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import * as schema from './schema.js';

export type EduDatabase = NodePgDatabase<typeof schema>;

let pgPool: Pool | null = null;
let pgliteClient: PGlite | null = null;
let cachedDb: EduDatabase | null = null;

export async function getDb(): Promise<EduDatabase> {
  if (cachedDb) return cachedDb;

  if (env.DATABASE_MODE === 'postgres') {
    const useSsl = env.DATABASE_SSL === 'true' || env.DATABASE_URL.includes('sslmode=require');
    pgPool = new Pool({
      connectionString: env.DATABASE_URL,
      max: 15,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
      ssl: useSsl ? { rejectUnauthorized: false } : undefined,
    });
    cachedDb = drizzlePg(pgPool, { schema });
    logger.info('db_connected', { mode: 'postgres', ssl: useSsl });
    return cachedDb;
  }

  if (env.DATABASE_MODE === 'memory') {
    pgliteClient = new PGlite();
    await pgliteClient.waitReady;
    cachedDb = drizzlePglite(pgliteClient, { schema }) as unknown as EduDatabase;
    logger.info('db_connected', { mode: 'pglite_memory' });
    return cachedDb;
  }

  fs.mkdirSync(path.dirname(env.PGLITE_DATA_DIR), { recursive: true });
  pgliteClient = new PGlite(env.PGLITE_DATA_DIR);
  await pgliteClient.waitReady;
  cachedDb = drizzlePglite(pgliteClient, { schema }) as unknown as EduDatabase;
  logger.info('db_connected', { mode: 'pglite_disk', dir: env.PGLITE_DATA_DIR });
  return cachedDb;
}

export async function withTx<T>(fn: (tx: EduDatabase) => Promise<T>): Promise<T> {
  const db = await getDb();
  return db.transaction(async (tx) => fn(tx as unknown as EduDatabase));
}

export async function execRawSql(sqlText: string): Promise<void> {
  await getDb();
  if (pgPool) {
    await pgPool.query(sqlText);
  } else if (pgliteClient) {
    await pgliteClient.exec(sqlText);
  }
}

export async function queryRaw<T = Record<string, unknown>>(sqlText: string, params: unknown[] = []): Promise<T[]> {
  await getDb();
  if (pgPool) {
    const res = await pgPool.query(sqlText, params);
    return res.rows as T[];
  }
  if (pgliteClient) {
    const res = await pgliteClient.query<T>(sqlText, params);
    return res.rows;
  }
  return [];
}

export async function checkDbHealth(): Promise<boolean> {
  try {
    await queryRaw('SELECT 1 AS ok');
    return true;
  } catch {
    return false;
  }
}

export async function closeDb(): Promise<void> {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  }
  if (pgliteClient) {
    await pgliteClient.close();
    pgliteClient = null;
  }
  cachedDb = null;
}
