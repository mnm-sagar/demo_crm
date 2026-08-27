import { useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { leadsApi } from '../../api/leads';
import Drawer from '../../components/Drawer';
import ErrorBanner from '../../components/ErrorBanner';
import { LEAD_STATUS } from '../../utils/constants';

const emptyForm = { name: '', email: '', phone: '', company: '', source: '', status: 'NEW', notes: '' };

export default function LeadNewPage() {
  const navigate = useNavigate();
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
      navigate('/leads', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Drawer title="New Lead" onClose={handleClose}>
      <form className="form" onSubmit={handleSubmit}>
        <ErrorBanner error={error} />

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
          <input name="source" value={form.source} onChange={handleChange} placeholder="e.g. website, referral" />
        </label>
        <label>
          Status
          <select name="status" value={form.status} onChange={handleChange}>
            {LEAD_STATUS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          Notes
          <textarea name="notes" value={form.notes} onChange={handleChange} rows={4} />
        </label>

        <div className="form-actions">
          <button type="submit" disabled={submitting}>
            {submitting ? 'Creating…' : 'Create Lead'}
          </button>
          <button type="button" className="secondary" onClick={handleClose}>
            Cancel
          </button>
        </div>
      </form>
    </Drawer>
  );
}
