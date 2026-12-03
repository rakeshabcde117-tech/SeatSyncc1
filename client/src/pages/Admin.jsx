import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useToast } from '../components/Toast.jsx';
import { dateTime, money } from '../format.js';

const DEFAULT_LAYOUT = {
  rows: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K'],
  cols: 14,
  aisles: [3, 11],
  tiers: [
    { name: 'Classic', rows: ['A', 'B', 'C'], price: 180 },
    { name: 'Prime', rows: ['D', 'E', 'F', 'G', 'H'], price: 280 },
    { name: 'Recliner', rows: ['J', 'K'], price: 450 },
  ],
};

const GUARDRAILS = [
  ['hold_conflicts', 'Hold conflicts', 'Requests that lost the Redis lock race'],
  ['double_bookings_prevented', 'Caught at commit', 'Blocked by the Mongo conditional write / unique index'],
  ['idempotent_replays', 'Idempotent replays', 'Duplicate payment requests answered without charging'],
  ['holds_expired', 'Holds expired', 'Seats auto-released after the TTL'],
  ['payments_failed', 'Payments failed', 'Declines, seats kept for retry'],
  ['cancellations', 'Cancellations', 'Confirmed bookings refunded'],
];

function toLocalInput(date) {
  const d = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
}

export default function Admin() {
  const toast = useToast();
  const [stats, setStats] = useState(null);
  const [movies, setMovies] = useState([]);
  const tomorrow = new Date(Date.now() + 24 * 3600_000);
  tomorrow.setMinutes(0, 0, 0);
  const [showForm, setShowForm] = useState({ movieId: '', screen: 'Audi 1', startsAt: toLocalInput(tomorrow) });
  const [movieForm, setMovieForm] = useState({ title: '', durationMin: 120, language: 'English', certificate: 'UA', genres: '', description: '' });

  const load = useCallback(async () => {
    try {
      const [s, m] = await Promise.all([api('/admin/stats'), api('/movies')]);
      setStats(s);
      setMovies(m.movies);
      setShowForm((f) => (f.movieId || !m.movies[0] ? f : { ...f, movieId: m.movies[0]._id }));
    } catch (e) {
      toast(e.message, 'error');
    }
  }, [toast]);

  useEffect(() => {
    load();
    const id = setInterval(load, 10_000); // lightweight live dashboard
    return () => clearInterval(id);
  }, [load]);

  const createShow = async (e) => {
    e.preventDefault();
    try {
      await api('/shows', {
        method: 'POST',
        body: { movieId: showForm.movieId, screen: showForm.screen, startsAt: new Date(showForm.startsAt).toISOString(), layout: DEFAULT_LAYOUT },
      });
      toast('Show scheduled', 'success');
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  const createMovie = async (e) => {
    e.preventDefault();
    try {
      await api('/movies', {
        method: 'POST',
        body: {
          ...movieForm,
          durationMin: Number(movieForm.durationMin),
          genres: movieForm.genres.split(',').map((g) => g.trim()).filter(Boolean),
        },
      });
      toast('Movie added', 'success');
      setMovieForm((f) => ({ ...f, title: '', description: '', genres: '' }));
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  if (!stats) return <main className="page"><div className="skeleton-list" aria-busy="true" /></main>;

  return (
    <main className="page admin">
      <h1>Control room</h1>

      <section className="stat-grid">
        <div className="stat">
          <span>Revenue</span>
          <strong>{money(stats.revenue)}</strong>
        </div>
        <div className="stat">
          <span>Seats sold</span>
          <strong>{stats.seatsSold}</strong>
        </div>
        <div className="stat">
          <span>Confirmed</span>
          <strong>{stats.bookings.CONFIRMED ?? 0}</strong>
        </div>
        <div className="stat">
          <span>On hold now</span>
          <strong>{stats.bookings.PENDING ?? 0}</strong>
        </div>
      </section>

      <h2>Concurrency guardrails</h2>
      <section className="guard-grid">
        {GUARDRAILS.map(([key, label, hint]) => (
          <div key={key} className="guard">
            <strong>{stats.metrics[key]}</strong>
            <span>{label}</span>
            <small className="muted">{hint}</small>
          </div>
        ))}
      </section>

      <h2>Upcoming occupancy</h2>
      <section className="card occupancy">
        {stats.occupancy.length === 0 && <p className="muted">No upcoming shows.</p>}
        {stats.occupancy.map((o) => (
          <div key={o.showId} className="occ">
            <div className="occ__label">
              <strong>{o.title}</strong>
              <span className="muted small">
                {dateTime(o.startsAt)} · {o.screen}
              </span>
            </div>
            <div className="occ__bar" aria-label={`${o.pct}% booked`}>
              <span style={{ width: `${o.pct}%` }} />
            </div>
            <span className="occ__pct">
              {o.booked}/{o.total}
            </span>
          </div>
        ))}
      </section>

      <div className="admin-forms">
        <form className="card stack" onSubmit={createShow}>
          <h2>Schedule a show</h2>
          <label>
            Movie
            <select value={showForm.movieId} onChange={(e) => setShowForm({ ...showForm, movieId: e.target.value })} required>
              {movies.map((m) => (
                <option key={m._id} value={m._id}>
                  {m.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Screen
            <input value={showForm.screen} onChange={(e) => setShowForm({ ...showForm, screen: e.target.value })} required />
          </label>
          <label>
            Starts at
            <input type="datetime-local" value={showForm.startsAt} onChange={(e) => setShowForm({ ...showForm, startsAt: e.target.value })} required />
          </label>
          <p className="small muted">Uses the standard 10 × 14 layout with Classic / Prime / Recliner tiers.</p>
          <button className="btn">Create show</button>
        </form>

        <form className="card stack" onSubmit={createMovie}>
          <h2>Add a movie</h2>
          <label>
            Title
            <input value={movieForm.title} onChange={(e) => setMovieForm({ ...movieForm, title: e.target.value })} required />
          </label>
          <div className="form-row">
            <label>
              Minutes
              <input type="number" min="1" max="600" value={movieForm.durationMin} onChange={(e) => setMovieForm({ ...movieForm, durationMin: e.target.value })} required />
            </label>
            <label>
              Certificate
              <select value={movieForm.certificate} onChange={(e) => setMovieForm({ ...movieForm, certificate: e.target.value })}>
                <option>U</option>
                <option>UA</option>
                <option>A</option>
              </select>
            </label>
          </div>
          <label>
            Language
            <input value={movieForm.language} onChange={(e) => setMovieForm({ ...movieForm, language: e.target.value })} />
          </label>
          <label>
            Genres (comma separated)
            <input value={movieForm.genres} onChange={(e) => setMovieForm({ ...movieForm, genres: e.target.value })} />
          </label>
          <label>
            Description
            <textarea rows="3" value={movieForm.description} onChange={(e) => setMovieForm({ ...movieForm, description: e.target.value })} />
          </label>
          <button className="btn">Add movie</button>
        </form>
      </div>
    </main>
  );
}
