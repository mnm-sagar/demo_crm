import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import ErrorBanner from '../components/ErrorBanner';
import { IconLogoMark } from '../components/icons';
import { isSubscriptionActive } from '../utils/format';
import { ROLES } from '../utils/constants';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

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
        navigate('/admin/plans', { replace: true });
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
    <div className="auth-page">
      <form className="auth-card" onSubmit={handleSubmit}>
        <Link to="/" className="brand-mark auth-card-brand">
          <IconLogoMark size={22} />
          <span>Warrgyizmorsch</span>
        </Link>
        <h1>Log in</h1>
        <ErrorBanner error={error} />

        <label>
          Email
          <input type="email" name="email" required value={form.email} onChange={handleChange} autoFocus />
        </label>

        <label>
          Password
          <input type="password" name="password" required value={form.password} onChange={handleChange} />
        </label>

        <button type="submit" disabled={submitting}>
          {submitting ? 'Logging in…' : 'Log in'}
        </button>

        <p className="auth-switch">
          Need a company account? <Link to="/pricing">Register</Link>
        </p>
      </form>
    </div>
  );
}
