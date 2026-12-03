import 'dotenv/config';
import { z } from 'zod';

const bool = z
  .enum(['true', 'false'])
  .default('true')
  .transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),

  MONGO_URI: z.string().default('mongodb://localhost:27017/seatsync?directConnection=true'),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
  JWT_EXPIRES_IN: z.string().default('1d'),

  SEAT_HOLD_TTL_SEC: z.coerce.number().int().min(30).max(1800).default(300),
  MAX_SEATS_PER_BOOKING: z.coerce.number().int().min(1).max(20).default(8),
  CANCELLATION_CUTOFF_MIN: z.coerce.number().int().min(0).default(60),
  PAYMENT_DELAY_MS: z.coerce.number().int().min(0).default(150),
  RATE_LIMIT_ENABLED: bool,
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = Object.freeze(parsed.data);
