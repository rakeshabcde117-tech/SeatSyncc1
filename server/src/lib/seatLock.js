import { redis } from '../config/redis.js';

/**
 * Redis seat locks.
 *
 * Key:   seat:{<showId>}:<seatId>   e.g. seat:{65f0c...}:A7
 * Value: <userId>:<holdToken>       (the lock owner)
 *
 * The {showId} hash tag puts every seat of a show in the same Redis Cluster slot,
 * so the multi-key Lua scripts below keep working if Redis is ever clustered.
 *
 * Why Lua instead of one `SET NX` per seat? Booking 3 seats with 3 separate SET NX
 * calls can partially succeed (you get A1, A2 but someone else gets A3) and then
 * has to roll back. A Lua script runs atomically inside Redis: it either locks
 * ALL requested seats or NONE of them — no partial holds, no rollback races.
 */

// Returns {} on success, or the 1-based indexes of seats owned by someone else.
const LOCK_SEATS = `
local owner = ARGV[1]
local ttl = tonumber(ARGV[2])
local conflicts = {}
for i, key in ipairs(KEYS) do
  local current = redis.call('GET', key)
  if current and current ~= owner then
    table.insert(conflicts, i)
  end
end
if #conflicts > 0 then
  return conflicts
end
for _, key in ipairs(KEYS) do
  redis.call('SET', key, owner, 'PX', ttl)
end
return {}
`;

// Deletes only the keys this owner still holds (never someone else's lock).
const RELEASE_SEATS = `
local released = 0
for _, key in ipairs(KEYS) do
  if redis.call('GET', key) == ARGV[1] then
    redis.call('DEL', key)
    released = released + 1
  end
end
return released
`;

// 1 if the owner still holds every seat, else 0. Guarantees each lock lives at
// least ARGV[2] ms more (never shortens a longer remaining hold).
const VERIFY_AND_EXTEND = `
local minTtl = tonumber(ARGV[2])
for _, key in ipairs(KEYS) do
  if redis.call('GET', key) ~= ARGV[1] then
    return 0
  end
end
for _, key in ipairs(KEYS) do
  if redis.call('PTTL', key) < minTtl then
    redis.call('PEXPIRE', key, minTtl)
  end
end
return 1
`;

redis.defineCommand('seatLock', { lua: LOCK_SEATS });
redis.defineCommand('seatRelease', { lua: RELEASE_SEATS });
redis.defineCommand('seatVerifyExtend', { lua: VERIFY_AND_EXTEND });

export const SEAT_KEY_RE = /^seat:\{([a-f0-9]{24})\}:([A-Z]{1,2}\d{1,2})$/;

export const seatKey = (showId, seatId) => `seat:{${showId}}:${seatId}`;

export const lockOwner = (userId, holdToken) => `${userId}:${holdToken}`;

/** @returns {Promise<string[]>} seats that could NOT be locked (empty = success) */
export async function lockSeats(showId, seats, owner, ttlMs) {
  const keys = seats.map((s) => seatKey(showId, s));
  const conflicts = await redis.seatLock(keys.length, ...keys, owner, ttlMs);
  return conflicts.map((i) => seats[i - 1]);
}

/** @returns {Promise<number>} number of seats released */
export async function releaseSeats(showId, seats, owner) {
  if (!seats.length) return 0;
  const keys = seats.map((s) => seatKey(showId, s));
  return redis.seatRelease(keys.length, ...keys, owner);
}

/** @returns {Promise<boolean>} true if the owner still holds every seat */
export async function verifyAndExtend(showId, seats, owner, ttlMs) {
  const keys = seats.map((s) => seatKey(showId, s));
  return (await redis.seatVerifyExtend(keys.length, ...keys, owner, ttlMs)) === 1;
}

/** Map of seatId -> owner for every currently held seat of a show. */
export async function getHolds(showId, seatIds) {
  if (!seatIds.length) return new Map();
  const values = await redis.mget(seatIds.map((s) => seatKey(showId, s)));
  const holds = new Map();
  values.forEach((owner, i) => {
    if (owner) holds.set(seatIds[i], owner);
  });
  return holds;
}

// Exported for tests that run the scripts directly against Redis.
export const scripts = { LOCK_SEATS, RELEASE_SEATS, VERIFY_AND_EXTEND };
