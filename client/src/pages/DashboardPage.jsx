import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { leadsApi } from '../api/leads';
import { formatDate, formatMoney, hasFeature, isSubscriptionActive } from '../utils/format';
import { FEATURES, ROLES } from '../utils/constants';
import { IconCheckCircle, IconLock, IconLeads } from '../components/icons';

// CLAUDE.md §11: "Do not spend excessive time building analytics." — this
// is deliberately just a count via GET /api/leads?limit=1, not a real
// analytics endpoint.
export default function DashboardPage() {
  const { user, tenant, subscription, plan } = useAuth();
  const [leadCount, setLeadCount] = useState(null);

  const active = isSubscriptionActive(subscription);
  // plan.features reflects what the plan grants once active — GET /me
  // still returns it while PENDING/EXPIRED, so module availability here
  // also requires an active subscription (see routes/FeatureRoute.jsx).
  const canSeeLeads = active && hasFeature(plan, FEATURES.LEAD_MANAGEMENT);
  const canSeeUsers = active && hasFeature(plan, FEATURES.USER_MANAGEMENT);

  useEffect(() => {
    if (!canSeeLeads) return;
    leadsApi
      .list({ limit: 1 })
      .then((data) => setLeadCount(data.pagination?.total ?? 0))
      .catch(() => setLeadCount(null));
  }, [canSeeLeads]);

  return (
    <div className="page">
      <h1>Dashboard</h1>

      <div className="dashboard-grid">
        <div className="card">
          <h2>Company</h2>
          <p>{tenant?.name || '—'}</p>
          <p className="muted small">Status: {tenant?.status || '—'}</p>
        </div>

        <div className="card">
          <h2>You</h2>
          <p>{user?.name}</p>
          <p className="muted small">
            {user?.email} · {user?.role?.replace('_', ' ')}
          </p>
        </div>

        <div className="card">
          <h2>Plan</h2>
          <p>{plan?.name || 'No plan'}</p>
          {plan && <p className="muted small">{formatMoney(plan.price, plan.currency)} / {plan.validityDays} days</p>}
          <p className="muted small">
            Subscription: {subscription?.status || '—'} {!active && subscription && '(inactive)'}
          </p>
          <p className="muted small">Expires: {formatDate(subscription?.endDate)}</p>
          {!active && user?.role === ROLES.TENANT_OWNER && (
            <Link to="/payment" className="link-button">
              Complete payment
            </Link>
          )}
        </div>

        <div className="card">
          <h2>Modules</h2>
          <ul className="module-list">
            <li>
              <span>Lead Management</span>
              {canSeeLeads ? (
                <IconCheckCircle size={16} className="module-status-icon module-status-on" />
              ) : (
                <IconLock size={14} className="module-status-icon module-status-off" />
              )}
            </li>
            <li>
              <span>User Management</span>
              {canSeeUsers ? (
                <IconCheckCircle size={16} className="module-status-icon module-status-on" />
              ) : (
                <IconLock size={14} className="module-status-icon module-status-off" />
              )}
            </li>
          </ul>
          {!active && <p className="muted small">Modules unlock once your subscription is active.</p>}
        </div>

        {canSeeLeads && (
          <div className="card">
            <h2>Leads</h2>
            <p className="stat">
              <IconLeads size={22} className="stat-icon" />
              {leadCount ?? '—'}
            </p>
            <Link to="/leads" className="link-button">
              View leads
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
