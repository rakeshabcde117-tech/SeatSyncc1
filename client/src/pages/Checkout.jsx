import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, newIdempotencyKey } from '../api.js';
import Countdown from '../components/Countdown.jsx';
import Ticket from '../components/Ticket.jsx';
import { useToast } from '../components/Toast.jsx';
import { money } from '../format.js';

export default function Checkout() {
  const { bookingId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();

  const [booking, setBooking] = useState(null);
  const [error, setError] = useState(null);
  const [paying, setPaying] = useState(false);
  const [failNext, setFailNext] = useState(false);
  const [canRetry, setCanRetry] = useState(false);
  const [lab, setLab] = useState(null);

  // One key per payment *attempt*. A network retry reuses it, so the server
  // replays the original result instead of charging again.
  const keyRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const { booking: b } = await api(`/bookings/${bookingId}`);
      setBooking(b);
    } catch (e) {
      setError(e.message);
    }
  }, [bookingId]);

  useEffect(() => {
    load();
  }, [load]);

  const onExpire = useCallback(() => {
    setBooking((b) => (b && b.status === 'PENDING' ? { ...b, status: 'EXPIRED' } : b));
  }, []);

  const pay = async () => {
    if (!keyRef.current) keyRef.current = newIdempotencyKey();
    setPaying(true);
    setCanRetry(false);
    try {
      const { data, headers } = await api(`/bookings/${bookingId}/pay`, {
        method: 'POST',
        body: { simulate: failNext ? 'fail' : 'success' },
        headers: { 'Idempotency-Key': keyRef.current },
        withHeaders: true,
      });
      keyRef.current = null;
      setBooking(data.booking);
      toast(headers.get('Idempotent-Replayed') ? 'Payment already processed (replayed safely)' : 'Payment successful. Enjoy the show!', 'success');
    } catch (e) {
      if (e.status === 0) {
        setCanRetry(true); // keep the same key for the retry
      } else {
        keyRef.current = null;
        if (e.code === 'HOLD_EXPIRED') setBooking((b) => ({ ...b, status: 'EXPIRED' }));
        if (e.code === 'SEATS_UNAVAILABLE' || e.code === 'BOOKING_NOT_PAYABLE') load();
      }
      toast(e.message, 'error');
    } finally {
      setPaying(false);
    }
  };

  /** Demo for interviews: fire the same payment 3x in parallel with ONE key. */
  const runLab = async () => {
    const key = newIdempotencyKey();
    setLab({ running: true, results: [] });
    const attempts = await Promise.allSettled(
      [1, 2, 3].map(() =>
        api(`/bookings/${bookingId}/pay`, {
          method: 'POST',
          body: { simulate: 'success' },
          headers: { 'Idempotency-Key': key },
          withHeaders: true,
        }),
      ),
    );
    const results = attempts.map((a, i) =>
      a.status === 'fulfilled'
        ? { n: i + 1, status: 200, note: a.value.headers.get('Idempotent-Replayed') ? 'replayed, not charged' : 'charged', paymentId: a.value.data.booking.payment?.id }
        : { n: i + 1, status: a.reason.status, note: a.reason.code },
    );
    // A late retry with the same key, after the first finished:
    try {
      const late = await api(`/bookings/${bookingId}/pay`, {
        method: 'POST',
        body: { simulate: 'success' },
        headers: { 'Idempotency-Key': key },
        withHeaders: true,
      });
      results.push({ n: 4, status: 200, note: late.headers.get('Idempotent-Replayed') ? 'late retry → replayed' : 'late retry', paymentId: late.data.booking.payment?.id });
    } catch (e) {
      results.push({ n: 4, status: e.status, note: e.code });
    }
    const charges = new Set(results.map((r) => r.paymentId).filter(Boolean)).size;
    setLab({ running: false, results, charges });
    load();
  };

  const releaseHold = async () => {
    try {
      await api(`/bookings/${bookingId}/cancel`, { method: 'POST' });
      toast('Seats released', 'info');
      navigate(`/shows/${booking.show._id}`);
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  if (error) return <main className="page page--narrow"><div className="alert alert--error">{error}</div></main>;
  if (!booking) return <main className="page page--narrow"><div className="skeleton-list" aria-busy="true" /></main>;

  const showLink = booking.show ? `/shows/${booking.show._id}` : '/';

  return (
    <main className="page page--narrow checkout">
      {booking.status === 'PENDING' && (
        <>
          <div className="checkout__head">
            <h1>Checkout</h1>
            <div className="checkout__timer">
              <span className="small muted">Seats held for</span>
              <Countdown until={booking.expiresAt} onExpire={onExpire} />
            </div>
          </div>

          <Ticket booking={booking} />

          <section className="card pay">
            <div className="pay__row">
              <span>Amount payable</span>
              <strong>{money(booking.amount)}</strong>
            </div>
            <label className="toggle">
              <input type="checkbox" checked={failNext} onChange={(e) => setFailNext(e.target.checked)} />
              <span>Simulate a declined card (your seats stay held so you can retry)</span>
            </label>
            <button type="button" className="btn btn--block btn--lg" disabled={paying} onClick={pay}>
              {paying ? 'Processing…' : canRetry ? 'Retry payment safely' : `Pay ${money(booking.amount)}`}
            </button>
            <button type="button" className="link-btn" onClick={releaseHold}>
              Release seats and go back
            </button>
          </section>

          <details className="card lab">
            <summary>Concurrency lab: try to double-charge</summary>
            <p className="muted small">
              Sends the same payment 3 times in parallel plus one late retry, all with one Idempotency-Key. The server charges
              once; the rest get 409 (in progress) or a replay of the first result.
            </p>
            <button type="button" className="btn btn--ghost btn--sm" disabled={lab?.running} onClick={runLab}>
              {lab?.running ? 'Firing…' : 'Fire duplicate payments'}
            </button>
          </details>
        </>
      )}

      {booking.status === 'CONFIRMED' && (
        <>
          <div className="success-head">
            <span className="success-head__icon" aria-hidden="true">✓</span>
            <h1>You're in!</h1>
            <p className="muted">Show this code at the entrance.</p>
          </div>
          <Ticket booking={booking} />
          <div className="row-actions">
            <Link to="/bookings" className="btn">
              My tickets
            </Link>
            <Link to="/" className="btn btn--ghost">
              Book another
            </Link>
          </div>
        </>
      )}

      {['EXPIRED', 'CANCELLED', 'FAILED'].includes(booking.status) && (
        <div className="card center stack">
          <h1>
            {booking.status === 'EXPIRED' && 'Your hold expired'}
            {booking.status === 'CANCELLED' && 'Booking cancelled'}
            {booking.status === 'FAILED' && 'Seats were taken'}
          </h1>
          <p className="muted">
            {booking.status === 'EXPIRED' && 'The seats went back on sale. Pick them again if they are still free.'}
            {booking.status === 'CANCELLED' && 'These seats have been released.'}
            {booking.status === 'FAILED' && 'Someone completed payment a moment earlier. Your payment was refunded automatically.'}
          </p>
          <Link className="btn" to={showLink}>
            Choose seats again
          </Link>
        </div>
      )}

      {lab?.results?.length > 0 && (
        <section className="card lab-results">
          <h3>Lab results</h3>
          <ul>
            {lab.results.map((r) => (
              <li key={r.n}>
                <code>#{r.n}</code> <span className={`status status--${r.status === 200 ? 'ok' : 'warn'}`}>{r.status}</span> {r.note}
              </li>
            ))}
          </ul>
          <p>
            Distinct charges: <strong>{lab.charges}</strong> {lab.charges === 1 ? '✓ exactly once' : ''}
          </p>
        </section>
      )}
    </main>
  );
}
