import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { AppError } from '../lib/errors.js';
import { verifyAccessToken } from '../lib/jwt.js';
import type { AppEnvHono } from '../middlewares/context.js';
import { subscribeTenantEvents } from './hub.js';

export const realtimeRoutes = new Hono<AppEnvHono>();

realtimeRoutes.get('/stream', async (c) => {
  const authHeader = c.req.header('Authorization');
  const tokenFromHeader = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const tokenFromQuery = c.req.query('token')?.trim() ?? null;
  const token = tokenFromHeader ?? tokenFromQuery;

  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Token SSE diperlukan.');
  }

  let claims;
  try {
    claims = await verifyAccessToken(token);
  } catch {
    throw new AppError(401, 'INVALID_TOKEN', 'Token SSE tidak valid.');
  }

  const branchFilter = c.req.query('branchId') ?? null;

  return streamSSE(c, async (stream) => {
    let closed = false;
    stream.onAbort(() => {
      closed = true;
    });

    await stream.writeSSE({
      event: 'connected',
      data: JSON.stringify({ tenantId: claims.tenantId, timestamp: new Date().toISOString() }),
    });

    const unsubscribe = subscribeTenantEvents(claims.tenantId, (event) => {
      if (closed) return;
      if (branchFilter && event.branchId && event.branchId !== branchFilter) return;
      void stream.writeSSE({
        event: event.type,
        data: JSON.stringify(event),
      });
    });

    try {
      while (!closed) {
        await stream.sleep(25_000);
        if (closed) break;
        await stream.writeSSE({
          event: 'ping',
          data: JSON.stringify({ timestamp: new Date().toISOString() }),
        });
      }
    } finally {
      unsubscribe();
    }
  });
});
