import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';

export default function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <header className="nav">
      <Link to="/" className="brand" aria-label="SeatSync home">
        <span className="brand__mark" aria-hidden="true" />
        <span>
          Seat<b>Sync</b>
        </span>
      </Link>
      <nav className="nav__links">
        <NavLink to="/" end>
          Now showing
        </NavLink>
        {user && <NavLink to="/bookings">My tickets</NavLink>}
        {user?.role === 'admin' && <NavLink to="/admin">Admin</NavLink>}
      </nav>
      <div className="nav__user">
        {user ? (
          <>
            <span className="nav__name">{user.name}</span>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => {
                logout();
                navigate('/');
              }}
            >
              Log out
            </button>
          </>
        ) : (
          <Link to="/login" className="btn btn--sm">
            Sign in
          </Link>
        )}
      </div>
    </header>
  );
}
