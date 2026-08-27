/**
 * Fast, no-DB integration test for the FULL /api/leads middleware chain
 * wired in routes/leads.routes.js — one shared base chain plus a per-route
 * permission (module-wise CRUD matrix):
 *   authenticate + resolveTenantContext
 *   + requireRole(TENANT_OWNER, TENANT_USER) + requireFeature(LEAD_MANAGEMENT)
 *   + requirePermission(LEADS_READ | LEADS_CREATE | LEADS_UPDATE |
 *                       LEADS_DELETE | LEADS_ASSIGN)
 *   + validate + controller
 *
 * All models are mocked (Lead/User/Tenant/Subscription/Plan) so this proves
 * the WIRING/ORDER/VALIDATION is correct without needing a live Mongo:
 *   - both tenant roles can reach every route the plan + their permissions
 *     allow (create/delete/assignment are no longer role-gated — an Owner
 *     can now GRANT them to a TENANT_USER);
 *   - a missing LEAD_MANAGEMENT feature is rejected before any permission is
 *     consulted, so a granted permission can never buy plan access;
 *   - each route enforces its OWN specific permission — holding LEADS_READ
 *     is 403 PERMISSION_DENIED on DELETE, and so on across the matrix;
 *   - the row scope (assignedUserId === self) applies to a TENANT_USER on
 *     EVERY route including delete and assignment, and LEADS_READ_ALL lifts
 *     it to the whole tenant (never across tenants);
 *   - tenantId is always req.user.tenantId;
 *   - assignment re-verifies the target user's tenant at write time.
 *
 * See tests/leads.integration.test.js for the same behavior (plus the
 * CLAUDE.md §14 cross-tenant hostile-test suite) exercised against real
 * Mongo data (RUN_LIVE_DB_TESTS=1 gated, per
 * tests/multitenancy.integration.test.js's documented pattern).
 */
const request = require('supertest');

jest.mock('../src/models', () => ({
  Lead: {
    find: jest.fn(),
    countDocuments: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    findOneAndDelete: jest.fn(),
    create: jest.fn(),
  },
  User: {
    findById: jest.fn(),
    findOne: jest.fn(),
  },
  Tenant: { findById: jest.fn() },
  Subscription: { findOne: jest.fn() },
  Plan: { findById: jest.fn() },
}));

const { Lead, User, Tenant, Subscription, Plan } = require('../src/models');
const app = require('../src/app');
const { signAccessToken } = require('../src/utils/jwt');
const { ROLES, SUBSCRIPTION_STATUS, FEATURES, LEAD_STATUS, PERMISSIONS } = require('../src/utils/constants');

function makeListQuery(result) {
  const q = {
    sort: jest.fn(() => q),
    skip: jest.fn(() => q),
    limit: jest.fn(() => Promise.resolve(result)),
  };
  return q;
}

function tokenFor(user) {
  return signAccessToken(user);
}

function mockAuthenticatedUser(user) {
  User.findById.mockResolvedValue(user);
}

function mockTenant(tenant = { _id: 'tenantA', isActive: true }) {
  Tenant.findById.mockResolvedValue(tenant);
}

function mockSortable(resolvedValue) {
  return { sort: jest.fn().mockResolvedValue(resolvedValue) };
}

function mockLeadManagementSubscription() {
  Subscription.findOne.mockReturnValue(
    mockSortable({ _id: 'subLead', status: SUBSCRIPTION_STATUS.ACTIVE, endDate: null, planId: 'planLead' })
  );
  Plan.findById.mockResolvedValue({ _id: 'planLead', isActive: true, features: [FEATURES.LEAD_MANAGEMENT] });
}

function mockUserManagementOnlySubscription() {
  // Hypothetical plan (the two seeded plans never actually pair these this
  // way) used purely to prove requireFeature('LEAD_MANAGEMENT') rejects a
  // plan that doesn't include it, independent of what USER_MANAGEMENT says.
  Subscription.findOne.mockReturnValue(
    mockSortable({ _id: 'subUM', status: SUBSCRIPTION_STATUS.ACTIVE, endDate: null, planId: 'planUM' })
  );
  Plan.findById.mockResolvedValue({ _id: 'planUM', isActive: true, features: [FEATURES.USER_MANAGEMENT] });
}

// TENANT_OWNER's own access is never gated by `permissions` (requirePermission
// passes it unconditionally), so it deliberately carries no permissions field
// here — proving that omission doesn't matter for an owner.
const owner = { _id: 'owner1', role: ROLES.TENANT_OWNER, tenantId: 'tenantA', isActive: true, tokenVersion: 0 };

