import { useEffect, useState } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { usersApi } from '../../api/users';
import ErrorBanner from '../../components/ErrorBanner';
import Spinner from '../../components/Spinner';
import Pagination from '../../components/Pagination';
import StatusBadge from '../../components/StatusBadge';
import { IconInbox } from '../../components/icons';
import { formatDate } from '../../utils/format';
import { PERMISSION_GROUPS, ROLES, permissionLabel } from '../../utils/constants';

export default function UserListPage() {
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState(null);

  function load() {
    setLoading(true);
    setError(null);
    usersApi
      .list({ page, limit: 20 })
      .then((data) => {
        setUsers(data.users);
        setPagination(data.pagination);
      })
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }

  useEffect(load, [page]);

  async function toggleStatus(u) {
    setActionError(null);
    try {
      const data = await usersApi.updateStatus(u._id, !u.isActive);
      setUsers((prev) => prev.map((x) => (x._id === u._id ? data.user : x)));
    } catch (err) {
      setActionError(err);
    }
  }

  async function remove(u) {
    if (!window.confirm(`Delete user "${u.name}"? This cannot be undone.`)) return;
    setActionError(null);
    try {
      await usersApi.remove(u._id);
      setUsers((prev) => prev.filter((x) => x._id !== u._id));
    } catch (err) {
      setActionError(err);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Users</h1>
        <Link to="/users/new" className="button-link">
          New User
        </Link>
      </div>

      <ErrorBanner error={error} onRetry={load} />
      <ErrorBanner error={actionError} />
      {loading && <Spinner />}

      {!loading && !error && (
        <>
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th className="nowrap">Role</th>
                <th className="nowrap">Status</th>
                <th className="nowrap">Access</th>
                <th className="nowrap">Created</th>
                <th className="nowrap">Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.length === 0 && (
                <tr>
                  <td colSpan={7} className="table-empty">
                    <div className="table-empty-inner">
                      <IconInbox size={26} />
                      <p>No users yet.</p>
                      <Link to="/users/new">Create your first user</Link>
                    </div>
                  </td>
                </tr>
              )}
              {users.map((u) => {
                const isOwner = u.role === ROLES.TENANT_OWNER;
                // Summarise the per-user matrix as one badge per module the
                // user has ANY permission in — the full breakdown lives on
                // the detail drawer. Derived from PERMISSION_GROUPS so it
                // never needs updating when a permission is added.
                const grantedModules = PERMISSION_GROUPS.map((group) => {
                  const granted = group.permissions.filter((p) => u.permissions?.includes(p));
                  return { ...group, granted };
                }).filter((group) => group.granted.length > 0);
                return (
                  <tr key={u._id}>
                    <td>
                      <Link to={`/users/${u._id}`}>{u.name}</Link>
                    </td>
                    <td>{u.email}</td>
                    <td className="nowrap">{u.role.replace('_', ' ')}</td>
                    <td className="nowrap">
                      <StatusBadge active={u.isActive} />
                    </td>
                    <td className="nowrap">
                      {/* Owner access is unconditional (see requirePermission.js) —
                          showing a badge on that row would misleadingly imply it's
                          conditional on the same field TENANT_USER rows use. */}
                      {isOwner ? (
                        <span className="muted small">—</span>
                      ) : grantedModules.length > 0 ? (
                        grantedModules.map((group) => (
                          <span
                            key={group.module}
                            className="badge badge-active"
                            // The count makes the badge meaningful now that a
                            // module has several distinct permissions; the
                            // tooltip spells out exactly which ones, so an
                            // owner scanning the list doesn't have to open
                            // each drawer to tell "view-only" from "full".
                            title={group.granted.map(permissionLabel).join(', ')}
                          >
                            {group.label.replace(' Management', 's')} {group.granted.length}/
                            {group.permissions.length}
                          </span>
                        ))
                      ) : (
                        <span className="muted small">No access</span>
                      )}
                    </td>
                    <td className="nowrap">{formatDate(u.createdAt)}</td>
                    <td className="nowrap">
                      {isOwner ? (
                        <span className="muted small">Owner account</span>
                      ) : (
                        <div className="row-actions">
                          <button type="button" className="link-button" onClick={() => toggleStatus(u)}>
                            {u.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                          <button type="button" className="link-button danger" onClick={() => remove(u)}>
                            Delete
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <Pagination pagination={pagination} onPageChange={setPage} />
        </>
      )}

      {/* See LeadListPage's Outlet for the same nested-drawer pattern. */}
      <Outlet context={{ refreshUsers: load }} />
    </div>
  );
}
