import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import Poster from '../components/Poster.jsx';
import { dayOf, groupBy, money, runtime, timeOf } from '../format.js';

function Showtimes({ shows }) {
  if (!shows.length) return <p className="muted">No upcoming shows.</p>;
  const byDay = groupBy(shows, (s) => dayOf(s.startsAt));
  return (
    <div className="showtimes">
      {[...byDay].map(([day, list]) => (
        <div key={day} className="showtimes__day">
          <span className="showtimes__label">{day}</span>
          <div className="showtimes__chips">
            {list.map((s) => {
              const fill = 1 - s.seatsLeft / s.totalSeats;
              const tone = s.seatsLeft === 0 ? 'full' : fill > 0.75 ? 'hot' : 'ok';
              return (
                <Link
                  key={s._id}
                  to={`/shows/${s._id}`}
                  className={`time-chip time-chip--${tone}`}
                  aria-disabled={s.seatsLeft === 0}
                  title={`${s.screen} · from ${money(s.priceFrom)}`}
                >
                  <strong>{timeOf(s.startsAt)}</strong>
                  <span>{s.seatsLeft === 0 ? 'Sold out' : `${s.seatsLeft} left · ${s.screen}`}</span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Home() {
  const [movies, setMovies] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const ctrl = new AbortController();
    api('/movies', { signal: ctrl.signal })
      .then((d) => setMovies(d.movies))
      .catch((e) => e.name !== 'AbortError' && setError(e.message));
    return () => ctrl.abort();
  }, []);

  return (
    <main className="page">
      <section className="hero">
        <p className="eyebrow">Real-time seat booking</p>
        <h1>
          Every seat, <em>exactly once.</em>
        </h1>
        <p className="hero__sub">
          Watch seats lock and unlock live as other people book. Atomic holds, idempotent payments, zero double bookings.
        </p>
      </section>

      {error && <div className="alert alert--error">{error}</div>}
      {!movies && !error && <div className="skeleton-list" aria-busy="true" />}

      <section className="movie-list">
        {movies?.map((m) => (
          <article key={m._id} className="movie">
            <Poster movie={m} />
            <div className="movie__body">
              <div className="movie__head">
                <h2>{m.title}</h2>
                <p className="muted">
                  {runtime(m.durationMin)} · {m.language} · {m.genres.join(', ')}
                </p>
              </div>
              <p className="movie__desc">{m.description}</p>
              <Showtimes shows={m.shows} />
            </div>
          </article>
        ))}
        {movies?.length === 0 && (
          <div className="empty">
            No movies yet. Run <code>npm run seed</code> in the server folder.
          </div>
        )}
      </section>
    </main>
  );
}
