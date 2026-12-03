/**
 * Proves the "zero double bookings" claim after a load test.  Usage:  npm run verify
 *
 * Checks, for every show:
 *   1. No seat appears in more than one CONFIRMED booking.
 *   2. Show.bookedSeats contains exactly the seats of its CONFIRMED bookings (no orphans, no misses).
 *   3. Show.bookedSeats has no duplicates.
 * Exits with code 1 if anything is wrong.
 */
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { redis, sub } from '../src/config/redis.js';
import { Booking } from '../src/models/Booking.js';
import { Show } from '../src/models/Show.js';

async function main() {
  await connectDB();

  const [shows, confirmed, statusCounts] = await Promise.all([
    Show.find().select('bookedSeats').lean(),
    Booking.find({ status: 'CONFIRMED' }).select('show seats').lean(),
    Booking.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);

  const seatsByShow = new Map();
  const problems = [];

  for (const b of confirmed) {
    const key = String(b.show);
    if (!seatsByShow.has(key)) seatsByShow.set(key, new Map());
    const owners = seatsByShow.get(key);
    for (const seat of b.seats) {
      if (owners.has(seat)) problems.push(`DOUBLE BOOKING show=${key} seat=${seat} bookings=${owners.get(seat)},${b._id}`);
      else owners.set(seat, String(b._id));
    }
  }

  let soldSeats = 0;
  for (const show of shows) {
    const key = String(show._id);
    const expected = seatsByShow.get(key) ?? new Map();
    const actual = new Set(show.bookedSeats);
    soldSeats += actual.size;

    if (actual.size !== show.bookedSeats.length) problems.push(`DUPLICATE in bookedSeats show=${key}`);
    for (const seat of actual) if (!expected.has(seat)) problems.push(`ORPHAN seat show=${key} seat=${seat}`);
    for (const seat of expected.keys()) if (!actual.has(seat)) problems.push(`MISSING seat show=${key} seat=${seat}`);
  }

  console.log('Booking status counts:', Object.fromEntries(statusCounts.map((s) => [s._id, s.n])));
  console.log(`Shows checked: ${shows.length}, seats sold: ${soldSeats}, confirmed bookings: ${confirmed.length}`);

  if (problems.length) {
    console.error(`\n❌ ${problems.length} integrity problem(s):`);
    problems.slice(0, 50).forEach((p) => console.error('  -', p));
    process.exitCode = 1;
  } else {
    console.log('\n✅ Integrity OK: zero double bookings, seat inventory consistent.');
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([mongoose.disconnect(), redis.quit(), sub.quit()]);
  });
