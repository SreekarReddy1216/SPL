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
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  clients.add(res);

  const initial: RealtimeEventPayload = {
    type: 'league:connected',
    message: 'Connected to SAPL real-time league telemetry stream',
    timestamp: new Date().toISOString(),
  };
  res.write(`data: ${JSON.stringify(initial)}\n\n`);

  const keepAlive = setInterval(() => {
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
