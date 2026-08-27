import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { leadsApi } from '../api/leads';
import { usersApi } from '../api/users';
import Badge from '../components/Badge';
import { buttonClass } from '../components/Button';
import RelativeTime from '../components/RelativeTime';
import Spinner from '../components/Spinner';
import StatusBadge from '../components/StatusBadge';
import { daysUntil, formatDate, formatMoney, hasFeature, hasPermission, isSubscriptionActive } from '../utils/format';
import { leadStatusTone, statusLabel, subscriptionStatusTone, tenantStatusTone } from '../utils/status';
import { FEATURES, LEAD_STATUS, PERMISSIONS, ROLES } from '../utils/constants';
import {
  IconCheckCircle,
  IconLock,
  IconLeads,
  IconUsers,
  IconPlans,
  IconCalendar,
  IconCreditCard,
  IconArrowRight,
} from '../components/icons';

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

// CLAUDE.md §11: "Do not spend excessive time building analytics." Every
// number here still comes from data the app already fetches elsewhere
// (GET /api/leads, GET /api/users) via the same leadsApi/usersApi used by
// the list pages — nothing new on the backend, and each block below only
// ever fires when the tenant's active plan actually includes that module
// (see canSeeLeads/canSeeUsers), so a locked module never triggers a
// request it isn't entitled to.
//
// Deliberately ONE call per module instead of N+1: `limit: 100` gives us
// pagination.total (the true, uncapped count) *and* up to 100 of the most
// recent records (server sorts by createdAt desc — see
// leads.controller.js) in a single round trip, which covers the "recent
// leads" preview, the per-status breakdown, and the users active/total
// split all at once. At demo scale (well under 100 records) the breakdown
// is exact; if a tenant ever has more than 100 leads the breakdown footnote
// says so rather than silently misrepresenting it.
export default function DashboardPage() {
  const { user, tenant, subscription, plan } = useAuth();

  const [leadStats, setLeadStats] = useState(undefined); // undefined = loading, null = error
  const [userStats, setUserStats] = useState(undefined);

  const active = isSubscriptionActive(subscription);
  const isOwner = user?.role === ROLES.TENANT_OWNER;

  // Mirrors AppLayout's nav-gating exactly (same primitives: isSubscriptionActive,
  // hasFeature, hasPermission) — so the dashboard and sidebar never disagree
  // with each other. BOTH modules are gated on plan access AND the module's
  // per-user READ permission, matching what the backend requires of each
  // module's landing route (GET /api/leads -> LEADS_READ, GET /api/users ->
  // USERS_READ). A TENANT_OWNER always passes hasPermission, so an owner sees
  // both exactly as before.
  const leadsIncludedInPlan = hasFeature(plan, FEATURES.LEAD_MANAGEMENT);
  const usersIncludedInPlan = hasFeature(plan, FEATURES.USER_MANAGEMENT);
  const canSeeLeads = active && leadsIncludedInPlan && hasPermission(user, PERMISSIONS.LEADS_READ);
  const canSeeUsers = active && usersIncludedInPlan && hasPermission(user, PERMISSIONS.USERS_READ);

  useEffect(() => {
    if (!canSeeLeads) {
      setLeadStats(undefined);
      return;
    }
    let cancelled = false;
    leadsApi
      .list({ limit: 100 })
      .then((data) => {
        if (cancelled) return;
        const leads = data.leads || [];
        const byStatus = Object.fromEntries(LEAD_STATUS.map((s) => [s, 0]));
        for (const lead of leads) {
          if (byStatus[lead.status] !== undefined) byStatus[lead.status] += 1;
        }
        setLeadStats({
          total: data.pagination?.total ?? leads.length,
          sampleSize: leads.length,
          recent: leads.slice(0, 5),
          byStatus,
        });
      })
      .catch(() => {
        if (!cancelled) setLeadStats(null);
      });
    return () => {
      cancelled = true;
    };
  }, [canSeeLeads]);

  useEffect(() => {
    if (!canSeeUsers) {
      setUserStats(undefined);
      return;
    }
    let cancelled = false;
    usersApi
      .list({ limit: 100 })
      .then((data) => {
        if (cancelled) return;
        const users = data.users || [];
        setUserStats({
          total: data.pagination?.total ?? users.length,
          active: users.filter((u) => u.isActive).length,
        });
      })
      .catch(() => {
        if (!cancelled) setUserStats(null);
      });
    return () => {
      cancelled = true;
    };
  }, [canSeeUsers]);

  const daysLeft = daysUntil(subscription?.endDate);
  let expiryHeadline = '—';
  let expirySub = plan ? `${formatMoney(plan.price, plan.currency)} / ${plan.validityDays} days` : 'No active plan';
  if (subscription?.status === 'PENDING') {
    expiryHeadline = 'Awaiting payment';
  } else if (active && daysLeft !== null) {
    expiryHeadline = daysLeft <= 0 ? 'Expires today' : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`;
    expirySub = `Renews/expires ${formatDate(subscription.endDate)}`;
  } else if (subscription && !active) {
    expiryHeadline = 'Expired';
    expirySub = `Ended ${formatDate(subscription.endDate)}`;
  }

  return (
    <div className="page">
      <div className="dashboard-header">
        <div>
          <h1>
            {greeting()}, {user?.name?.split(' ')[0] || 'there'}
          </h1>
          <p className="dashboard-subtitle">
            {tenant?.name || 'Your workspace'} · {user?.email}
            <span className="role-tag">{user?.role?.replace('_', ' ')}</span>
          </p>
        </div>
        {!active && isOwner && (
          <Link to="/payment" className={buttonClass({ variant: 'primary' })}>
            <IconCreditCard size={16} />
            Complete payment
          </Link>
        )}
      </div>

      <div className="dashboard-stats">
        <div className="stat-tile">
          <span className="stat-tile-icon">
            <IconPlans size={20} />
          </span>
          <div className="stat-tile-body">
            <p className="stat-tile-label">Plan</p>
            <p className="stat-tile-value">{plan?.name || 'No plan'}</p>
            <p className="stat-tile-sub">
              <StatusBadge
                active={active}
                activeLabel="Active"
                inactiveLabel={subscription?.status === 'PENDING' ? 'Pending payment' : subscription?.status || 'None'}
                // Awaiting payment is "warning", an expired subscription is
                // "danger" — both are more informative than one flat grey
                // (see utils/status.js).
                tone={active ? 'success' : subscriptionStatusTone(subscription?.status)}
              />
            </p>
          </div>
        </div>

        <div className="stat-tile">
          <span className="stat-tile-icon stat-tile-icon-expiry">
            <IconCalendar size={20} />
          </span>
          <div className="stat-tile-body">
            <p className="stat-tile-label">Subscription</p>
            <p className="stat-tile-value">{expiryHeadline}</p>
            <p className="stat-tile-sub">{expirySub}</p>
          </div>
        </div>

        {canSeeLeads && (
          <Link to="/leads" className="stat-tile">
            <span className="stat-tile-icon stat-tile-icon-leads">
              <IconLeads size={20} />
            </span>
            <div className="stat-tile-body">
              <p className="stat-tile-label">Leads</p>
              <p className="stat-tile-value">{leadStats === undefined ? '—' : leadStats === null ? '—' : leadStats.total}</p>
              <p className="stat-tile-sub">
                View all leads <IconArrowRight size={11} />
              </p>
            </div>
          </Link>
        )}

        {canSeeUsers && (
          <Link to="/users" className="stat-tile">
            <span className="stat-tile-icon stat-tile-icon-users">
              <IconUsers size={20} />
            </span>
            <div className="stat-tile-body">
              <p className="stat-tile-label">Team</p>
              <p className="stat-tile-value">
                {userStats ? userStats.active : '—'}
                {userStats && <span className="stat-tile-value-suffix">/ {userStats.total} active</span>}
              </p>
              <p className="stat-tile-sub">
                Manage users <IconArrowRight size={11} />
              </p>
            </div>
          </Link>
        )}
      </div>

      <div className="dashboard-columns">
        <div>
          {canSeeLeads && (
            <div className="card">
              <div className="card-header-row">
                <h2>Recent leads</h2>
                <Link to="/leads" className={buttonClass({ variant: 'link' })}>
                  View all
                </Link>
              </div>

              {leadStats === undefined && <Spinner label="Loading leads…" />}
              {leadStats === null && <p className="muted small">Couldn't load lead data right now.</p>}

              {leadStats && leadStats.recent.length === 0 && (
                <p className="muted">
                  No leads yet. <Link to="/leads/new">Create your first lead</Link>.
                </p>
              )}

              {leadStats && leadStats.recent.length > 0 && (
                <ul className="recent-list">
                  {leadStats.recent.map((lead) => (
                    <li key={lead._id}>
                      <Link to={`/leads/${lead._id}`} className="recent-list-name">
                        {lead.name}
                      </Link>
                      <Badge tone={leadStatusTone(lead.status)}>{statusLabel(lead.status)}</Badge>
                      {/* "Recent leads" is precisely a recency list — the
                          relative label is the point (utils/format.js). */}
                      <RelativeTime value={lead.createdAt} className="muted small recent-list-date" />
                    </li>
                  ))}
                </ul>
              )}

              {leadStats && leadStats.total > 0 && (
                <div className="status-breakdown">
                  {LEAD_STATUS.map((status) => {
                    const count = leadStats.byStatus[status];
                    const pct = leadStats.sampleSize ? Math.round((count / leadStats.sampleSize) * 100) : 0;
                    return (
                      <div key={status} className="status-breakdown-row">
                        <span className="status-breakdown-label">{statusLabel(status)}</span>
                        <span className="status-breakdown-bar">
                          <span className="status-breakdown-bar-fill" style={{ width: `${pct}%` }} />
                        </span>
                        <span className="status-breakdown-count">{count}</span>
                      </div>
                    );
                  })}
                  {leadStats.total > leadStats.sampleSize && (
                    <p className="muted small">Breakdown based on the {leadStats.sampleSize} most recent leads.</p>
                  )}
                </div>
              )}
            </div>
          )}

          {!canSeeLeads && (
            <div className="card">
              <h2>Leads</h2>
              {!active ? (
                <p className="muted">
                  Lead Management unlocks once your subscription is active.
                  {isOwner && (
                    <>
                      {' '}
                      <Link to="/payment">Complete payment →</Link>
                    </>
                  )}
                </p>
              ) : !leadsIncludedInPlan ? (
                <p className="muted">
                  Lead Management isn't included in your current plan.
                  {isOwner && (
                    <>
                      {' '}
                      <Link to="/pricing">View plans →</Link>
                    </>
                  )}
                </p>
              ) : (
                // Plan includes it, but this TENANT_USER's own permissions
                // don't (hasPermission) — matches AppLayout's sidebar tooltip
                // wording so the two surfaces never disagree.
                <p className="muted">Ask your admin for access to Lead Management.</p>
              )}
            </div>
          )}
        </div>

        <div>
          <div className="card">
            <h2>Modules</h2>
            <div className="module-row">
              <span className={`module-row-icon ${canSeeLeads ? 'module-row-icon-on' : ''}`}>
                {canSeeLeads ? <IconCheckCircle size={16} /> : <IconLock size={14} />}
              </span>
              <div className="module-row-body">
                <p className="module-row-title">Lead Management</p>
                <p className="module-row-hint">
                  {!active
                    ? 'Requires an active subscription'
                    : !leadsIncludedInPlan
                      ? isOwner
                        ? <>
                            Not in your plan · <Link to="/pricing">Upgrade</Link>
                          </>
                        : 'Not included in your plan'
                      : canSeeLeads
                        ? 'Included in your plan'
                        : 'Ask your admin for access'}
                </p>
              </div>
            </div>
            <div className="module-row">
              <span className={`module-row-icon ${canSeeUsers ? 'module-row-icon-on' : ''}`}>
                {canSeeUsers ? <IconCheckCircle size={16} /> : <IconLock size={14} />}
              </span>
              <div className="module-row-body">
                <p className="module-row-title">User Management</p>
                <p className="module-row-hint">
                  {!active
                    ? 'Requires an active subscription'
                    : !usersIncludedInPlan
                      ? isOwner
                        ? <>
                            Requires Full CRM · <Link to="/pricing">Upgrade</Link>
                          </>
                        : 'Requires the Full CRM plan'
                      : canSeeUsers
                        ? 'Included in your plan'
                        : 'Ask your admin for access'}
                </p>
              </div>
            </div>
          </div>

          <div className="card">
            <h2>Company</h2>
            <p>{tenant?.name || '—'}</p>
            {/* Tenant.status is the more specific of the two signals
                ("Active" / "Pending payment"), so it carries the badge on
                its own — pairing it with the isActive boolean rendered
                "Active Active" side by side. The boolean only earns its own
                badge when it DISAGREES, i.e. an admin-deactivated tenant. */}
            <p className="badge-group">
              {tenant?.status ? (
                <Badge tone={tenantStatusTone(tenant.status)}>{statusLabel(tenant.status)}</Badge>
              ) : (
                <StatusBadge active={Boolean(tenant?.isActive)} />
              )}
              {tenant && !tenant.isActive && <Badge tone="danger">Deactivated</Badge>}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
