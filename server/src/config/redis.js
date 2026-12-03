import Redis from 'ioredis';
import { env } from './env.js';
import { logger } from '../lib/logger.js';

function createClient(name) {
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    retryStrategy: (times) => Math.min(times * 200, 3000),
  });
  client.on('error', (err) => logger.error(`Redis (${name}) error`, { err: err.message }));
  client.on('ready', () => logger.info(`Redis (${name}) ready`));
  return client;
}

/** Commands, Lua scripts, publishing. */
export const redis = createClient('main');

/** A connection in subscribe mode can't run other commands, so it gets its own. */
export const sub = createClient('subscriber');
