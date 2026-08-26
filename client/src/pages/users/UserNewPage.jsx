import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usersApi } from '../../api/users';
import ErrorBanner from '../../components/ErrorBanner';

// POST /api/users always creates a TENANT_USER — there is no role field to
// send (see server/src/validators/user.validator.js); this form matches
// that exactly.
export default function UserNewPage() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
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
      const data = await usersApi.create(form);
      navigate(`/users/${data.user._id}`, { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="page-narrow">
      <h1>New User</h1>
      <form className="card form" onSubmit={handleSubmit}>
        <ErrorBanner error={error} />
        <label>
          Name *
          <input name="name" required value={form.name} onChange={handleChange} />
        </label>
        <label>
          Email *
          <input type="email" name="email" required value={form.email} onChange={handleChange} />
        </label>
        <label>
          Password *
          <input
            type="password"
            name="password"
            required
            minLength={8}
            value={form.password}
            onChange={handleChange}
          />
        </label>
        <div className="form-actions">
          <button type="submit" disabled={submitting}>
            {submitting ? 'Creating…' : 'Create User'}
          </button>
          <button type="button" className="secondary" onClick={() => navigate('/users')}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
