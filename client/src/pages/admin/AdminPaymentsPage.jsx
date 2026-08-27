import { useEffect, useState } from 'react';
import { adminApi } from '../../api/admin';
import ErrorBanner from '../../components/ErrorBanner';
import Spinner from '../../components/Spinner';
import { IconInbox, IconPayments } from '../../components/icons';
import { formatDateTime, formatMoney } from '../../utils/format';

// Read-only, per-tenant payment view. There is no global "all payments"
// backend endpoint (only GET /api/admin/tenants/:id's `payments` array), so
// this page picks a tenant first rather than inventing one.
export default function AdminPaymentsPage() {
  const [tenants, setTenants] = useState([]);
  const [tenantsLoading, setTenantsLoading] = useState(true);
  const [tenantsError, setTenantsError] = useState(null);
  const [selectedId, setSelectedId] = useState('');

  const [payments, setPayments] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);

  useEffect(() => {
    setTenantsLoading(true);
    adminApi
      .listTenants({ limit: 100 })
      .then((data) => setTenants(data.tenants))
      .catch((err) => setTenantsError(err))
      .finally(() => setTenantsLoading(false));
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setPayments(null);
      return;
    }
    setDetailLoading(true);
    setDetailError(null);
    adminApi
      .getTenant(selectedId)
      .then((data) => setPayments(data.payments))
      .catch((err) => setDetailError(err))
      .finally(() => setDetailLoading(false));
  }, [selectedId]);

  return (
    <div className="page">
      <h1>Payments</h1>

      <ErrorBanner error={tenantsError} />
      {tenantsLoading && <Spinner />}

      {!tenantsLoading && !tenantsError && (
        <label>
          Tenant
          <select value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
            <option value="">Select a tenant…</option>
            {tenants.map((row) => (
              <option key={row.tenant._id} value={row.tenant._id}>
                {row.tenant.name}
              </option>
            ))}
          </select>
        </label>
      )}

      <ErrorBanner error={detailError} />
      {detailLoading && <Spinner />}

      {!selectedId && !tenantsLoading && !tenantsError && (
        <div className="table-empty-inner" style={{ padding: 'var(--space-7) 0' }}>
          <IconPayments size={26} />
          <p className="muted">Select a tenant above to view its payment history.</p>
        </div>
      )}

      {payments && (
        <table className="data-table">
          <thead>
            <tr>
              <th>Order ID</th>
              <th>Payment ID</th>
              <th className="nowrap">Amount</th>
              <th className="nowrap">Status</th>
              <th className="nowrap">Created</th>
              <th className="nowrap">Verified</th>
            </tr>
          </thead>
          <tbody>
            {payments.length === 0 && (
              <tr>
                <td colSpan={6} className="table-empty">
                  <div className="table-empty-inner">
                    <IconInbox size={26} />
                    <p>No payments for this tenant yet.</p>
                  </div>
                </td>
              </tr>
            )}
            {payments.map((p) => (
              <tr key={p._id}>
                <td>{p.razorpayOrderId}</td>
                <td>{p.razorpayPaymentId || '—'}</td>
                <td className="nowrap numeric">{formatMoney(p.amount, p.currency)}</td>
                <td className="nowrap">
                  <span
                    className={`badge ${p.status === 'VERIFIED' ? 'badge-active' : p.status === 'FAILED' ? 'badge-inactive' : ''}`}
                  >
                    {p.status}
                  </span>
                </td>
                <td className="nowrap">{formatDateTime(p.createdAt)}</td>
                <td className="nowrap">{formatDateTime(p.verifiedAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
