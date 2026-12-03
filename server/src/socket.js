import { Server } from 'socket.io';
import { env } from './config/env.js';
import { showRoom } from './lib/events.js';

const OBJECT_ID_RE = /^[a-f0-9]{24}$/;

export function createSocketServer(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: env.CLIENT_ORIGIN.split(','), credentials: true },
    // The client uses websocket-only, so no sticky sessions are needed behind a load balancer.
    transports: ['websocket', 'polling'],
  });

  io.on('connection', (socket) => {
    socket.on('show:join', (showId) => {
      if (typeof showId === 'string' && OBJECT_ID_RE.test(showId)) socket.join(showRoom(showId));
    });
    socket.on('show:leave', (showId) => {
      if (typeof showId === 'string') socket.leave(showRoom(showId));
    });
  });

  return io;
}
