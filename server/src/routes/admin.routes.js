import { Router } from 'express';
import { Booking } from '../models/Booking.js';
import { Show } from '../models/Show.js';
import { asyncHandler } from '../lib/errors.js';
import { snapshot } from '../lib/metrics.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth, requireRole('admin'));

router.get(
  '/stats',
  asyncHandler(async (_req, res) => {
    const [byStatus, sales, metrics, shows] = await Promise.all([
      Booking.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Booking.aggregate([
        { $match: { status: 'CONFIRMED' } },
        { $group: { _id: null, revenue: { $sum: '$amount' }, seats: { $sum: { $size: '$seats' } } } },
      ]),
      snapshot(),
      Show.find({ status: 'ACTIVE', startsAt: { $gt: new Date() } })
        .sort({ startsAt: 1 })
        .limit(12)
        .select('movie screen startsAt layout.rows layout.cols bookedSeats')
        .populate('movie', 'title')
        .lean(),
    ]);

    res.json({
      bookings: Object.fromEntries(byStatus.map((s) => [s._id, s.count])),
      revenue: sales[0]?.revenue ?? 0,
      seatsSold: sales[0]?.seats ?? 0,
      metrics,
      occupancy: shows.map((s) => {
        const total = s.layout.rows.length * s.layout.cols;
        return {
          showId: s._id,
          title: s.movie?.title ?? 'Unknown',
          screen: s.screen,
          startsAt: s.startsAt,
          booked: s.bookedSeats.length,
          total,
          pct: Math.round((s.bookedSeats.length / total) * 100),
        };
      }),
    });
  }),
);

export default router;
