import { Router } from 'express';
import { z } from 'zod';
import { Movie } from '../models/Movie.js';
import { asyncHandler } from '../lib/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { getMovie, listMoviesWithShows } from '../services/show.service.js';
import { idParam } from './schemas.js';

const router = Router();

const movieSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).default(''),
  durationMin: z.coerce.number().int().min(1).max(600),
  genres: z.array(z.string().trim().min(1).max(30)).max(6).default([]),
  language: z.string().trim().max(30).default('English'),
  certificate: z.enum(['U', 'UA', 'A']).default('UA'),
  posterUrl: z.union([z.string().url(), z.literal('')]).default(''),
});

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json({ movies: await listMoviesWithShows() });
  }),
);

router.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    res.json({ movie: await getMovie(req.params.id) });
  }),
);

router.post(
  '/',
  requireAuth,
  requireRole('admin'),
  validate({ body: movieSchema }),
  asyncHandler(async (req, res) => {
    res.status(201).json({ movie: await Movie.create(req.body) });
  }),
);

export default router;
