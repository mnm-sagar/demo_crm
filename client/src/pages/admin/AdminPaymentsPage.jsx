import { useEffect, useState } from 'react';
import { adminApi } from '../../api/admin';
import { StatusPill } from '../../components/Badge';
import ErrorBanner from '../../components/ErrorBanner';
import Pagination from '../../components/Pagination';
import TableSkeleton from '../../components/TableSkeleton';
import { IconInbox } from '../../components/icons';
import { formatDateTime, formatMoney } from '../../utils/format';
import { paymentStatusTone } from '../../utils/status';

const SKELETON_COLUMNS = [
  { width: '70%' },
  { width: '80%', className: 'identifier' },
  { width: '80%', className: 'identifier' },
  { width: '4.5rem', className: 'numeric' },
  { width: '4.5rem' },
  { width: '7rem' },
  { width: '7rem' },
];

// Read-only platform payment ledger, backed by GET /api/admin/payments
// (SUPER_ADMIN only): every tenant's payments, newest first, with the tenant
// dropdown as a filter on top rather than a precondition for seeing anything.
export default function AdminPaymentsPage() {
  // Tenants are only needed to populate the filter dropdown — a failure here
  // costs the operator the filter, not the ledger, so it gets its own error
  // state and never blocks the table below.
  const [tenants, setTenants] = useState([]);
  const [tenantsLoading, setTenantsLoading] = useState(true);
  const [tenantsError, setTenantsError] = useState(null);

  const [tenantId, setTenantId] = useState('');
  const [page, setPage] = useState(1);

  const [payments, setPayments] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    setTenantsLoading(true);
    adminApi
      .listTenants({ limit: 100 })
      .then((data) => setTenants(data.tenants))
      .catch((err) => setTenantsError(err))
      .finally(() => setTenantsLoading(false));
  }, []);

  function load() {
    setLoading(true);
    setError(null);
    const params = { page, limit: 20 };
    if (tenantId) params.tenantId = tenantId;

    adminApi
      .listPayments(params)
      .then((data) => {
        setPayments(data.payments);
        setPagination(data.pagination);
      })
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }

  useEffect(load, [page, tenantId]);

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
            value={tenantId}
            disabled={tenantsLoading || Boolean(tenantsError)}
            onChange={(e) => {
              setTenantId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">{tenantsLoading ? 'Loading tenants…' : 'All tenants'}</option>
            {tenants.map((row) => (
              <option key={row.tenant._id} value={row.tenant._id}>
                {row.tenant.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ErrorBanner error={error} onRetry={load} />

      {!error && (
        <>
          <div className="table-scroll">
            <table className="data-table" aria-busy={loading}>
              <thead>
                <tr>
                  <th>Tenant</th>
                  <th>Order ID</th>
                  <th>Payment ID</th>
                  <th className="nowrap numeric">Amount</th>
                  <th className="nowrap">Status</th>
                  <th className="nowrap">Created</th>
                  <th className="nowrap">Verified</th>
                </tr>
              </thead>
              <tbody>
                {loading && <TableSkeleton rows={6} columns={SKELETON_COLUMNS} />}

                {!loading && payments.length === 0 && (
                  <tr>
                    <td colSpan={7} className="table-empty">
                      <div className="table-empty-inner">
                        <IconInbox size={26} />
                        <p>{tenantId ? 'No payments for this tenant yet.' : 'No payments recorded yet.'}</p>
                      </div>
                    </td>
                  </tr>
                )}

                {!loading &&
                  payments.map((p) => (
                    <tr key={p._id}>
                      {/* A tenant deleted after paying would leave its rows in
                          the ledger with nothing to resolve the name from. */}
                      <td>{p.tenant?.name || '—'}</td>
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

          <Pagination pagination={pagination} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}
