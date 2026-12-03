/**
 * Pure seat helpers (no I/O) — easy to unit test.
 * Seat ids look like "A1", "J14": row letter(s) + 1-based column.
 */

export const SEAT_RE = /^([A-Z]{1,2})(\d{1,2})$/;

export function parseSeat(id) {
  const m = SEAT_RE.exec(id);
  return m ? { row: m[1], col: Number(m[2]) } : null;
}

export function isValidSeat(layout, id) {
  const p = parseSeat(id);
  return Boolean(p) && layout.rows.includes(p.row) && p.col >= 1 && p.col <= layout.cols;
}

export function allSeatIds(layout) {
  return layout.rows.flatMap((row) =>
    Array.from({ length: layout.cols }, (_, i) => `${row}${i + 1}`),
  );
}

export function tierFor(layout, id) {
  const p = parseSeat(id);
  if (!p) return null;
  return layout.tiers.find((t) => t.rows.includes(p.row)) ?? null;
}

export function priceFor(layout, id) {
  return tierFor(layout, id)?.price ?? 0;
}

/** Sort by layout row order, then column. */
export function sortSeats(layout, seats) {
  const rowIndex = new Map(layout.rows.map((r, i) => [r, i]));
  return [...seats].sort((a, b) => {
    const pa = parseSeat(a);
    const pb = parseSeat(b);
    return (rowIndex.get(pa.row) - rowIndex.get(pb.row)) || pa.col - pb.col;
  });
}

/** Normalise user input: trim, uppercase, de-duplicate. */
export function normalizeSeats(seats) {
  return [...new Set(seats.map((s) => String(s).trim().toUpperCase()))];
}

/**
 * "Best available": finds `count` adjacent free seats that don't cross an aisle,
 * scored by distance from the screen's centre line and from the ideal row
 * (~60% of the way back, the classic sweet spot for viewing angle).
 *
 * @param {{rows:string[], cols:number, aisles?:number[]}} layout
 * @param {Set<string>} unavailable booked + held seats
 * @param {number} count
 * @returns {string[]} the best seats, or [] if no contiguous block exists
 */
export function findBestSeats(layout, unavailable, count) {
  const { rows, cols, aisles = [] } = layout;
  if (count < 1 || count > cols) return [];

  const centerCol = (cols + 1) / 2;
  const idealRow = (rows.length - 1) * 0.6;
  const cuts = [0, ...[...new Set(aisles)].filter((a) => a > 0 && a < cols).sort((a, b) => a - b), cols];

  let best = null;

  rows.forEach((row, ri) => {
    for (let s = 0; s < cuts.length - 1; s += 1) {
      const blockStart = cuts[s] + 1;
      const blockEnd = cuts[s + 1];

      for (let c = blockStart; c + count - 1 <= blockEnd; c += 1) {
        let free = true;
        for (let k = 0; k < count; k += 1) {
          if (unavailable.has(`${row}${c + k}`)) {
            free = false;
            break;
          }
        }
        if (!free) continue;

        const mid = c + (count - 1) / 2;
        const score =
          Math.abs(mid - centerCol) / cols + (1.2 * Math.abs(ri - idealRow)) / rows.length;

        if (!best || score < best.score) {
          best = { score, seats: Array.from({ length: count }, (_, k) => `${row}${c + k}`) };
        }
      }
    }
  });

  return best ? best.seats : [];
}
