import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import OnboardingLayout from '../layouts/OnboardingLayout';
import ErrorBanner from '../components/ErrorBanner';
import { formatMoney } from '../utils/format';

/**
 * Step 2 of the sign-up wizard. Only collects company/owner/password — the
 * plan is chosen on /pricing and carried here via router state
 * (CLAUDE.md Part A #2). Router state doesn't survive a hard reload (this
 * app keeps everything in-memory by design), so landing here without a
 * selection sends the visitor back to /pricing rather than guessing.
 */
export default function RegisterPage() {
  const { registerCompany } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const selectedPlanId = location.state?.planId;
  const selectedPlan = location.state?.plan;

  const [form, setForm] = useState({ companyName: '', ownerName: '', ownerEmail: '', password: '' });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  if (!selectedPlanId) {
    return <Navigate to="/pricing" replace />;
  }

  function handleChange(e) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await registerCompany({ ...form, planId: selectedPlanId });
      navigate('/payment', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <OnboardingLayout step="details">
      <form className="auth-card auth-card-wide" onSubmit={handleSubmit}>
        <h1>Your company details</h1>

        {selectedPlan && (
          <div className="selected-plan-summary">
            <span>
              Selected plan: <strong>{selectedPlan.name}</strong>
            </span>
            <span className="muted">
              {formatMoney(selectedPlan.price, selectedPlan.currency)} / {selectedPlan.validityDays} days
            </span>
            <Link to="/pricing" className="link-button">
              Change
            </Link>
          </div>
        )}

        <ErrorBanner error={error} />

        <label>
          Company name
          <input name="companyName" required value={form.companyName} onChange={handleChange} autoFocus />
        </label>

        <label>
          Your name
          <input name="ownerName" required value={form.ownerName} onChange={handleChange} />
        </label>

        <label>
          Your email
          <input type="email" name="ownerEmail" required value={form.ownerEmail} onChange={handleChange} />
        </label>

        <label>
          Password
          <input
            type="password"
            name="password"
            required
            minLength={8}
            value={form.password}
            onChange={handleChange}
          />
        </label>

        <button type="submit" disabled={submitting}>
          {submitting ? 'Creating account…' : 'Continue to payment'}
        </button>

        <p className="auth-switch">
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </form>
    </OnboardingLayout>
  );
}
