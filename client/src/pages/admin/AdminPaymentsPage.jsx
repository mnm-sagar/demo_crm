import { useEffect, useState } from 'react';
import { adminApi } from '../../api/admin';
import { StatusPill } from '../../components/Badge';
import ErrorBanner from '../../components/ErrorBanner';
import TableSkeleton from '../../components/TableSkeleton';
import { IconInbox, IconPayments } from '../../components/icons';
import { formatDateTime, formatMoney } from '../../utils/format';
import { paymentStatusTone } from '../../utils/status';

const SKELETON_COLUMNS = [
  { width: '80%', className: 'identifier' },
  { width: '80%', className: 'identifier' },
  { width: '4.5rem', className: 'numeric' },
  { width: '4.5rem' },
  { width: '7rem' },
  { width: '7rem' },
];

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

  const showTable = detailLoading || Boolean(payments);

  return (
    <div className="page">
      <div className="page-header">
        <h1>Payments</h1>
      </div>

      <ErrorBanner error={tenantsError} />

      <div className="filter-bar">
        <label className="tenant-picker">
          Tenant
          <select
            value={selectedId}
            disabled={tenantsLoading || Boolean(tenantsError)}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            <option value="">{tenantsLoading ? 'Loading tenants…' : 'Select a tenant…'}</option>
            {tenants.map((row) => (
              <option key={row.tenant._id} value={row.tenant._id}>
                {row.tenant.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ErrorBanner error={detailError} />

      {!selectedId && !tenantsError && (
        <div className="empty-state">
          <IconPayments size={26} />
          <p className="muted">Select a tenant above to view its payment history.</p>
        </div>
      )}

      {showTable && !detailError && (
        <div className="table-scroll">
          <table className="data-table" aria-busy={detailLoading}>
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Payment ID</th>
                <th className="nowrap numeric">Amount</th>
                <th className="nowrap">Status</th>
                <th className="nowrap">Created</th>
                <th className="nowrap">Verified</th>
              </tr>
            </thead>
            <tbody>
              {detailLoading && <TableSkeleton rows={4} columns={SKELETON_COLUMNS} />}

              {!detailLoading && payments?.length === 0 && (
                <tr>
                  <td colSpan={6} className="table-empty">
                    <div className="table-empty-inner">
                      <IconInbox size={26} />
                      <p>No payments for this tenant yet.</p>
                    </div>
                  </td>
                </tr>
              )}

              {!detailLoading &&
                payments?.map((p) => (
                  <tr key={p._id}>
                    <td className="identifier">{p.razorpayOrderId}</td>
                    <td className="identifier">{p.razorpayPaymentId || '—'}</td>
                    <td className="nowrap numeric">{formatMoney(p.amount, p.currency)}</td>
                    <td className="nowrap">
                      <StatusPill value={p.status} tone={paymentStatusTone(p.status)} />
                    </td>
                    {/* Payment history is audit data: always the exact
                        timestamp, never "3d ago" (utils/format.js). */}
                    <td className="nowrap">{formatDateTime(p.createdAt)}</td>
                    <td className="nowrap">{formatDateTime(p.verifiedAt)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
