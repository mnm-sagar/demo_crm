import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { usersApi } from '../../api/users';
import ErrorBanner from '../../components/ErrorBanner';
import Spinner from '../../components/Spinner';
import StatusBadge from '../../components/StatusBadge';
import { formatDateTime } from '../../utils/format';
import { ROLES } from '../../utils/constants';

export default function UserDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [targetUser, setTargetUser] = useState(null);
  const [form, setForm] = useState({ name: '', email: '' });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState(null);

  function load() {
    setLoading(true);
    setError(null);
    usersApi
      .get(id)
      .then((data) => {
        setTargetUser(data.user);
        setForm({ name: data.user.name, email: data.user.email });
      })
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }

  useEffect(load, [id]);

  function handleChange(e) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  }

  const isOwner = targetUser?.role === ROLES.TENANT_OWNER;

  async function handleSave(e) {
    e.preventDefault();
    setSaveError(null);
    setSaving(true);
    try {
      const data = await usersApi.update(id, form);
      setTargetUser(data.user);
    } catch (err) {
      // Backend also enforces this (403 CANNOT_MODIFY_OWNER) — the owner
      // row's form is hidden in the UI, but this stays as defense in depth.
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  async function toggleStatus() {
    setActionError(null);
    try {
      const data = await usersApi.updateStatus(id, !targetUser.isActive);
      setTargetUser(data.user);
    } catch (err) {
      setActionError(err);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete user "${targetUser.name}"? This cannot be undone.`)) return;
    setActionError(null);
    try {
      await usersApi.remove(id);
      navigate('/users', { replace: true });
    } catch (err) {
      setActionError(err);
    }
  }

  if (loading) return <Spinner />;
  if (error) {
    return (
      <div className="page-narrow">
        <ErrorBanner error={error} onRetry={load} />
      </div>
    );
  }
  if (!targetUser) return null;

  return (
    <div className="page-narrow">
      <div className="page-header">
        <h1>{targetUser.name}</h1>
        <StatusBadge active={targetUser.isActive} />
      </div>
      <p className="muted small">
        {targetUser.role.replace('_', ' ')} · Created {formatDateTime(targetUser.createdAt)}
      </p>

      <ErrorBanner error={actionError} />

      {isOwner ? (
        <div className="banner banner-info">
          This is the tenant owner account — it cannot be edited, deactivated, or deleted here.
        </div>
      ) : (
        <>
          <form className="card form" onSubmit={handleSave}>
            <h2>Details</h2>
            <ErrorBanner error={saveError} />
            <label>
              Name
              <input name="name" value={form.name} onChange={handleChange} />
            </label>
            <label>
              Email
              <input type="email" name="email" value={form.email} onChange={handleChange} />
            </label>
            <div className="form-actions">
              <button type="submit" disabled={saving}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </form>

          <div className="card">
            <h2>Account actions</h2>
            <div className="form-actions">
              <button type="button" onClick={toggleStatus}>
                {targetUser.isActive ? 'Deactivate user' : 'Activate user'}
              </button>
              <button type="button" className="danger" onClick={remove}>
                Delete user
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
