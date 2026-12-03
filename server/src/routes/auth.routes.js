import { Router } from 'express';
import { z } from 'zod';
import { User } from '../models/User.js';
import { AppError, asyncHandler } from '../lib/errors.js';
import { requireAuth, signToken } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';

const router = Router();
const authLimiter = rateLimit({ prefix: 'auth', windowSec: 60, max: 20, keyFn: (req) => req.ip });

const registerSchema = z.object({
  name: z.string().trim().min(2).max(60),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(72),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(72),
});

router.post(
  '/register',
  authLimiter,
  validate({ body: registerSchema }),
  asyncHandler(async (req, res) => {
    if (await User.exists({ email: req.body.email })) {
      throw new AppError(409, 'An account with this email already exists', 'EMAIL_TAKEN');
    }
    const user = await User.create(req.body);
    res.status(201).json({ token: signToken(user), user });
  }),
);

router.post(
  '/login',
  authLimiter,
  validate({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const user = await User.findOne({ email: req.body.email }).select('+password');
    if (!user || !(await user.comparePassword(req.body.password))) {
      throw new AppError(401, 'Incorrect email or password', 'INVALID_CREDENTIALS');
    }
    res.json({ token: signToken(user), user });
  }),
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await User.findById(req.user.id);
    if (!user) throw new AppError(401, 'Account no longer exists', 'UNAUTHENTICATED');
    res.json({ user });
  }),
);

export default router;
