import { useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { leadsApi } from '../../api/leads';
import Button from '../../components/Button';
import Drawer from '../../components/Drawer';
import ErrorBanner from '../../components/ErrorBanner';
import RequiredMark from '../../components/RequiredMark';
import { useToast } from '../../hooks/useToast';
import { LEAD_STATUS } from '../../utils/constants';
import { statusLabel } from '../../utils/status';

const emptyForm = { name: '', email: '', phone: '', company: '', source: '', status: 'NEW', notes: '' };

export default function LeadNewPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { refreshLeads } = useOutletContext() ?? {};
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  function handleClose() {
    navigate('/leads');
  }

  function handleChange(e) {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const payload = { ...form };
      // Send empty optional strings as undefined rather than "" so they
      // don't fail email/format validation for genuinely-blank fields.
      for (const key of ['email', 'phone', 'company', 'source', 'notes']) {
        if (!payload[key]) delete payload[key];
      }
      await leadsApi.create(payload);
      refreshLeads?.();
      // Confirmation outlives the drawer closing and the route change — the
      // toast stack is mounted above the router (main.jsx).
      toast.success(`Lead "${payload.name}" created`);
      navigate('/leads', { replace: true });
    } catch (err) {
      // Stays inline: this is a form error the user has to read and fix.
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Drawer title="New Lead" subtitle="Add a lead to your pipeline" onClose={handleClose}>
      <form className="form" onSubmit={handleSubmit}>
        <ErrorBanner error={error} />

        <label>
          <span>
            Name
            <RequiredMark />
          </span>
          <input name="name" required value={form.name} onChange={handleChange} autoFocus />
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
          <input name="source" value={form.source} onChange={handleChange} placeholder="e.g. website, referral" />
        </label>
        <label>
          Status
          <select name="status" value={form.status} onChange={handleChange}>
            {LEAD_STATUS.map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Notes
          <textarea name="notes" value={form.notes} onChange={handleChange} rows={4} />
        </label>

        <div className="form-actions">
          <Button type="submit" loading={submitting}>
            Create Lead
          </Button>
          <Button type="button" variant="secondary" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
        </div>
      </form>
    </Drawer>
  );
}
