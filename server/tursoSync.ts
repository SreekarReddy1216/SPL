import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createClient, type Client, type InStatement, type InValue } from '@libsql/client';
import { initializeSchema } from './db';

/**
 * Exact foreign-key topological order of all 21 SAPL persistent tables.
 */
export const SAPL_SYNC_TABLES = [
  'users',
  'sessions',
  'players',
  'teams',
  'tournaments',
  'tournament_teams',
  'captain_history',
  'auctions',
  'auction_lots',
  'tournament_rosters',
  'matches',
  'match_player_performances',
  'mvp_awards',
  'valuation_rules',
  'player_valuation_history',
  'audit_logs',
  'schema_migrations',
  'auction_bids',
  'auction_events',
  'live_auction_sessions',
  'media_assets',
] as const;

const MUTATING_SQL_RE =
  /^\s*(INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|UPSERT|WITH\b[\s\S]*\b(?:INSERT|UPDATE|DELETE))\b/i;

function isMutatingSql(sql: string): boolean {
  return MUTATING_SQL_RE.test(sql);
}

function toLibsqlArg(v: unknown): InValue {
  if (v === undefined || v === null) return null;
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Uint8Array) return v;
  if (Buffer.isBuffer(v)) return new Uint8Array(v);
  return String(v);
}

export interface RecordedSqlStatement {
  sql: string;
  args: InValue[];
}

export interface TursoSyncConfig {
  tursoUrl?: string;
  tursoAuthToken?: string;
  localCachePath?: string;
  seedSourceDbPath?: string;
}

export function isTursoConfigured(): boolean {
  return Boolean(process.env.TURSO_DATABASE_URL?.trim());
}

/**
 * Splits a multi-statement SQL script carefully while respecting string literals.
 */
function splitSqlStatements(sqlBlock: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < sqlBlock.length; i++) {
    const ch = sqlBlock[i];
    if (ch === "'" && !inDouble) {
      if (inSingle && sqlBlock[i + 1] === "'") {
        cur += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
      cur += ch;
    } else if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      cur += ch;
    } else if (ch === ';' && !inSingle && !inDouble) {
      const trimmed = cur.trim();
      if (trimmed) out.push(trimmed);
      cur = '';
    } else {
      cur += ch;
    }
  }
  const tail = cur.trim();
  if (tail) out.push(tail);
  return out;
}

export class TursoSyncManager {
  readonly client: Client;
  readonly cacheDb: DatabaseSync;
  private localRevision = 0;
  private pending: RecordedSqlStatement[] = [];
  private bootstrapped = false;

  constructor(client: Client, cacheDb: DatabaseSync) {
    this.client = client;
    this.cacheDb = cacheDb;
  }

  get revision(): number {
    return this.localRevision;
  }

  getPendingCount(): number {
    return this.pending.length;
  }

  hasPendingWrites(): boolean {
    return this.pending.length > 0;
  }

  recordWrite(sql: string, args: unknown[] = []): void {
    const trimmed = sql.trim();
    if (!trimmed || !isMutatingSql(trimmed)) return;
    this.pending.push({
      sql: trimmed,
      args: args.map(toLibsqlArg),
    });
  }

  discardPendingWrites(): void {
    this.pending.length = 0;
  }

  invalidateCache(): void {
    this.localRevision = -1;
    this.pending.length = 0;
  }

  async verifyRemoteHealth(): Promise<{ ok: boolean; revision: number }> {
    const res = await this.client.execute(
      `SELECT revision FROM _sapl_sync_meta WHERE id = 1`
    );
    const rev = Number(res.rows[0]?.revision ?? res.rows[0]?.[0] ?? 0);
    return { ok: true, revision: rev };
  }

