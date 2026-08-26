import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { plansApi } from '../api/plans';
import { useAuth } from '../hooks/useAuth';
import ErrorBanner from '../components/ErrorBanner';
import Spinner from '../components/Spinner';
import { formatMoney } from '../utils/format';

export default function RegisterPage() {
  const { registerCompany } = useAuth();
  const navigate = useNavigate();

  const [plans, setPlans] = useState([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansError, setPlansError] = useState(null);

  const [form, setForm] = useState({
    companyName: '',
    ownerName: '',
    ownerEmail: '',
    password: '',
    planId: '',
  });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function loadPlans() {
    setPlansLoading(true);
    setPlansError(null);
    plansApi
      .list()
      .then((data) => {
        setPlans(data.plans);
        if (data.plans.length > 0) {
          setForm((prev) => ({ ...prev, planId: prev.planId || data.plans[0]._id }));
        }
      })
      .catch((err) => setPlansError(err))
      .finally(() => setPlansLoading(false));
  }

  useEffect(loadPlans, []);

  function handleChange(e) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await registerCompany(form);
      navigate('/payment', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <form className="auth-card auth-card-wide" onSubmit={handleSubmit}>
        <h1>Register your company</h1>
        <ErrorBanner error={error} />

        <label>
          Company name
          <input name="companyName" required value={form.companyName} onChange={handleChange} />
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

        <fieldset className="plan-picker">
          <legend>Choose a plan</legend>
          {plansLoading && <Spinner label="Loading plans…" />}
          <ErrorBanner error={plansError} onRetry={loadPlans} />
          {!plansLoading &&
            !plansError &&
            plans.map((plan) => (
              <label key={plan._id} className="plan-option">
                <input
                  type="radio"
                  name="planId"
                  value={plan._id}
                  checked={form.planId === plan._id}
                  onChange={handleChange}
                />
                <span className="plan-option-body">
                  <strong>{plan.name}</strong> — {formatMoney(plan.price, plan.currency)} / {plan.validityDays} days
                  <br />
                  <small>{plan.features.join(', ')}</small>
                </span>
              </label>
            ))}
        </fieldset>

        <button type="submit" disabled={submitting || plansLoading || !form.planId}>
          {submitting ? 'Creating account…' : 'Create account & continue to payment'}
        </button>

        <p className="auth-switch">
          Already have an account? <Link to="/login">Log in</Link>
        </p>
      </form>
    </div>
  );
}
