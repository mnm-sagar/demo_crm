import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { leadsApi } from '../../api/leads';
import { usersApi } from '../../api/users';
import Badge from '../../components/Badge';
import Button from '../../components/Button';
import ConfirmDialog from '../../components/ConfirmDialog';
import Drawer from '../../components/Drawer';
import ErrorBanner from '../../components/ErrorBanner';
import RelativeTime from '../../components/RelativeTime';
import RequiredMark from '../../components/RequiredMark';
import Spinner from '../../components/Spinner';
import { IconTrash } from '../../components/icons';
import { useToast } from '../../hooks/useToast';
import { leadStatusTone, statusLabel } from '../../utils/status';
import { LEAD_STATUS, ROLES } from '../../utils/constants';
import { useAuth } from '../../hooks/useAuth';

const EDITABLE_FIELDS = ['name', 'email', 'phone', 'company', 'source', 'notes'];

export default function LeadDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const { refreshLeads } = useOutletContext() ?? {};
  // Delete and reassignment are Owner-only server-side (ownerOnlyLeadAccess)
  // — a Tenant User can only ever reach this drawer for a lead already
  // assigned to them, and can edit its details/status but never delete or
  // reassign it, so those controls are hidden rather than shown-then-403ing.
  const isOwner = user?.role === ROLES.TENANT_OWNER;

  const [lead, setLead] = useState(null);
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [users, setUsers] = useState(null); // null = not loaded / no permission
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [statusError, setStatusError] = useState(null);
  const [assignError, setAssignError] = useState(null);
  const [deleteError, setDeleteError] = useState(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  function handleClose() {
    navigate('/leads');
  }

  function load() {
    setLoading(true);
    setError(null);
    leadsApi
      .get(id)
      .then((data) => {
        setLead(data.lead);
        setForm(pickEditable(data.lead));
      })
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }

  useEffect(load, [id]);

  useEffect(() => {
    usersApi
      .list({ limit: 100 })
      .then((data) => setUsers(data.users))
      .catch(() => setUsers(null));
  }, []);

  function pickEditable(l) {
    const out = {};
    for (const key of EDITABLE_FIELDS) out[key] = l[key] || '';
    return out;
  }

  function handleChange(e) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaveError(null);
    setSaving(true);
    try {
      const payload = { ...form };
      for (const key of ['email', 'phone', 'company', 'source', 'notes']) {
        if (!payload[key]) delete payload[key];
      }
      const data = await leadsApi.update(id, payload);
      setLead(data.lead);
      setForm(pickEditable(data.lead));
      refreshLeads?.();
      // The drawer stays open on save, so without this the only sign the
      // request succeeded was the fields not changing.
      toast.success('Lead updated');
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusChange(e) {
    const status = e.target.value;
    setStatusError(null);
    const previous = lead.status;
    setLead((prev) => ({ ...prev, status })); // optimistic
    try {
      const data = await leadsApi.changeStatus(id, status);
      setLead(data.lead);
      refreshLeads?.();
      toast.success(`Status changed to ${statusLabel(status)}`);
    } catch (err) {
      setLead((prev) => ({ ...prev, status: previous }));
      setStatusError(err);
    }
  }

  async function handleAssignChange(e) {
    const value = e.target.value;
    const assignedUserId = value === '' ? null : value;
    setAssignError(null);
    const previous = lead.assignedUserId;
    setLead((prev) => ({ ...prev, assignedUserId })); // optimistic
    try {
      const data = await leadsApi.assign(id, assignedUserId);
      setLead(data.lead);
      refreshLeads?.();
      const name = assignedUserId ? users?.find((u) => u._id === assignedUserId)?.name : null;
      toast.success(assignedUserId ? `Lead assigned to ${name || 'user'}` : 'Lead unassigned');
    } catch (err) {
      setLead((prev) => ({ ...prev, assignedUserId: previous }));
      setAssignError(err);
    }
  }

  async function handleDelete() {
    setDeleteError(null);
    setDeleting(true);
    try {
      await leadsApi.remove(id);
      refreshLeads?.();
      toast.success(`Lead "${lead.name}" deleted`);
      navigate('/leads', { replace: true });
    } catch (err) {
      // Keep the dialog dismissed and surface the failure in the drawer,
      // which stays open — the lead still exists.
      setConfirmingDelete(false);
      setDeleteError(err);
    } finally {
      setDeleting(false);
    }
  }

  if (loading) {
    return (
      <Drawer title="Lead" onClose={handleClose}>
        <Spinner label="Loading lead…" />
      </Drawer>
    );
  }
  if (error) {
    return (
      <Drawer title="Lead" onClose={handleClose}>
        <ErrorBanner error={error} onRetry={load} />
      </Drawer>
    );
  }
  if (!lead) return null;

  return (
    <>
      <Drawer
        title={lead.name}
        // Drawer subtitles follow the list convention: relative, with the
        // exact timestamp on hover (see utils/format.js).
        subtitle={
          <>
            Created <RelativeTime value={lead.createdAt} /> · Updated <RelativeTime value={lead.updatedAt} />
          </>
        }
        onClose={handleClose}
        headerActions={
          <>
            <Badge tone={leadStatusTone(lead.status)}>{statusLabel(lead.status)}</Badge>
            {isOwner && (
              <Button
                variant="ghost-danger"
                iconOnly
                onClick={() => setConfirmingDelete(true)}
                aria-label="Delete lead"
                title="Delete lead"
              >
                <IconTrash size={17} />
              </Button>
            )}
          </>
        }
      >
        <ErrorBanner error={deleteError} />

        <div className="card">
          <h2>Status &amp; assignment</h2>
          <ErrorBanner error={statusError} />
          <ErrorBanner error={assignError} />
          <div className="inline-fields">
            <label>
              Status
              <select value={lead.status} onChange={handleStatusChange}>
                {LEAD_STATUS.map((s) => (
                  <option key={s} value={s}>
                    {statusLabel(s)}
                  </option>
                ))}
              </select>
            </label>

            <label>
              Assigned to
              {isOwner ? (
                <select value={lead.assignedUserId || ''} onChange={handleAssignChange}>
                  <option value="">Unassigned</option>
                  {users ? (
                    users.map((u) => (
                      <option key={u._id} value={u._id}>
                        {u.name}
                        {u._id === user?._id ? ' (me)' : ''}
                      </option>
                    ))
                  ) : (
                    <option value={user?._id}>Me</option>
                  )}
                </select>
              ) : (
                // Reassignment is Owner-only server-side; a Tenant User can
                // only ever be viewing a lead already assigned to themselves.
                <input value="Me" disabled />
              )}
            </label>
          </div>
        </div>

        <form className="card form" onSubmit={handleSave}>
          <h2>Details</h2>
          <ErrorBanner error={saveError} />
          <label>
            <span>
              Name
              <RequiredMark />
            </span>
            <input name="name" required value={form.name} onChange={handleChange} />
          </label>
          <label>
            Email
            <input type="email" name="email" value={form.email} onChange={handleChange} />
          </label>
          <label>
            Phone
            <input name="phone" value={form.phone} onChange={handleChange} />
          </label>
          <label>
            Company
            <input name="company" value={form.company} onChange={handleChange} />
          </label>
          <label>
            Source
            <input name="source" value={form.source} onChange={handleChange} />
          </label>
          <label>
            Notes
            <textarea name="notes" value={form.notes} onChange={handleChange} rows={4} />
          </label>
          <div className="form-actions">
            <Button type="submit" loading={saving}>
              Save changes
            </Button>
          </div>
        </form>
      </Drawer>

      {confirmingDelete && (
        <ConfirmDialog
          title="Delete this lead?"
          message={`"${lead.name}" will be permanently removed. This cannot be undone.`}
          confirmLabel="Delete lead"
          busy={deleting}
          onConfirm={handleDelete}
          onCancel={() => setConfirmingDelete(false)}
        />
      )}
    </>
  );
}
