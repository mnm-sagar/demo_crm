/**
 * Fast, no-DB integration test for the FULL /api/users middleware chain
 * wired in routes/users.routes.js:
 *   authenticate + resolveTenantContext + requireRole(TENANT_OWNER)
 *   + requireFeature(USER_MANAGEMENT) + validate + controller
 *
 * All models are mocked (User/Tenant/Subscription/Plan) so this proves the
 * WIRING/ORDER is correct — role gate before feature gate, feature gate
 * checks the live plan, tenantId is always req.user.tenantId — without
 * needing a live Mongo. See multitenancy.integration.test.js for the same
 * behavior exercised against real Mongo data (RUN_LIVE_DB_TESTS=1 gated,
 * per tests/auth.integration.test.js's documented pattern).
 */
const request = require('supertest');

jest.mock('../src/models', () => ({
  User: {
    findById: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    hashPassword: jest.fn(),
  },
  Tenant: { findById: jest.fn() },
  Subscription: { findOne: jest.fn() },
  Plan: { findById: jest.fn() },
}));

const { User, Tenant, Subscription, Plan } = require('../src/models');
const app = require('../src/app');
const { signAccessToken } = require('../src/utils/jwt');
const { ROLES, SUBSCRIPTION_STATUS, FEATURES } = require('../src/utils/constants');

function makeQuery(result) {
  const q = {
    sort: jest.fn(() => q),
    skip: jest.fn(() => q),
    limit: jest.fn(() => Promise.resolve(result)),
  };
  return q;
}

