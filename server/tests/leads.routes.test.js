/**
 * Fast, no-DB integration test for the FULL /api/leads middleware chain
 * wired in routes/leads.routes.js — two chains:
 *   leadAccess (list/get/edit/status, both roles):
 *     authenticate + resolveTenantContext
 *     + requireRole(TENANT_OWNER, TENANT_USER) + requireFeature(LEAD_MANAGEMENT)
 *     + requirePermission(MANAGE_LEADS) + validate + controller
 *   ownerOnlyLeadAccess (create/delete/assignment, TENANT_OWNER only):
 *     authenticate + resolveTenantContext
 *     + requireRole(TENANT_OWNER) + requireFeature(LEAD_MANAGEMENT)
 *     + validate + controller
 *
 * All models are mocked (Lead/User/Tenant/Subscription/Plan) so this proves
 * the WIRING/ORDER/VALIDATION is correct — both tenant roles can reach
 * list/get/edit/status leads, a missing LEAD_MANAGEMENT feature is
 * rejected, a TENANT_USER missing the MANAGE_LEADS permission is rejected
 * even with an active plan, a TENANT_USER is blocked entirely (403
 * FORBIDDEN) from create/delete/assignment regardless of MANAGE_LEADS, a
 * TENANT_USER's list/get/edit/status is additionally scoped to
 * assignedUserId === their own id, tenantId is always req.user.tenantId,
 * assignment re-verifies the target user's tenant at write time — without
 * needing a live Mongo. See tests/leads.integration.test.js for the same
 * behavior (plus the CLAUDE.md §14 cross-tenant hostile-test suite)
 * exercised against real Mongo data (RUN_LIVE_DB_TESTS=1 gated, per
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
// Has MANAGE_LEADS — represents the backfilled/default case (see
// controllers/users.controller.js's createUser default and
// multitenancy-security's live-data backfill) so every pre-existing test
// below that exercises a TENANT_USER's leads access keeps its original
// meaning unchanged.
const teamMember = {
  _id: 'user1',
  role: ROLES.TENANT_USER,
  tenantId: 'tenantA',
  isActive: true,
  tokenVersion: 0,
  permissions: [PERMISSIONS.MANAGE_LEADS],
};
// Same tenant/plan access as teamMember, but explicitly lacks MANAGE_LEADS —
// used by the requirePermission wiring tests below.
const restrictedTeamMember = {
  _id: 'user2',
  role: ROLES.TENANT_USER,
  tenantId: 'tenantA',
  isActive: true,
  tokenVersion: 0,
  permissions: [],
};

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

  it('rejects a TENANT_USER without MANAGE_LEADS with 403 PERMISSION_DENIED, even with an active Full CRM subscription (requireFeature passes, requirePermission still rejects)', async () => {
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

describe('TENANT_USER assigned-to-self scoping (list/get/edit/status)', () => {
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

describe('TENANT_USER is blocked entirely from create/delete/assignment (403 FORBIDDEN, regardless of MANAGE_LEADS)', () => {
  it('POST /api/leads → 403 FORBIDDEN, Lead.create never called', async () => {
    mockAuthenticatedUser(teamMember); // has MANAGE_LEADS
    mockTenant();
    mockLeadManagementSubscription();

    const res = await request(app)
      .post('/api/leads')
      .set('Authorization', `Bearer ${tokenFor(teamMember)}`)
      .send({ name: 'Attempted Create' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(Lead.create).not.toHaveBeenCalled();
  });

  it('DELETE /api/leads/:id → 403 FORBIDDEN, Lead.findOneAndDelete never called', async () => {
    mockAuthenticatedUser(teamMember);
    mockTenant();
    mockLeadManagementSubscription();

    const res = await request(app)
      .delete('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(teamMember)}`);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(Lead.findOneAndDelete).not.toHaveBeenCalled();
  });

  it('PATCH /api/leads/:id/assignment → 403 FORBIDDEN, no User/Lead lookup performed', async () => {
    mockAuthenticatedUser(teamMember);
    mockTenant();
    mockLeadManagementSubscription();

    const res = await request(app)
      .patch('/api/leads/507f1f77bcf86cd799439011/assignment')
      .set('Authorization', `Bearer ${tokenFor(teamMember)}`)
      .send({ assignedUserId: 'user1' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    expect(User.findOne).not.toHaveBeenCalled();
    expect(Lead.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('TENANT_OWNER is unaffected — create/delete/assignment still work', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    mockLeadManagementSubscription();
    Lead.create.mockResolvedValue({ _id: 'lead1', name: 'Owner Lead', tenantId: 'tenantA' });
    Lead.findOneAndDelete.mockResolvedValue({ _id: '507f1f77bcf86cd799439011', tenantId: 'tenantA' });

    const create = await request(app)
      .post('/api/leads')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ name: 'Owner Lead' });
    expect(create.status).toBe(201);

    const del = await request(app)
      .delete('/api/leads/507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(del.status).toBe(200);
  });
});
