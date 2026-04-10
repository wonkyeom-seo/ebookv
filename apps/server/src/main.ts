import fs from 'node:fs/promises';
import path from 'node:path';

import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';

import { loadConfig } from './config.js';
import { LibraryService } from './library.js';
import { ensurePdfTooling } from './pdf-tools.js';
import { ensureAnonymousSession, hasValidSession, isSameOriginRequest } from './security.js';
import type { ScaleOption } from './types.js';
import { isAllowedScale } from './utils.js';

const config = loadConfig();
const app = Fastify({
  logger: true
});

const library = new LibraryService(config);

await app.register(cookie);
await app.register(rateLimit, {
  global: true,
  max: 240,
  timeWindow: '1 minute',
  keyGenerator: (request) => request.cookies[config.sessionCookieName] ?? request.ip
});
await app.register(helmet, {
  global: true,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      baseUri: ["'self'"],
      connectSrc: ["'self'"],
      fontSrc: ["'self'"],
      frameAncestors: ["'none'"],
      imgSrc: ["'self'", 'data:'],
      objectSrc: ["'none'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"]
    }
  },
  crossOriginEmbedderPolicy: false
});

app.addHook('onRequest', async (request, reply) => {
  ensureAnonymousSession(request, reply, config);
  reply.header('X-Robots-Tag', 'noindex, nofollow, noarchive, nosnippet, noimageindex');
  reply.header('Cross-Origin-Resource-Policy', 'same-origin');
  reply.header('Referrer-Policy', 'no-referrer');

  if (request.url.startsWith('/api')) {
    if (!hasValidSession(request, config)) {
      reply.code(428).send({ error: 'SESSION_REQUIRED', message: 'Load the viewer shell first.' });
      return reply;
    }

    if (!isSameOriginRequest(request)) {
      reply.code(403).send({ error: 'CROSS_ORIGIN_BLOCKED' });
      return reply;
    }
  }

  return undefined;
});

app.setErrorHandler((error, request, reply) => {
  request.log.error(error);
  const message = error instanceof Error ? error.message : 'Unknown error';

  switch (message) {
    case 'BOOK_NOT_FOUND':
      reply.code(404).send({ error: 'BOOK_NOT_FOUND' });
      return;
    case 'INVALID_PAGE':
      reply.code(400).send({ error: 'INVALID_PAGE' });
      return;
    case 'QUERY_TOO_SHORT':
      reply.code(400).send({ error: 'QUERY_TOO_SHORT', message: 'Search queries must be at least 2 characters.' });
      return;
    default:
      reply.code(500).send({ error: 'INTERNAL_SERVER_ERROR', message });
  }
});

app.get('/api/library', async (_request, reply) => {
  reply.header('Cache-Control', 'no-store');
  return library.listLibrary();
});

app.get('/api/books/:bookId/manifest', async (request, reply) => {
  reply.header('Cache-Control', 'no-store');
  return library.getManifest((request.params as { bookId: string }).bookId);
});

app.get('/api/books/:bookId/pages/:page/image', async (request, reply) => {
  const { bookId, page } = request.params as { bookId: string; page: string };
  const scaleParam = (request.query as { scale?: string }).scale ?? '1.5';
  if (!isAllowedScale(scaleParam)) {
    reply.code(400).send({ error: 'INVALID_SCALE' });
    return;
  }

  reply.header('Cache-Control', 'no-store');
  reply.type('image/webp');
  return reply.send(await library.streamPageImage(bookId, Number(page), Number(scaleParam) as ScaleOption));
});

app.get('/api/books/:bookId/pages/:page/text', async (request, reply) => {
  const { bookId, page } = request.params as { bookId: string; page: string };
  reply.header('Cache-Control', 'no-store');
  return library.getTextLayer(bookId, Number(page));
});

app.get('/api/books/:bookId/search', async (request, reply) => {
  const { bookId } = request.params as { bookId: string };
  const query = (request.query as { q?: string }).q ?? '';
  reply.header('Cache-Control', 'no-store');
  return library.search(bookId, query);
});

const webDistExists = await directoryExists(config.webDistDir);
if (webDistExists) {
  await app.register(fastifyStatic, {
    root: path.join(config.webDistDir, 'assets'),
    prefix: '/assets/'
  });

  app.get('/', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    reply.type('text/html; charset=utf-8');
    return fs.readFile(path.join(config.webDistDir, 'index.html'), 'utf8');
  });
} else {
  app.get('/', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return {
      name: 'ebookv',
      message: 'Web build not found. Run "npm run build:web" or "npm run dev:web".'
    };
  });
}

await ensurePdfTooling();
await library.initialize();

await app.listen({
  host: config.host,
  port: config.port
});

async function directoryExists(targetPath: string): Promise<boolean> {
  try {
    const stats = await fs.stat(path.resolve(targetPath));
    return stats.isDirectory();
  } catch {
    return false;
  }
}
