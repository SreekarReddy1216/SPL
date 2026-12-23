import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  applyVersionedMigrations,
  CURRENT_SCHEMA_VERSION,
  getAppliedMigrations,
  withTransaction,
} from './db';

export const BACKUP_FORMAT_VERSION = 1;

const BACKUP_TABLES = [
  'schema_migrations',
  'valuation_rules',
  'media_assets',
  'teams',
  'players',
  'tournaments',
  'tournament_teams',
  'captain_history',
  'auctions',
  'auction_lots',
  'auction_bids',
  'auction_events',
  'live_auction_sessions',
  'tournament_rosters',
  'matches',
  'match_player_performances',
  'mvp_awards',
  'player_valuation_history',
  'auction_opening_conversions',
  'audit_logs',
] as const;

export interface DatabaseIntegrityReport {
  healthy: boolean;
  schemaVersion: number;
  sqliteIntegrity: string;
  foreignKeyViolations: number;
  businessRuleErrors: string[];
  counts: Record<string, number>;
  migrations: { version: number; name: string; appliedAt: string }[];
  checkedAt: string;
}

export interface DatabaseBackupBundle {
  backupFormatVersion: number;
  schemaVersion: number;
  createdAt: string;
  createdBy: string;
  sha256: string;
  counts: Record<string, number>;
  data: Record<(typeof BACKUP_TABLES)[number], Record<string, unknown>[]>;
}

function computePayloadSha256(data: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

export function runDatabaseIntegrityCheck(db: DatabaseSync): DatabaseIntegrityReport {
  const integrityRows = db.prepare(`PRAGMA integrity_check`).all() as { integrity_check: string }[];
  const sqliteIntegrity = integrityRows.map((r) => r.integrity_check).join('; ');
  const fkRows = db.prepare(`PRAGMA foreign_key_check`).all() as any[];

  const businessRuleErrors: string[] = [];

  const overBudgetTeams = db
    .prepare(
      `SELECT tt.id, tt.tournament_id, tt.team_id, tt.budget_inr, tt.spent_inr
       FROM tournament_teams tt WHERE tt.spent_inr > tt.budget_inr OR tt.spent_inr < 0`
    )
    .all() as any[];
  for (const t of overBudgetTeams) {
    businessRuleErrors.push(
      `Team ${t.team_id} in ${t.tournament_id} has invalid spent (${t.spent_inr} vs budget ${t.budget_inr}).`
    );
  }

  const badPlayers = db
    .prepare(
      `SELECT id, name FROM players WHERE initial_base_price_inr < 0 OR current_base_price_inr < 0`
    )
    .all() as any[];
  for (const p of badPlayers) {
    businessRuleErrors.push(`Player ${p.name} (${p.id}) has negative base price.`);
  }

  const dupRosters = db
    .prepare(
      `SELECT tournament_id, player_id, COUNT(*) AS cnt
       FROM tournament_rosters GROUP BY tournament_id, player_id HAVING cnt > 1`
    )
    .all() as any[];
  for (const d of dupRosters) {
    businessRuleErrors.push(`Duplicate roster entry for ${d.player_id} in ${d.tournament_id}.`);
  }

  const counts: Record<string, number> = {};
  for (const table of BACKUP_TABLES) {
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number };
    counts[table] = row.cnt;
  }

  const migrations = getAppliedMigrations(db);
  const latestVersion = migrations[migrations.length - 1]?.version ?? 0;

  const healthy =
    sqliteIntegrity.toLowerCase() === 'ok' &&
    fkRows.length === 0 &&
    businessRuleErrors.length === 0 &&
    latestVersion >= CURRENT_SCHEMA_VERSION;

  return {
    healthy,
    schemaVersion: latestVersion,
    sqliteIntegrity,
    foreignKeyViolations: fkRows.length,
    businessRuleErrors,
    counts,
    migrations,
    checkedAt: new Date().toISOString(),
  };
}

export function createDatabaseBackupBundle(
  db: DatabaseSync,
  createdBy = 'Administrator'
): DatabaseBackupBundle {
  const data = {} as Record<(typeof BACKUP_TABLES)[number], Record<string, unknown>[]>;
  const counts: Record<string, number> = {};

  for (const table of BACKUP_TABLES) {
    const rows = db.prepare(`SELECT * FROM ${table}`).all() as Record<string, unknown>[];
    data[table] = rows;
    counts[table] = rows.length;
  }

  const migrations = getAppliedMigrations(db);
  const schemaVersion = migrations[migrations.length - 1]?.version ?? CURRENT_SCHEMA_VERSION;
  const sha256 = computePayloadSha256(data);

  return {
    backupFormatVersion: BACKUP_FORMAT_VERSION,
    schemaVersion,
    createdAt: new Date().toISOString(),
    createdBy,
    sha256,
    counts,
    data,
  };
}

