import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { usersApi } from '../../api/users';
import Button from '../../components/Button';
import ConfirmDialog from '../../components/ConfirmDialog';
import Drawer from '../../components/Drawer';
import ErrorBanner from '../../components/ErrorBanner';
import PermissionMatrix from '../../components/PermissionMatrix';
import RelativeTime from '../../components/RelativeTime';
import Spinner from '../../components/Spinner';
import StatusBadge from '../../components/StatusBadge';
import { IconPower, IconTrash } from '../../components/icons';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { roleLabel } from '../../utils/format';
import { ROLES } from '../../utils/constants';

/**
 * `permissions` is TENANT_OWNER-only: the backend rejects the whole PATCH
 * with 403 PERMISSION_GRANT_DENIED if a non-owner supplies the field. That
 * guard exists because this very page is now reachable by a TENANT_USER
 * holding USERS_UPDATE — including for their OWN id — so without it they
 * could grant themselves the entire matrix.
 *
 * A non-owner viewer therefore sees the matrix read-only and never sends the
 * field; they can still edit name/email, which is what USERS_UPDATE grants.
 */
export default function UserDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { user: currentUser, plan } = useAuth();
  const { refreshUsers } = useOutletContext() ?? {};
  const isCurrentUserOwner = currentUser?.role === ROLES.TENANT_OWNER;

  const [targetUser, setTargetUser] = useState(null);
  const [form, setForm] = useState({ name: '', email: '' });
  const [permissions, setPermissions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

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
        setPermissions(data.user.permissions ?? []);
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
      const data = await usersApi.update(id, isCurrentUserOwner ? { ...form, permissions } : { ...form });
      setTargetUser(data.user);
      setPermissions(data.user.permissions ?? []);
      refreshUsers?.();
      toast.success('User updated');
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
    setTogglingStatus(true);
    try {
      const data = await usersApi.updateStatus(id, !targetUser.isActive);
      setTargetUser(data.user);
      refreshUsers?.();
      toast.success(`${data.user.name} ${data.user.isActive ? 'activated' : 'deactivated'}`);
    } catch (err) {
      setActionError(err);
    } finally {
      setTogglingStatus(false);
    }
  }

  async function handleDelete() {
    setActionError(null);
    setDeleting(true);
    try {
      await usersApi.remove(id);
      refreshUsers?.();
      toast.success(`User "${targetUser.name}" deleted`);
      navigate('/users', { replace: true });
    } catch (err) {
      setConfirmingDelete(false);
      setActionError(err);
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <Drawer title="User" onClose={handleClose}>
        <Spinner label="Loading user…" />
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
    <>
      <Drawer
        title={targetUser.name}
        subtitle={
          <>
            {roleLabel(targetUser.role)} · Created <RelativeTime value={targetUser.createdAt} />
          </>
        }
        onClose={handleClose}
        width={540}
        headerActions={<StatusBadge active={targetUser.isActive} />}
      >
        <ErrorBanner error={actionError} />

        {isOwner ? (
          <div className="banner banner-info">
            <span className="banner-text">
              This is the tenant owner account — it cannot be edited, deactivated, or deleted here.
            </span>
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
              <PermissionMatrix
                value={permissions}
                onChange={setPermissions}
                plan={plan}
                disabled={!isCurrentUserOwner}
              />
              {!isCurrentUserOwner && <p className="muted small">Only the tenant owner can change permissions.</p>}
              <div className="form-actions">
                <Button type="submit" loading={saving}>
                  Save changes
                </Button>
              </div>
            </form>

            <div className="card">
              <h2>Account actions</h2>
              <p className="muted small">
                {targetUser.isActive
                  ? 'Deactivating keeps the account and its data but blocks sign-in immediately.'
                  : 'This account is deactivated and cannot sign in.'}
              </p>
              {/* Routine action left, destructive right, with space between —
                  so "Delete" is never the button next to your cursor when you
                  meant to toggle status. */}
              <div className="form-actions form-actions-split">
                <Button variant="secondary" onClick={toggleStatus} loading={togglingStatus}>
                  <IconPower size={15} />
                  {targetUser.isActive ? 'Deactivate user' : 'Activate user'}
                </Button>
                <Button variant="ghost-danger" onClick={() => setConfirmingDelete(true)}>
                  <IconTrash size={15} />
                  Delete user
                </Button>
              </div>
            </div>
          </>
        )}
      </Drawer>

      {confirmingDelete && (
        <ConfirmDialog
          title="Delete this user?"
          message={`"${targetUser.name}" (${targetUser.email}) will lose access immediately. This cannot be undone.`}
          confirmLabel="Delete user"
          busy={deleting}
          onConfirm={handleDelete}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </>
  );
}
