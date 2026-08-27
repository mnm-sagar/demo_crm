import { useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { usersApi } from '../../api/users';
import Drawer from '../../components/Drawer';
import ErrorBanner from '../../components/ErrorBanner';

// POST /api/users always creates a TENANT_USER — there is no role field to
// send (see server/src/validators/user.validator.js); this form matches
// that exactly.
export default function UserNewPage() {
  const navigate = useNavigate();
  const { refreshUsers } = useOutletContext() ?? {};
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function handleClose() {
    navigate('/users');
  }

  function handleChange(e) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await usersApi.create(form);
      refreshUsers?.();
      navigate('/users', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Drawer title="New User" onClose={handleClose}>
      <form className="form" onSubmit={handleSubmit}>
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
          <button type="button" className="secondary" onClick={handleClose}>
            Cancel
          </button>
        </div>
      </form>
    </Drawer>
  );
}