function mockSortable(resolvedValue) {
  return { sort: jest.fn().mockResolvedValue(resolvedValue) };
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

function mockFullCrmSubscription() {
  Subscription.findOne.mockReturnValue(
    mockSortable({ _id: 'subFull', status: SUBSCRIPTION_STATUS.ACTIVE, endDate: null, planId: 'planFull' })
  );
  Plan.findById.mockResolvedValue({
    _id: 'planFull',
    isActive: true,
    features: [FEATURES.LEAD_MANAGEMENT, FEATURES.USER_MANAGEMENT],
  });
}

function mockLeadOnlySubscription() {
  Subscription.findOne.mockReturnValue(
    mockSortable({ _id: 'subLead', status: SUBSCRIPTION_STATUS.ACTIVE, endDate: null, planId: 'planLead' })
  );
  Plan.findById.mockResolvedValue({ _id: 'planLead', isActive: true, features: [FEATURES.LEAD_MANAGEMENT] });
}

afterEach(() => {
  jest.clearAllMocks();
});

describe('GET /api/users — middleware chain', () => {
  it('rejects with 401 UNAUTHENTICATED when no token is supplied', async () => {
    const res = await request(app).get('/api/users');
    expect(res.status).toBe(401);
  });

  it('rejects a TENANT_USER with 403 FORBIDDEN (requireRole runs before requireFeature)', async () => {
    const user = { _id: 'u1', role: ROLES.TENANT_USER, tenantId: 'tenantA', isActive: true, tokenVersion: 0 };
    mockAuthenticatedUser(user);
    mockTenant();

    const res = await request(app).get('/api/users').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
    // requireFeature must never even be consulted for a role that's already rejected.
    expect(Subscription.findOne).not.toHaveBeenCalled();
  });

  it('rejects a SUPER_ADMIN (tenantId=null) with 403 NO_TENANT_CONTEXT — never falls through to a tenant-scoped query', async () => {
    const user = { _id: 'admin1', role: ROLES.SUPER_ADMIN, tenantId: null, isActive: true, tokenVersion: 0 };
    mockAuthenticatedUser(user);

    const res = await request(app).get('/api/users').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NO_TENANT_CONTEXT');
    expect(Tenant.findById).not.toHaveBeenCalled();
  });

  it('rejects a TENANT_OWNER on a Lead-Management-only plan with 403 FEATURE_NOT_AVAILABLE', async () => {
    const user = { _id: 'owner1', role: ROLES.TENANT_OWNER, tenantId: 'tenantA', isActive: true, tokenVersion: 0 };
    mockAuthenticatedUser(user);
    mockTenant();
    mockLeadOnlySubscription();

    const res = await request(app).get('/api/users').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FEATURE_NOT_AVAILABLE');
  });

  it('allows a TENANT_OWNER on Full CRM and returns only that tenant’s users', async () => {
    const user = { _id: 'owner1', role: ROLES.TENANT_OWNER, tenantId: 'tenantA', isActive: true, tokenVersion: 0 };
    mockAuthenticatedUser(user);
    mockTenant();
    mockFullCrmSubscription();
    User.find = jest.fn().mockReturnValue(
      makeQuery([{ _id: 'u1', tenantId: 'tenantA', name: 'A User', role: ROLES.TENANT_USER, toObject() { return this; } }])
    );
    User.countDocuments = jest.fn().mockResolvedValue(1);

    const res = await request(app).get('/api/users').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(res.status).toBe(200);
    expect(res.body.data.users).toHaveLength(1);
    // The tenant filter passed to User.find must be req.user.tenantId, not
    // anything from the query string.
    expect(User.find).toHaveBeenCalledWith({ tenantId: 'tenantA' });
  });

  it('ignores a client-supplied tenantId query param entirely', async () => {
    const user = { _id: 'owner1', role: ROLES.TENANT_OWNER, tenantId: 'tenantA', isActive: true, tokenVersion: 0 };
    mockAuthenticatedUser(user);
    mockTenant();
    mockFullCrmSubscription();
    User.find = jest.fn().mockReturnValue(makeQuery([]));
    User.countDocuments = jest.fn().mockResolvedValue(0);

    await request(app)
      .get('/api/users?tenantId=tenantB-attempt')
      .set('Authorization', `Bearer ${tokenFor(user)}`);

    expect(User.find).toHaveBeenCalledWith({ tenantId: 'tenantA' });
  });
});

describe('POST /api/users — creation is always scoped + role-locked', () => {
  it('creates a TENANT_USER under req.user.tenantId regardless of any role/tenantId sent in the body', async () => {
    const user = { _id: 'owner1', role: ROLES.TENANT_OWNER, tenantId: 'tenantA', isActive: true, tokenVersion: 0 };
    mockAuthenticatedUser(user);
    mockTenant();
    mockFullCrmSubscription();
    User.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(null) });
    User.hashPassword.mockResolvedValue('hashed-pw');
    User.create.mockResolvedValue({
      _id: 'newUser1',
      name: 'New Person',
      email: 'new@acme.test',
      role: ROLES.TENANT_USER,
      tenantId: 'tenantA',
      toObject() {
        return this;
      },
    });

    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${tokenFor(user)}`)
      .send({
        name: 'New Person',
        email: 'new@acme.test',
        password: 'Sup3rSecret!',
        role: 'SUPER_ADMIN', // attempted elevation — must be ignored
        tenantId: 'tenantB-attempt', // attempted cross-tenant write — must be ignored
      });

    expect(res.status).toBe(201);
    expect(User.create).toHaveBeenCalledWith(
      expect.objectContaining({ role: ROLES.TENANT_USER, tenantId: 'tenantA' })
    );
    // Zod strips unknown keys by default — role/tenantId from the body must
    // never have reached User.create as anything other than the hardcoded
    // server-derived values asserted above.
    const createArg = User.create.mock.calls[0][0];
    expect(createArg.tenantId).toBe('tenantA');
    expect(createArg.role).toBe(ROLES.TENANT_USER);
  });

  it('rejects with 403 FEATURE_NOT_AVAILABLE for a Lead-Management-only plan, and never calls User.create', async () => {
    const user = { _id: 'owner1', role: ROLES.TENANT_OWNER, tenantId: 'tenantA', isActive: true, tokenVersion: 0 };
    mockAuthenticatedUser(user);
    mockTenant();
    mockLeadOnlySubscription();

    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${tokenFor(user)}`)
      .send({ name: 'X', email: 'x@acme.test', password: 'Sup3rSecret!' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FEATURE_NOT_AVAILABLE');
    expect(User.create).not.toHaveBeenCalled();
  });
});
