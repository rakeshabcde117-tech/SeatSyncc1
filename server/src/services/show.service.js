import { env } from '../config/env.js';
import { Booking, BOOKING_STATUS as S } from '../models/Booking.js';
import { Movie } from '../models/Movie.js';
import { Show } from '../models/Show.js';
import { AppError } from '../lib/errors.js';
import { getHolds } from '../lib/seatLock.js';
import { allSeatIds, findBestSeats } from '../lib/seats.js';

const totalSeats = (layout) => layout.rows.length * layout.cols;

const summarizeShow = (show) => ({
  _id: show._id,
  screen: show.screen,
  startsAt: show.startsAt,
  totalSeats: totalSeats(show.layout),
  seatsLeft: totalSeats(show.layout) - show.bookedSeats.length,
  priceFrom: Math.min(...show.layout.tiers.map((t) => t.price)),
});

/** Movies with their upcoming showtimes, in one round trip for the home page. */
export async function listMoviesWithShows() {
  const [movies, shows] = await Promise.all([
    Movie.find().sort({ title: 1 }).lean(),
    Show.find({ status: 'ACTIVE', startsAt: { $gt: new Date() } })
      .select('movie screen startsAt layout bookedSeats')
      .sort({ startsAt: 1 })
      .lean(),
  ]);

  const byMovie = new Map();
  for (const show of shows) {
    const key = String(show.movie);
    if (!byMovie.has(key)) byMovie.set(key, []);
    byMovie.get(key).push(summarizeShow(show));
  }
  return movies.map((m) => ({ ...m, shows: byMovie.get(String(m._id)) ?? [] }));
}

export async function getMovie(movieId) {
  const movie = await Movie.findById(movieId).lean();
  if (!movie) throw new AppError(404, 'Movie not found', 'MOVIE_NOT_FOUND');
  const shows = await Show.find({ movie: movieId, status: 'ACTIVE', startsAt: { $gt: new Date() } })
    .sort({ startsAt: 1 })
    .lean();
  return { ...movie, shows: shows.map(summarizeShow) };
}

export async function getSeatMap(showId, userId) {
  const show = await Show.findById(showId)
    .populate('movie', 'title durationMin certificate language genres posterUrl')
    .lean();
  if (!show) throw new AppError(404, 'Show not found', 'SHOW_NOT_FOUND');

  const booked = new Set(show.bookedSeats);
  const holds = await getHolds(showId, allSeatIds(show.layout));
  const held = [];
  const heldByMe = [];
  for (const [seat, owner] of holds) {
    if (booked.has(seat)) continue;
    if (userId && owner.startsWith(`${userId}:`)) heldByMe.push(seat);
    else held.push(seat);
  }

  const activeHold = userId
    ? await Booking.findOne({ user: userId, show: showId, status: S.PENDING, expiresAt: { $gt: new Date() } })
        .select('seats amount expiresAt')
        .lean()
    : null;

  return {
    show: {
      _id: show._id,
      movie: show.movie,
      screen: show.screen,
      startsAt: show.startsAt,
      status: show.status,
      layout: show.layout,
    },
    booked: show.bookedSeats,
    held,
    heldByMe,
    activeHold,
    rules: { holdTtlSec: env.SEAT_HOLD_TTL_SEC, maxSeats: env.MAX_SEATS_PER_BOOKING },
    serverTime: new Date(),
  };
}

export async function suggestBestSeats(showId, count) {
  const show = await Show.findById(showId).select('layout bookedSeats').lean();
  if (!show) throw new AppError(404, 'Show not found', 'SHOW_NOT_FOUND');

  const holds = await getHolds(showId, allSeatIds(show.layout));
  const unavailable = new Set([...show.bookedSeats, ...holds.keys()]);
  return findBestSeats(show.layout, unavailable, count);
}

export async function createShow({ movieId, screen, startsAt, layout }) {
  const movie = await Movie.exists({ _id: movieId });
  if (!movie) throw new AppError(404, 'Movie not found', 'MOVIE_NOT_FOUND');

  // Every row must belong to exactly one price tier.
  const tierRows = layout.tiers.flatMap((t) => t.rows);
  const missing = layout.rows.filter((r) => !tierRows.includes(r));
  const unknown = tierRows.filter((r) => !layout.rows.includes(r));
  if (missing.length || unknown.length || new Set(tierRows).size !== tierRows.length) {
    throw new AppError(400, 'Each row must belong to exactly one price tier', 'INVALID_LAYOUT', { missing, unknown });
  }

  return Show.create({ movie: movieId, screen, startsAt, layout });
}
