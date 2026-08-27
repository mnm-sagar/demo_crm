import { useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { usersApi } from '../../api/users';
import { useAuth } from '../../hooks/useAuth';
import Drawer from '../../components/Drawer';
import ErrorBanner from '../../components/ErrorBanner';
import PermissionMatrix from '../../components/PermissionMatrix';
import { DEFAULT_TENANT_USER_PERMISSIONS, ROLES } from '../../utils/constants';

// POST /api/users always creates a TENANT_USER — there is no role field to
// send (see server/src/validators/user.validator.js); this form matches
// that exactly.
//
// `permissions` pre-selects DEFAULT_TENANT_USER_PERMISSIONS, mirroring the
// backend's own default-on-omit — but the payload sends the array explicitly
// (never omits it) so what the matrix shows and what actually gets saved can
// never drift apart.
//
// ONLY a TENANT_OWNER may send `permissions` at all: the backend rejects the
// whole request with 403 PERMISSION_GRANT_DENIED otherwise (the
// self-escalation guard — a TENANT_USER granted USERS_CREATE must not be
// able to mint a fully-privileged peer). So a non-owner creator omits the
// field entirely and the new user gets the server-side default.
export default function UserNewPage() {
  const navigate = useNavigate();
  const { user, plan } = useAuth();
  const { refreshUsers } = useOutletContext() ?? {};
  const isOwner = user?.role === ROLES.TENANT_OWNER;
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [permissions, setPermissions] = useState([...DEFAULT_TENANT_USER_PERMISSIONS]);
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
      await usersApi.create(isOwner ? { ...form, permissions } : { ...form });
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
        {isOwner ? (
          <PermissionMatrix value={permissions} onChange={setPermissions} plan={plan} />
        ) : (
          <p className="muted small">
            The new user will get the default access (view and edit their assigned leads). Only the tenant owner can
            change permissions.
          </p>
        )}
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
