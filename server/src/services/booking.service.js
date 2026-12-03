import mongoose from 'mongoose';
import { randomBytes, randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { redis } from '../config/redis.js';
import { Booking, BOOKING_STATUS as S } from '../models/Booking.js';
import { Show } from '../models/Show.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { incr } from '../lib/metrics.js';
import { publishSeatEvent } from '../lib/events.js';
import { lockOwner, lockSeats, releaseSeats, verifyAndExtend } from '../lib/seatLock.js';
import { isValidSeat, normalizeSeats, priceFor, sortSeats } from '../lib/seats.js';
import * as gateway from './payment.service.js';

/*
 * Booking lifecycle
 *
 *   hold ──▶ PENDING ──pay──▶ CONFIRMED ──cancel──▶ CANCELLED
 *               │  └──lost race at commit──▶ FAILED (auto-refund)
 *               ├──TTL lapses──▶ EXPIRED
 *               └──user cancels / re-selects──▶ CANCELLED
 *
 * Double booking is blocked by three independent layers:
 *   1. Redis Lua lock  — all-or-nothing seat holds with a TTL (fast path, rejects 99% of races)
 *   2. Conditional write — Show.bookedSeats is updated only if none of the seats are in it
 *   3. Unique index     — MongoDB rejects two CONFIRMED bookings sharing a seat
 * Steps 2 and the booking status change run in ONE MongoDB transaction.
 */

const HOLD_TTL_MS = env.SEAT_HOLD_TTL_SEC * 1000;
const PAYMENT_GRACE_MS = 60_000; // a hold can't expire while its payment is in flight
const PAY_LOCK_TTL_MS = 30_000;

class SeatConflictError extends Error {}

const idOf = (v) => String(v?._id ?? v);
const newTicketCode = () => `SS-${randomBytes(5).toString('hex').toUpperCase()}`;

const BOOKING_POPULATE = {
  path: 'show',
  select: 'startsAt screen movie layout.tiers',
  populate: { path: 'movie', select: 'title durationMin certificate language posterUrl' },
};

export const populateBooking = (id) => Booking.findById(id).populate(BOOKING_POPULATE);

function assertNotSold(bookedSeats, seats) {
  const booked = new Set(bookedSeats);
  const sold = seats.filter((s) => booked.has(s));
  if (sold.length) {
    throw new AppError(409, `Already booked: ${sold.join(', ')}`, 'SEATS_UNAVAILABLE', { seats: sold });
  }
}

async function releaseHold(booking, reason) {
  const showId = idOf(booking.show);
  await releaseSeats(showId, booking.seats, lockOwner(idOf(booking.user), booking.holdToken));
  publishSeatEvent(showId, 'released', booking.seats, reason);
}

/* ------------------------------------------------------------------ hold */

export async function createHold({ userId, showId, seats: rawSeats }) {
  const show = await Show.findById(showId).lean();
  if (!show || show.status !== 'ACTIVE') throw new AppError(404, 'Show not found', 'SHOW_NOT_FOUND');
  if (show.startsAt <= new Date()) throw new AppError(409, 'This show has already started', 'SHOW_STARTED');

  const requested = normalizeSeats(rawSeats);
  if (requested.length > env.MAX_SEATS_PER_BOOKING) {
    throw new AppError(400, `You can book up to ${env.MAX_SEATS_PER_BOOKING} seats at a time`, 'TOO_MANY_SEATS');
  }
  const invalid = requested.filter((s) => !isValidSeat(show.layout, s));
  if (invalid.length) {
    throw new AppError(400, `Invalid seats: ${invalid.join(', ')}`, 'INVALID_SEATS', { seats: invalid });
  }

  const seats = sortSeats(show.layout, requested);
  assertNotSold(show.bookedSeats, seats);

  // One active hold per user per show: changing your selection frees the old seats first.
  const previous = await Booking.findOneAndUpdate(
    { user: userId, show: showId, status: S.PENDING },
    { $set: { status: S.CANCELLED, cancelledAt: new Date() } },
  );
  if (previous) await releaseHold(previous, 'replaced');

  const holdToken = randomUUID();
  const owner = lockOwner(userId, holdToken);
  const conflicts = await lockSeats(showId, seats, owner, HOLD_TTL_MS);
  if (conflicts.length) {
    incr('hold_conflicts');
    throw new AppError(409, 'Some seats were just taken by someone else', 'SEATS_UNAVAILABLE', { seats: conflicts });
  }

  try {
    // Re-check after locking: closes the gap where a seat sold between our first read and our lock.
    const fresh = await Show.findById(showId, { bookedSeats: 1 }).lean();
    assertNotSold(fresh.bookedSeats, seats);

    const booking = await Booking.create({
      user: userId,
      show: showId,
      seats,
      amount: seats.reduce((sum, s) => sum + priceFor(show.layout, s), 0),
      holdToken,
      expiresAt: new Date(Date.now() + HOLD_TTL_MS),
    });

    incr('holds_created');
    publishSeatEvent(showId, 'held', seats);
    return booking;
  } catch (err) {
    await releaseSeats(showId, seats, owner).catch(() => {});
    throw err;
  }
}

/* --------------------------------------------------------------- payment */

async function commitBooking(booking, payment) {
  const session = await mongoose.startSession();
  try {
    // withTransaction retries automatically on transient write conflicts
    // (e.g. two different bookings for the same show committing at once).
    await session.withTransaction(async () => {
      const showUpdate = await Show.updateOne(
        { _id: booking.show, status: 'ACTIVE', bookedSeats: { $nin: booking.seats } },
        { $push: { bookedSeats: { $each: booking.seats } } },
        { session },
      );
      if (showUpdate.modifiedCount !== 1) throw new SeatConflictError('Seats already sold');

      const bookingUpdate = await Booking.updateOne(
        { _id: booking._id, status: S.PENDING },
        {
          $set: {
            status: S.CONFIRMED,
            confirmedAt: new Date(),
            ticketCode: newTicketCode(),
            'payment.id': payment.id,
            'payment.status': 'CAPTURED',
          },
        },
        { session },
      );
      if (bookingUpdate.modifiedCount !== 1) {
        throw new AppError(409, 'This booking is no longer payable', 'BOOKING_NOT_PAYABLE');
      }
    });
  } catch (err) {
    // Money was captured but the seats were not — always give it back.
    const refund = await gateway.refund(payment.id).catch((refundErr) => {
      logger.error('Refund failed, needs manual reconciliation', { paymentId: payment.id, err: refundErr.message });
      return null;
    });

    const lostRace = err instanceof SeatConflictError || (err?.code === 11000 && err?.keyPattern?.seats);
    if (lostRace) {
      incr('double_bookings_prevented');
      await Booking.updateOne(
        { _id: booking._id, status: S.PENDING },
        {
          $set: {
            status: S.FAILED,
            'payment.id': payment.id,
            'payment.status': refund ? 'REFUNDED' : 'REFUND_PENDING',
            'payment.refundId': refund?.id,
          },
        },
      );
      await releaseHold(booking, 'failed');
      throw new AppError(409, 'Those seats were sold moments ago. Your payment has been refunded.', 'SEATS_UNAVAILABLE');
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

export async function payForBooking({ userId, bookingId, simulate }) {
  const booking = await Booking.findOne({ _id: bookingId, user: userId });
  if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');

  // Natural idempotency: paying for an already-confirmed booking is a no-op.
  if (booking.status === S.CONFIRMED) {
    return { booking: await populateBooking(booking._id), alreadyConfirmed: true };
  }
  if (booking.status !== S.PENDING) {
    throw new AppError(409, `This booking is ${booking.status.toLowerCase()}`, 'BOOKING_NOT_PAYABLE');
  }

  const showId = idOf(booking.show);
  const owner = lockOwner(userId, booking.holdToken);

  // Per-booking mutex: a double-click or a retry with a fresh key can never charge twice.
  const payLockKey = `paylock:${booking._id}`;
  const gotPayLock = await redis.set(payLockKey, '1', 'PX', PAY_LOCK_TTL_MS, 'NX');
  if (!gotPayLock) {
    throw new AppError(409, 'Payment for this booking is already in progress', 'PAYMENT_IN_PROGRESS');
  }

  try {
    const holdAlive =
      booking.expiresAt > new Date() && (await verifyAndExtend(showId, booking.seats, owner, PAYMENT_GRACE_MS));
    if (!holdAlive) {
      await expireBooking(booking);
      throw new AppError(410, 'Your seat hold expired. Please pick your seats again.', 'HOLD_EXPIRED');
    }

    const bumped = await Booking.updateOne(
      { _id: booking._id, status: S.PENDING },
      { $inc: { 'payment.attempts': 1 }, $max: { expiresAt: new Date(Date.now() + PAYMENT_GRACE_MS) } },
    );
    if (bumped.matchedCount !== 1) {
      throw new AppError(409, 'This booking is no longer payable', 'BOOKING_NOT_PAYABLE');
    }

    const payment = await gateway.charge({ amount: booking.amount, reference: String(booking._id), simulate });
    if (!payment.success) {
      incr('payments_failed');
      throw new AppError(402, `${payment.message}. Your seats are still held, you can retry.`, 'PAYMENT_FAILED');
    }

    await commitBooking(booking, payment);
  } finally {
    await redis.del(payLockKey).catch(() => {});
  }

  // Seats now live in Show.bookedSeats; the Redis locks have done their job.
  await releaseSeats(showId, booking.seats, owner).catch((err) =>
    logger.warn('lock release after confirm failed (TTL will clean up)', { err: err.message }),
  );
  incr('bookings_confirmed');
  publishSeatEvent(showId, 'booked', booking.seats);

  return { booking: await populateBooking(booking._id), alreadyConfirmed: false };
}

/* ---------------------------------------------------------------- expiry */

/** @returns {Promise<boolean>} true if this call expired the booking */
export async function expireBooking(booking) {
  const res = await Booking.updateOne({ _id: booking._id, status: S.PENDING }, { $set: { status: S.EXPIRED } });
  if (res.modifiedCount !== 1) return false;
  incr('holds_expired');
  await releaseHold(booking, 'expired');
  return true;
}

/* ---------------------------------------------------------- cancellation */

export async function cancelBooking({ userId, role, bookingId }) {
  const isAdmin = role === 'admin';
  const booking = await Booking.findOne(isAdmin ? { _id: bookingId } : { _id: bookingId, user: userId }).populate(
    'show',
    'startsAt',
  );
  if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');

  if (booking.status === S.CANCELLED) return populateBooking(booking._id); // idempotent

  if (booking.status === S.PENDING) {
    const res = await Booking.updateOne(
      { _id: booking._id, status: S.PENDING },
      { $set: { status: S.CANCELLED, cancelledAt: new Date() } },
    );
    if (res.modifiedCount === 1) await releaseHold(booking, 'cancelled');
    return populateBooking(booking._id);
  }

  if (booking.status !== S.CONFIRMED) {
    throw new AppError(409, `A ${booking.status.toLowerCase()} booking can't be cancelled`, 'NOT_CANCELLABLE');
  }

  if (!booking.show) throw new AppError(409, 'The show for this booking no longer exists', 'NOT_CANCELLABLE');
  const cutoff = booking.show.startsAt.getTime() - env.CANCELLATION_CUTOFF_MIN * 60_000;
  if (!isAdmin && Date.now() > cutoff) {
    throw new AppError(
      409,
      `Cancellations close ${env.CANCELLATION_CUTOFF_MIN} minutes before showtime`,
      'CANCELLATION_WINDOW_CLOSED',
    );
  }

  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const res = await Booking.updateOne(
        { _id: booking._id, status: S.CONFIRMED },
        { $set: { status: S.CANCELLED, cancelledAt: new Date(), 'payment.status': 'REFUND_PENDING' } },
        { session },
      );
      if (res.modifiedCount !== 1) throw new AppError(409, 'Booking was already cancelled', 'ALREADY_CANCELLED');
      await Show.updateOne({ _id: booking.show._id }, { $pullAll: { bookedSeats: booking.seats } }, { session });
    });
  } finally {
    await session.endSession();
  }

  // External refund call stays outside the DB transaction.
  try {
    const refund = await gateway.refund(booking.payment.id);
    await Booking.updateOne(
      { _id: booking._id },
      { $set: { 'payment.status': 'REFUNDED', 'payment.refundId': refund.id } },
    );
  } catch (err) {
    logger.error('Refund failed after cancellation; left as REFUND_PENDING', { bookingId: idOf(booking), err: err.message });
  }

  incr('cancellations');
  publishSeatEvent(idOf(booking.show), 'released', booking.seats, 'cancelled');
  return populateBooking(booking._id);
}

/* ---------------------------------------------------------------- reads */

export async function listBookings({ userId, status, page, limit }) {
  const filter = { user: userId, ...(status && { status }) };
  const [items, total] = await Promise.all([
    Booking.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate(BOOKING_POPULATE),
    Booking.countDocuments(filter),
  ]);
  return { items, page, limit, total, pages: Math.ceil(total / limit) };
}

export async function getBooking({ userId, role, bookingId }) {
  const filter = role === 'admin' ? { _id: bookingId } : { _id: bookingId, user: userId };
  const booking = await Booking.findOne(filter).populate(BOOKING_POPULATE);
  if (!booking) throw new AppError(404, 'Booking not found', 'BOOKING_NOT_FOUND');
  return booking;
}