  async bootstrap(seedSourceDbPath?: string): Promise<void> {
    if (this.bootstrapped) return;

    await this.client.execute(`
      CREATE TABLE IF NOT EXISTS _sapl_sync_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        revision INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      )
    `);

    // Check if Turso already contains authoritative tournaments table & data
    const tableCheck = await this.client.execute(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tournaments'`
    );

    let hasRemoteData = false;
    if (tableCheck.rows.length > 0) {
      const countRes = await this.client.execute(`SELECT COUNT(*) AS cnt FROM tournaments`);
      const cnt = Number(countRes.rows[0]?.cnt ?? countRes.rows[0]?.[0] ?? 0);
      hasRemoteData = cnt > 0;
    }

    if (hasRemoteData) {
      // Authoritative remote data exists -> pull cleanly into local SQLite cache
      await this.pullFromRemote();
      this.bootstrapped = true;
      return;
    }

    // Fresh empty Turso DB -> import existing local persistent SQLite if available, else create Schema v7 + Season 1 baseline
    const { createLeagueDatabase } = await import('./db');
    let sourceDb: DatabaseSync;
    if (seedSourceDbPath && fs.existsSync(seedSourceDbPath)) {
      sourceDb = createLeagueDatabase(seedSourceDbPath);
    } else {
      sourceDb = createLeagueDatabase(':memory:');
    }

    try {
      // Ensure identical schema + baseline exists inside cacheDb first, then push to Turso
      this.copySqliteDbToCache(sourceDb);
      await this.pushFullSnapshotToRemote(this.cacheDb);
      const revRes = await this.verifyRemoteHealth();
      this.localRevision = revRes.revision;
      this.bootstrapped = true;
    } finally {
      sourceDb.close();
    }
  }

