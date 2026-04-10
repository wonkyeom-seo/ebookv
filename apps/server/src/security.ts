import { createHmac } from 'node:crypto';

import type { FastifyReply, FastifyRequest } from 'fastify';

import type { AppConfig } from './types.js';
import { randomId } from './utils.js';

export function getRequestOrigin(request: FastifyRequest): string {
  const protocol = request.headers['x-forwarded-proto']?.toString().split(',')[0] ?? request.protocol;
  return `${protocol}://${request.headers.host}`;
}

export function ensureAnonymousSession(request: FastifyRequest, reply: FastifyReply, config: AppConfig): string | null {
  const existing = request.cookies[config.sessionCookieName];
  if (existing) {
    return existing;
  }

  const sessionId = randomId(16);
  const signature = createHmac('sha256', config.sessionSecret).update(sessionId).digest('hex').slice(0, 16);
  const signedValue = `${sessionId}.${signature}`;

  reply.setCookie(config.sessionCookieName, signedValue, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction
  });

  return null;
}

export function hasValidSession(request: FastifyRequest, config: AppConfig): boolean {
  const rawValue = request.cookies[config.sessionCookieName];
  if (!rawValue) {
    return false;
  }

  const [sessionId, signature] = rawValue.split('.');
  if (!sessionId || !signature) {
    return false;
  }

  const expected = createHmac('sha256', config.sessionSecret).update(sessionId).digest('hex').slice(0, 16);
  return expected === signature;
}

export function isSameOriginRequest(request: FastifyRequest): boolean {
  const secFetchSite = request.headers['sec-fetch-site'];
  if (secFetchSite && !['same-origin', 'same-site', 'none'].includes(secFetchSite)) {
    return false;
  }

  const origin = request.headers.origin;
  if (!origin) {
    return true;
  }

  return origin === getRequestOrigin(request);
}