function tenantUser(_id, permissions) {
  return { _id, role: ROLES.TENANT_USER, tenantId: 'tenantA', isActive: true, tokenVersion: 0, permissions };
}

// Fully granted on the Leads module EXCEPT LEADS_READ_ALL — the row scope
// (assignedUserId === self) therefore still applies to every one of their
// operations, which is what the scoping suites below exercise. This is the
// interesting fixture: it proves the operation axis and the row axis are
// independent.
const teamMember = tenantUser('user1', [
  PERMISSIONS.LEADS_READ,
  PERMISSIONS.LEADS_CREATE,
  PERMISSIONS.LEADS_UPDATE,
  PERMISSIONS.LEADS_DELETE,
  PERMISSIONS.LEADS_ASSIGN,
]);
// Same tenant/plan access, but no leads permissions at all — every route
// must be 403 PERMISSION_DENIED.
const restrictedTeamMember = tenantUser('user2', []);
// The least-privilege default a new TENANT_USER gets from POST /api/users
// when `permissions` is omitted, and what the live backfill mapped the old
// `['MANAGE_LEADS']` onto: read + update, no create/delete/assign.
const readUpdateMember = tenantUser('user3', [PERMISSIONS.LEADS_READ, PERMISSIONS.LEADS_UPDATE]);
// Read-only, but tenant-wide: LEADS_READ_ALL lifts the assigned-to-self row
// scope without granting any additional operation.
const readAllMember = tenantUser('user4', [PERMISSIONS.LEADS_READ, PERMISSIONS.LEADS_READ_ALL]);
// Everything teamMember has, plus LEADS_READ_ALL — proves the row scope
// lifts for writes (delete/assign) too, not just reads.
const readAllPowerMember = tenantUser('user5', [
  PERMISSIONS.LEADS_READ,
  PERMISSIONS.LEADS_UPDATE,
  PERMISSIONS.LEADS_DELETE,
  PERMISSIONS.LEADS_ASSIGN,
  PERMISSIONS.LEADS_READ_ALL,
]);

afterEach(() => {
  jest.clearAllMocks();
});

