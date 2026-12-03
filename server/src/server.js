import http from 'node:http';
import mongoose from 'mongoose';
import { env } from './config/env.js';
import { connectDB } from './config/db.js';
import { redis, sub } from './config/redis.js';
import { logger } from './lib/logger.js';
import { initEventBridge } from './lib/events.js';
import { createApp } from './app.js';
import { createSocketServer } from './socket.js';
import { startExpirySweeper } from './jobs/expirySweeper.js';

async function main() {
  await connectDB();
  await redis.ping();

  const app = createApp();
  const server = http.createServer(app);
  const io = createSocketServer(server);
  await initEventBridge(io);
  const stopSweeper = startExpirySweeper();

  server.listen(env.PORT, () => logger.info('SeatSync API listening', { port: env.PORT, env: env.NODE_ENV }));

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutting down gracefully', { signal });

    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10_000).unref();

    stopSweeper();
    await new Promise((resolve) => io.close(() => resolve())); // also closes the HTTP server
    await Promise.allSettled([mongoose.disconnect(), redis.quit(), sub.quit()]);
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

process.on('unhandledRejection', (reason) => logger.error('Unhandled rejection', { reason: String(reason?.stack ?? reason) }));

main().catch((err) => {
  logger.error('Fatal startup error', { err: err.stack });
  process.exit(1);
});
