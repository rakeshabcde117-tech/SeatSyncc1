import { redis, sub } from '../config/redis.js';
import { logger } from './logger.js';
import { SEAT_KEY_RE } from './seatLock.js';

/**
 * Real-time seat updates that work across many API replicas.
 *
 *   replica A books seats ──PUBLISH──▶ Redis channel ──▶ every replica
 *                                                        └─▶ emits to its own sockets in room show:<id>
 *
 * Seat holds that time out are picked up via Redis keyspace notifications
 * (`__keyevent@<db>__:expired`), so the seat turns green on every screen the
 * instant its TTL lapses — no polling.
 */

const CHANNEL = 'seatsync:seat-events';
export const showRoom = (showId) => `show:${showId}`;

/** @param {'held'|'released'|'booked'} type */
export function publishSeatEvent(showId, type, seats, reason) {
  if (!seats?.length) return;
  const event = { showId: String(showId), type, seats, reason, at: Date.now() };
  redis.publish(CHANNEL, JSON.stringify(event)).catch((err) =>
    logger.warn('seat event publish failed', { err: err.message }),
  );
}

export async function initEventBridge(io) {
  // Managed Redis (e.g. some cloud tiers) may forbid CONFIG; docker-compose sets it via CLI flag anyway.
  try {
    await redis.config('SET', 'notify-keyspace-events', 'Ex');
  } catch (err) {
    logger.warn('Could not enable keyspace notifications; expiry relies on the sweeper', { err: err.message });
  }

  const db = redis.options.db ?? 0;
  const expiredChannel = `__keyevent@${db}__:expired`;
  await sub.subscribe(CHANNEL, expiredChannel);

  sub.on('message', (channel, message) => {
    if (channel === CHANNEL) {
      try {
        const event = JSON.parse(message);
        io.to(showRoom(event.showId)).emit('seats:update', event);
      } catch (err) {
        logger.warn('bad seat event payload', { err: err.message });
      }
      return;
    }

    if (channel === expiredChannel) {
      const match = SEAT_KEY_RE.exec(message);
      if (!match) return;
      const [, showId, seatId] = match;
      io.to(showRoom(showId)).emit('seats:update', {
        showId,
        type: 'released',
        seats: [seatId],
        reason: 'expired',
        at: Date.now(),
      });
    }
  });

  logger.info('Seat event bridge ready', { channels: [CHANNEL, expiredChannel] });
}
