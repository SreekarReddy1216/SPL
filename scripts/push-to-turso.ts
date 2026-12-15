import 'dotenv/config';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createClient } from '@libsql/client';
import { createLeagueDatabase } from '../server/db';
import { TursoSyncManager } from '../server/tursoSync';

async function main() {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim() || undefined;
  const force = process.argv.includes('--force');

  if (!url) {
    console.error('Error: TURSO_DATABASE_URL is not set.');
    process.exit(1);
  }
  if (!url.startsWith('file:') && !authToken) {
    console.error('Error: TURSO_AUTH_TOKEN is required for remote Turso URLs.');
    process.exit(1);
  }

  const localPath =
    process.env.SAPL_DB_PATH || path.resolve(process.cwd(), 'data', 'sapl_league.sqlite');
  const localDb = createLeagueDatabase(localPath);
  const client = createClient({ url, authToken });

  try {
    const existing = await client.execute(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tournaments'`
    );
    if (existing.rows.length > 0) {
      const cntRes = await client.execute(`SELECT COUNT(*) AS cnt FROM tournaments`);
      const cnt = Number(cntRes.rows[0]?.cnt ?? cntRes.rows[0]?.[0] ?? 0);
      if (cnt > 0 && !force) {
        console.log(
          `Remote Turso database already contains ${cnt} tournament(s). Pass --force only if you intentionally want to overwrite remote data with ${localPath}.`
        );
        return;
      }
    }

    const cacheDb = new DatabaseSync(':memory:');
    const manager = new TursoSyncManager(client, cacheDb);
    await manager.pushFullSnapshotToRemote(localDb);
    const health = await manager.verifyRemoteHealth();
    console.log(
      `Successfully pushed ${localPath} to Turso/libSQL (revision=${health.revision}).`
    );
    cacheDb.close();
  } finally {
    localDb.close();
    client.close();
  }
}

void main().catch((err) => {
  console.error('Turso migration failed:', err);
  process.exit(1);
});
