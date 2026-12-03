import { Router } from 'express';
import { z } from 'zod';
import { BOOKING_STATUS } from '../models/Booking.js';
import { asyncHandler } from '../lib/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { idempotent } from '../middleware/idempotency.js';
import { validate } from '../middleware/validate.js';
import { cancelBooking, getBooking, listBookings, payForBooking } from '../services/booking.service.js';
import { idParam } from './schemas.js';

const router = Router();
router.use(requireAuth);

const listQuery = z.object({
  status: z.enum(Object.values(BOOKING_STATUS)).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

const paySchema = z.object({
  // Lets you demo the failure path from the UI / tests.
  simulate: z.enum(['success', 'fail']).default('success'),
});

router.get(
  '/',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    res.json(await listBookings({ userId: req.user.id, ...req.query }));
  }),
);

router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    res.json({ booking: await getBooking({ userId: req.user.id, role: req.user.role, bookingId: req.params.id }) });
  }),
);

router.post(
  '/:id/pay',
  validate({ params: idParam, body: paySchema }),
  idempotent('pay'),
  asyncHandler(async (req, res) => {
    const result = await payForBooking({ userId: req.user.id, bookingId: req.params.id, simulate: req.body.simulate });
    res.json(result);
  }),
);

router.post(
  '/:id/cancel',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    res.json({ booking: await cancelBooking({ userId: req.user.id, role: req.user.role, bookingId: req.params.id }) });
  }),
);

export default router;
