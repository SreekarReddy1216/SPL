import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { createLeagueDatabase } from './db';
import { createApp } from './routes';

const PORT = Number(process.env.PORT || 4001);
const db = createLeagueDatabase();
const app = createApp(db);

// Serve built Vite client bundle in production / unified full-stack mode
const distDir = path.resolve(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`SAPL League Server running at http://localhost:${PORT} (SQLite + SSE + RBAC)`);
});
