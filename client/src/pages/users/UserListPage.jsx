import { useEffect, useState } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { usersApi } from '../../api/users';
import Badge from '../../components/Badge';
import Button, { buttonClass } from '../../components/Button';
import ConfirmDialog from '../../components/ConfirmDialog';
import ErrorBanner from '../../components/ErrorBanner';
import Pagination from '../../components/Pagination';
import RelativeTime from '../../components/RelativeTime';
import StatusBadge from '../../components/StatusBadge';
import TableSkeleton from '../../components/TableSkeleton';
import { IconInbox, IconPower, IconTrash } from '../../components/icons';
import { useToast } from '../../hooks/useToast';
import { roleLabel } from '../../utils/format';
import { PERMISSION_GROUPS, ROLES, permissionLabel } from '../../utils/constants';

const SKELETON_COLUMNS = [
  { width: '60%' },
  { width: '75%' },
  { width: '5rem' },
  { width: '4rem' },
  { width: '6rem' },
  { width: '3.5rem' },
  { width: '3.5rem', className: 'col-actions' },
];

export default function UserListPage() {
  const toast = useToast();
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState(null);
  // The user a delete has been requested for — also what the confirm dialog
  // renders from, so there's a single source of truth for "which row".
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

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
      toast.success(`${data.user.name} ${data.user.isActive ? 'activated' : 'deactivated'}`);
    } catch (err) {
      setActionError(err);
    }
  }

  async function confirmDelete() {
    const target = pendingDelete;
    if (!target) return;
    setActionError(null);
    setDeleting(true);
    try {
      await usersApi.remove(target._id);
      setUsers((prev) => prev.filter((x) => x._id !== target._id));
      toast.success(`User "${target.name}" deleted`);
      setPendingDelete(null);
    } catch (err) {
      setPendingDelete(null);
      setActionError(err);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Users</h1>
        <Link to="/users/new" className={buttonClass({ variant: 'primary' })}>
          New User
        </Link>
      </div>

      <ErrorBanner error={error} onRetry={load} />
      <ErrorBanner error={actionError} />

      {!error && (
        <>
          <div className="table-scroll">
            <table className="data-table" aria-busy={loading}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th className="nowrap">Role</th>
                  <th className="nowrap">Status</th>
                  <th className="nowrap">Access</th>
                  <th className="nowrap">Created</th>
                  <th className="col-actions">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && <TableSkeleton rows={5} columns={SKELETON_COLUMNS} />}

                {!loading && users.length === 0 && (
                  <tr>
                    <td colSpan={7} className="table-empty">
                      <div className="table-empty-inner">
                        <IconInbox size={26} />
                        <p>No users yet.</p>
                        <Link to="/users/new" className={buttonClass({ variant: 'secondary', size: 'sm' })}>
                          Create your first user
                        </Link>
                      </div>
                    </td>
                  </tr>
                )}

                {!loading &&
                  users.map((u) => {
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
                        <td className="nowrap">{roleLabel(u.role)}</td>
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
                            <span className="badge-group">
                              {grantedModules.map((group) => (
                                <Badge
                                  key={group.module}
                                  // "info", not "success": this is a factual
                                  // count of what's granted, not a health
                                  // signal — green here made a half-granted
                                  // user look like a passing test.
                                  tone="info"
                                  // The count makes the badge meaningful now that a
                                  // module has several distinct permissions; the
                                  // tooltip spells out exactly which ones, so an
                                  // owner scanning the list doesn't have to open
                                  // each drawer to tell "view-only" from "full".
                                  title={group.granted.map(permissionLabel).join(', ')}
                                >
                                  {group.label.replace(' Management', 's')} {group.granted.length}/
                                  {group.permissions.length}
                                </Badge>
                              ))}
                            </span>
                          ) : (
                            <span className="muted small">No access</span>
                          )}
                        </td>
                        <td className="nowrap muted">
                          <RelativeTime value={u.createdAt} />
                        </td>
                        <td className="col-actions">
                          {isOwner ? (
                            <span className="muted small">Owner account</span>
                          ) : (
                            <div className="row-actions">
                              <Button
                                variant="ghost"
                                size="sm"
                                iconOnly
                                onClick={() => toggleStatus(u)}
                                aria-label={`${u.isActive ? 'Deactivate' : 'Activate'} ${u.name}`}
                                title={u.isActive ? 'Deactivate user' : 'Activate user'}
                              >
                                <IconPower size={15} />
                              </Button>
                              <Button
                                variant="ghost-danger"
                                size="sm"
                                iconOnly
                                onClick={() => setPendingDelete(u)}
                                aria-label={`Delete ${u.name}`}
                                title="Delete user"
                              >
                                <IconTrash size={15} />
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>

          <Pagination pagination={pagination} onPageChange={setPage} />
        </>
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Delete this user?"
          message={`"${pendingDelete.name}" (${pendingDelete.email}) will lose access immediately. This cannot be undone.`}
          confirmLabel="Delete user"
          busy={deleting}
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}

      {/* See LeadListPage's Outlet for the same nested-drawer pattern. */}
      <Outlet context={{ refreshUsers: load }} />
    </div>
  );
}
