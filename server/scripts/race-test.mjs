#!/usr/bin/env node
/**
 * Concurrency proof — zero dependencies (Node 18+ fetch).
 *
 *   1. N users try to hold the SAME seat at the same instant  -> exactly 1 must win.
 *   2. The winner fires the SAME payment 5x in parallel        -> charged once, same booking.
 *   3. Prints latency percentiles for the hold burst.
 *
 * Usage:  RATE_LIMIT_ENABLED=false on the API, then
 *         node scripts/race-test.mjs            (defaults: BASE_URL=http://localhost:4000, USERS=100)
 */
const BASE = process.env.BASE_URL ?? 'http://localhost:4000';
const USERS = Number(process.env.USERS ?? 100);
const runId = Date.now().toString(36);

async function call(method, path, { token, body, headers = {} } = {}) {
  const started = performance.now();
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data, ms: performance.now() - started, headers: res.headers };
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

async function inBatches(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

async function main() {
  console.log(`SeatSync race test → ${BASE}  (${USERS} users)\n`);

  // Pick an upcoming show and its best free seat.
  const { data: movieData } = await call('GET', '/movies');
  const show = movieData?.movies?.flatMap((m) => m.shows).find((s) => s.seatsLeft > 0);
  if (!show) throw new Error('No upcoming show with free seats. Run `npm run seed` first.');
  const { data: best } = await call('GET', `/shows/${show._id}/best-seats?count=1`);
  const seat = best.seats[0];
  console.log(`Target: show ${show._id} (${show.screen}), seat ${seat}`);

  // Register users.
  const users = await inBatches([...Array(USERS).keys()], 25, async (i) => {
    const r = await call('POST', '/auth/register', {
      body: { name: `Racer ${i}`, email: `racer-${runId}-${i}@load.test`, password: 'Racer@1234' },
    });
    if (r.status !== 201) throw new Error(`register failed (${r.status}): ${JSON.stringify(r.data)} — is RATE_LIMIT_ENABLED=false?`);
    return r.data.token;
  });
  console.log(`Registered ${users.length} users\n`);

  // 1) Everyone grabs the same seat at once.
  const holds = await Promise.all(users.map((token) => call('POST', `/shows/${show._id}/holds`, { token, body: { seats: [seat] } })));
  const winners = holds.filter((h) => h.status === 201);
  const conflicts = holds.filter((h) => h.status === 409);
  const others = holds.filter((h) => h.status !== 201 && h.status !== 409);
  const lat = holds.map((h) => h.ms).sort((a, b) => a - b);

  console.log('── Hold burst ─────────────────────────────');
  console.log(`  201 held      : ${winners.length}`);
  console.log(`  409 conflict  : ${conflicts.length}`);
  console.log(`  other         : ${others.length}${others.length ? ' ' + JSON.stringify(others[0].data) : ''}`);
  console.log(`  latency p50/p95/max: ${pct(lat, 50).toFixed(0)} / ${pct(lat, 95).toFixed(0)} / ${lat.at(-1).toFixed(0)} ms`);

  if (winners.length !== 1) throw new Error(`Expected exactly 1 winner, got ${winners.length}`);

  // 2) Winner double/triple-clicks "Pay" with the same idempotency key.
  const winnerToken = users[holds.indexOf(winners[0])];
  const bookingId = winners[0].data.booking._id;
  const key = `race-${runId}-pay`;
  const pays = await Promise.all(
    Array.from({ length: 5 }, () =>
      call('POST', `/bookings/${bookingId}/pay`, { token: winnerToken, body: {}, headers: { 'Idempotency-Key': key } }),
    ),
  );
  // Then a late retry with the same key after everything settled -> must be a replay.
  const replay = await call('POST', `/bookings/${bookingId}/pay`, { token: winnerToken, body: {}, headers: { 'Idempotency-Key': key } });

  const okPays = pays.filter((p) => p.status === 200);
  const paymentIds = new Set(okPays.map((p) => p.data.booking.payment.id));
  console.log('\n── Duplicate payment burst (same key) ─────');
  console.log(`  statuses      : ${pays.map((p) => p.status).join(', ')}`);
  console.log(`  late retry    : ${replay.status}, replayed=${replay.headers.get('idempotent-replayed') ?? 'false'}`);
  console.log(`  distinct charges: ${paymentIds.size}`);

  if (okPays.length < 1 || paymentIds.size !== 1) throw new Error('Payment idempotency violated');
  if (replay.status !== 200 || replay.data.booking.payment.id !== [...paymentIds][0]) throw new Error('Replay mismatch');

  const { data: map } = await call('GET', `/shows/${show._id}/seats`);
  if (!map.booked.includes(seat)) throw new Error('Seat not marked booked');

  console.log(`\n✅ PASS — 1 of ${USERS} users got seat ${seat}; payment charged exactly once.`);
  console.log('   Run `npm run verify` for a full database integrity check.');
}

main().catch((err) => {
  console.error(`\n❌ FAIL — ${err.message}`);
  process.exit(1);
});
