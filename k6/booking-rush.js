/**
 * k6 load test: 100 concurrent users fight over the same seats.
 *
 *   k6 run k6/booking-rush.js                         (default BASE_URL=http://localhost:8080)
 *   k6 run -e BASE_URL=http://localhost:4000 k6/booking-rush.js
 *
 * Requires the API to run with RATE_LIMIT_ENABLED=false (all VUs share one IP).
 * After the run:  cd server && npm run verify   -> proves zero double bookings.
 */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:8080';
const VUS = Number(__ENV.VUS || 100);

export const options = {
  setupTimeout: '120s',
  scenarios: {
    booking_rush: { executor: 'constant-vus', vus: VUS, duration: __ENV.DURATION || '60s' },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'], // 409 conflicts are expected and NOT counted as failures (see responseCallback)
    'http_req_duration{name:hold}': ['p(95)<500'],
    'http_req_duration{name:pay}': ['p(95)<500'],
    http_req_duration: ['p(95)<500'],
    checks: ['rate>0.99'],
  },
};

// 409 (seat taken / in progress) and 410 (hold expired) are correct business outcomes.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 299 }, 409, 410));

const holdsOk = new Counter('holds_ok');
const holdsConflict = new Counter('holds_conflict');
const bookingsOk = new Counter('bookings_confirmed');
const seatsBooked = new Counter('seats_booked');
const holdToConfirm = new Trend('hold_to_confirm_ms', true);

const json = (token) => ({
  headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
});

export function setup() {
  const movies = http.get(`${BASE}/api/movies`).json('movies');
  const shows = movies.flatMap((m) => m.shows).filter((s) => s.seatsLeft > 0).map((s) => s._id);
  if (!shows.length) throw new Error('No shows with free seats. Run the seed script first.');

  const run = Date.now().toString(36);
  const tokens = [];
  for (let i = 0; i < VUS; i += 1) {
    const res = http.post(
      `${BASE}/api/auth/register`,
      JSON.stringify({ name: `Load ${i}`, email: `k6-${run}-${i}@load.test`, password: 'LoadTest@123' }),
      json(),
    );
    if (res.status !== 201) throw new Error(`register failed ${res.status}: ${res.body} (set RATE_LIMIT_ENABLED=false)`);
    tokens.push(res.json('token'));
  }
  // Concentrate traffic on the first 3 shows to maximise contention.
  return { tokens, shows: shows.slice(0, 3) };
}

export default function (data) {
  const token = data.tokens[(__VU - 1) % data.tokens.length];
  const showId = data.shows[Math.floor(Math.random() * data.shows.length)];
  const count = 1 + Math.floor(Math.random() * 3);

  // Everyone asks for the "best" seats -> the same seats -> real contention.
  const best = http.get(`${BASE}/api/shows/${showId}/best-seats?count=${count}`, { tags: { name: 'best' } });
  check(best, { 'best-seats 200': (r) => r.status === 200 });
  const seats = best.json('seats') || [];
  if (!seats.length) {
    sleep(1);
    return;
  }

  const started = Date.now();
  const hold = http.post(`${BASE}/api/shows/${showId}/holds`, JSON.stringify({ seats }), {
    ...json(token),
    tags: { name: 'hold' },
  });
  check(hold, { 'hold 201 or 409': (r) => r.status === 201 || r.status === 409 });

  if (hold.status !== 201) {
    holdsConflict.add(1);
    sleep(0.3 + Math.random() * 0.5);
    return;
  }
  holdsOk.add(1);

  sleep(0.2 + Math.random() * 0.6); // user "types card details"

  const bookingId = hold.json('booking._id');
  const key = `k6-${__VU}-${__ITER}-${Date.now()}`;
  const payParams = { headers: { ...json(token).headers, 'Idempotency-Key': key }, tags: { name: 'pay' } };
  const pay = http.post(`${BASE}/api/bookings/${bookingId}/pay`, JSON.stringify({}), payParams);
  check(pay, { 'pay 200': (r) => r.status === 200 });

  // Network-retry simulation: same key again must replay, never double charge.
  const retry = http.post(`${BASE}/api/bookings/${bookingId}/pay`, JSON.stringify({}), payParams);
  check(retry, {
    'retry is idempotent': (r) =>
      r.status === 200 && r.json('booking.payment.id') === pay.json('booking.payment.id'),
  });

  if (pay.status === 200) {
    bookingsOk.add(1);
    seatsBooked.add(seats.length);
    holdToConfirm.add(Date.now() - started);
  }
  sleep(0.5 + Math.random());
}
