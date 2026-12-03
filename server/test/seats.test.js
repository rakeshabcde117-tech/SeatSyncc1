import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allSeatIds, findBestSeats, isValidSeat, normalizeSeats, priceFor, sortSeats } from '../src/lib/seats.js';

const layout = {
  rows: ['A', 'B', 'C', 'D', 'E'],
  cols: 10,
  aisles: [3, 7],
  tiers: [
    { name: 'Classic', rows: ['A', 'B'], price: 150 },
    { name: 'Prime', rows: ['C', 'D', 'E'], price: 250 },
  ],
};

test('validates seat ids against the layout', () => {
  assert.equal(isValidSeat(layout, 'A1'), true);
  assert.equal(isValidSeat(layout, 'E10'), true);
  assert.equal(isValidSeat(layout, 'E11'), false);
  assert.equal(isValidSeat(layout, 'F1'), false);
  assert.equal(isValidSeat(layout, 'A0'), false);
  assert.equal(isValidSeat(layout, 'a1'), false);
});

test('lists every seat and prices by tier', () => {
  assert.equal(allSeatIds(layout).length, 50);
  assert.equal(priceFor(layout, 'B4'), 150);
  assert.equal(priceFor(layout, 'D4'), 250);
});

test('normalises and sorts seats', () => {
  assert.deepEqual(normalizeSeats([' c2', 'C2', 'a10']), ['C2', 'A10']);
  assert.deepEqual(sortSeats(layout, ['C2', 'A10', 'A2']), ['A2', 'A10', 'C2']);
});

test('best seats are contiguous, central and never cross an aisle', () => {
  const seats = findBestSeats(layout, new Set(), 3);
  assert.equal(seats.length, 3);
  const cols = seats.map((s) => Number(s.slice(1)));
  assert.deepEqual(cols, [4, 5, 6]); // centre block (aisles after 3 and 7)
  assert.ok(seats.every((s) => s[0] === seats[0][0]));
});

test('best seats skip unavailable seats', () => {
  const unavailable = new Set(allSeatIds(layout).filter((s) => s[0] === 'C' || s[0] === 'D'));
  const seats = findBestSeats(layout, unavailable, 2);
  assert.equal(seats.length, 2);
  assert.ok(seats.every((s) => !unavailable.has(s)));
});

test('returns [] when no contiguous block fits', () => {
  assert.deepEqual(findBestSeats(layout, new Set(), 5), []); // widest block is 4 (cols 4-7)
  assert.deepEqual(findBestSeats(layout, new Set(allSeatIds(layout)), 1), []);
});
