import { createHash } from 'node:crypto';
import { redis } from '../config/redis.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { incr } from '../lib/metrics.js';

const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;
const PROCESSING_TTL_SEC = 60; // a crashed request frees its key after a minute
const RESULT_TTL_SEC = 24 * 60 * 60;

/**
 * Stripe-style idempotency keys.
 *
 * - First request with a key claims it (SET NX) and runs normally.
 * - Its final response (2xx/4xx) is stored for 24h; retries with the same key get
 *   that exact response replayed — the payment is never charged twice.
 * - A retry while the first is still running gets 409 REQUEST_IN_PROGRESS.
 * - Reusing a key with a different body gets 422 (client bug).
 * - 5xx responses release the key so the client can safely retry.
 */
export function idempotent(scope) {
  return async (req, res, next) => {
    const key = req.get('Idempotency-Key');
    if (!key) return next(new AppError(400, 'Idempotency-Key header is required', 'IDEMPOTENCY_KEY_REQUIRED'));
    if (!KEY_RE.test(key)) return next(new AppError(400, 'Idempotency-Key must be 8-64 chars [A-Za-z0-9_-]', 'IDEMPOTENCY_KEY_INVALID'));

    const redisKey = `idem:${scope}:${req.user.id}:${key}`;
    const fingerprint = createHash('sha256')
      .update(`${req.method}:${req.originalUrl}:${JSON.stringify(req.body ?? {})}`)
      .digest('hex');

    try {
      const claimed = await redis.set(redisKey, JSON.stringify({ state: 'processing', fingerprint }), 'EX', PROCESSING_TTL_SEC, 'NX');

      if (!claimed) {
        const record = JSON.parse((await redis.get(redisKey)) ?? 'null');
        if (!record || record.state === 'processing') {
          return next(new AppError(409, 'A request with this Idempotency-Key is already in progress', 'REQUEST_IN_PROGRESS'));
        }
        if (record.fingerprint !== fingerprint) {
          return next(new AppError(422, 'Idempotency-Key was already used for a different request', 'IDEMPOTENCY_KEY_MISMATCH'));
        }
        incr('idempotent_replays');
        res.setHeader('Idempotent-Replayed', 'true');
        return res.status(record.status).json(record.body);
      }
    } catch (err) {
      return next(err);
    }

    const sendJson = res.json.bind(res);
    res.json = (body) => {
      const status = res.statusCode;
      const persist =
        status >= 500
          ? redis.del(redisKey)
          : redis.set(redisKey, JSON.stringify({ state: 'done', fingerprint, status, body }), 'EX', RESULT_TTL_SEC);
      persist.catch((err) => logger.error('idempotency persist failed', { err: err.message }));
      return sendJson(body);
    };

    return next();
  };
}
