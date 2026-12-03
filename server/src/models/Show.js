import mongoose from 'mongoose';

const tierSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    rows: { type: [String], required: true },
    price: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const layoutSchema = new mongoose.Schema(
  {
    rows: { type: [String], required: true }, // front (near screen) -> back
    cols: { type: Number, required: true, min: 1, max: 30 },
    aisles: { type: [Number], default: [] }, // gap after these column numbers
    tiers: { type: [tierSchema], required: true },
  },
  { _id: false },
);

const showSchema = new mongoose.Schema(
  {
    movie: { type: mongoose.Schema.Types.ObjectId, ref: 'Movie', required: true, index: true },
    screen: { type: String, required: true, trim: true },
    startsAt: { type: Date, required: true },
    status: { type: String, enum: ['ACTIVE', 'CANCELLED'], default: 'ACTIVE' },
    layout: { type: layoutSchema, required: true },
    // Source of truth for sold seats. Only ever changed by conditional atomic updates.
    bookedSeats: { type: [String], default: [] },
  },
  { timestamps: true },
);

showSchema.index({ startsAt: 1, status: 1 });

export const Show = mongoose.model('Show', showSchema);
