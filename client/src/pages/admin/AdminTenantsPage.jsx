import { Fragment, useEffect, useState } from 'react';
import { adminApi } from '../../api/admin';
import { StatusPill } from '../../components/Badge';
import Button from '../../components/Button';
import ErrorBanner from '../../components/ErrorBanner';
import Pagination from '../../components/Pagination';
import RelativeTime from '../../components/RelativeTime';
import Spinner from '../../components/Spinner';
import StatusBadge from '../../components/StatusBadge';
import TableSkeleton from '../../components/TableSkeleton';
import { IconChevronRight, IconInbox, IconPower } from '../../components/icons';
import { useToast } from '../../hooks/useToast';
import { formatDate, formatDateTime, formatMoney } from '../../utils/format';
import { paymentStatusTone, subscriptionStatusTone, tenantStatusTone } from '../../utils/status';

const SKELETON_COLUMNS = [
  { width: '65%' },
  { width: '5rem' },
  { width: '4rem' },
  { width: '55%' },
  { width: '4.5rem' },
  { width: '3.5rem' },
  { width: '2rem', className: 'col-actions' },
];

export default function AdminTenantsPage() {
  const toast = useToast();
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
  const [togglingId, setTogglingId] = useState(null);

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
    setTogglingId(row.tenant._id);
    try {
      const data = await adminApi.updateTenantStatus(row.tenant._id, !row.tenant.isActive);
      setRows((prev) => prev.map((r) => (r.tenant._id === row.tenant._id ? { ...r, tenant: data.tenant } : r)));
      toast.success(`${data.tenant.name} ${data.tenant.isActive ? 'activated' : 'deactivated'}`);
    } catch (err) {
      setStatusError(err);
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Tenants</h1>
      </div>

      <ErrorBanner error={error} onRetry={load} />
      <ErrorBanner error={statusError} />

      {!error && (
        <>
          <div className="table-scroll">
            <table className="data-table" aria-busy={loading}>
              <thead>
                <tr>
                  <th>Company</th>
                  <th className="nowrap">Status</th>
                  <th className="nowrap">Active</th>
                  <th>Plan</th>
                  <th className="nowrap">Subscription</th>
                  <th className="nowrap">Created</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && <TableSkeleton rows={5} columns={SKELETON_COLUMNS} />}

                {!loading && rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="table-empty">
                      <div className="table-empty-inner">
                        <IconInbox size={26} />
                        <p>No tenants yet.</p>
                      </div>
                    </td>
                  </tr>
                )}

                {!loading &&
                  rows.map((row) => {
                    const expanded = expandedId === row.tenant._id;
                    return (
                      <Fragment key={row.tenant._id}>
                        <tr>
                          <td>
                            <button
                              type="button"
                              className="row-disclosure"
                              onClick={() => toggleExpand(row.tenant._id)}
                              aria-expanded={expanded}
                            >
                              <IconChevronRight size={14} className="row-disclosure-chevron" />
                              {row.tenant.name}
                            </button>
                          </td>
                          <td className="nowrap">
                            <StatusPill value={row.tenant.status} tone={tenantStatusTone(row.tenant.status)} />
                          </td>
                          <td className="nowrap">
                            <StatusBadge active={row.tenant.isActive} />
                          </td>
                          <td>{row.plan?.name || '—'}</td>
                          <td className="nowrap">
                            <StatusPill
                              value={row.subscription?.status}
                              tone={subscriptionStatusTone(row.subscription?.status)}
                            />
                          </td>
                          <td className="nowrap muted">
                            <RelativeTime value={row.tenant.createdAt} />
                          </td>
                          <td className="col-actions">
                            <div className="row-actions">
                              <Button
                                variant={row.tenant.isActive ? 'ghost-danger' : 'ghost'}
                                size="sm"
                                iconOnly
                                loading={togglingId === row.tenant._id}
                                onClick={() => toggleTenantActive(row)}
                                aria-label={`${row.tenant.isActive ? 'Deactivate' : 'Activate'} ${row.tenant.name}`}
                                title={row.tenant.isActive ? 'Deactivate tenant' : 'Activate tenant'}
                              >
                                <IconPower size={15} />
                              </Button>
                            </div>
                          </td>
                        </tr>
                        {expanded && (
                          <tr>
                            <td colSpan={7} className="detail-row">
                              {detailLoading && <Spinner label="Loading tenant…" />}
                              <ErrorBanner error={detailError} />
                              {detail && (
                                <div className="tenant-detail">
                                  <dl className="detail-facts">
                                    <div>
                                      <dt>Plan</dt>
                                      <dd>{detail.plan?.name || '—'}</dd>
                                    </div>
                                    <div>
                                      <dt>Subscription</dt>
                                      <dd>
                                        <StatusPill
                                          value={detail.subscription?.status}
                                          tone={subscriptionStatusTone(detail.subscription?.status)}
                                        />
                                      </dd>
                                    </div>
                                    <div>
                                      <dt>Expires</dt>
                                      {/* Absolute: a renewal date is a
                                          calendar fact, not a recency cue. */}
                                      <dd>{formatDate(detail.subscription?.endDate)}</dd>
                                    </div>
                                  </dl>

                                  <h3>Recent payments</h3>
                                  {detail.payments.length === 0 && <p className="muted small">No payments yet.</p>}
                                  {detail.payments.length > 0 && (
                                    <div className="table-scroll">
                                      <table className="data-table nested">
                                        <thead>
                                          <tr>
                                            <th>Order</th>
                                            <th className="nowrap numeric">Amount</th>
                                            <th className="nowrap">Status</th>
                                            <th className="nowrap">Created</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {detail.payments.map((p) => (
                                            <tr key={p._id}>
                                              <td className="identifier">{p.razorpayOrderId}</td>
                                              <td className="nowrap numeric">{formatMoney(p.amount, p.currency)}</td>
                                              <td className="nowrap">
                                                <StatusPill value={p.status} tone={paymentStatusTone(p.status)} />
                                              </td>
                                              {/* Payment rows are audit
                                                  data — always absolute. */}
                                              <td className="nowrap">{formatDateTime(p.createdAt)}</td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
              </tbody>
            </table>
          </div>

          <Pagination pagination={pagination} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}
