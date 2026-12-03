import { hueOf } from '../format.js';

/** Typographic poster generated from the title — no image assets needed. */
export default function Poster({ movie, size = 'md' }) {
  if (movie.posterUrl) {
    return <img className={`poster poster--${size}`} src={movie.posterUrl} alt={`${movie.title} poster`} />;
  }
  const h = hueOf(movie.title);
  const style = {
    background: `radial-gradient(120% 90% at 20% 10%, hsl(${h} 70% 55% / .95), transparent 60%),
      radial-gradient(90% 80% at 90% 100%, hsl(${(h + 50) % 360} 65% 35%), transparent 70%),
      hsl(${(h + 200) % 360} 30% 10%)`,
  };
  return (
    <div className={`poster poster--${size}`} style={style} aria-label={`${movie.title} poster`}>
      <span className="poster__cert">{movie.certificate}</span>
      <span className="poster__title">{movie.title}</span>
    </div>
  );
}