describe('GET /api/leads — middleware chain', () => {
  it('rejects with 401 UNAUTHENTICATED when no token is supplied', async () => {
    const res = await request(app).get('/api/leads');
    expect(res.status).toBe(401);
  });

  it('rejects a SUPER_ADMIN (tenantId=null) with 403 NO_TENANT_CONTEXT', async () => {
    const admin = { _id: 'admin1', role: ROLES.SUPER_ADMIN, tenantId: null, isActive: true, tokenVersion: 0 };
    mockAuthenticatedUser(admin);

    const res = await request(app).get('/api/leads').set('Authorization', `Bearer ${tokenFor(admin)}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NO_TENANT_CONTEXT');
    expect(Tenant.findById).not.toHaveBeenCalled();
  });

  it('rejects with 403 FEATURE_NOT_AVAILABLE when the plan lacks LEAD_MANAGEMENT', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockUserManagementOnlySubscription();

    const res = await request(app).get('/api/leads').set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FEATURE_NOT_AVAILABLE');
  });

  it('rejects a TENANT_USER without LEADS_READ with 403 PERMISSION_DENIED, even with an active Full CRM subscription (requireFeature passes, requirePermission still rejects)', async () => {
    mockAuthenticatedUser(restrictedTeamMember);
    mockTenant();
    // Full CRM plan (LEAD_MANAGEMENT + USER_MANAGEMENT) — proves the
    // rejection comes from requirePermission, not requireFeature.
    Subscription.findOne.mockReturnValue(
      mockSortable({ _id: 'subFull', status: SUBSCRIPTION_STATUS.ACTIVE, endDate: null, planId: 'planFull' })
    );
    Plan.findById.mockResolvedValue({
      _id: 'planFull',
      isActive: true,
      features: [FEATURES.LEAD_MANAGEMENT, FEATURES.USER_MANAGEMENT],
    });

    const res = await request(app).get('/api/leads').set('Authorization', `Bearer ${tokenFor(restrictedTeamMember)}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
    expect(Lead.find).not.toHaveBeenCalled();
  });

  it('allows a TENANT_OWNER through even with an empty/missing permissions array (owner is never gated by requirePermission)', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.find.mockReturnValue(makeListQuery([]));
    Lead.countDocuments.mockResolvedValue(0);

    const res = await request(app).get('/api/leads').set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(res.status).toBe(200);
  });

  it('allows both TENANT_OWNER and TENANT_USER on a LEAD_MANAGEMENT plan, but scopes TENANT_USER to their own assigned leads', async () => {
    mockTenant();
    mockLeadManagementSubscription();
    Lead.find.mockReturnValue(makeListQuery([]));
    Lead.countDocuments.mockResolvedValue(0);

    mockAuthenticatedUser(owner);
    const resOwner = await request(app).get('/api/leads').set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(resOwner.status).toBe(200);
    // Owner: no assignedUserId scope injected.
    expect(Lead.find).toHaveBeenLastCalledWith({ tenantId: 'tenantA' });

    mockAuthenticatedUser(teamMember);
    const resUser = await request(app).get('/api/leads').set('Authorization', `Bearer ${tokenFor(teamMember)}`);
    expect(resUser.status).toBe(200);
    // TENANT_USER: scoped to their own id.
    expect(Lead.find).toHaveBeenLastCalledWith({ tenantId: 'tenantA', assignedUserId: 'user1' });
  });

  it("a TENANT_USER's client-supplied assignedUserId query param is overridden by their own id, never widened", async () => {
    mockAuthenticatedUser(teamMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.find.mockReturnValue(makeListQuery([]));
    Lead.countDocuments.mockResolvedValue(0);

    await request(app)
      .get('/api/leads?assignedUserId=507f1f77bcf86cd799439099')
      .set('Authorization', `Bearer ${tokenFor(teamMember)}`);

    expect(Lead.find).toHaveBeenCalledWith({ tenantId: 'tenantA', assignedUserId: 'user1' });
  });

  it('always scopes the query to req.user.tenantId and ignores a client-supplied tenantId query param', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.find.mockReturnValue(makeListQuery([]));
    Lead.countDocuments.mockResolvedValue(0);

    await request(app)
      .get('/api/leads?tenantId=tenantB-attempt')
      .set('Authorization', `Bearer ${tokenFor(owner)}`);

    expect(Lead.find).toHaveBeenCalledWith({ tenantId: 'tenantA' });
    expect(Lead.countDocuments).toHaveBeenCalledWith({ tenantId: 'tenantA' });
  });

  it('applies status/source/assignedUserId filters and a case-insensitive search filter, tenant-scoped', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.find.mockReturnValue(makeListQuery([]));
    Lead.countDocuments.mockResolvedValue(0);

    await request(app)
      .get('/api/leads?status=CONTACTED&source=Website&assignedUserId=507f1f77bcf86cd799439011&search=jane')
      .set('Authorization', `Bearer ${tokenFor(owner)}`);

    const calledFilter = Lead.find.mock.calls[0][0];
    expect(calledFilter.tenantId).toBe('tenantA');
    expect(calledFilter.status).toBe('CONTACTED');
    expect(calledFilter.assignedUserId).toBe('507f1f77bcf86cd799439011');
    expect(calledFilter.source).toBeInstanceOf(RegExp);
    expect(calledFilter.source.test('website')).toBe(true);
    expect(calledFilter.$or).toHaveLength(4);
  });

  it('rejects an invalid status filter value with 422 VALIDATION_ERROR', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();

    const res = await request(app)
      .get('/api/leads?status=NOT_A_REAL_STATUS')
      .set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(Lead.find).not.toHaveBeenCalled();
  });

  it('applies pagination defaults and echoes predictable metadata', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.find.mockReturnValue(makeListQuery([{ _id: 'l1' }]));
    Lead.countDocuments.mockResolvedValue(37);

    const res = await request(app).get('/api/leads?page=2&limit=10').set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(res.status).toBe(200);
    expect(res.body.data.pagination).toEqual({ page: 2, limit: 10, total: 37, pages: 4 });
    const query = Lead.find.mock.results[0].value;
    expect(query.skip).toHaveBeenCalledWith(10);
    expect(query.limit).toHaveBeenCalledWith(10);
  });
});

describe('POST /api/leads', () => {
  it('creates a lead under req.user.tenantId, ignoring a body-supplied tenantId/assignedUserId', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.create.mockResolvedValue({ _id: 'lead1', name: 'Jane', tenantId: 'tenantA' });

    const res = await request(app)
      .post('/api/leads')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({
        name: 'Jane',
        email: 'jane@example.com',
        tenantId: 'tenantB-attempt',
        assignedUserId: '507f1f77bcf86cd799439011',
      });

    expect(res.status).toBe(201);
    expect(Lead.create).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Jane', email: 'jane@example.com', tenantId: 'tenantA' })
    );
    const createArg = Lead.create.mock.calls[0][0];
    expect(createArg.tenantId).toBe('tenantA');
    // Zod strips unknown keys by default — assignedUserId was never declared
    // on createLeadSchema, so it must not have reached Lead.create at all.
    expect(createArg.assignedUserId).toBeUndefined();
  });

  it('rejects a missing name with 422 VALIDATION_ERROR and never calls Lead.create', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();

    const res = await request(app)
      .post('/api/leads')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ email: 'jane@example.com' });

    expect(res.status).toBe(422);
    expect(Lead.create).not.toHaveBeenCalled();
  });
});

