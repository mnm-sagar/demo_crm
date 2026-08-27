import { Fragment, useEffect, useState } from 'react';
import { adminApi } from '../../api/admin';
import ErrorBanner from '../../components/ErrorBanner';
import Spinner from '../../components/Spinner';
import Pagination from '../../components/Pagination';
import StatusBadge from '../../components/StatusBadge';
import { IconInbox } from '../../components/icons';
import { formatDate, formatMoney } from '../../utils/format';

export default function AdminTenantsPage() {
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);

  const [expandedId, setExpandedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState(null);

  const [statusError, setStatusError] = useState(null);

  function load() {
    setLoading(true);
    setError(null);
    adminApi
      .listTenants({ page, limit: 20 })
      .then((data) => {
        setRows(data.tenants);
        setPagination(data.pagination);
      })
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }

  useEffect(load, [page]);

  function toggleExpand(tenantId) {
    if (expandedId === tenantId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(tenantId);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    adminApi
      .getTenant(tenantId)
      .then((data) => setDetail(data))
      .catch((err) => setDetailError(err))
      .finally(() => setDetailLoading(false));
  }

  async function toggleTenantActive(row) {
    setStatusError(null);
    try {
      const data = await adminApi.updateTenantStatus(row.tenant._id, !row.tenant.isActive);
      setRows((prev) => prev.map((r) => (r.tenant._id === row.tenant._id ? { ...r, tenant: data.tenant } : r)));
    } catch (err) {
      setStatusError(err);
    }
  }

  return (
    <div className="page">
      <h1>Tenants</h1>

      <ErrorBanner error={error} onRetry={load} />
      <ErrorBanner error={statusError} />
      {loading && <Spinner />}

      {!loading && !error && (
        <>
          <table className="data-table">
            <thead>
              <tr>
                <th>Company</th>
                <th className="nowrap">Status</th>
                <th className="nowrap">Active</th>
                <th>Plan</th>
                <th className="nowrap">Subscription</th>
                <th className="nowrap">Created</th>
                <th className="nowrap">Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="table-empty">
                    <div className="table-empty-inner">
                      <IconInbox size={26} />
                      <p>No tenants yet.</p>
                    </div>
                  </td>
                </tr>
              )}
              {rows.map((row) => (
                <Fragment key={row.tenant._id}>
                  <tr>
                    <td>
                      <button type="button" className="link-button" onClick={() => toggleExpand(row.tenant._id)}>
                        {row.tenant.name}
                      </button>
                    </td>
                    <td className="nowrap">{row.tenant.status}</td>
                    <td className="nowrap">
                      <StatusBadge active={row.tenant.isActive} />
                    </td>
                    <td>{row.plan?.name || '—'}</td>
                    <td className="nowrap">{row.subscription?.status || '—'}</td>
                    <td className="nowrap">{formatDate(row.tenant.createdAt)}</td>
                    <td className="nowrap">
                      <button type="button" className="link-button" onClick={() => toggleTenantActive(row)}>
                        {row.tenant.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  </tr>
                  {expandedId === row.tenant._id && (
                    <tr>
                      <td colSpan={7} className="detail-row">
                        {detailLoading && <Spinner />}
                        <ErrorBanner error={detailError} />
                        {detail && (
                          <div>
                            <p>
                              Plan: <strong>{detail.plan?.name || '—'}</strong> · Subscription:{' '}
                              {detail.subscription?.status || '—'} · Expires: {formatDate(detail.subscription?.endDate)}
                            </p>
                            <h3>Recent payments</h3>
                            {detail.payments.length === 0 && <p className="muted">No payments yet.</p>}
                            {detail.payments.length > 0 && (
                              <table className="data-table nested">
                                <thead>
                                  <tr>
                                    <th>Order</th>
                                    <th className="nowrap">Amount</th>
                                    <th className="nowrap">Status</th>
                                    <th className="nowrap">Created</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {detail.payments.map((p) => (
                                    <tr key={p._id}>
                                      <td>{p.razorpayOrderId}</td>
                                      <td className="nowrap numeric">{formatMoney(p.amount, p.currency)}</td>
                                      <td className="nowrap">{p.status}</td>
                                      <td className="nowrap">{formatDate(p.createdAt)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>

          <Pagination pagination={pagination} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}
