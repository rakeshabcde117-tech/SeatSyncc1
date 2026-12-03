import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth.jsx';
import Navbar from './components/Navbar.jsx';
import Admin from './pages/Admin.jsx';
import Bookings from './pages/Bookings.jsx';
import Checkout from './pages/Checkout.jsx';
import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import ShowPage from './pages/ShowPage.jsx';

function RequireAuth({ children, role }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <main className="page"><div className="skeleton-list" aria-busy="true" /></main>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (role && user.role !== role) return <Navigate to="/" replace />;
  return children;
}

function NotFound() {
  return (
    <main className="page page--narrow center stack">
      <h1>Lost in the dark</h1>
      <p className="muted">That page doesn't exist.</p>
      <Link className="btn" to="/">
        Back to movies
      </Link>
    </main>
  );
}

export default function App() {
  return (
    <>
      <Navbar />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/shows/:showId" element={<ShowPage />} />
        <Route path="/checkout/:bookingId" element={<RequireAuth><Checkout /></RequireAuth>} />
        <Route path="/bookings" element={<RequireAuth><Bookings /></RequireAuth>} />
        <Route path="/admin" element={<RequireAuth role="admin"><Admin /></RequireAuth>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <footer className="footer muted small">SeatSync · built with Node, Redis, MongoDB & React</footer>
    </>
  );
}
