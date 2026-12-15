import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { gzipCompressionMiddleware } from './compression';
import { createLeagueDatabase } from './db';
import { createApp } from './routes';
import { createTursoSyncedDatabase, isTursoConfigured } from './tursoSync';

const PORT = Number(process.env.PORT || 4001);

async function start() {
  let app: express.Express;
  let dbLabel = 'SQLite WAL';

  if (isTursoConfigured()) {
    const synced = await createTursoSyncedDatabase();
    app = createApp(synced.db, { tursoSync: synced.syncManager });
    dbLabel = 'Turso/libSQL + SQLite Cache';
  } else {
    const db = createLeagueDatabase();
    app = createApp(db);
  }

  // Serve built Vite client bundle in production / unified full-stack mode
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    const wrapper = express();
    wrapper.use(gzipCompressionMiddleware());
    wrapper.use(app);
    wrapper.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '365d',
        immutable: true,
      })
    );
    wrapper.use(
      express.static(distDir, {
        maxAge: '1h',
      })
    );
    wrapper.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });

    wrapper.listen(PORT, '0.0.0.0', () => {
      console.log(`SAPL League Server running at http://localhost:${PORT} (${dbLabel} + SSE + RBAC)`);
    });
    return;
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SAPL League Server running at http://localhost:${PORT} (${dbLabel} + SSE + RBAC)`);
  });
}

void start().catch((err) => {
  console.error('Failed to start SAPL League Server:', err);
  process.exit(1);
});
