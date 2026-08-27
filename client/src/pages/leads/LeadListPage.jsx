import { useEffect, useState } from 'react';
import { Link, Outlet } from 'react-router-dom';
import { leadsApi } from '../../api/leads';
import { usersApi } from '../../api/users';
import Badge from '../../components/Badge';
import Button, { buttonClass } from '../../components/Button';
import ErrorBanner from '../../components/ErrorBanner';
import Pagination from '../../components/Pagination';
import RelativeTime from '../../components/RelativeTime';
import TableSkeleton from '../../components/TableSkeleton';
import { IconInbox, IconSearch } from '../../components/icons';
import { leadStatusTone, statusLabel } from '../../utils/status';
import { LEAD_STATUS, ROLES } from '../../utils/constants';
import { useAuth } from '../../hooks/useAuth';

// Column widths for the loading skeleton, mirroring the real row's shape so
// the table doesn't resize when data lands.
const SKELETON_COLUMNS = [
  { width: '65%' },
  { width: '55%' },
  { width: '75%' },
  { width: '45%' },
  { width: '4.5rem' },
  { width: '50%' },
  { width: '3.5rem' },
];

export default function LeadListPage() {
  const { user } = useAuth();
  // A Tenant Owner has full control of the tenant's leads; a Tenant User only
  // ever works leads already assigned to them by the Owner (backend-enforced
  // — see server/src/routes/leads.routes.js's ownerOnlyLeadAccess) and can
  // never create one, so the create entry points are Owner-only here too.
  const isOwner = user?.role === ROLES.TENANT_OWNER;

  const [leads, setLeads] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [page, setPage] = useState(1);

  // Best-effort id -> name lookup for the "Assigned to" column. Requires
  // TENANT_OWNER + USER_MANAGEMENT server-side; a TENANT_USER or a
  // Lead-Management-only tenant simply won't have this map populated, and
  // the table falls back to "Me" / "Unassigned" / a raw id.
  const [userMap, setUserMap] = useState(null);

  useEffect(() => {
    usersApi
      .list({ limit: 100 })
      .then((data) => {
        const map = new Map(data.users.map((u) => [u._id, u.name]));
        setUserMap(map);
      })
      .catch(() => setUserMap(null));
  }, []);

  function load() {
    setLoading(true);
    setError(null);
    const params = { page, limit: 20 };
    if (search) params.search = search;
    if (status) params.status = status;
    if (source) params.source = source;

    leadsApi
      .list(params)
      .then((data) => {
        setLeads(data.leads);
        setPagination(data.pagination);
      })
      .catch((err) => setError(err))
      .finally(() => setLoading(false));
  }

  useEffect(load, [page, search, status, source]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  }

  function assigneeLabel(lead) {
    if (!lead.assignedUserId) return 'Unassigned';
    if (lead.assignedUserId === user?._id) return 'Me';
    return userMap?.get(lead.assignedUserId) || lead.assignedUserId;
  }

  const filtersActive = Boolean(search || status || source);

  return (
    <div className="page">
      <div className="page-header">
        <h1>Leads</h1>
        {isOwner && (
          <Link to="/leads/new" className={buttonClass({ variant: 'primary' })}>
            New Lead
          </Link>
        )}
      </div>

      <form className="filter-bar" onSubmit={handleSearchSubmit} role="search">
        <div className="filter-search">
          <IconSearch size={16} className="filter-search-icon" />
          <input
            type="search"
            aria-label="Search leads"
            placeholder="Search name, email, phone, company…"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter by status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {LEAD_STATUS.map((s) => (
            <option key={s} value={s}>
              {statusLabel(s)}
            </option>
          ))}
        </select>
        <input
          aria-label="Filter by source"
          placeholder="Source"
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setPage(1);
          }}
        />
        <Button type="submit" variant="secondary">
          Search
        </Button>
      </form>

      <ErrorBanner error={error} onRetry={load} />

      {!error && (
        <>
          <div className="table-scroll">
            <table className="data-table" aria-busy={loading}>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Company</th>
                  <th>Contact</th>
                  {/* Sources are short single tokens ("qa-script", "referral")
                      — left to wrap they break at the hyphen and read as two
                      words. The table scrolls if a long one ever widens it. */}
                  <th className="nowrap">Source</th>
                  <th className="nowrap">Status</th>
                  <th>Assigned</th>
                  <th className="nowrap">Created</th>
                </tr>
              </thead>
              <tbody>
                {loading && <TableSkeleton rows={6} columns={SKELETON_COLUMNS} />}

                {!loading && leads.length === 0 && (
                  <tr>
                    <td colSpan={7} className="table-empty">
                      <div className="table-empty-inner">
                        <IconInbox size={26} />
                        <p>
                          {filtersActive
                            ? 'No leads match these filters.'
                            : isOwner
                              ? 'No leads yet.'
                              : 'No leads assigned to you yet.'}
                        </p>
                        {isOwner && !filtersActive && (
                          <Link to="/leads/new" className={buttonClass({ variant: 'secondary', size: 'sm' })}>
                            Create your first lead
                          </Link>
                        )}
                      </div>
                    </td>
                  </tr>
                )}

                {!loading &&
                  leads.map((lead) => (
                    <tr key={lead._id}>
                      <td>
                        <Link to={`/leads/${lead._id}`}>{lead.name}</Link>
                      </td>
                      <td>{lead.company || '—'}</td>
                      <td>
                        {lead.email || '—'}
                        <br />
                        <span className="muted small">{lead.phone || ''}</span>
                      </td>
                      <td className="nowrap">{lead.source || '—'}</td>
                      <td className="nowrap">
                        <Badge tone={leadStatusTone(lead.status)}>{statusLabel(lead.status)}</Badge>
                      </td>
                      <td>{assigneeLabel(lead)}</td>
                      {/* List column: relative ("3h ago"), absolute on hover
                          — see the date convention note in utils/format.js. */}
                      <td className="nowrap muted">
                        <RelativeTime value={lead.createdAt} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          <Pagination pagination={pagination} onPageChange={setPage} />
        </>
      )}

      {/* The "new" / ":id" child routes render their drawer content here,
          overlaying this page (which stays mounted underneath — see
          App.jsx). `refreshLeads` lets a successful create/edit/delete in
          the drawer refresh this list without this page having to poll or
          re-fetch on every drawer open/close. */}
      <Outlet context={{ refreshLeads: load }} />
    </div>
  );
}
