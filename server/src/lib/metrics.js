import { redis } from '../config/redis.js';
import { logger } from './logger.js';

const KEY = 'seatsync:metrics';

export const METRICS = [
  'holds_created',
  'hold_conflicts',
  'holds_expired',
  'bookings_confirmed',
  'double_bookings_prevented',
  'payments_failed',
  'idempotent_replays',
  'cancellations',
];

/**
 * Counters live in one Redis hash so every API replica reports the same totals.
 * Fire-and-forget: a metrics hiccup must never fail a booking.
 */
export function incr(name, by = 1) {
  redis.hincrby(KEY, name, by).catch((err) => logger.warn('metric incr failed', { name, err: err.message }));
}

export async function snapshot() {
  const raw = await redis.hgetall(KEY);
  return Object.fromEntries(METRICS.map((m) => [m, Number(raw[m] ?? 0)]));
}

export async function reset() {
  await redis.del(KEY);
}
