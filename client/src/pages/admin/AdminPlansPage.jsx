import { useEffect, useState } from 'react';
import { adminApi } from '../../api/admin';
import Badge from '../../components/Badge';
import Button from '../../components/Button';
import ErrorBanner from '../../components/ErrorBanner';
import RequiredMark from '../../components/RequiredMark';
import StatusBadge from '../../components/StatusBadge';
import TableSkeleton from '../../components/TableSkeleton';
import { IconInbox, IconPencil, IconPower } from '../../components/icons';
import { useToast } from '../../hooks/useToast';
import { featureLabel, formatMoney } from '../../utils/format';
import { FEATURES } from '../../utils/constants';

const FEATURE_OPTIONS = Object.values(FEATURES);

const SKELETON_COLUMNS = [
  { width: '55%' },
  { width: '4.5rem', className: 'numeric' },
  { width: '4rem' },
  { width: '70%' },
  { width: '4rem' },
  { width: '3.5rem', className: 'col-actions' },
];

const emptyCreateForm = {
  name: '',
  price: '',
  currency: 'INR',
  validityDays: 365,
  features: [],
  isActive: true,
};

export default function AdminPlansPage() {
  const toast = useToast();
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
  const [togglingId, setTogglingId] = useState(null);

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
      toast.success(`Plan "${data.plan.name}" created`);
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
      toast.success(`Plan "${data.plan.name}" updated`);
    } catch (err) {
      setEditError(err);
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(plan) {
    setStatusError(null);
    setTogglingId(plan._id);
    try {
      const data = await adminApi.updatePlanStatus(plan._id, !plan.isActive);
      setPlans((prev) => prev.map((p) => (p._id === plan._id ? data.plan : p)));
      toast.success(`"${data.plan.name}" ${data.plan.isActive ? 'activated' : 'deactivated'}`);
    } catch (err) {
      setStatusError(err);
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Plans</h1>
      </div>

      <div className="card">
        <h2>Create plan</h2>
        <form className="form" onSubmit={handleCreate}>
          <ErrorBanner error={createError} />
          <label>
            <span>
              Name
              <RequiredMark />
            </span>
            <input
              required
              value={createForm.name}
              onChange={(e) => setCreateForm((p) => ({ ...p, name: e.target.value }))}
            />
          </label>
          <div className="inline-fields">
            <label>
              <span>
                Price (INR)
                <RequiredMark />
              </span>
              <input
                type="number"
                min="0"
                required
                value={createForm.price}
                onChange={(e) => setCreateForm((p) => ({ ...p, price: e.target.value }))}
              />
            </label>
            <label>
              <span>
                Validity (days)
                <RequiredMark />
              </span>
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
            <div className="permission-group-options">
              {FEATURE_OPTIONS.map((f) => (
                <label key={f} className="checkbox-option">
                  <input
                    type="checkbox"
                    checked={createForm.features.includes(f)}
                    onChange={() => toggleCreateFeature(f)}
                  />
                  <span>{featureLabel(f)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="form-actions">
            <Button type="submit" loading={creating}>
              Create plan
            </Button>
          </div>
        </form>
      </div>

      <ErrorBanner error={error} onRetry={load} />
      <ErrorBanner error={statusError} />

      {!error && (
        <div className="table-scroll">
          <table className="data-table" aria-busy={loading}>
            <thead>
              <tr>
                <th>Name</th>
                <th className="nowrap numeric">Price</th>
                <th className="nowrap">Validity</th>
                <th>Features</th>
                <th className="nowrap">Status</th>
                <th className="col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && <TableSkeleton rows={3} columns={SKELETON_COLUMNS} />}

              {!loading && plans.length === 0 && (
                <tr>
                  <td colSpan={6} className="table-empty">
                    <div className="table-empty-inner">
                      <IconInbox size={26} />
                      <p>No plans yet — create one above.</p>
                    </div>
                  </td>
                </tr>
              )}

              {!loading &&
                plans.map((plan) =>
                  editingId === plan._id ? (
                    <tr key={plan._id}>
                      <td colSpan={6} className="plan-edit-cell">
                        <ErrorBanner error={editError} />
                        <div className="inline-fields">
                          <label>
                            Name
                            <input
                              value={editForm.name}
                              onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                            />
                          </label>
                          <label>
                            Price ({editForm.currency})
                            <input
                              type="number"
                              value={editForm.price}
                              onChange={(e) => setEditForm((p) => ({ ...p, price: e.target.value }))}
                            />
                          </label>
                          <label>
                            Validity (days)
                            <input
                              type="number"
                              value={editForm.validityDays}
                              onChange={(e) => setEditForm((p) => ({ ...p, validityDays: e.target.value }))}
                            />
                          </label>
                        </div>
                        <fieldset>
                          <legend>Features</legend>
                          <div className="permission-group-options">
                            {FEATURE_OPTIONS.map((f) => (
                              <label key={f} className="checkbox-option">
                                <input
                                  type="checkbox"
                                  checked={editForm.features.includes(f)}
                                  onChange={() => toggleEditFeature(f)}
                                />
                                <span>{featureLabel(f)}</span>
                              </label>
                            ))}
                          </div>
                        </fieldset>
                        <div className="form-actions">
                          <Button onClick={() => handleSaveEdit(plan._id)} loading={saving}>
                            Save
                          </Button>
                          <Button variant="secondary" onClick={() => setEditingId(null)} disabled={saving}>
                            Cancel
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    <tr key={plan._id}>
                      <td>{plan.name}</td>
                      <td className="nowrap numeric">{formatMoney(plan.price, plan.currency)}</td>
                      <td className="nowrap">{plan.validityDays} days</td>
                      <td>
                        {plan.features.length > 0 ? (
                          <span className="badge-group">
                            {plan.features.map((f) => (
                              <Badge key={f} tone="info">
                                {featureLabel(f)}
                              </Badge>
                            ))}
                          </span>
                        ) : (
                          <span className="muted small">None</span>
                        )}
                      </td>
                      <td className="nowrap">
                        <StatusBadge active={plan.isActive} />
                      </td>
                      <td className="col-actions">
                        <div className="row-actions">
                          <Button
                            variant="ghost"
                            size="sm"
                            iconOnly
                            onClick={() => startEdit(plan)}
                            aria-label={`Edit ${plan.name}`}
                            title="Edit plan"
                          >
                            <IconPencil size={15} />
                          </Button>
                          <Button
                            variant={plan.isActive ? 'ghost-danger' : 'ghost'}
                            size="sm"
                            iconOnly
                            loading={togglingId === plan._id}
                            onClick={() => toggleActive(plan)}
                            aria-label={`${plan.isActive ? 'Deactivate' : 'Activate'} ${plan.name}`}
                            title={plan.isActive ? 'Deactivate plan' : 'Activate plan'}
                          >
                            <IconPower size={15} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