export function restoreDatabaseBackupBundle(
  db: DatabaseSync,
  bundle: DatabaseBackupBundle,
  actor: { id: string; displayName: string }
): DatabaseIntegrityReport {
  if (!bundle || typeof bundle !== 'object') {
    throw new Error('Invalid backup file: expected JSON backup object.');
  }
  if (bundle.backupFormatVersion !== BACKUP_FORMAT_VERSION) {
    throw new Error(`Unsupported backup format version: ${bundle.backupFormatVersion}`);
  }
  if (
    typeof bundle.schemaVersion !== 'number' ||
    bundle.schemaVersion < 1 ||
    bundle.schemaVersion > CURRENT_SCHEMA_VERSION
  ) {
    throw new Error(
      `Incompatible backup schema version (${bundle.schemaVersion}). Supported: 1..${CURRENT_SCHEMA_VERSION}.`
    );
  }
  if (!bundle.data || typeof bundle.data !== 'object') {
    throw new Error('Backup missing "data" entity payload.');
  }
  if (!Array.isArray(bundle.data.players) || !Array.isArray(bundle.data.tournaments)) {
    throw new Error('Backup payload missing required "players" or "tournaments" tables.');
  }

  const expectedSha = computePayloadSha256(bundle.data);
  if (bundle.sha256 !== expectedSha) {
    throw new Error('Backup checksum verification failed (file corrupted or modified).');
  }

  // Execute full restore inside single ACID SQLite transaction; automatic ROLLBACK on any constraint error
  withTransaction(db, () => {
    const deleteOrder = [...BACKUP_TABLES].reverse();
    for (const table of deleteOrder) {
      db.prepare(`DELETE FROM ${table}`).run();
    }

    for (const table of BACKUP_TABLES) {
      const rows = bundle.data[table];
      if (!Array.isArray(rows) || rows.length === 0) continue;

      const tableCols = new Set(
        (db.prepare(`PRAGMA table_info(${table})`).all() as any[]).map((c) => String(c.name))
      );

      for (const row of rows) {
        const keys = Object.keys(row).filter((k) => tableCols.has(k));
        if (keys.length === 0) continue;
        const placeholders = keys.map(() => '?').join(', ');
        const colSql = keys.join(', ');
        const values = keys.map((k) => {
          const val = row[k];
          if (val === undefined) return null;
          return val as any;
        });
        db.prepare(`INSERT INTO ${table} (${colSql}) VALUES (${placeholders})`).run(...values);
      }
    }

    // Re-run versioned migrations forward safely if restoring from an older schema version
    // (handled after checking fk or right inside transaction via direct migration check)
    const auditId = `audit_restore_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    db.prepare(
      `INSERT INTO audit_logs (id, actor_user_id, actor_name, action, entity_type, entity_id, summary, reason, before_json, after_json, created_at)
       VALUES (?, ?, ?, 'DATABASE_RESTORED', 'database', 'sqlite', ?, ?, NULL, NULL, ?)`
    ).run(
      auditId,
      actor.id,
      actor.displayName,
      `Restored verified backup from ${bundle.createdAt} (schema v${bundle.schemaVersion}, sha256=${bundle.sha256.slice(0, 12)})`,
      'Admin database restore',
      new Date().toISOString()
    );

    const fkErrors = db.prepare(`PRAGMA foreign_key_check`).all() as any[];
    if (fkErrors.length > 0) {
      throw new Error(`Foreign key integrity check failed after restore (${fkErrors.length} issues).`);
    }
  });

  applyVersionedMigrations(db);
  const report = runDatabaseIntegrityCheck(db);
  if (!report.healthy) {
    throw new Error(
      `Database integrity check failed after restore: ${report.businessRuleErrors.join('; ') || report.sqliteIntegrity}`
    );
  }
  return report;
}

export function getAutoBackupDir(dirOverride?: string): string {
  if (dirOverride) return dirOverride;
  if (process.env.SAPL_BACKUP_DIR) return process.env.SAPL_BACKUP_DIR;
  if (process.env.VERCEL === '1') return path.join(os.tmpdir(), 'sapl-backups');
  return path.resolve(process.cwd(), 'data', 'backups');
}

export function writeAutomaticBackup(
  db: DatabaseSync,
  reason: string,
  dirOverride?: string
): { filename: string; filePath: string; sha256: string } | null {
  try {
    if (process.env.SAPL_DISABLE_AUTO_BACKUP === 'true') return null;
    const dir = getAutoBackupDir(dirOverride);
    fs.mkdirSync(dir, { recursive: true });
    const bundle = createDatabaseBackupBundle(db, `AutoBackup (${reason})`);
    const safeReason = reason.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `auto_${stamp}_${safeReason}.json`;
    const filePath = path.join(dir, filename);
    fs.writeFileSync(filePath, JSON.stringify(bundle), 'utf8');

    // Keep latest 12 automatic backups cleanly bounded
    const files = fs
      .readdirSync(dir)
      .filter((f) => f.startsWith('auto_') && f.endsWith('.json'))
      .sort()
      .reverse();
    for (const oldFile of files.slice(12)) {
      fs.rmSync(path.join(dir, oldFile), { force: true });
    }

    return { filename, filePath, sha256: bundle.sha256 };
  } catch {
    return null;
  }
}

export function listDiskBackups(
  dirOverride?: string
): { filename: string; sizeBytes: number; createdAt: string }[] {
  const dir = getAutoBackupDir(dirOverride);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .reverse()
    .map((filename) => {
      const stat = fs.statSync(path.join(dir, filename));
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    });
}

export function readDiskBackupBundle(filename: string, dirOverride?: string): DatabaseBackupBundle {
  const safeName = path.basename(filename);
  const fullPath = path.join(getAutoBackupDir(dirOverride), safeName);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Backup file "${safeName}" not found.`);
  }
  return JSON.parse(fs.readFileSync(fullPath, 'utf8')) as DatabaseBackupBundle;
}
