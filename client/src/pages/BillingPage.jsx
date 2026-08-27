import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { billingApi } from '../api/billing';
import { StatusPill } from '../components/Badge';
import { buttonClass } from '../components/Button';
import ErrorBanner from '../components/ErrorBanner';
import Pagination from '../components/Pagination';
import StatusBadge from '../components/StatusBadge';
import TableSkeleton from '../components/TableSkeleton';
import { IconArrowRight, IconCalendar, IconCreditCard, IconInbox, IconPlans } from '../components/icons';
import { daysUntil, formatDate, formatDateTime, formatMoney, isSubscriptionActive } from '../utils/format';
import { paymentStatusTone, subscriptionStatusTone } from '../utils/status';

const SKELETON_COLUMNS = [
  { width: '7rem' },
  { width: '80%', className: 'identifier' },
  { width: '80%', className: 'identifier' },
  { width: '4.5rem', className: 'numeric' },
  { width: '4.5rem' },
  { width: '7rem' },
];

/**
 * Tenant-facing billing page — the Owner's own subscription + payment
 * history. Backed by GET /api/billing/subscription and
 * GET /api/billing/payments, both of which are already tenant-scoped and
 * TENANT_OWNER-gated server-side (see server/src/routes/billing.routes.js);
 * this page can only ever show the caller's own tenant's records.
 *
 * Distinct from /admin/payments, which is the SUPER_ADMIN's cross-tenant
 * view — that one picks a tenant first, this one never needs to because the
 * tenant is derived from the authenticated user.
 *
 * Route is wrapped in RoleRoute([TENANT_OWNER]) (App.jsx); the nav link is
 * only rendered for an owner (AppLayout.jsx). Both are UX only — the backend
 * rejects a TENANT_USER on GET /api/billing/payments regardless.
 *
 * Every date on this page is deliberately ABSOLUTE (never "3d ago"): billing
 * is the one place where the exact moment is the information — see the date
 * convention note in utils/format.js.
 */
export default function BillingPage() {
  const { subscription: authSubscription, plan: authPlan } = useAuth();

  // Prefer freshly-fetched billing state, but fall back to what AuthContext
  // already hydrated from GET /auth/me so the summary renders immediately
  // instead of flashing empty while the request is in flight.
  const [subscription, setSubscription] = useState(authSubscription);
  const [plan, setPlan] = useState(authPlan);
  const [summaryError, setSummaryError] = useState(null);

  const [payments, setPayments] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    billingApi
      .getSubscription()
      .then((data) => {
        if (cancelled) return;
        setSubscription(data.subscription);
        setPlan(data.plan);
      })
      .catch((err) => {
        if (!cancelled) setSummaryError(err);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function loadPayments() {
    setLoading(true);
    setError(null);
    billingApi
      .listPayments({ page, limit: 20 })
      .then((data) => {
        setPayments(data.payments);
        setPagination(data.pagination);
      })
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }

  useEffect(loadPayments, [page]);

  const active = isSubscriptionActive(subscription);
  const daysLeft = daysUntil(subscription?.endDate);
  // An expired/cancelled subscription is a real problem for the owner, so it
  // gets the danger tone rather than the neutral "just switched off" one.
  const statusTone = active ? 'success' : subscriptionStatusTone(subscription?.status);

  return (
    <div className="page">
      <div className="page-header">
        <h1>Billing</h1>
        <Link to="/pricing" className={buttonClass({ variant: active ? 'secondary' : 'primary' })}>
          {active ? 'Change plan' : 'Choose a plan'}
          <IconArrowRight size={16} strokeWidth={2} />
        </Link>
      </div>

      <ErrorBanner error={summaryError} />

      <div className="dashboard-stats">
        <div className="stat-tile">
          <span className="stat-tile-icon">
            <IconPlans size={20} />
          </span>
          <div className="stat-tile-body">
            <p className="stat-tile-label">Current plan</p>
            <p className="stat-tile-value">{plan?.name || 'No plan'}</p>
            <p className="stat-tile-sub">
              {plan ? `${formatMoney(plan.price, plan.currency)} / ${plan.validityDays} days` : '—'}
            </p>
          </div>
        </div>

        <div className="stat-tile">
          <span className="stat-tile-icon stat-tile-icon-expiry">
            <IconCalendar size={20} />
          </span>
          <div className="stat-tile-body">
            <p className="stat-tile-label">Subscription</p>
            <p className="stat-tile-value">
              {active && daysLeft !== null ? `${daysLeft} days left` : subscription?.status || '—'}
            </p>
            <p className="stat-tile-sub">
              {subscription?.startDate ? `Started ${formatDate(subscription.startDate)} · ` : ''}
              {subscription?.endDate ? `Ends ${formatDate(subscription.endDate)}` : 'Not active yet'}
            </p>
          </div>
        </div>

        <div className="stat-tile">
          <span className="stat-tile-icon stat-tile-icon-users">
            <IconCreditCard size={20} />
          </span>
          <div className="stat-tile-body">
            <p className="stat-tile-label">Status</p>
            <p className="stat-tile-value">
              <StatusBadge
                active={active}
                activeLabel="Active"
                inactiveLabel={subscription?.status || 'Inactive'}
                tone={statusTone}
              />
            </p>
            <p className="stat-tile-sub">
              {active ? 'Your modules are unlocked' : 'Complete payment to unlock your modules'}
            </p>
          </div>
        </div>
      </div>

      <h2 className="billing-section-heading">Payment history</h2>

      <ErrorBanner error={error} onRetry={loadPayments} />

      {!error && (
        <>
          <div className="table-scroll">
            <table className="data-table" aria-busy={loading}>
              <thead>
                <tr>
                  <th className="nowrap">Date</th>
                  <th>Order ID</th>
                  <th>Payment ID</th>
                  <th className="nowrap numeric">Amount</th>
                  <th className="nowrap">Status</th>
                  <th className="nowrap">Verified</th>
                </tr>
              </thead>
              <tbody>
                {loading && <TableSkeleton rows={4} columns={SKELETON_COLUMNS} />}

                {!loading && payments.length === 0 && (
                  <tr>
                    <td colSpan={6} className="table-empty">
                      <div className="table-empty-inner">
                        <IconInbox size={26} />
                        <p>No payments yet.</p>
                      </div>
                    </td>
                  </tr>
                )}

                {!loading &&
                  payments.map((p) => (
                    <tr key={p._id}>
                      <td className="nowrap">{formatDateTime(p.createdAt)}</td>
                      <td className="identifier">{p.razorpayOrderId}</td>
                      <td className="identifier">{p.razorpayPaymentId || '—'}</td>
                      <td className="nowrap numeric">{formatMoney(p.amount, p.currency)}</td>
                      <td className="nowrap">
                        <StatusPill value={p.status} tone={paymentStatusTone(p.status)} />
                      </td>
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
