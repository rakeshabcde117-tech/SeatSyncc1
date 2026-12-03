/**
 * Runs the real Lua scripts against Redis (REDIS_URL, default localhost:6379).
 * Skipped automatically when Redis isn't reachable.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.JWT_SECRET ??= 'test-secret-at-least-16-chars';
process.env.LOG_LEVEL ??= 'error';

const SHOW = 'a'.repeat(24);
let lock;
let redis;
let sub;
let available = true;

before(async () => {
  ({ redis, sub } = await import('../src/config/redis.js'));
  lock = await import('../src/lib/seatLock.js');
  try {
    await Promise.race([redis.ping(), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 1500))]);
    const keys = await redis.keys(`seat:{${SHOW}}:*`);
    if (keys.length) await redis.del(...keys);
  } catch {
    available = false;
  }
});

after(async () => {
  await Promise.allSettled([redis.quit(), sub.quit()]);
});

test('locks all seats or none', async (t) => {
  if (!available) return t.skip('Redis not reachable');
  assert.deepEqual(await lock.lockSeats(SHOW, ['A1', 'A2'], 'u1:h1', 5000), []);
  // u2 wants A2 + A3: A2 is taken, so A3 must NOT be locked either.
  assert.deepEqual(await lock.lockSeats(SHOW, ['A2', 'A3'], 'u2:h2', 5000), ['A2']);
  assert.equal(await redis.get(lock.seatKey(SHOW, 'A3')), null);
});

test('same owner can re-lock its own seats', async (t) => {
  if (!available) return t.skip('Redis not reachable');
  assert.deepEqual(await lock.lockSeats(SHOW, ['A1', 'A2'], 'u1:h1', 5000), []);
});

test('only the owner can release', async (t) => {
  if (!available) return t.skip('Redis not reachable');
  assert.equal(await lock.releaseSeats(SHOW, ['A1', 'A2'], 'u2:h2'), 0);
  assert.equal(await lock.verifyAndExtend(SHOW, ['A1', 'A2'], 'u1:h1', 10_000), true);
  assert.equal(await lock.releaseSeats(SHOW, ['A1', 'A2'], 'u1:h1'), 2);
  assert.equal(await lock.verifyAndExtend(SHOW, ['A1'], 'u1:h1', 10_000), false);
});

test('100 concurrent lockers -> exactly one winner', async (t) => {
  if (!available) return t.skip('Redis not reachable');
  const results = await Promise.all(
    Array.from({ length: 100 }, (_, i) => lock.lockSeats(SHOW, ['B5', 'B6'], `u${i}:h${i}`, 5000)),
  );
  assert.equal(results.filter((r) => r.length === 0).length, 1);
  await redis.del(lock.seatKey(SHOW, 'B5'), lock.seatKey(SHOW, 'B6'));
});
