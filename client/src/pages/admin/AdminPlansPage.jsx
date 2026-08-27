import { useEffect, useState } from 'react';
import { adminApi } from '../../api/admin';
import ErrorBanner from '../../components/ErrorBanner';
import Spinner from '../../components/Spinner';
import StatusBadge from '../../components/StatusBadge';
import { IconInbox } from '../../components/icons';
import { formatMoney } from '../../utils/format';
import { FEATURES } from '../../utils/constants';

const FEATURE_OPTIONS = Object.values(FEATURES);

const emptyCreateForm = {
  name: '',
  price: '',
  currency: 'INR',
  validityDays: 365,
  features: [],
  isActive: true,
};

export default function AdminPlansPage() {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [createForm, setCreateForm] = useState(emptyCreateForm);
  const [createError, setCreateError] = useState(null);
  const [creating, setCreating] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState(null);
  const [editError, setEditError] = useState(null);
  const [saving, setSaving] = useState(false);

  const [statusError, setStatusError] = useState(null);

  function load() {
    setLoading(true);
    setError(null);
    adminApi
      .listAllPlans()
      .then((data) => setPlans(data.plans))
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }

  useEffect(load, []);

  function toggleCreateFeature(feature) {
    setCreateForm((prev) => ({
      ...prev,
      features: prev.features.includes(feature)
        ? prev.features.filter((f) => f !== feature)
        : [...prev.features, feature],
    }));
  }

  async function handleCreate(e) {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const payload = {
        ...createForm,
        price: Number(createForm.price),
        validityDays: Number(createForm.validityDays),
      };
      const data = await adminApi.createPlan(payload);
      setPlans((prev) => [...prev, data.plan].sort((a, b) => a.price - b.price));
      setCreateForm(emptyCreateForm);
    } catch (err) {
      setCreateError(err);
    } finally {
      setCreating(false);
    }
  }

  function startEdit(plan) {
    setEditingId(plan._id);
    setEditForm({
      name: plan.name,
      price: plan.price,
      currency: plan.currency,
      validityDays: plan.validityDays,
      features: [...plan.features],
    });
    setEditError(null);
  }

  function toggleEditFeature(feature) {
    setEditForm((prev) => ({
      ...prev,
      features: prev.features.includes(feature)
        ? prev.features.filter((f) => f !== feature)
        : [...prev.features, feature],
    }));
  }

  async function handleSaveEdit(planId) {
    setEditError(null);
    setSaving(true);
    try {
      const payload = {
        ...editForm,
        price: Number(editForm.price),
        validityDays: Number(editForm.validityDays),
      };
      const data = await adminApi.updatePlan(planId, payload);
      setPlans((prev) => prev.map((p) => (p._id === planId ? data.plan : p)));
      setEditingId(null);
    } catch (err) {
      setEditError(err);
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(plan) {
    setStatusError(null);
    try {
      const data = await adminApi.updatePlanStatus(plan._id, !plan.isActive);
      setPlans((prev) => prev.map((p) => (p._id === plan._id ? data.plan : p)));
    } catch (err) {
      setStatusError(err);
    }
  }

  return (
    <div className="page">
      <h1>Plans</h1>

      <div className="card">
        <h2>Create plan</h2>
        <form className="form" onSubmit={handleCreate}>
          <ErrorBanner error={createError} />
          <label>
            Name
            <input
              required
              value={createForm.name}
              onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
            />
          </label>
          <div className="inline-fields">
            <label>
              Price (INR)
              <input
                type="number"
                min="0"
                required
                value={createForm.price}
                onChange={(e) => setCreateForm((p) => ({ ...p, price: e.target.value }))}
              />
            </label>
            <label>
              Validity (days)
              <input
                type="number"
                min="1"
                required
                value={createForm.validityDays}
                onChange={(e) => setCreateForm((p) => ({ ...p, validityDays: e.target.value }))}
              />
            </label>
          </div>
          <fieldset>
            <legend>Features</legend>
            {FEATURE_OPTIONS.map((f) => (
              <label key={f} className="checkbox-option">
                <input
                  type="checkbox"
                  checked={createForm.features.includes(f)}
                  onChange={() => toggleCreateFeature(f)}
                />
                {f}
              </label>
            ))}
          </fieldset>
          <div className="form-actions">
            <button type="submit" disabled={creating}>
              {creating ? 'Creating…' : 'Create plan'}
            </button>
          </div>
        </form>
      </div>

      <ErrorBanner error={error} onRetry={load} />
      <ErrorBanner error={statusError} />
      {loading && <Spinner />}

      {!loading && !error && (
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th className="nowrap">Price</th>
              <th className="nowrap">Validity</th>
              <th>Features</th>
              <th className="nowrap">Status</th>
              <th className="nowrap">Actions</th>
            </tr>
          </thead>
          <tbody>
            {plans.length === 0 && (
              <tr>
                <td colSpan={6} className="table-empty">
                  <div className="table-empty-inner">
                    <IconInbox size={26} />
                    <p>No plans yet — create one above.</p>
                  </div>
                </td>
              </tr>
            )}
            {plans.map((plan) =>
              editingId === plan._id ? (
                <tr key={plan._id}>
                  <td colSpan={6}>
                    <ErrorBanner error={editError} />
                    <div className="inline-fields">
                      <input value={editForm.name} onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))} />
                      <input
                        type="number"
                        value={editForm.price}
                        onChange={(e) => setEditForm((p) => ({ ...p, price: e.target.value }))}
                      />
                      <input
                        type="number"
                        value={editForm.validityDays}
                        onChange={(e) => setEditForm((p) => ({ ...p, validityDays: e.target.value }))}
                      />
                    </div>
                    <div>
                      {FEATURE_OPTIONS.map((f) => (
                        <label key={f} className="checkbox-option">
                          <input
                            type="checkbox"
                            checked={editForm.features.includes(f)}
                            onChange={() => toggleEditFeature(f)}
                          />
                          {f}
                        </label>
                      ))}
                    </div>
                    <div className="row-actions">
                      <button type="button" onClick={() => handleSaveEdit(plan._id)} disabled={saving}>
                        {saving ? 'Saving…' : 'Save'}
                      </button>
                      <button type="button" className="secondary" onClick={() => setEditingId(null)}>
                        Cancel
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={plan._id}>
                  <td>{plan.name}</td>
                  <td className="nowrap numeric">{formatMoney(plan.price, plan.currency)}</td>
                  <td className="nowrap">{plan.validityDays} days</td>
                  <td>{plan.features.join(', ') || '—'}</td>
                  <td className="nowrap">
                    <StatusBadge active={plan.isActive} />
                  </td>
                  <td className="nowrap">
                    <div className="row-actions">
                      <button type="button" className="link-button" onClick={() => startEdit(plan)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className={plan.isActive ? 'link-button danger' : 'link-button'}
                        onClick={() => toggleActive(plan)}
                      >
                        {plan.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </td>
                </tr>
              )
            )}
          </tbody>
        </table>
      )}
    </div>
  );
}
