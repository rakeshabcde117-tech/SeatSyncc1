import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { env } from './config/env.js';
import { redis } from './config/redis.js';
import { logger } from './lib/logger.js';
import { errorHandler, notFound } from './middleware/error.js';
import authRoutes from './routes/auth.routes.js';
import movieRoutes from './routes/movie.routes.js';
import showRoutes from './routes/show.routes.js';
import bookingRoutes from './routes/booking.routes.js';
import adminRoutes from './routes/admin.routes.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind nginx: real client IP for rate limiting

  app.use(helmet());
  app.use(
    cors({
      origin: env.CLIENT_ORIGIN.split(','),
      credentials: true,
      exposedHeaders: ['Idempotent-Replayed', 'X-Request-Id', 'X-RateLimit-Remaining'],
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  // Request id + access log (slow requests are logged at info level).
  app.use((req, res, next) => {
    const start = process.hrtime.bigint();
    const id = req.get('X-Request-Id') ?? randomUUID();
    res.setHeader('X-Request-Id', id);
    res.on('finish', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      const meta = { id, method: req.method, path: req.originalUrl, status: res.statusCode, ms: Math.round(ms) };
      if (ms > 500) logger.info('slow request', meta);
      else logger.debug('request', meta);
    });
    next();
  });

  app.get('/health', async (_req, res) => {
    const mongoUp = mongoose.connection.readyState === 1;
    const redisUp = await redis
      .ping()
      .then((r) => r === 'PONG')
      .catch(() => false);
    const ok = mongoUp && redisUp;
    res.status(ok ? 200 : 503).json({ status: ok ? 'ok' : 'degraded', mongo: mongoUp, redis: redisUp, uptime: process.uptime() });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/movies', movieRoutes);
  app.use('/api/shows', showRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/admin', adminRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
