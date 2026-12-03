import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useShowSocket } from '../socket.js';
import Countdown from '../components/Countdown.jsx';
import Poster from '../components/Poster.jsx';
import SeatMap from '../components/SeatMap.jsx';
import { useToast } from '../components/Toast.jsx';
import { dateTime, money, runtime } from '../format.js';

const add = (set, items) => new Set([...set, ...items]);
const remove = (set, items) => {
  const next = new Set(set);
  items.forEach((i) => next.delete(i));
  return next;
};

export default function ShowPage() {
  const { showId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();

  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [booked, setBooked] = useState(new Set());
  const [held, setHeld] = useState(new Set());
  const [selected, setSelected] = useState(new Set());
  const [flash, setFlash] = useState(new Set());
  const [bestCount, setBestCount] = useState(2);
  const [busy, setBusy] = useState(false);

  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const holdingRef = useRef(new Set()); // seats we're holding right now (ignore our own "held" echo)
  const initialised = useRef(false);

  const load = useCallback(async () => {
    try {
      const d = await api(`/shows/${showId}/seats`);
      setData(d);
      setBooked(new Set(d.booked));
      setHeld(new Set(d.held));
      if (!initialised.current) {
        setSelected(new Set(d.heldByMe));
        initialised.current = true;
      } else {
        const unavailable = new Set([...d.booked, ...d.held]);
        setSelected((prev) => new Set([...prev].filter((s) => !unavailable.has(s))));
      }
    } catch (e) {
      setError(e.message);
    }
  }, [showId]);

  useEffect(() => {
    initialised.current = false;
    load();
  }, [load, user?._id]);

  const flashSeats = useCallback((seats) => {
    setFlash((f) => add(f, seats));
    setTimeout(() => setFlash((f) => remove(f, seats)), 900);
  }, []);

  const onUpdate = useCallback(
    (event) => {
      const seats = event.type === 'held' ? event.seats.filter((s) => !holdingRef.current.has(s)) : event.seats;
      if (!seats.length) return;

      if (event.type === 'held' || event.type === 'booked') {
        const lost = seats.filter((s) => selectedRef.current.has(s));
        if (lost.length) {
          toast(`${lost.join(', ')} just got taken by someone else`, 'warn');
          setSelected((prev) => remove(prev, lost));
        }
      }
      if (event.type === 'held') setHeld((h) => add(h, seats));
      if (event.type === 'released') setHeld((h) => remove(h, seats));
      if (event.type === 'booked') {
        setBooked((b) => add(b, seats));
        setHeld((h) => remove(h, seats));
      }
      flashSeats(seats);
    },
    [flashSeats, toast],
  );

  const live = useShowSocket(showId, { onUpdate, onResync: load });

  const toggle = useCallback(
    (id) => {
      const max = data?.rules.maxSeats ?? 8;
      const current = selectedRef.current;
      if (!current.has(id) && current.size >= max) {
        toast(`You can pick up to ${max} seats`, 'warn');
        return;
      }
      setSelected((prev) => (prev.has(id) ? remove(prev, [id]) : add(prev, [id])));
    },
    [data, toast],
  );

  const pickBest = async () => {
    try {
      const { seats } = await api(`/shows/${showId}/best-seats?count=${bestCount}`);
      if (!seats.length) toast(`No ${bestCount} seats together right now. Try fewer.`, 'warn');
      else {
        setSelected(new Set(seats));
        flashSeats(seats);
      }
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const hold = async () => {
    if (!user) {
      navigate('/login', { state: { from: location.pathname } });
      return;
    }
    const seats = [...selected];
    holdingRef.current = new Set(seats);
    setBusy(true);
    try {
      const { booking } = await api(`/shows/${showId}/holds`, { method: 'POST', body: { seats } });
      navigate(`/checkout/${booking._id}`);
    } catch (e) {
      holdingRef.current = new Set();
      toast(e.message, 'error');
      if (e.details?.seats?.length) {
        setHeld((h) => add(h, e.details.seats));
        setSelected((prev) => remove(prev, e.details.seats));
        flashSeats(e.details.seats);
      }
    } finally {
      setBusy(false);
    }
  };

  const summary = useMemo(() => {
    if (!data) return { lines: [], total: 0 };
    const { tiers } = data.show.layout;
    const lines = tiers
      .map((t) => ({ ...t, seats: [...selected].filter((s) => t.rows.includes(s.replace(/\d+$/, ''))) }))
      .filter((t) => t.seats.length);
    return { lines, total: lines.reduce((sum, t) => sum + t.price * t.seats.length, 0) };
  }, [data, selected]);

  if (error) return <main className="page"><div className="alert alert--error">{error}</div></main>;
  if (!data) return <main className="page"><div className="skeleton-list" aria-busy="true" /></main>;

  const { show, activeHold } = data;

  return (
    <main className="page show-page">
      <header className="show-head">
        <Poster movie={show.movie} size="sm" />
        <div className="show-head__info">
          <Link to="/" className="muted small">
            ← All movies
          </Link>
          <h1>{show.movie.title}</h1>
          <p className="muted">
            {dateTime(show.startsAt)} · {show.screen} · {runtime(show.movie.durationMin)} · {show.movie.certificate}
          </p>
        </div>
        <span className={`live ${live ? 'live--on' : ''}`}>{live ? 'Live' : 'Reconnecting…'}</span>
      </header>

      {activeHold && (
        <div className="alert alert--info hold-banner">
          <span>
            You're holding <strong>{activeHold.seats.join(', ')}</strong> · expires in{' '}
            <Countdown until={activeHold.expiresAt} onExpire={load} />
          </span>
          <Link className="btn btn--sm" to={`/checkout/${activeHold._id}`}>
            Resume checkout
          </Link>
        </div>
      )}

      <div className="show-layout">
        <section className="card">
          <SeatMap layout={show.layout} booked={booked} held={held} selected={selected} flash={flash} onToggle={toggle} />
        </section>

        <aside className="card summary">
          <h2>Your seats</h2>

          <div className="best">
            <span className="small muted">Best available</span>
            <div className="best__row">
              <div className="stepper" role="group" aria-label="Number of seats">
                <button type="button" onClick={() => setBestCount((c) => Math.max(1, c - 1))} aria-label="Fewer seats">
                  −
                </button>
                <span>{bestCount}</span>
                <button
                  type="button"
                  onClick={() => setBestCount((c) => Math.min(data.rules.maxSeats, c + 1))}
                  aria-label="More seats"
                >
                  +
                </button>
              </div>
              <button type="button" className="btn btn--ghost btn--sm" onClick={pickBest}>
                Pick for me
              </button>
            </div>
          </div>

          {summary.lines.length === 0 ? (
            <p className="muted">Tap seats on the map, or let us pick the best ones together.</p>
          ) : (
            <ul className="summary__lines">
              {summary.lines.map((l) => (
                <li key={l.name}>
                  <div>
                    <strong>{l.name}</strong>
                    <span className="muted small">{l.seats.join(', ')}</span>
                  </div>
                  <span>
                    {l.seats.length} × {money(l.price)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="summary__total">
            <span>Total</span>
            <strong>{money(summary.total)}</strong>
          </div>

          <button type="button" className="btn btn--block" disabled={!selected.size || busy} onClick={hold}>
            {busy ? 'Locking seats…' : user ? `Hold ${selected.size || ''} seat${selected.size === 1 ? '' : 's'}` : 'Sign in to book'}
          </button>
          <p className="small muted center">
            Seats are held for {Math.round(data.rules.holdTtlSec / 60)} minutes while you pay.
          </p>
        </aside>
      </div>
    </main>
  );
}
