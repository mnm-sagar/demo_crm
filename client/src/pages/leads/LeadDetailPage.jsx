import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { leadsApi } from '../../api/leads';
import { usersApi } from '../../api/users';
import Drawer from '../../components/Drawer';
import ErrorBanner from '../../components/ErrorBanner';
import Spinner from '../../components/Spinner';
import { formatDateTime } from '../../utils/format';
import { LEAD_STATUS, ROLES } from '../../utils/constants';
import { useAuth } from '../../hooks/useAuth';

const EDITABLE_FIELDS = ['name', 'email', 'phone', 'company', 'source', 'notes'];

export default function LeadDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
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
    } catch (err) {
      setLead((prev) => ({ ...prev, assignedUserId: previous }));
      setAssignError(err);
    }
  }

  async function handleDelete() {
    if (!window.confirm('Delete this lead? This cannot be undone.')) return;
    setDeleteError(null);
    try {
      await leadsApi.remove(id);
      refreshLeads?.();
      navigate('/leads', { replace: true });
    } catch (err) {
      setDeleteError(err);
    }
  }

  if (loading) {
    return (
      <Drawer title="Lead" onClose={handleClose}>
        <Spinner />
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
    <Drawer
      title={lead.name}
      subtitle={`Created ${formatDateTime(lead.createdAt)} · Updated ${formatDateTime(lead.updatedAt)}`}
      onClose={handleClose}
      headerActions={
        isOwner && (
          <button type="button" className="danger" onClick={handleDelete}>
            Delete
          </button>
        )
      }
    >
      <ErrorBanner error={deleteError} />

      <div className="card">
        <h2>Status & assignment</h2>
        <ErrorBanner error={statusError} />
        <ErrorBanner error={assignError} />
        <div className="inline-fields">
          <label>
            Status
            <select value={lead.status} onChange={handleStatusChange}>
              {LEAD_STATUS.map((s) => (
                <option key={s} value={s}>
                  {s}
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
          Name *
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
          <button type="submit" disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </Drawer>
  );
}
