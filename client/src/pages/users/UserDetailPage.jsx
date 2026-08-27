import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { usersApi } from '../../api/users';
import Drawer from '../../components/Drawer';
import ErrorBanner from '../../components/ErrorBanner';
import Spinner from '../../components/Spinner';
import StatusBadge from '../../components/StatusBadge';
import { formatDateTime } from '../../utils/format';
import { PERMISSIONS, ROLES } from '../../utils/constants';

export default function UserDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { refreshUsers } = useOutletContext() ?? {};

  const [targetUser, setTargetUser] = useState(null);
  const [form, setForm] = useState({ name: '', email: '' });
  const [canManageLeads, setCanManageLeads] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState(null);

  function handleClose() {
    navigate('/users');
  }

  function load() {
    setLoading(true);
    setError(null);
    usersApi
      .get(id)
      .then((data) => {
        setTargetUser(data.user);
        setForm({ name: data.user.name, email: data.user.email });
        setCanManageLeads(Boolean(data.user.permissions?.includes(PERMISSIONS.MANAGE_LEADS)));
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
      const data = await usersApi.update(id, {
        ...form,
        permissions: canManageLeads ? [PERMISSIONS.MANAGE_LEADS] : [],
      });
      setTargetUser(data.user);
      setCanManageLeads(Boolean(data.user.permissions?.includes(PERMISSIONS.MANAGE_LEADS)));
      refreshUsers?.();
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
      refreshUsers?.();
    } catch (err) {
      setActionError(err);
    }
  }

  async function remove() {
    if (!window.confirm(`Delete user "${targetUser.name}"? This cannot be undone.`)) return;
    setActionError(null);
    try {
      await usersApi.remove(id);
      refreshUsers?.();
      navigate('/users', { replace: true });
    } catch (err) {
      setActionError(err);
    }
  }

  if (loading) {
    return (
      <Drawer title="User" onClose={handleClose}>
        <Spinner />
      </Drawer>
    );
  }
  if (error) {
    return (
      <Drawer title="User" onClose={handleClose}>
        <ErrorBanner error={error} onRetry={load} />
      </Drawer>
    );
  }
  if (!targetUser) return null;

  return (
    <Drawer
      title={targetUser.name}
      subtitle={`${targetUser.role.replace('_', ' ')} · Created ${formatDateTime(targetUser.createdAt)}`}
      onClose={handleClose}
      headerActions={<StatusBadge active={targetUser.isActive} />}
    >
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
            <fieldset>
              <legend>Access</legend>
              <label className="checkbox-option">
                <input
                  type="checkbox"
                  checked={canManageLeads}
                  onChange={(e) => setCanManageLeads(e.target.checked)}
                />
                Can manage leads
              </label>
            </fieldset>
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
    </Drawer>
  );
}