  private copySqliteDbToCache(sourceDb: DatabaseSync): void {
    this.cacheDb.exec('PRAGMA foreign_keys = OFF;');
    this.cacheDb.exec('BEGIN IMMEDIATE;');
    try {
      for (const table of [...SAPL_SYNC_TABLES].reverse()) {
        this.cacheDb.exec(`DELETE FROM ${table};`);
      }
      for (const table of SAPL_SYNC_TABLES) {
        const rows = sourceDb.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[];
        if (rows.length === 0) continue;
        const cols = Object.keys(rows[0]);
        const placeholders = cols.map(() => '?').join(', ');
        const stmt = this.cacheDb.prepare(
          `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`
        );
        for (const r of rows) {
          stmt.run(...(cols.map((c) => r[c] ?? null) as any[]));
        }
      }
      this.cacheDb.exec('COMMIT;');
    } catch (err) {
      try {
        this.cacheDb.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    } finally {
      this.cacheDb.exec('PRAGMA foreign_keys = ON;');
    }
  }

  async pullFromRemote(): Promise<void> {
    const revRes = await this.client.execute(
      `SELECT revision FROM _sapl_sync_meta WHERE id = 1`
    );
    const remoteRevision = Number(revRes.rows[0]?.revision ?? revRes.rows[0]?.[0] ?? 1);

    const selectStmts: InStatement[] = SAPL_SYNC_TABLES.map((t) => ({
      sql: `SELECT * FROM ${t}`,
    }));
    const results = await this.client.batch(selectStmts, 'read');

    this.cacheDb.exec('PRAGMA foreign_keys = OFF;');
    this.cacheDb.exec('BEGIN IMMEDIATE;');
    try {
      for (const table of [...SAPL_SYNC_TABLES].reverse()) {
        this.cacheDb.exec(`DELETE FROM ${table};`);
      }

      for (let i = 0; i < SAPL_SYNC_TABLES.length; i++) {
        const table = SAPL_SYNC_TABLES[i];
        const res = results[i];
        if (!res || res.rows.length === 0) continue;
        const cols = res.columns;
        const placeholders = cols.map(() => '?').join(', ');
        const insertStmt = this.cacheDb.prepare(
          `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`
        );
        for (const row of res.rows) {
          const vals = cols.map((col, idx) => {
            const val = (row as any)[col] ?? (row as any)[idx];
            return val === undefined ? null : val;
          });
          insertStmt.run(...vals);
        }
      }

      this.cacheDb.exec('COMMIT;');
    } catch (err) {
      try {
        this.cacheDb.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    } finally {
      this.cacheDb.exec('PRAGMA foreign_keys = ON;');
    }

    const fkErrors = this.cacheDb.prepare('PRAGMA foreign_key_check').all();
    if (fkErrors.length > 0) {
      throw new Error(`Remote Turso snapshot failed foreign key verification (${fkErrors.length} issues).`);
    }

    this.localRevision = remoteRevision;
    this.pending.length = 0;
  }

  async pushFullSnapshotToRemote(sourceDb: DatabaseSync): Promise<void> {
    // 1. Extract DDL from local cacheDb schema (tables + indexes)
    const ddlRows = sourceDb
      .prepare(
        `SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, rowid`
      )
      .all() as { type: string; name: string; sql: string }[];

    const ddlStmts: InStatement[] = ddlRows.map((d) => ({
      sql: d.sql.replace(/^CREATE TABLE\s+(?!IF NOT EXISTS)/i, 'CREATE TABLE IF NOT EXISTS ').replace(/^CREATE INDEX\s+(?!IF NOT EXISTS)/i, 'CREATE INDEX IF NOT EXISTS '),
    }));
    ddlStmts.push({
      sql: `CREATE TABLE IF NOT EXISTS _sapl_sync_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        revision INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      )`,
    });
    await this.client.batch(ddlStmts, 'write');

    // 2. Push table rows cleanly in dependency order inside batched writes
    const now = new Date().toISOString();
    const deleteStmts: InStatement[] = [...SAPL_SYNC_TABLES]
      .reverse()
      .map((t) => ({ sql: `DELETE FROM ${t}` }));
    const insertStmts: InStatement[] = [];

    for (const table of SAPL_SYNC_TABLES) {
      const rows = sourceDb.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[];
      if (rows.length === 0) continue;
      const cols = Object.keys(rows[0]);
      const placeholders = cols.map(() => '?').join(', ');
      const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`;
      for (const r of rows) {
        insertStmts.push({
          sql,
          args: cols.map((c) => toLibsqlArg(r[c])),
        });
      }
    }

    const allWriteStmts: InStatement[] = [
      ...deleteStmts,
      ...insertStmts,
      {
        sql: `INSERT INTO _sapl_sync_meta (id, revision, updated_at) VALUES (1, 1, ?)
              ON CONFLICT(id) DO UPDATE SET revision = revision + 1, updated_at = excluded.updated_at`,
        args: [now],
      },
    ];

    // Execute in one batch if <= 250 statements, otherwise chunked cleanly
    if (allWriteStmts.length <= 250) {
      await this.client.batch(allWriteStmts, 'write');
    } else {
      await this.client.batch(deleteStmts, 'write');
      for (let i = 0; i < insertStmts.length; i += 100) {
        await this.client.batch(insertStmts.slice(i, i + 100), 'write');
      }
      await this.client.execute({
        sql: `INSERT INTO _sapl_sync_meta (id, revision, updated_at) VALUES (1, 1, ?)
              ON CONFLICT(id) DO UPDATE SET revision = revision + 1, updated_at = excluded.updated_at`,
        args: [now],
      });
    }

    const revRes = await this.verifyRemoteHealth();
    this.localRevision = revRes.revision;
    this.pending.length = 0;
  }

  async syncBeforeRequest(seedSourceDbPath?: string): Promise<{ revision: number }> {
    if (!this.bootstrapped) {
      await this.bootstrap(seedSourceDbPath);
      return { revision: this.localRevision };
    }
    const { revision: remoteRev } = await this.verifyRemoteHealth();
    if (remoteRev !== this.localRevision) {
      await this.pullFromRemote();
    }
    return { revision: this.localRevision };
  }

  async flushPendingWrites(): Promise<number> {
    if (this.pending.length === 0) {
      return this.localRevision;
    }

    const statements = this.pending.splice(0, this.pending.length);
    const now = new Date().toISOString();
    const batch: InStatement[] = [
      ...statements.map((s) => ({ sql: s.sql, args: s.args })),
      {
        sql: `INSERT INTO _sapl_sync_meta (id, revision, updated_at) VALUES (1, 1, ?)
              ON CONFLICT(id) DO UPDATE SET revision = revision + 1, updated_at = excluded.updated_at`,
        args: [now],
      },
      {
        sql: `SELECT revision FROM _sapl_sync_meta WHERE id = 1`,
      },
    ];

    try {
      const results = await this.client.batch(batch, 'write');
      const last = results[results.length - 1];
      const nextRev = Number(last?.rows[0]?.revision ?? last?.rows[0]?.[0] ?? this.localRevision + 1);
      this.localRevision = nextRev;
      return nextRev;
    } catch (err) {
      // Remote write failed; mark local cache stale so next request re-pulls authoritative Turso state
      this.localRevision = -1;
      throw err;
    }
  }
}

/**
 * Wraps a DatabaseSync instance in a lightweight ES Proxy so all write calls
 * (.prepare().run(...) and .exec(...)) are captured transparently for atomic Turso batching.
 */
export function wrapWithTursoWriteRecorder(
  db: DatabaseSync,
  manager: TursoSyncManager
): DatabaseSync {
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === 'prepare') {
        return (sql: string) => {
          const stmt = target.prepare(sql);
          if (!isMutatingSql(sql)) {
            return stmt;
          }
          return new Proxy(stmt, {
            get(stmtTarget, stmtProp, stmtRecv) {
              if (stmtProp === 'run') {
                return (...args: any[]) => {
                  const res = (stmtTarget as any).run(...args);
                  manager.recordWrite(sql, args);
                  return res;
                };
              }
              const val = Reflect.get(stmtTarget, stmtProp, stmtRecv);
              return typeof val === 'function' ? val.bind(stmtTarget) : val;
            },
          });
        };
      }

      if (prop === 'exec') {
        return (sql: string) => {
          const res = target.exec(sql);
          const trimmed = sql.trim();
          if (/^\s*ROLLBACK\b/i.test(trimmed)) {
            manager.discardPendingWrites();
            return res;
          }
          for (const part of splitSqlStatements(sql)) {
            if (isMutatingSql(part)) {
              manager.recordWrite(part, []);
            }
          }
          return res;
        };
      }

      const val = Reflect.get(target, prop, receiver);
      return typeof val === 'function' ? val.bind(target) : val;
    },
  });
}

export async function createTursoSyncedDatabase(config: TursoSyncConfig = {}): Promise<{
  db: DatabaseSync;
  rawDb: DatabaseSync;
  syncManager: TursoSyncManager;
  close: () => void;
}> {
  const url = (config.tursoUrl ?? process.env.TURSO_DATABASE_URL ?? '').trim();
  if (!url) {
    throw new Error('TURSO_DATABASE_URL is required to initialize Turso/libSQL connection.');
  }
  const authToken = (config.tursoAuthToken ?? process.env.TURSO_AUTH_TOKEN ?? '').trim() || undefined;

  if (!url.startsWith('file:') && !authToken) {
    throw new Error('TURSO_AUTH_TOKEN is required for remote Turso/libSQL URLs.');
  }

  const cachePath =
    config.localCachePath ||
    (process.env.VERCEL
      ? path.join(os.tmpdir(), 'sapl_turso_replica.sqlite')
      : path.resolve(os.tmpdir(), `sapl_turso_replica_${process.pid}.sqlite`));

  if (cachePath !== ':memory:') {
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  }

  const cacheDb = new DatabaseSync(cachePath);
  cacheDb.exec('PRAGMA foreign_keys = ON;');
  if (cachePath !== ':memory:') {
    cacheDb.exec('PRAGMA journal_mode = WAL;');
    cacheDb.exec('PRAGMA synchronous = NORMAL;');
  }
  cacheDb.exec('PRAGMA temp_store = MEMORY;');
  cacheDb.exec('PRAGMA cache_size = -16000;');
  initializeSchema(cacheDb);

  const client = createClient({ url, authToken });
  const syncManager = new TursoSyncManager(client, cacheDb);

  const defaultSeedSource = path.resolve(process.cwd(), 'data', 'sapl_league.sqlite');
  await syncManager.bootstrap(config.seedSourceDbPath ?? defaultSeedSource);

  const db = wrapWithTursoWriteRecorder(cacheDb, syncManager);

  const close = () => {
    try {
      client.close();
    } catch {
      // ignore
    }
    try {
      cacheDb.close();
    } catch {
      // ignore
    }
  };

  return { db, rawDb: cacheDb, syncManager, close };
}
