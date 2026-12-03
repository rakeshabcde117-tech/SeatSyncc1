import { useEffect, useRef, useState } from 'react';

export default function Countdown({ until, onExpire }) {
  const target = new Date(until).getTime();
  const [left, setLeft] = useState(() => Math.max(0, target - Date.now()));
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    let fired = false;
    const tick = () => {
      const ms = Math.max(0, target - Date.now());
      setLeft(ms);
      if (ms === 0 && !fired) {
        fired = true;
        onExpireRef.current?.();
      }
      return ms;
    };
    if (tick() === 0) return undefined;
    const id = setInterval(() => {
      if (tick() === 0) clearInterval(id);
    }, 250);
    return () => clearInterval(id);
  }, [target]);

  const sec = Math.ceil(left / 1000);
  const mm = String(Math.floor(sec / 60)).padStart(2, '0');
  const ss = String(sec % 60).padStart(2, '0');

  return (
    <span className={`countdown ${sec <= 60 ? 'countdown--urgent' : ''}`} aria-label={`${sec} seconds left`}>
      {mm}:{ss}
    </span>
  );
}
