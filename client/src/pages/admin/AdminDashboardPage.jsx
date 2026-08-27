import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { adminApi } from '../../api/admin';
import { useAuth } from '../../hooks/useAuth';
import ErrorBanner from '../../components/ErrorBanner';
import { IconTenants, IconUsers, IconPlans, IconPayments, IconCheckCircle, IconArrowRight } from '../../components/icons';

/**
 * Super Admin platform overview (assignment brief: "View total tenants,
 * users and active subscriptions", plus quick access to the existing
 * tenant/plan/payment management screens — CLAUDE.md §11 "Dashboard").
 *
 * Deliberately reuses the tenant DashboardPage.jsx's exact stat-tile/card
 * visual language (.dashboard-stats/.stat-tile classes) instead of
 * inventing a new style, per this session's brief. The quick-navigation
 * cards below reuse the same `<Link className="stat-tile">` pattern
 * DashboardPage already uses for its own Leads/Team tiles — an icon, a
 * short title, and a one-line description — rather than a new component.
 *
 * Data comes from GET /api/admin/stats (SUPER_ADMIN only, no tenant
 * filter — see server/src/controllers/adminStats.controller.js and
 * docs/ARCHITECTURE.md §5 rule 6). This page renders exactly what that
 * endpoint returns; it does not compute or estimate anything client-side.
 */
export default function AdminDashboardPage() {
  const { user } = useAuth();
  const [stats, setStats] = useState(undefined); // undefined = loading, null = error
  const [error, setError] = useState(null);

  function load() {
    setStats(undefined);
    setError(null);
    adminApi
      .getStats()
      .then((data) => setStats(data))
      .catch((err) => {
        setStats(null);
        setError(err);
      });
  }

  useEffect(load, []);

  return (
    <div className="page">
      <div className="dashboard-header">
        <div>
          <h1>Platform overview</h1>
          <p className="dashboard-subtitle">
            {user?.name} · {user?.email}
            <span className="role-tag">{user?.role?.replace('_', ' ')}</span>
          </p>
        </div>
      </div>

      <ErrorBanner error={error} onRetry={load} />

      {/* Skeleton tiles rather than a spinner, so the three real numbers land
          in place instead of pushing the "Manage platform" section down the
          page when they arrive. */}
      {stats === undefined && !error && (
        <div className="dashboard-stats" aria-busy="true">
          {['Total Tenants', 'Total Users', 'Active Subscriptions'].map((label) => (
            <div className="stat-tile" key={label}>
              <span className="stat-tile-icon skeleton-tile-icon" aria-hidden="true" />
              <div className="stat-tile-body">
                <p className="stat-tile-label">{label}</p>
                <span className="skeleton-bar skeleton-bar-lg" aria-hidden="true" />
                <span className="skeleton-bar skeleton-bar-sub" aria-hidden="true" />
              </div>
            </div>
          ))}
          <span className="sr-only" role="status">
            Loading platform stats
          </span>
        </div>
      )}

      {stats && (
        <div className="dashboard-stats">
          <div className="stat-tile">
            <span className="stat-tile-icon">
              <IconTenants size={20} />
            </span>
            <div className="stat-tile-body">
              <p className="stat-tile-label">Total Tenants</p>
              <p className="stat-tile-value">{stats.totalTenants}</p>
              <p className="stat-tile-sub">Registered companies</p>
            </div>
          </div>

          <div className="stat-tile">
            <span className="stat-tile-icon stat-tile-icon-users">
              <IconUsers size={20} />
            </span>
            <div className="stat-tile-body">
              <p className="stat-tile-label">Total Users</p>
              <p className="stat-tile-value">{stats.totalUsers}</p>
              <p className="stat-tile-sub">Across every tenant</p>
            </div>
          </div>

          <div className="stat-tile">
            <span className="stat-tile-icon stat-tile-icon-leads">
              <IconCheckCircle size={20} />
            </span>
            <div className="stat-tile-body">
              <p className="stat-tile-label">Active Subscriptions</p>
              <p className="stat-tile-value">{stats.activeSubscriptions}</p>
              <p className="stat-tile-sub">Currently paying tenants</p>
            </div>
          </div>
        </div>
      )}

      <h2 className="billing-section-heading">Manage platform</h2>
      <div className="dashboard-stats">
        <Link to="/admin/tenants" className="stat-tile">
          <span className="stat-tile-icon stat-tile-icon-users">
            <IconTenants size={20} />
          </span>
          <div className="stat-tile-body">
            <p className="stat-tile-label">Tenants</p>
            <p className="stat-tile-value">Manage tenants</p>
            <p className="stat-tile-sub">
              Companies, subscriptions & activation <IconArrowRight size={11} />
            </p>
          </div>
        </Link>

        <Link to="/admin/plans" className="stat-tile">
          <span className="stat-tile-icon">
            <IconPlans size={20} />
          </span>
          <div className="stat-tile-body">
            <p className="stat-tile-label">Plans</p>
            <p className="stat-tile-value">Manage plans</p>
            <p className="stat-tile-sub">
              Create, edit & activate pricing plans <IconArrowRight size={11} />
            </p>
          </div>
        </Link>

        <Link to="/admin/payments" className="stat-tile">
          <span className="stat-tile-icon stat-tile-icon-expiry">
            <IconPayments size={20} />
          </span>
          <div className="stat-tile-body">
            <p className="stat-tile-label">Payments</p>
            <p className="stat-tile-value">View payments</p>
            <p className="stat-tile-sub">
              Inspect per-tenant payment history <IconArrowRight size={11} />
            </p>
          </div>
        </Link>
      </div>
    </div>
  );
}
