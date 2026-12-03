import { dateTime, money } from '../format.js';
import Poster from './Poster.jsx';

const STATUS_TEXT = {
  PENDING: 'Awaiting payment',
  CONFIRMED: 'Confirmed',
  CANCELLED: 'Cancelled',
  EXPIRED: 'Hold expired',
  FAILED: 'Refunded',
};

export default function Ticket({ booking, children }) {
  const show = booking.show;
  const movie = show?.movie ?? { title: 'Unknown show', certificate: '' };

  return (
    <article className={`ticket ticket--${booking.status.toLowerCase()}`}>
      <div className="ticket__main">
        <Poster movie={movie} size="sm" />
        <div className="ticket__info">
          <span className={`chip chip--${booking.status.toLowerCase()}`}>{STATUS_TEXT[booking.status]}</span>
          <h3>{movie.title}</h3>
          {show && (
            <p className="muted">
              {dateTime(show.startsAt)} · {show.screen}
            </p>
          )}
          <p className="ticket__seats">
            {booking.seats.map((s) => (
              <span key={s} className="seat-tag">
                {s}
              </span>
            ))}
          </p>
          {children && <div className="ticket__actions">{children}</div>}
        </div>
      </div>
      <div className="ticket__stub">
        <span className="muted small">Total</span>
        <strong>{money(booking.amount)}</strong>
        {booking.ticketCode && (
          <>
            <span className="muted small">Ticket</span>
            <code className="ticket__code">{booking.ticketCode}</code>
          </>
        )}
      </div>
    </article>
  );
}
