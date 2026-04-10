import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import type { AppConfig } from './types.js';
import { getProjectRoot } from './utils.js';

export function loadConfig(): AppConfig {
  const currentFile = fileURLToPath(import.meta.url);
  const projectRoot = getProjectRoot(path.dirname(currentFile));
  const pdfDir = path.resolve(process.env.PDF_DIR ?? path.join(projectRoot, 'pdf'));
  const cacheDir = path.resolve(process.env.CACHE_DIR ?? path.join(projectRoot, 'cache'));

  return {
    host: process.env.HOST ?? '0.0.0.0',
    port: Number(process.env.PORT ?? 4000),
    projectRoot,
    pdfDir,
    cacheDir,
    renderCacheDir: path.join(cacheDir, 'render'),
    textCacheDir: path.join(cacheDir, 'text'),
    webDistDir: path.join(projectRoot, 'apps', 'web', 'dist'),
    renderConcurrency: Number(process.env.PDF_RENDER_CONCURRENCY ?? 2),
    sessionCookieName: process.env.SESSION_COOKIE_NAME ?? 'ebookv_sid',
    sessionSecret: process.env.SESSION_SECRET ?? randomBytes(32).toString('hex'),
    isProduction: process.env.NODE_ENV === 'production'
  };
}

