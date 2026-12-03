import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { asyncHandler } from '../lib/errors.js';
import { optionalAuth, requireAuth, requireRole } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { createHold } from '../services/booking.service.js';
import { createShow, getSeatMap, suggestBestSeats } from '../services/show.service.js';
import { idParam, objectId, seatId } from './schemas.js';

const router = Router();

const rowLabel = z.string().trim().toUpperCase().regex(/^[A-Z]{1,2}$/);

const createShowSchema = z.object({
  movieId: objectId,
  screen: z.string().trim().min(1).max(40),
  startsAt: z.coerce.date().refine((d) => d > new Date(), 'Show must start in the future'),
  layout: z.object({
    rows: z.array(rowLabel).min(1).max(26),
    cols: z.coerce.number().int().min(1).max(30),
    aisles: z.array(z.coerce.number().int().min(1)).max(5).default([]),
    tiers: z
      .array(z.object({ name: z.string().trim().min(1).max(30), rows: z.array(rowLabel).min(1), price: z.coerce.number().min(0) }))
      .min(1)
      .max(5),
  }),
});

const holdSchema = z.object({
  seats: z.array(seatId).min(1, 'Pick at least one seat').max(env.MAX_SEATS_PER_BOOKING),
});

const holdLimiter = rateLimit({ prefix: 'hold', windowSec: 60, max: 30 });

router.get(
  '/:id/seats',
  optionalAuth,
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    res.json(await getSeatMap(req.params.id, req.user?.id));
  }),
);

router.get(
  '/:id/best-seats',
  validate({ params: idParam, query: z.object({ count: z.coerce.number().int().min(1).max(env.MAX_SEATS_PER_BOOKING).default(2) }) }),
  asyncHandler(async (req, res) => {
    res.json({ seats: await suggestBestSeats(req.params.id, req.query.count) });
  }),
);

// Hold seats -> creates a PENDING booking and returns it (with expiresAt for the countdown).
router.post(
  '/:id/holds',
  requireAuth,
  holdLimiter,
  validate({ params: idParam, body: holdSchema }),
  asyncHandler(async (req, res) => {
    const booking = await createHold({ userId: req.user.id, showId: req.params.id, seats: req.body.seats });
    res.status(201).json({ booking });
  }),
);

router.post(
  '/',
  requireAuth,
  requireRole('admin'),
  validate({ body: createShowSchema }),
  asyncHandler(async (req, res) => {
    res.status(201).json({ show: await createShow(req.body) });
  }),
);

export default router;
