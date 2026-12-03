import mongoose from 'mongoose';

export const BOOKING_STATUS = Object.freeze({
  PENDING: 'PENDING', // seats held in Redis, awaiting payment
  CONFIRMED: 'CONFIRMED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED', // hold timed out before payment
  FAILED: 'FAILED', // lost a race at commit time; payment refunded
});

const bookingSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    show: { type: mongoose.Schema.Types.ObjectId, ref: 'Show', required: true },
    seats: { type: [String], required: true },
    amount: { type: Number, required: true, min: 0 },
    status: {
      type: String,
      enum: Object.values(BOOKING_STATUS),
      default: BOOKING_STATUS.PENDING,
    },
    holdToken: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    ticketCode: { type: String },
    payment: {
      id: { type: String },
      status: { type: String, enum: ['CAPTURED', 'REFUNDED', 'REFUND_PENDING'] },
      attempts: { type: Number, default: 0 },
      refundId: { type: String },
    },
    confirmedAt: Date,
    cancelledAt: Date,
  },
  { timestamps: true },
);

bookingSchema.index({ user: 1, createdAt: -1 });
bookingSchema.index({ status: 1, expiresAt: 1 }); // expiry sweeper
bookingSchema.index({ ticketCode: 1 }, { unique: true, partialFilterExpression: { ticketCode: { $type: 'string' } } });
bookingSchema.index({ 'payment.id': 1 }, { unique: true, partialFilterExpression: { 'payment.id': { $type: 'string' } } });

/**
 * Last line of defence against double booking, enforced by MongoDB itself:
 * a unique multikey index means no two CONFIRMED bookings of the same show can
 * share any seat. Even if every layer above had a bug, the database would
 * reject the second write with E11000.
 */
bookingSchema.index(
  { show: 1, seats: 1 },
  { unique: true, partialFilterExpression: { status: BOOKING_STATUS.CONFIRMED }, name: 'uniq_confirmed_seat_per_show' },
);

bookingSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.__v;
    delete ret.holdToken;
    return ret;
  },
});

export const Booking = mongoose.model('Booking', bookingSchema);
