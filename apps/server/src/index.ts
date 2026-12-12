import { createHash, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from './protocol.js';
import { RoomManager, type RoomManagerOptions } from './rooms.js';
import {
  createTelemetryStore,
  isContextMode,
  isFeedbackCategory,
  isFeedbackSentiment,
  sanitizeClientId,
  sanitizeFeedbackComment,
  sanitizeFeedbackNickname,
  type FeedbackSentiment,
  type PublicStats,
  type TelemetryStore,
} from './store.js';

export interface ServerAppOptions extends RoomManagerOptions {
  corsOrigin?: string | string[];
  serveStatic?: boolean;
  staticDir?: string;
  databaseUrl?: string;
  adminKey?: string;
  store?: TelemetryStore;
  feedbackRateLimitMax?: number;
  trackRateLimitMax?: number;
  adminRateLimitMax?: number;
}

export interface ServerApp {
  httpServer: HttpServer;
  io: Server<ClientToServerEvents, ServerToClientEvents>;
  rooms: RoomManager;
  store: TelemetryStore;
  listen: (port?: number) => Promise<number>;
  close: () => Promise<void>;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const STATS_CACHE_TTL_MS = 5_000;

class HttpBodyError extends Error {
  public readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

class IpRateLimiter {
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(windowMs: number, maxRequests: number) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
  }

  public allow(ip: string): boolean {
    const now = Date.now();
    if (this.buckets.size > 1000) {
      for (const [k, b] of this.buckets) {
        if (b.resetAt <= now) this.buckets.delete(k);
      }
    }

    const bucket = this.buckets.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      this.buckets.set(ip, { count: 1, resetAt: now + this.windowMs });
      return true;
    }

    if (bucket.count >= this.maxRequests) {
      return false;
    }

    bucket.count += 1;
    return true;
  }
}

function getClientIp(req: IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function verifyAdminKey(provided: string | undefined, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

function resolveCorsOrigin(
  configured: string | string[] | undefined,
  requestOrigin: string | undefined,
): string {
  if (!configured) return '*';
  if (typeof configured === 'string') return configured;
  if (configured.length === 0) return '*';
  if (requestOrigin && configured.includes(requestOrigin)) return requestOrigin;
  return configured[0];
}

function sendJson(
  res: ServerResponse,
  status: number,
  data: unknown,
  corsOriginHeader: string,
): void {
  if (res.headersSent) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': corsOriginHeader,
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

async function readJsonBody(
  req: IncomingMessage,
  maxBytes = 16_384,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;

  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer);
    total += buf.length;
    if (total > maxBytes) {
      throw new HttpBodyError(413, 'Request body is too large.');
    }
    chunks.push(buf);
  }

  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    throw new HttpBodyError(400, 'Request body must be valid JSON.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpBodyError(400, 'Request body must be valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpBodyError(400, 'Request body must be a JSON object.');
  }

  return parsed as Record<string, unknown>;
}

function serveStaticFile(staticDir: string, req: IncomingMessage, res: ServerResponse): boolean {
  const urlPath = (req.url ?? '/').split('?')[0];
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const resolvedRoot = path.resolve(staticDir);
  const candidate = path.resolve(resolvedRoot, rel);

  if (!candidate.startsWith(resolvedRoot)) {
    res.writeHead(403).end('Forbidden');
    return true;
  }

  let fileToServe = candidate;
  if (!existsSync(fileToServe) || statSync(fileToServe).isDirectory()) {
    const fallback = path.join(resolvedRoot, 'index.html');
    if (!existsSync(fallback)) return false;
    fileToServe = fallback;
  }

  const ext = path.extname(fileToServe).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream' });
  res.end(readFileSync(fileToServe));
  return true;
}

export function createServerApp(options: ServerAppOptions = {}): ServerApp {
  const defaultStaticDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../web/dist',
  );
  const staticDir = options.staticDir ?? defaultStaticDir;
  const serveStatic = options.serveStatic ?? process.env.SERVE_STATIC === 'true';
  const configuredCors = options.corsOrigin ?? process.env.CORS_ORIGIN ?? '*';

  const store = options.store ?? createTelemetryStore(options.databaseUrl ?? process.env.DATABASE_URL);
  const adminKey = (options.adminKey ?? process.env.ADMIN_KEY ?? '').trim();

  const feedbackLimiter = new IpRateLimiter(10 * 60_000, options.feedbackRateLimitMax ?? 5);
  const trackLimiter = new IpRateLimiter(10 * 60_000, options.trackRateLimitMax ?? 60);
  const adminLimiter = new IpRateLimiter(60_000, options.adminRateLimitMax ?? 30);

  let statsCache: { data: PublicStats; expiresAt: number } | null = null;
  const invalidateStatsCache = () => {
    statsCache = null;
  };

  async function getCachedPublicStats(): Promise<PublicStats> {
    const now = Date.now();
    if (statsCache && statsCache.expiresAt > now) {
      return statsCache.data;
    }
    const data = await store.getPublicStats();
    statsCache = { data, expiresAt: now + STATS_CACHE_TTL_MS };
    return data;
  }

  let rooms: RoomManager;
  let io: Server<ClientToServerEvents, ServerToClientEvents>;

  const httpServer = createServer(async (req, res) => {
    const corsHeader = resolveCorsOrigin(configuredCors, req.headers.origin);
    try {
      const url = new URL(req.url ?? '/', 'http://localhost');
      const reqPath = url.pathname;
      const method = (req.method ?? 'GET').toUpperCase();

      if (method === 'OPTIONS' && (reqPath.startsWith('/api/') || reqPath === '/health')) {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': corsHeader,
          'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Key',
          'Access-Control-Max-Age': '86400',
        });
        res.end();
        return;
      }

      if (reqPath === '/health' && method === 'GET') {
        sendJson(
          res,
          200,
          {
            ok: true,
            rooms: rooms ? rooms.activeCount() : 0,
            onlineNow: io ? io.engine.clientsCount : 0,
            storage: store.storageMode,
          },
          corsHeader,
        );
        return;
      }

      if (reqPath === '/api/stats' && method === 'GET') {
        const publicStats = await getCachedPublicStats();
        sendJson(
          res,
          200,
          {
            onlineNow: io ? io.engine.clientsCount : 0,
            activeRooms: rooms ? rooms.activeCount() : 0,
            ...publicStats,
          },
          corsHeader,
        );
        return;
      }

      if (reqPath === '/api/track' && method === 'POST') {
        if (!trackLimiter.allow(getClientIp(req))) {
          sendJson(res, 429, { error: 'Too many requests.' }, corsHeader);
          return;
        }

        const body = await readJsonBody(req);
        const clientId = sanitizeClientId(body.clientId);
        if (!clientId) {
          sendJson(res, 400, { error: 'Valid clientId is required.' }, corsHeader);
          return;
        }

        if (body.type === 'visit') {
          await store.recordVisit(clientId);
        } else if (body.type === 'local_start') {
          await store.recordMatchEvent({
            eventType: 'match_started',
            mode: 'local',
            clientId,
          });
        } else if (body.type === 'local_finish') {
          let moveCount: number | undefined;
          if (body.moveCount !== undefined && body.moveCount !== null) {
            if (
              typeof body.moveCount !== 'number' ||
              !Number.isInteger(body.moveCount) ||
              body.moveCount < 0 ||
              body.moveCount > 10_000
            ) {
              sendJson(res, 400, { error: 'Invalid moveCount.' }, corsHeader);
              return;
            }
            moveCount = body.moveCount;
          }
          const reason =
            typeof body.reason === 'string'
              ? body.reason.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 32) || undefined
              : undefined;
          await store.recordMatchEvent({
            eventType: 'match_finished',
            mode: 'local',
            clientId,
            moveCount,
            reason,
          });
        } else {
          sendJson(res, 400, { error: 'Invalid track event type.' }, corsHeader);
          return;
        }

        invalidateStatsCache();
        sendJson(res, 200, { ok: true }, corsHeader);
        return;
      }

      if (reqPath === '/api/feedback' && method === 'POST') {
        if (!feedbackLimiter.allow(getClientIp(req))) {
          sendJson(
            res,
            429,
            { error: 'Too many feedback submissions. Please wait a few minutes.' },
            corsHeader,
          );
          return;
        }

        const body = await readJsonBody(req);
        if (!isFeedbackSentiment(body.sentiment)) {
          sendJson(res, 400, { error: 'Select how you feel about the game.' }, corsHeader);
          return;
        }
        if (!isFeedbackCategory(body.category)) {
          sendJson(res, 400, { error: 'Select a valid feedback category.' }, corsHeader);
          return;
        }

        const comment = sanitizeFeedbackComment(body.comment);
        const nickname = sanitizeFeedbackNickname(body.nickname);
        const contextMode = isContextMode(body.contextMode) ? body.contextMode : 'lobby';
        const clientId = sanitizeClientId(body.clientId) ?? undefined;

        const saved = await store.addFeedback({
          sentiment: body.sentiment,
          category: body.category,
          comment,
          nickname,
          contextMode,
          clientId,
        });

        sendJson(res, 201, { ok: true, id: saved.id }, corsHeader);
        return;
      }

      if (reqPath === '/api/admin/overview' && method === 'GET') {
        if (!adminLimiter.allow(getClientIp(req))) {
          sendJson(res, 429, { error: 'Too many admin requests.' }, corsHeader);
          return;
        }
        if (!adminKey) {
          sendJson(
            res,
            503,
            { error: 'Admin dashboard is not configured. Set ADMIN_KEY on the server.' },
            corsHeader,
          );
          return;
        }

        const headerKey =
          typeof req.headers['x-admin-key'] === 'string' ? req.headers['x-admin-key'] : undefined;
        if (!verifyAdminKey(headerKey, adminKey)) {
          sendJson(res, 401, { error: 'Invalid admin key.' }, corsHeader);
          return;
        }

        const sentimentParam = url.searchParams.get('sentiment');
        let sentimentFilter: FeedbackSentiment | undefined;
        if (sentimentParam) {
          if (!isFeedbackSentiment(sentimentParam)) {
            sendJson(res, 400, { error: 'Invalid sentiment filter.' }, corsHeader);
            return;
          }
          sentimentFilter = sentimentParam;
        }

        const dashboard = await store.getAdminDashboard({ sentiment: sentimentFilter });
        sendJson(
          res,
          200,
          {
            ...dashboard,
            live: {
              onlineNow: io ? io.engine.clientsCount : 0,
              activeRooms: rooms ? rooms.activeCount() : 0,
            },
          },
          corsHeader,
        );
        return;
      }

      const deleteMatch = reqPath.match(/^\/api\/admin\/feedback\/(\d+)$/);
      if (deleteMatch && method === 'DELETE') {
        if (!adminLimiter.allow(getClientIp(req))) {
          sendJson(res, 429, { error: 'Too many admin requests.' }, corsHeader);
          return;
        }
        if (!adminKey) {
          sendJson(
            res,
            503,
            { error: 'Admin dashboard is not configured. Set ADMIN_KEY on the server.' },
            corsHeader,
          );
          return;
        }

        const headerKey =
          typeof req.headers['x-admin-key'] === 'string' ? req.headers['x-admin-key'] : undefined;
        if (!verifyAdminKey(headerKey, adminKey)) {
          sendJson(res, 401, { error: 'Invalid admin key.' }, corsHeader);
          return;
        }

        const id = Number.parseInt(deleteMatch[1], 10);
        if (!Number.isSafeInteger(id) || id <= 0) {
          sendJson(res, 400, { error: 'Invalid feedback ID.' }, corsHeader);
          return;
        }

        const deleted = await store.deleteFeedback(id);
        if (!deleted) {
          sendJson(res, 404, { error: 'Feedback not found.' }, corsHeader);
          return;
        }

        sendJson(res, 200, { ok: true }, corsHeader);
        return;
      }

      if (reqPath.startsWith('/api/')) {
        sendJson(res, 404, { error: 'Not found' }, corsHeader);
        return;
      }

      if (serveStatic && existsSync(staticDir) && serveStaticFile(staticDir, req, res)) {
        return;
      }

      sendJson(res, 404, { error: 'Not found' }, corsHeader);
    } catch (err) {
      if (err instanceof HttpBodyError) {
        sendJson(res, err.statusCode, { error: err.message }, corsHeader);
        return;
      }
      console.error('[http] Unhandled request error:', err);
      sendJson(res, 500, { error: 'Internal server error.' }, corsHeader);
    }
  });

  io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: {
      origin: configuredCors,
      methods: ['GET', 'POST'],
    },
  });

  const recordOnlineStart = () => {
    invalidateStatsCache();
    void store
      .recordMatchEvent({ eventType: 'match_started', mode: 'online' })
      .then(() => invalidateStatsCache())
      .catch((err) => console.error('[store] Failed to record online match start:', err));
  };

  const recordOnlineEnd = (info: { moveCount: number; reason: string }) => {
    invalidateStatsCache();
    void store
      .recordMatchEvent({
        eventType: 'match_finished',
        mode: 'online',
        moveCount: info.moveCount,
        reason: info.reason,
      })
      .then(() => invalidateStatsCache())
      .catch((err) => console.error('[store] Failed to record online match finish:', err));
  };

  rooms = new RoomManager(io, {
    ...options,
    onMatchStarted: (info) => {
      recordOnlineStart();
      options.onMatchStarted?.(info);
    },
    onMatchEnded: (info) => {
      recordOnlineEnd(info);
      options.onMatchEnded?.(info);
    },
  });
  io.on('connection', (socket) => rooms.attachSocket(socket));

  return {
    httpServer,
    io,
    rooms,
    store,
    async listen(port = Number(process.env.PORT ?? 3001)): Promise<number> {
      try {
        await store.init();
      } catch (err) {
        console.warn('[store] Deferred database init failed during startup (will retry on demand):', err);
      }
      return new Promise((resolve) => {
        httpServer.listen(port, '0.0.0.0', () => {
          const addr = httpServer.address();
          resolve(typeof addr === 'object' && addr ? addr.port : port);
        });
      });
    },
    close(): Promise<void> {
      rooms.dispose();
      return new Promise((resolve, reject) => {
        io.close((err) => {
          void store
            .close()
            .then(() => {
              if (err) reject(err);
              else resolve();
            })
            .catch(reject);
        });
      });
    },
  };
}

const isEntry =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const app = createServerApp();
  const port = await app.listen();
  const hasAdminKey = Boolean((process.env.ADMIN_KEY ?? '').trim());
  console.log(
    `Generals server listening on http://0.0.0.0:${port} (storage=${app.store.storageMode}, admin=${hasAdminKey ? 'configured' : 'unset'})`,
  );

  const shutdown = () => {
    void app.close().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
