import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { leadsApi } from '../../api/leads';
import { usersApi } from '../../api/users';
import ErrorBanner from '../../components/ErrorBanner';
import Spinner from '../../components/Spinner';
import Pagination from '../../components/Pagination';
import { formatDate } from '../../utils/format';
import { LEAD_STATUS } from '../../utils/constants';
import { useAuth } from '../../hooks/useAuth';

export default function LeadListPage() {
  const { user } = useAuth();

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

  return (
    <div className="page">
      <div className="page-header">
        <h1>Leads</h1>
        <Link to="/leads/new" className="button-link">
          New Lead
        </Link>
      </div>

      <form className="filter-bar" onSubmit={handleSearchSubmit}>
        <input
          type="search"
          placeholder="Search name, email, phone, company…"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          {LEAD_STATUS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <input
          placeholder="Source"
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setPage(1);
          }}
        />
        <button type="submit">Search</button>
      </form>

      <ErrorBanner error={error} onRetry={load} />
      {loading && <Spinner />}

      {!loading && !error && (
        <>
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Company</th>
                <th>Contact</th>
                <th>Source</th>
                <th>Status</th>
                <th>Assigned</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {leads.length === 0 && (
                <tr>
                  <td colSpan={7} className="muted">
                    No leads found.
                  </td>
                </tr>
              )}
              {leads.map((lead) => (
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
                  <td>{lead.source || '—'}</td>
                  <td>
                    <span className="badge">{lead.status}</span>
                  </td>
                  <td>{assigneeLabel(lead)}</td>
                  <td>{formatDate(lead.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <Pagination pagination={pagination} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}
