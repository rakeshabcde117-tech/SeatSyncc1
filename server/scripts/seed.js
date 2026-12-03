/**
 * Seeds a fresh demo dataset.  Usage:  npm run seed
 * WARNING: wipes users, movies, shows, bookings and SeatSync keys in Redis.
 */
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { redis, sub } from '../src/config/redis.js';
import { User } from '../src/models/User.js';
import { Movie } from '../src/models/Movie.js';
import { Show } from '../src/models/Show.js';
import { Booking } from '../src/models/Booking.js';

const LAYOUT = {
  rows: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K'], // no "I" — like real cinemas
  cols: 14,
  aisles: [3, 11],
  tiers: [
    { name: 'Classic', rows: ['A', 'B', 'C'], price: 180 },
    { name: 'Prime', rows: ['D', 'E', 'F', 'G', 'H'], price: 280 },
    { name: 'Recliner', rows: ['J', 'K'], price: 450 },
  ],
};

const MOVIES = [
  {
    title: 'Neon Monsoon',
    description: 'A burned-out hacker gets one last job during the wettest week Mumbai has ever seen.',
    durationMin: 142,
    genres: ['Thriller', 'Sci-Fi'],
    language: 'Hindi',
    certificate: 'UA',
  },
  {
    title: 'The Last Ferry to Goa',
    description: 'Five strangers, one storm, and a ferry that should have left an hour ago.',
    durationMin: 118,
    genres: ['Drama', 'Mystery'],
    language: 'English',
    certificate: 'UA',
  },
  {
    title: 'Chai & Chaos',
    description: 'Two rival tea stalls. One street. Zero chill.',
    durationMin: 105,
    genres: ['Comedy'],
    language: 'Hindi',
    certificate: 'U',
  },
  {
    title: 'Orbit of Silence',
    description: 'An astronaut alone on a dying station hears a voice that should not exist.',
    durationMin: 131,
    genres: ['Sci-Fi', 'Drama'],
    language: 'English',
    certificate: 'UA',
  },
];

const SCREENS = ['Audi 1', 'Audi 2', 'IMAX'];
const SLOTS = [
  [10, 30],
  [14, 0],
  [18, 15],
  [21, 45],
];

async function clearRedis() {
  for (const pattern of ['seat:*', 'idem:*', 'rl:*', 'paylock:*', 'seatsync:*']) {
    let cursor = '0';
    do {
      const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 500);
      if (keys.length) await redis.del(...keys);
      cursor = next;
    } while (cursor !== '0');
  }
}

async function main() {
  await connectDB();
  console.log('Clearing old data...');
  await Promise.all([User.deleteMany({}), Movie.deleteMany({}), Show.deleteMany({}), Booking.deleteMany({})]);
  await clearRedis();
  await Promise.all([User.syncIndexes(), Movie.syncIndexes(), Show.syncIndexes(), Booking.syncIndexes()]);

  await User.create([
    { name: 'Admin', email: 'admin@seatsync.dev', password: 'Admin@1234', role: 'admin' },
    { name: 'Demo User', email: 'demo@seatsync.dev', password: 'Demo@1234' },
  ]);

  const movies = await Movie.insertMany(MOVIES);

  const shows = [];
  for (let day = 0; day < 3; day += 1) {
    movies.forEach((movie, mi) => {
      SLOTS.forEach(([h, m], si) => {
        if ((mi + si + day) % 2 === 1) return; // spread shows out a bit
        const startsAt = new Date();
        startsAt.setDate(startsAt.getDate() + day);
        startsAt.setHours(h, m, 0, 0);
        if (startsAt <= new Date(Date.now() + 30 * 60_000)) startsAt.setDate(startsAt.getDate() + 3);
        shows.push({ movie: movie._id, screen: SCREENS[(mi + si) % SCREENS.length], startsAt, layout: LAYOUT });
      });
    });
  }
  await Show.insertMany(shows);

  console.log(`Seeded ${movies.length} movies and ${shows.length} shows.`);
  console.log('Admin  -> admin@seatsync.dev / Admin@1234');
  console.log('User   -> demo@seatsync.dev  / Demo@1234');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([mongoose.disconnect(), redis.quit(), sub.quit()]);
  });
