import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import Button from '../components/Button';
import ErrorBanner from '../components/ErrorBanner';
import FullPageSpinner from '../components/FullPageSpinner';
import RequiredMark from '../components/RequiredMark';
import { IconCheck, IconLogoMark, IconShield } from '../components/icons';
import { isSubscriptionActive } from '../utils/format';
import { ROLES } from '../utils/constants';

const TRUST_POINTS = [
  'Every request is scoped server-side to your tenant — never trusted from the client.',
  'Feature access is re-checked on the backend on every request, not just hidden in the UI.',
  'Payments only activate a subscription after a real signature is verified.',
];

export default function LoginPage() {
  const { login, isAuthenticated, isBootstrapping } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Already logged in (fresh login, or a restored session) — don't show the
  // login form again, send them straight to their app home. "/" itself
  // already knows how to route a logged-in visitor (Super Admin -> plans,
  // everyone else -> dashboard), so redirecting here just reuses that
  // instead of duplicating the role check.
  if (isBootstrapping) {
    return <FullPageSpinner />;
  }
  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  function handleChange(e) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const me = await login(form.email, form.password);
      if (me.user.role === ROLES.SUPER_ADMIN) {
        navigate('/admin', { replace: true });
      } else if (me.user.role === ROLES.TENANT_OWNER && !isSubscriptionActive(me.subscription)) {
        // Owner registered but never finished payment (or it lapsed) —
        // send them straight back to the payment step.
        navigate('/payment', { replace: true });
      } else {
        navigate('/dashboard', { replace: true });
      }
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-split">
      <div className="auth-split-brand">
        <Link to="/" className="brand-mark auth-split-brand-mark">
          <IconLogoMark size={22} />
          <span>Warrgyizmorsch</span>
        </Link>

        <div className="auth-split-brand-body">
          <div className="auth-split-brand-icon">
            <IconShield size={28} strokeWidth={1.5} />
          </div>
          <h1>Welcome back.</h1>
          <p>Pick up right where you left off — your leads, your team, and your plan are all still here.</p>

          <ul className="auth-split-trust-list">
            {TRUST_POINTS.map((point) => (
              <li key={point}>
                <IconCheck size={15} strokeWidth={2.25} />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <div className="auth-split-form-side">
        <form className="auth-card auth-split-card" onSubmit={handleSubmit}>
          <Link to="/" className="brand-mark auth-split-card-mobile-brand">
            <IconLogoMark size={20} />
            <span>Warrgyizmorsch</span>
          </Link>
          <h2>Log in</h2>
          <p className="muted auth-split-card-subtitle">Enter your details to access your workspace.</p>

          <ErrorBanner error={error} />

          <label>
            <span>
              Email
              <RequiredMark />
            </span>
            <input
              type="email"
              name="email"
              required
              value={form.email}
              onChange={handleChange}
              autoFocus
              autoComplete="email"
            />
          </label>

          <label>
            <span>
              Password
              <RequiredMark />
            </span>
            <input
              type="password"
              name="password"
              required
              value={form.password}
              onChange={handleChange}
              autoComplete="current-password"
            />
          </label>

          <Button type="submit" block loading={submitting}>
            Log in
          </Button>

          <p className="auth-switch">
            Need a company account? <Link to="/pricing">Register</Link>
          </p>
        </form>
      </div>
    </div>
  );
}
