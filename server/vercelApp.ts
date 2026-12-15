import 'dotenv/config';
import type { Express, Request, Response } from 'express';
import { createApp } from './routes';
import { createTursoSyncedDatabase, isTursoConfigured } from './tursoSync';

let cachedAppPromise: Promise<Express> | null = null;

export function resetVercelAppCacheForTests(): void {
  cachedAppPromise = null;
}

export async function getVercelExpressApp(): Promise<Express> {
  if (!cachedAppPromise) {
    cachedAppPromise = (async () => {
      if (!isTursoConfigured()) {
        throw new Error(
          'TURSO_DATABASE_URL is not configured. Add TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Vercel Environment Variables.'
        );
      }
      const synced = await createTursoSyncedDatabase();
      return createApp(synced.db, { tursoSync: synced.syncManager });
    })().catch((err) => {
      cachedAppPromise = null;
      throw err;
    });
  }
  return cachedAppPromise;
}

export async function handleVercelApiRequest(req: Request, res: Response): Promise<void> {
  try {
    const app = await getVercelExpressApp();
    await new Promise<void>((resolve, reject) => {
      res.once('finish', resolve);
      res.once('close', resolve);
      app(req, res, (err?: any) => {
        if (err) reject(err);
        else resolve();
      });
    });
  } catch (err: any) {
    if (!res.headersSent) {
      res.status(503).json({
        ok: false,
        error: err?.message ?? 'SAPL serverless database initialization failed.',
      });
    }
  }
}
