import type { Response } from 'express';

export interface RealtimeEventPayload {
  type:
    | 'league:connected'
    | 'league:updated'
    | 'tournament:changed'
    | 'auction:tx'
    | 'match:saved'
    | 'valuation:updated'
    | 'player:updated';
  tournamentId?: string;
  message: string;
  timestamp: string;
}

const clients = new Set<Response>();

export function subscribeEvents(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('X-Accel-Buffering', 'no');

  const isServerless = process.env.VERCEL === '1';
  if (!isServerless) {
    res.setHeader('Connection', 'keep-alive');
  }
  res.flushHeaders?.();

  const initial: RealtimeEventPayload = {
    type: 'league:connected',
    message: 'Connected to SAPL real-time league telemetry stream',
    timestamp: new Date().toISOString(),
  };

  if (isServerless) {
    // Prevent Vercel serverless timeout; notify client to use short reconnect/polling cadence
    res.write(`retry: 8000\ndata: ${JSON.stringify(initial)}\n\n`);
    res.end();
    return;
  }

  clients.add(res);
  res.write(`retry: 3000\ndata: ${JSON.stringify(initial)}\n\n`);

  const keepAlive = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      clearInterval(keepAlive);
      clients.delete(res);
      return;
    }
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepAlive);
      clients.delete(res);
    }
  }, 25_000);

  res.on('close', () => {
    clearInterval(keepAlive);
    clients.delete(res);
  });
}

export function broadcastLeagueEvent(event: Omit<RealtimeEventPayload, 'timestamp'>): void {
  const payload: RealtimeEventPayload = {
    ...event,
    timestamp: new Date().toISOString(),
  };
  const encoded = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of clients) {
    if (res.writableEnded || res.destroyed) {
      clients.delete(res);
      continue;
    }
    try {
      res.write(encoded);
    } catch {
      clients.delete(res);
    }
  }
}

export function getRealtimeClientCount(): number {
  return clients.size;
}
