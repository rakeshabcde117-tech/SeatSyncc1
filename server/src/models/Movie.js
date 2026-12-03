import mongoose from 'mongoose';

const movieSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: '', maxlength: 1000 },
    durationMin: { type: Number, required: true, min: 1, max: 600 },
    genres: { type: [String], default: [] },
    language: { type: String, default: 'English' },
    certificate: { type: String, enum: ['U', 'UA', 'A'], default: 'UA' },
    posterUrl: { type: String, default: '' },
  },
  { timestamps: true },
);

movieSchema.index({ title: 1 });

export const Movie = mongoose.model('Movie', movieSchema);
