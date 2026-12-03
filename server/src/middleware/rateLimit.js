import { redis } from '../config/redis.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

/**
 * Fixed-window rate limiter backed by Redis, so limits hold across all replicas.
 * Fails open: if Redis is unreachable we'd rather serve than lock everyone out.
 */
export function rateLimit({ prefix, windowSec, max, keyFn = (req) => req.user?.id ?? req.ip }) {
  return async (req, res, next) => {
    if (!env.RATE_LIMIT_ENABLED) return next();

    const windowId = Math.floor(Date.now() / 1000 / windowSec);
    const key = `rl:${prefix}:${keyFn(req)}:${windowId}`;

    let count;
    try {
      const results = await redis.multi().incr(key).expire(key, windowSec).exec();
      count = results[0][1];
    } catch (err) {
      logger.warn('rate limiter unavailable, failing open', { err: err.message });
      return next();
    }

    res.setHeader('X-RateLimit-Limit', max);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, max - count));

    if (count > max) {
      res.setHeader('Retry-After', windowSec);
      return next(new AppError(429, 'Too many requests, please slow down', 'RATE_LIMITED'));
    }
    return next();
  };
}
