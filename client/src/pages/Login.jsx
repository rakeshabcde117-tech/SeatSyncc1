import { useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth.jsx';

const DEMO = {
  user: { email: 'demo@seatsync.dev', password: 'Demo@1234' },
  admin: { email: 'admin@seatsync.dev', password: 'Admin@1234' },
};

export default function Login() {
  const { user, authenticate } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from ?? '/';

  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={from} replace />;

  const update = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const payload = mode === 'login' ? { email: form.email, password: form.password } : form;
      await authenticate(mode, payload);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page page--narrow">
      <form className="card auth" onSubmit={submit}>
        <h1>{mode === 'login' ? 'Welcome back' : 'Create account'}</h1>
        <p className="muted">{mode === 'login' ? 'Sign in to grab your seats.' : 'It takes ten seconds.'}</p>

        {mode === 'register' && (
          <label>
            Name
            <input name="name" value={form.name} onChange={update} required minLength={2} autoComplete="name" />
          </label>
        )}
        <label>
          Email
          <input name="email" type="email" value={form.email} onChange={update} required autoComplete="email" />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            value={form.password}
            onChange={update}
            required
            minLength={mode === 'register' ? 8 : 1}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          />
        </label>

        {error && <div className="alert alert--error">{error}</div>}

        <button className="btn btn--block" disabled={busy}>
          {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}
        </button>

        <button
          type="button"
          className="link-btn"
          onClick={() => {
            setMode(mode === 'login' ? 'register' : 'login');
            setError(null);
          }}
        >
          {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
        </button>

        {mode === 'login' && (
          <div className="demo-fill">
            <span className="muted small">Demo accounts:</span>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setForm((f) => ({ ...f, ...DEMO.user }))}>
              User
            </button>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setForm((f) => ({ ...f, ...DEMO.admin }))}>
              Admin
            </button>
          </div>
        )}
      </form>
    </main>
  );
}
