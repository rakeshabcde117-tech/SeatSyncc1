import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import Ticket from '../components/Ticket.jsx';
import { useToast } from '../components/Toast.jsx';

const FILTERS = [
  ['', 'All'],
  ['CONFIRMED', 'Upcoming & past'],
  ['PENDING', 'Awaiting payment'],
  ['CANCELLED', 'Cancelled'],
];

export default function Bookings() {
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [items, setItems] = useState(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [confirming, setConfirming] = useState(null);

  const load = useCallback(
    async (nextPage = 1) => {
      try {
        const qs = new URLSearchParams({ page: String(nextPage), limit: '10', ...(status && { status }) });
        const d = await api(`/bookings?${qs}`);
        setItems((prev) => (nextPage === 1 ? d.items : [...(prev ?? []), ...d.items]));
        setPage(d.page);
        setPages(d.pages);
      } catch (e) {
        toast(e.message, 'error');
        setItems((prev) => prev ?? []);
      }
    },
    [status, toast],
  );

  useEffect(() => {
    setItems(null);
    load(1);
  }, [load]);

  const cancel = async (id) => {
    if (confirming !== id) {
      setConfirming(id);
      return;
    }
    setConfirming(null);
    try {
      const { booking } = await api(`/bookings/${id}/cancel`, { method: 'POST' });
      setItems((list) => list.map((b) => (b._id === id ? booking : b)));
      toast('Booking cancelled. Refund initiated.', 'success');
    } catch (e) {
      toast(e.message, 'error');
    }
  };

  const now = Date.now();

  return (
    <main className="page page--narrow">
      <h1>My tickets</h1>
      <div className="tabs" role="tablist">
        {FILTERS.map(([value, label]) => (
          <button
            key={value || 'all'}
            type="button"
            role="tab"
            aria-selected={status === value}
            className={status === value ? 'tab tab--active' : 'tab'}
            onClick={() => setStatus(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {!items && <div className="skeleton-list" aria-busy="true" />}
      {items?.length === 0 && (
        <div className="empty">
          No bookings here yet. <Link to="/">Find a show</Link>
        </div>
      )}

      <div className="stack">
        {items?.map((b) => {
          const upcoming = b.show && new Date(b.show.startsAt).getTime() > now;
          const resumable = b.status === 'PENDING' && new Date(b.expiresAt).getTime() > now;
          return (
            <Ticket key={b._id} booking={b}>
              {resumable && (
                <Link className="btn btn--sm" to={`/checkout/${b._id}`}>
                  Resume payment
                </Link>
              )}
              {b.status === 'CONFIRMED' && upcoming && (
                <button type="button" className="btn btn--ghost btn--sm btn--danger" onClick={() => cancel(b._id)}>
                  {confirming === b._id ? 'Tap again to confirm' : 'Cancel booking'}
                </button>
              )}
            </Ticket>
          );
        })}
      </div>

      {items && page < pages && (
        <button type="button" className="btn btn--ghost btn--block" onClick={() => load(page + 1)}>
          Load more
        </button>
      )}
    </main>
  );
}
