import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from './protocol.js';
import { RoomManager, type RoomManagerOptions } from './rooms.js';

export interface ServerAppOptions extends RoomManagerOptions {
  corsOrigin?: string | string[];
  serveStatic?: boolean;
  staticDir?: string;
}

export interface ServerApp {
  httpServer: HttpServer;
  io: Server<ClientToServerEvents, ServerToClientEvents>;
  rooms: RoomManager;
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

  let rooms: RoomManager;

  const httpServer = createServer((req, res) => {
    const reqPath = (req.url ?? '/').split('?')[0];
    if (reqPath === '/health') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify({ ok: true, rooms: rooms ? rooms.activeCount() : 0 }));
      return;
    }

    if (serveStatic && existsSync(staticDir) && serveStaticFile(staticDir, req, res)) {
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });

  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: {
      origin: options.corsOrigin ?? process.env.CORS_ORIGIN ?? '*',
      methods: ['GET', 'POST'],
    },
  });

  rooms = new RoomManager(io, options);
  io.on('connection', (socket) => rooms.attachSocket(socket));

  return {
    httpServer,
    io,
    rooms,
    listen(port = Number(process.env.PORT ?? 3001)): Promise<number> {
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
          if (err) reject(err);
          else resolve();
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
  console.log(`Generals server listening on http://0.0.0.0:${port}`);

  const shutdown = () => {
    void app.close().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
