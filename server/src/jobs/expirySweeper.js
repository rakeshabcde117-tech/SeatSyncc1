import { Booking, BOOKING_STATUS as S } from '../models/Booking.js';
import { logger } from '../lib/logger.js';
import { expireBooking } from '../services/booking.service.js';

/**
 * Redis TTL frees the seat locks on its own; this job keeps MongoDB in step by
 * marking stale PENDING bookings as EXPIRED. Safe to run on every replica:
 * expireBooking() is a conditional update, so each booking expires exactly once.
 */
export function startExpirySweeper({ intervalMs = 15_000, batchSize = 200 } = {}) {
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const stale = await Booking.find({ status: S.PENDING, expiresAt: { $lte: new Date() } })
        .select('user show seats holdToken')
        .limit(batchSize)
        .lean();

      let expired = 0;
      for (const booking of stale) {
        if (await expireBooking(booking)) expired += 1;
      }
      if (expired) logger.info('Expired stale holds', { expired });
    } catch (err) {
      logger.error('Expiry sweeper failed', { err: err.message });
    } finally {
      running = false;
    }
  };

  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