describe('GET /api/leads/:id', () => {
  it('returns 404 when the lead does not exist or belongs to another tenant (indistinguishable)', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOne.mockResolvedValue(null);

    const res = await request(app)
      .get('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('LEAD_NOT_FOUND');
    expect(Lead.findOne).toHaveBeenCalledWith({ _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' });
  });

  it('rejects a malformed id with 422 VALIDATION_ERROR before touching the DB', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();

    const res = await request(app).get('/api/leads/not-an-id').set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(res.status).toBe(422);
    expect(Lead.findOne).not.toHaveBeenCalled();
  });

  it('returns the lead when found within the caller tenant', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOne.mockResolvedValue({ _id: '507f1f77bcf86cd799439011', name: 'Jane', tenantId: 'tenantA' });

    const res = await request(app)
      .get('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(res.status).toBe(200);
    expect(res.body.data.lead.name).toBe('Jane');
  });
});

describe('PATCH /api/leads/:id', () => {
  it('uses an atomic tenant-scoped update and excludes status/assignedUserId/tenantId from the body', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOneAndUpdate.mockResolvedValue({ _id: '507f1f77bcf86cd799439011', name: 'Renamed', tenantId: 'tenantA' });

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({
        name: 'Renamed',
        status: LEAD_STATUS.CONVERTED,
        assignedUserId: '507f1f77bcf86cd799439099',
        tenantId: 'tenantB-attempt',
      });

    expect(res.status).toBe(200);
    expect(Lead.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' },
      { name: 'Renamed' },
      expect.objectContaining({ new: true, runValidators: true })
    );
  });

  it('returns 404 (not 200) when the atomic update finds no matching tenant-owned document', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOneAndUpdate.mockResolvedValue(null);

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ name: 'Renamed' });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('LEAD_NOT_FOUND');
  });

  it('rejects an empty update body with 422', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({});
    expect(res.status).toBe(422);
    expect(Lead.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/leads/:id', () => {
  it('uses an atomic tenant-scoped delete and returns 404 when nothing matched', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOneAndDelete.mockResolvedValue(null);

    const res = await request(app)
      .delete('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(res.status).toBe(404);
    expect(Lead.findOneAndDelete).toHaveBeenCalledWith({ _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' });
  });

  it('returns 200 with the deleted lead when it existed in the caller tenant', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOneAndDelete.mockResolvedValue({ _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' });

    const res = await request(app)
      .delete('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(res.status).toBe(200);
  });
});

describe('PATCH /api/leads/:id/assignment', () => {
  it('re-verifies the target user belongs to the same tenant before assigning (User.findOne uses {_id, tenantId})', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    User.findOne.mockResolvedValue({ _id: '507f1f77bcf86cd799439099', tenantId: 'tenantA', isActive: true });
    Lead.findOneAndUpdate.mockResolvedValue({
      _id: '507f1f77bcf86cd799439011',
      assignedUserId: '507f1f77bcf86cd799439099',
      tenantId: 'tenantA',
    });

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011/assignment')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ assignedUserId: '507f1f77bcf86cd799439099' });

    expect(res.status).toBe(200);
    expect(User.findOne).toHaveBeenCalledWith({ _id: '507f1f77bcf86cd799439099', tenantId: 'tenantA' });
    expect(Lead.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' },
      { assignedUserId: '507f1f77bcf86cd799439099' },
      expect.objectContaining({ new: true })
    );
  });

  it('rejects assignment to a user id that does not resolve within the caller tenant (400 INVALID_ASSIGNEE), and never writes the lead', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    User.findOne.mockResolvedValue(null); // simulates a cross-tenant or nonexistent user id

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011/assignment')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ assignedUserId: '507f1f77bcf86cd799439099' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_ASSIGNEE');
    expect(Lead.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects assignment to a deactivated same-tenant user', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    User.findOne.mockResolvedValue({ _id: '507f1f77bcf86cd799439099', tenantId: 'tenantA', isActive: false });

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011/assignment')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ assignedUserId: '507f1f77bcf86cd799439099' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_ASSIGNEE');
    expect(Lead.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('allows unassignment via assignedUserId: null without looking up any user', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOneAndUpdate.mockResolvedValue({ _id: '507f1f77bcf86cd799439011', assignedUserId: null, tenantId: 'tenantA' });

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011/assignment')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ assignedUserId: null });

    expect(res.status).toBe(200);
    expect(User.findOne).not.toHaveBeenCalled();
    expect(Lead.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' },
      { assignedUserId: null },
      expect.objectContaining({ new: true })
    );
  });

  it('rejects a missing assignedUserId field with 422', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011/assignment')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({});
    expect(res.status).toBe(422);
    expect(User.findOne).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/leads/:id/status', () => {
  it('accepts a valid LEAD_STATUS value and performs an atomic tenant-scoped update (TENANT_USER: also scoped to assignedUserId: self)', async () => {
    mockAuthenticatedUser(teamMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOneAndUpdate.mockResolvedValue({ _id: '507f1f77bcf86cd799439011', status: LEAD_STATUS.QUALIFIED, tenantId: 'tenantA' });

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011/status')
      .set('Authorization', `Bearer ${tokenFor(teamMember)}`)
      .send({ status: LEAD_STATUS.QUALIFIED });

    expect(res.status).toBe(200);
    expect(Lead.findOneAndUpdate).toHaveBeenCalledWith(
      { assignedUserId: 'user1', _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' },
      { status: LEAD_STATUS.QUALIFIED },
      expect.objectContaining({ new: true })
    );
  });

  it('rejects a status value outside LEAD_STATUS with 422 and never writes', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011/status')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ status: 'MADE_UP_STATUS' });
    expect(res.status).toBe(422);
    expect(Lead.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('TENANT_USER assigned-to-self row scoping, without LEADS_READ_ALL (list/get/edit/status)', () => {
  it('GET /:id scopes the atomic lookup to {_id, tenantId, assignedUserId: self}', async () => {
    mockAuthenticatedUser(teamMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOne.mockResolvedValue(null);

    const res = await request(app)
      .get('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(teamMember)}`);

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('LEAD_NOT_FOUND');
    expect(Lead.findOne).toHaveBeenCalledWith({
      assignedUserId: 'user1',
      _id: '507f1f77bcf86cd799439011',
      tenantId: 'tenantA',
    });
  });

  it('GET /:id returns 200 when the lead IS assigned to the caller', async () => {
    mockAuthenticatedUser(teamMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOne.mockResolvedValue({ _id: '507f1f77bcf86cd799439011', name: 'Mine', tenantId: 'tenantA', assignedUserId: 'user1' });

    const res = await request(app)
      .get('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(teamMember)}`);

    expect(res.status).toBe(200);
    expect(res.body.data.lead.name).toBe('Mine');
  });

  it('PATCH /:id (edit) scopes the atomic update to {_id, tenantId, assignedUserId: self} — a lead not assigned to them 404s via the same query, not a read-then-reject', async () => {
    mockAuthenticatedUser(teamMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOneAndUpdate.mockResolvedValue(null);

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(teamMember)}`)
      .send({ name: 'Attempted Edit' });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('LEAD_NOT_FOUND');
    expect(Lead.findOneAndUpdate).toHaveBeenCalledWith(
      { assignedUserId: 'user1', _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' },
      { name: 'Attempted Edit' },
      expect.objectContaining({ new: true, runValidators: true })
    );
  });

  it('PATCH /:id/status scopes the atomic update to {_id, tenantId, assignedUserId: self}', async () => {
    mockAuthenticatedUser(teamMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOneAndUpdate.mockResolvedValue(null);

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011/status')
      .set('Authorization', `Bearer ${tokenFor(teamMember)}`)
      .send({ status: LEAD_STATUS.QUALIFIED });

    expect(res.status).toBe(404);
    expect(Lead.findOneAndUpdate).toHaveBeenCalledWith(
      { assignedUserId: 'user1', _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' },
      { status: LEAD_STATUS.QUALIFIED },
      expect.objectContaining({ new: true, runValidators: true })
    );
  });

  it('TENANT_OWNER is unaffected — no assignedUserId scope on GET/PATCH/status', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOne.mockResolvedValue({ _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' });
    Lead.findOneAndUpdate.mockResolvedValue({ _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' });

    await request(app).get('/api/leads/507f1f77bcf86cd799439011').set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(Lead.findOne).toHaveBeenCalledWith({ _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' });

    await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ name: 'Owner Edit' });
    expect(Lead.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' },
      { name: 'Owner Edit' },
      expect.objectContaining({ new: true, runValidators: true })
    );
  });
});

/**
 * The core of the module-wise CRUD redesign: every leads route enforces its
 * OWN permission, so a grant is never module-wide by accident. Each case
 * authenticates a TENANT_USER who holds every leads permission EXCEPT the
 * one the route under test requires, and asserts 403 PERMISSION_DENIED with
 * no DB call — proving the rejection came from requirePermission and not
 * from a downstream 404/validation coincidence.
 */
describe('per-route permission enforcement (each route requires its own specific permission)', () => {
  const ID = '507f1f77bcf86cd799439011';
  const ALL_LEADS = [
    PERMISSIONS.LEADS_READ,
    PERMISSIONS.LEADS_CREATE,
    PERMISSIONS.LEADS_UPDATE,
    PERMISSIONS.LEADS_DELETE,
    PERMISSIONS.LEADS_ASSIGN,
  ];

  /** @returns a TENANT_USER holding every leads permission except `missing`. */
  function withoutPermission(missing) {
    return tenantUser('userX', ALL_LEADS.filter((p) => p !== missing));
  }

  function sendFor(route, token) {
    switch (route) {
      case 'list':
        return request(app).get('/api/leads').set('Authorization', token);
      case 'create':
        return request(app).post('/api/leads').set('Authorization', token).send({ name: 'X' });
      case 'get':
        return request(app).get(`/api/leads/${ID}`).set('Authorization', token);
      case 'update':
        return request(app).patch(`/api/leads/${ID}`).set('Authorization', token).send({ name: 'X' });
      case 'delete':
        return request(app).delete(`/api/leads/${ID}`).set('Authorization', token);
      case 'assign':
        return request(app).patch(`/api/leads/${ID}/assignment`).set('Authorization', token).send({ assignedUserId: null });
      case 'status':
        return request(app).patch(`/api/leads/${ID}/status`).set('Authorization', token).send({ status: LEAD_STATUS.QUALIFIED });
      default:
        throw new Error(`unknown route ${route}`);
    }
  }

  const cases = [
    ['GET    /api/leads', 'list', PERMISSIONS.LEADS_READ],
    ['POST   /api/leads', 'create', PERMISSIONS.LEADS_CREATE],
    ['GET    /api/leads/:id', 'get', PERMISSIONS.LEADS_READ],
    ['PATCH  /api/leads/:id', 'update', PERMISSIONS.LEADS_UPDATE],
    ['DELETE /api/leads/:id', 'delete', PERMISSIONS.LEADS_DELETE],
    ['PATCH  /api/leads/:id/assignment', 'assign', PERMISSIONS.LEADS_ASSIGN],
    ['PATCH  /api/leads/:id/status', 'status', PERMISSIONS.LEADS_UPDATE],
  ];

  it.each(cases)('%s requires %s — a TENANT_USER holding every OTHER leads permission is 403 PERMISSION_DENIED, and no query runs', async (_label, route, permission) => {
    const user = withoutPermission(permission);
    mockAuthenticatedUser(user);
    mockTenant();
    mockLeadManagementSubscription();

    const res = await sendFor(route, `Bearer ${tokenFor(user)}`);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
    expect(Lead.find).not.toHaveBeenCalled();
    expect(Lead.create).not.toHaveBeenCalled();
    expect(Lead.findOne).not.toHaveBeenCalled();
    expect(Lead.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Lead.findOneAndDelete).not.toHaveBeenCalled();
    expect(User.findOne).not.toHaveBeenCalled();
  });

  it('a TENANT_USER with NO leads permissions is 403 PERMISSION_DENIED on every route', async () => {
    for (const [, route] of cases) {
      mockAuthenticatedUser(restrictedTeamMember);
      mockTenant();
      mockLeadManagementSubscription();
      // eslint-disable-next-line no-await-in-loop
      const res = await sendFor(route, `Bearer ${tokenFor(restrictedTeamMember)}`);
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('PERMISSION_DENIED');
      jest.clearAllMocks();
    }
  });

  it('TENANT_OWNER is unaffected across the whole matrix — no permission is ever required of it', async () => {
    for (const [, route] of cases) {
      mockAuthenticatedUser(owner);
      mockTenant();
      mockLeadManagementSubscription();
      Lead.find.mockReturnValue(makeListQuery([]));
      Lead.countDocuments.mockResolvedValue(0);
      Lead.create.mockResolvedValue({ _id: 'lead1', tenantId: 'tenantA' });
      Lead.findOne.mockResolvedValue({ _id: ID, tenantId: 'tenantA' });
      Lead.findOneAndUpdate.mockResolvedValue({ _id: ID, tenantId: 'tenantA' });
      Lead.findOneAndDelete.mockResolvedValue({ _id: ID, tenantId: 'tenantA' });

      // eslint-disable-next-line no-await-in-loop
      const res = await sendFor(route, `Bearer ${tokenFor(owner)}`);
      expect(res.status).toBeLessThan(300);
      jest.clearAllMocks();
    }
  });

  it('a granted permission can NEVER buy access the PLAN does not include — requireFeature still rejects first', async () => {
    // A TENANT_USER holding every leads permission, on a plan without
    // LEAD_MANAGEMENT: 403 FEATURE_NOT_AVAILABLE, not PERMISSION_DENIED and
    // certainly not 200. Proves the plan gate runs before the permission gate.
    const user = tenantUser('userY', ALL_LEADS.concat(PERMISSIONS.LEADS_READ_ALL));
    mockAuthenticatedUser(user);
    mockTenant();
    mockUserManagementOnlySubscription();

    const res = await request(app).get('/api/leads').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FEATURE_NOT_AVAILABLE');
    expect(Lead.find).not.toHaveBeenCalled();
  });
});

/**
 * The row axis, now that create/delete/assign are reachable by a granted
 * TENANT_USER. LEADS_DELETE/LEADS_ASSIGN without LEADS_READ_ALL must NOT
 * mean "any lead in the tenant" — the assigned-to-self filter has to be
 * threaded into those atomic queries too, or a user could destroy/steal
 * leads they cannot even read.
 */
describe('row scope applies to WRITES too (delete/assignment), not just reads', () => {
  const ID = '507f1f77bcf86cd799439011';

  it('DELETE /:id by a scoped TENANT_USER is atomically filtered to {assignedUserId: self, _id, tenantId}', async () => {
    mockAuthenticatedUser(teamMember); // has LEADS_DELETE, no LEADS_READ_ALL
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOneAndDelete.mockResolvedValue(null);

    const res = await request(app).delete(`/api/leads/${ID}`).set('Authorization', `Bearer ${tokenFor(teamMember)}`);

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('LEAD_NOT_FOUND');
    expect(Lead.findOneAndDelete).toHaveBeenCalledWith({
      assignedUserId: 'user1',
      _id: ID,
      tenantId: 'tenantA',
    });
  });

  it('DELETE /:id succeeds for a scoped TENANT_USER when the lead IS assigned to them', async () => {
    mockAuthenticatedUser(teamMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOneAndDelete.mockResolvedValue({ _id: ID, tenantId: 'tenantA', assignedUserId: 'user1' });

    const res = await request(app).delete(`/api/leads/${ID}`).set('Authorization', `Bearer ${tokenFor(teamMember)}`);
    expect(res.status).toBe(200);
  });

  it('PATCH /:id/assignment by a scoped TENANT_USER is atomically filtered to {assignedUserId: self, _id, tenantId} — they cannot reassign a teammate’s lead to themselves', async () => {
    mockAuthenticatedUser(teamMember); // has LEADS_ASSIGN, no LEADS_READ_ALL
    mockTenant();
    mockLeadManagementSubscription();
    User.findOne.mockResolvedValue({ _id: 'user1', tenantId: 'tenantA', isActive: true });
    Lead.findOneAndUpdate.mockResolvedValue(null);

    const res = await request(app)
      .patch(`/api/leads/${ID}/assignment`)
      .set('Authorization', `Bearer ${tokenFor(teamMember)}`)
      .send({ assignedUserId: '507f1f77bcf86cd799439099' });

    expect(res.status).toBe(404);
    expect(res.body.code).toBe('LEAD_NOT_FOUND');
    expect(Lead.findOneAndUpdate).toHaveBeenCalledWith(
      { assignedUserId: 'user1', _id: ID, tenantId: 'tenantA' },
      { assignedUserId: '507f1f77bcf86cd799439099' },
      expect.objectContaining({ new: true })
    );
  });

  it('POST /api/leads by a granted TENANT_USER creates under their own tenantId (creation has no row scope to apply)', async () => {
    mockAuthenticatedUser(teamMember); // has LEADS_CREATE
    mockTenant();
    mockLeadManagementSubscription();
    Lead.create.mockResolvedValue({ _id: 'lead1', name: 'User Lead', tenantId: 'tenantA' });

    const res = await request(app)
      .post('/api/leads')
      .set('Authorization', `Bearer ${tokenFor(teamMember)}`)
      .send({ name: 'User Lead', tenantId: 'tenantB-attempt' });

    expect(res.status).toBe(201);
    expect(Lead.create.mock.calls[0][0].tenantId).toBe('tenantA');
  });
});

/**
 * LEADS_READ_ALL is a SCOPE widener, not an operation. It lifts the
 * assigned-to-self row filter to the whole tenant — and never further: the
 * tenantId clause is unconditional in every assertion below.
 */
describe('LEADS_READ_ALL lifts the assigned-to-self row scope (still tenant-scoped)', () => {
  const ID = '507f1f77bcf86cd799439011';

  it('GET /api/leads: a TENANT_USER with LEADS_READ_ALL lists the whole tenant, with no assignedUserId clause', async () => {
    mockAuthenticatedUser(readAllMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.find.mockReturnValue(makeListQuery([]));
    Lead.countDocuments.mockResolvedValue(0);

    const res = await request(app).get('/api/leads').set('Authorization', `Bearer ${tokenFor(readAllMember)}`);

    expect(res.status).toBe(200);
    expect(Lead.find).toHaveBeenCalledWith({ tenantId: 'tenantA' });
    expect(Lead.countDocuments).toHaveBeenCalledWith({ tenantId: 'tenantA' });
  });

  it('GET /api/leads: WITHOUT LEADS_READ_ALL the same request is narrowed to their own id — the only difference is the permission', async () => {
    mockAuthenticatedUser(readUpdateMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.find.mockReturnValue(makeListQuery([]));
    Lead.countDocuments.mockResolvedValue(0);

    await request(app).get('/api/leads').set('Authorization', `Bearer ${tokenFor(readUpdateMember)}`);
    expect(Lead.find).toHaveBeenCalledWith({ tenantId: 'tenantA', assignedUserId: 'user3' });
  });

  it('LEADS_READ_ALL still honours a client assignedUserId filter as an ordinary narrowing filter, always under tenantId', async () => {
    mockAuthenticatedUser(readAllMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.find.mockReturnValue(makeListQuery([]));
    Lead.countDocuments.mockResolvedValue(0);

    await request(app)
      .get('/api/leads?assignedUserId=507f1f77bcf86cd799439099')
      .set('Authorization', `Bearer ${tokenFor(readAllMember)}`);

    expect(Lead.find).toHaveBeenCalledWith({ tenantId: 'tenantA', assignedUserId: '507f1f77bcf86cd799439099' });
  });

  it('LEADS_READ_ALL can never cross a tenant boundary — a client tenantId param is still ignored entirely', async () => {
    mockAuthenticatedUser(readAllMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.find.mockReturnValue(makeListQuery([]));
    Lead.countDocuments.mockResolvedValue(0);

    await request(app)
      .get('/api/leads?tenantId=tenantB-attempt')
      .set('Authorization', `Bearer ${tokenFor(readAllMember)}`);

    expect(Lead.find).toHaveBeenCalledWith({ tenantId: 'tenantA' });
  });

  it('GET /:id with LEADS_READ_ALL drops the assignedUserId clause from the atomic lookup', async () => {
    mockAuthenticatedUser(readAllMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOne.mockResolvedValue({ _id: ID, name: 'Teammate lead', tenantId: 'tenantA', assignedUserId: 'someoneElse' });

    const res = await request(app).get(`/api/leads/${ID}`).set('Authorization', `Bearer ${tokenFor(readAllMember)}`);

    expect(res.status).toBe(200);
    expect(Lead.findOne).toHaveBeenCalledWith({ _id: ID, tenantId: 'tenantA' });
  });

  it('the widened scope applies to writes too — DELETE and assignment lose the assignedUserId clause', async () => {
    mockAuthenticatedUser(readAllPowerMember);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.findOneAndDelete.mockResolvedValue({ _id: ID, tenantId: 'tenantA' });
    Lead.findOneAndUpdate.mockResolvedValue({ _id: ID, tenantId: 'tenantA' });

    const del = await request(app).delete(`/api/leads/${ID}`).set('Authorization', `Bearer ${tokenFor(readAllPowerMember)}`);
    expect(del.status).toBe(200);
    expect(Lead.findOneAndDelete).toHaveBeenCalledWith({ _id: ID, tenantId: 'tenantA' });

    const assign = await request(app)
      .patch(`/api/leads/${ID}/assignment`)
      .set('Authorization', `Bearer ${tokenFor(readAllPowerMember)}`)
      .send({ assignedUserId: null });
    expect(assign.status).toBe(200);
    expect(Lead.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: ID, tenantId: 'tenantA' },
      { assignedUserId: null },
      expect.objectContaining({ new: true })
    );
  });

  it('LEADS_READ_ALL alone grants no operation — the read-only holder is still 403 on DELETE', async () => {
    mockAuthenticatedUser(readAllMember); // LEADS_READ + LEADS_READ_ALL only
    mockTenant();
    mockLeadManagementSubscription();

    const res = await request(app).delete(`/api/leads/${ID}`).set('Authorization', `Bearer ${tokenFor(readAllMember)}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
    expect(Lead.findOneAndDelete).not.toHaveBeenCalled();
  });
});
