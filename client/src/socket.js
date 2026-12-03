import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

let socket;

function getSocket() {
  if (!socket) {
    // Websocket-only => no sticky sessions needed behind the load balancer.
    socket = io({ path: '/socket.io', transports: ['websocket'], reconnectionDelayMax: 5000 });
  }
  return socket;
}

/**
 * Subscribes to live seat updates for a show.
 * `onResync` fires after a reconnect so the page can refetch anything it missed.
 */
export function useShowSocket(showId, { onUpdate, onResync }) {
  const [connected, setConnected] = useState(false);
  const handlers = useRef({ onUpdate, onResync });
  handlers.current = { onUpdate, onResync };

  useEffect(() => {
    if (!showId) return undefined;
    const s = getSocket();
    let firstConnect = true;

    const join = () => {
      setConnected(true);
      s.emit('show:join', showId);
      if (!firstConnect) handlers.current.onResync?.();
      firstConnect = false;
    };
    const drop = () => setConnected(false);
    const update = (event) => {
      if (event.showId === showId) handlers.current.onUpdate?.(event);
    };

    s.on('connect', join);
    s.on('disconnect', drop);
    s.on('seats:update', update);
    if (s.connected) join();

    return () => {
      s.emit('show:leave', showId);
      s.off('connect', join);
      s.off('disconnect', drop);
      s.off('seats:update', update);
    };
  }, [showId]);

  return connected;
}
