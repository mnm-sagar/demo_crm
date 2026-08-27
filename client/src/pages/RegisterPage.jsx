import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import OnboardingLayout from '../layouts/OnboardingLayout';
import Button, { buttonClass } from '../components/Button';
import ErrorBanner from '../components/ErrorBanner';
import RequiredMark from '../components/RequiredMark';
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
            <Link to="/pricing" className={buttonClass({ variant: 'link' })}>
              Change
            </Link>
          </div>
        )}

        <ErrorBanner error={error} />

        <label>
          <span>
            Company name
            <RequiredMark />
          </span>
          <input name="companyName" required value={form.companyName} onChange={handleChange} autoFocus />
        </label>

        <label>
          <span>
            Your name
            <RequiredMark />
          </span>
          <input name="ownerName" required value={form.ownerName} onChange={handleChange} autoComplete="name" />
        </label>

        <label>
          <span>
            Your email
            <RequiredMark />
          </span>
          <input
            type="email"
            name="ownerEmail"
            required
            value={form.ownerEmail}
            onChange={handleChange}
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
            minLength={8}
            value={form.password}
            onChange={handleChange}
            autoComplete="new-password"
            aria-describedby="register-password-hint"
          />
          <span className="field-hint" id="register-password-hint">
            At least 8 characters.
          </span>
        </label>

        <Button type="submit" block loading={submitting}>
          Continue to payment
        </Button>

        <p className="auth-switch">
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </form>
    </OnboardingLayout>
  );
}
