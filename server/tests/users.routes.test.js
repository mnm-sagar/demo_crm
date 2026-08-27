/**
 * Fast, no-DB integration test for the FULL /api/users middleware chain
 * wired in routes/users.routes.js — one shared base chain plus a per-route
 * permission (module-wise CRUD matrix):
 *   authenticate + resolveTenantContext
 *   + requireRole(TENANT_OWNER, TENANT_USER) + requireFeature(USER_MANAGEMENT)
 *   + requirePermission(USERS_READ | USERS_CREATE | USERS_UPDATE | USERS_DELETE)
 *   + validate + controller
 *
 * NOTE the role gate widened: this module used to be TENANT_OWNER-only, so a
 * TENANT_USER was rejected 403 FORBIDDEN at requireRole. A Tenant Owner can
 * now DELEGATE individual user-management operations, so an ungranted
 * TENANT_USER is rejected 403 PERMISSION_DENIED one step later instead —
 * equally before any controller logic runs. The escalation risk that widening
 * introduces (a granted TENANT_USER reaching PATCH /:id for their own id) is
 * closed by the controller's assertPermissionsGrantAllowed and covered in
 * tests/users.crud.test.js.
 *
 * All models are mocked (User/Tenant/Subscription/Plan) so this proves the
 * WIRING/ORDER is correct — tenant gate before feature gate before permission
 * gate, feature gate checks the live plan, tenantId is always
 * req.user.tenantId — without needing a live Mongo. See
 * multitenancy.integration.test.js for the same behavior exercised against
 * real Mongo data (RUN_LIVE_DB_TESTS=1 gated, per
 * tests/auth.integration.test.js's documented pattern).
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
const { ROLES, SUBSCRIPTION_STATUS, FEATURES, PERMISSIONS } = require('../src/utils/constants');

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

  it('rejects an UNGRANTED TENANT_USER with 403 PERMISSION_DENIED and never runs the query', async () => {
    const user = {
      _id: 'u1',
      role: ROLES.TENANT_USER,
      tenantId: 'tenantA',
      isActive: true,
      tokenVersion: 0,
      permissions: [PERMISSIONS.LEADS_READ], // leads-only: nothing from the USERS_* module
    };
    mockAuthenticatedUser(user);
    mockTenant();
    mockFullCrmSubscription();
    User.find = jest.fn();

    const res = await request(app).get('/api/users').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
    expect(User.find).not.toHaveBeenCalled();
  });

  it('allows a TENANT_USER who HAS been granted USERS_READ — delegation is the point of widening the role gate', async () => {
    const user = {
      _id: 'u1',
      role: ROLES.TENANT_USER,
      tenantId: 'tenantA',
      isActive: true,
      tokenVersion: 0,
      permissions: [PERMISSIONS.USERS_READ],
    };
    mockAuthenticatedUser(user);
    mockTenant();
    mockFullCrmSubscription();
    User.find = jest.fn().mockReturnValue(makeQuery([]));
    User.countDocuments = jest.fn().mockResolvedValue(0);

    const res = await request(app).get('/api/users').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(res.status).toBe(200);
    // Still tenant-scoped to their OWN tenant, exactly as for the owner.
    expect(User.find).toHaveBeenCalledWith({ tenantId: 'tenantA' });
  });

  it('a granted TENANT_USER on a Lead-Management-only plan is still 403 FEATURE_NOT_AVAILABLE — a permission can never buy plan access', async () => {
    const user = {
      _id: 'u1',
      role: ROLES.TENANT_USER,
      tenantId: 'tenantA',
      isActive: true,
      tokenVersion: 0,
      permissions: Object.values(PERMISSIONS), // every permission there is
    };
    mockAuthenticatedUser(user);
    mockTenant();
    mockLeadOnlySubscription();
    User.find = jest.fn();

    const res = await request(app).get('/api/users').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FEATURE_NOT_AVAILABLE');
    expect(User.find).not.toHaveBeenCalled();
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

describe('POST /api/users — `permissions` defaulting and validation', () => {
  const OWNER = { _id: 'owner1', role: ROLES.TENANT_OWNER, tenantId: 'tenantA', isActive: true, tokenVersion: 0 };

  function authAsOwner() {
    mockAuthenticatedUser(OWNER);
    mockTenant();
    mockFullCrmSubscription();
    User.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(null) });
    User.hashPassword.mockResolvedValue('hashed-pw');
    User.create.mockResolvedValue({
      _id: 'newUser1',
      role: ROLES.TENANT_USER,
      tenantId: 'tenantA',
      toObject() {
        return this;
      },
    });
  }

  const BODY = { name: 'New Person', email: 'new@acme.test', password: 'Sup3rSecret!' };

  it('omitting `permissions` defaults to the least-privilege [LEADS_READ, LEADS_UPDATE]', async () => {
    authAsOwner();
    const res = await request(app).post('/api/users').set('Authorization', `Bearer ${tokenFor(OWNER)}`).send(BODY);

    expect(res.status).toBe(201);
    expect(User.create.mock.calls[0][0].permissions).toEqual([PERMISSIONS.LEADS_READ, PERMISSIONS.LEADS_UPDATE]);
  });

  it('an explicit empty array is respected exactly — NOT replaced by the default', async () => {
    authAsOwner();
    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${tokenFor(OWNER)}`)
      .send({ ...BODY, permissions: [] });

    expect(res.status).toBe(201);
    expect(User.create.mock.calls[0][0].permissions).toEqual([]);
  });

  it('an explicit array is stored verbatim', async () => {
    authAsOwner();
    const granted = [PERMISSIONS.LEADS_READ, PERMISSIONS.LEADS_READ_ALL, PERMISSIONS.USERS_READ];
    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${tokenFor(OWNER)}`)
      .send({ ...BODY, permissions: granted });

    expect(res.status).toBe(201);
    expect(User.create.mock.calls[0][0].permissions).toEqual(granted);
  });

  it('an unknown permission string is 422 VALIDATION_ERROR and never reaches User.create', async () => {
    authAsOwner();
    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${tokenFor(OWNER)}`)
      .send({ ...BODY, permissions: ['LEADS_READ', 'MANAGE_EVERYTHING'] });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(User.create).not.toHaveBeenCalled();
  });

  it('the superseded MANAGE_LEADS string is now unknown, and 422s rather than being silently stored', async () => {
    authAsOwner();
    const res = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${tokenFor(OWNER)}`)
      .send({ ...BODY, permissions: ['MANAGE_LEADS'] });

    expect(res.status).toBe(422);
    expect(User.create).not.toHaveBeenCalled();
  });
});

/**
 * Every /api/users route enforces its own specific permission. Each case
 * authenticates a TENANT_USER holding every OTHER users permission, so a
 * 403 can only have come from the route's own requirePermission step.
 */
describe('per-route permission enforcement on /api/users', () => {
  const ID = '507f1f77bcf86cd799439011';
  const ALL_USERS_PERMS = [
    PERMISSIONS.USERS_READ,
    PERMISSIONS.USERS_CREATE,
    PERMISSIONS.USERS_UPDATE,
    PERMISSIONS.USERS_DELETE,
  ];

  function withoutPermission(missing) {
    return {
      _id: 'granted1',
      role: ROLES.TENANT_USER,
      tenantId: 'tenantA',
      isActive: true,
      tokenVersion: 0,
      permissions: ALL_USERS_PERMS.filter((p) => p !== missing),
    };
  }

  function sendFor(route, token) {
    switch (route) {
      case 'list':
        return request(app).get('/api/users').set('Authorization', token);
      case 'create':
        return request(app)
          .post('/api/users')
          .set('Authorization', token)
          .send({ name: 'X', email: 'x@acme.test', password: 'Sup3rSecret!' });
      case 'get':
        return request(app).get(`/api/users/${ID}`).set('Authorization', token);
      case 'update':
        return request(app).patch(`/api/users/${ID}`).set('Authorization', token).send({ name: 'X' });
      case 'status':
        return request(app).patch(`/api/users/${ID}/status`).set('Authorization', token).send({ isActive: false });
      case 'delete':
        return request(app).delete(`/api/users/${ID}`).set('Authorization', token);
      default:
        throw new Error(`unknown route ${route}`);
    }
  }

  const cases = [
    ['GET    /api/users', 'list', PERMISSIONS.USERS_READ],
    ['POST   /api/users', 'create', PERMISSIONS.USERS_CREATE],
    ['GET    /api/users/:id', 'get', PERMISSIONS.USERS_READ],
    ['PATCH  /api/users/:id', 'update', PERMISSIONS.USERS_UPDATE],
    ['PATCH  /api/users/:id/status', 'status', PERMISSIONS.USERS_UPDATE],
    ['DELETE /api/users/:id', 'delete', PERMISSIONS.USERS_DELETE],
  ];

  it.each(cases)('%s requires %s — a TENANT_USER holding every OTHER users permission is 403 PERMISSION_DENIED, and no query runs', async (_label, route, permission) => {
    const user = withoutPermission(permission);
    mockAuthenticatedUser(user);
    mockTenant();
    mockFullCrmSubscription();
    User.find = jest.fn();
    User.findOneAndUpdate = jest.fn();
    User.findOneAndDelete = jest.fn();
    User.findOne.mockReset();

    const res = await sendFor(route, `Bearer ${tokenFor(user)}`);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
    expect(User.find).not.toHaveBeenCalled();
    expect(User.create).not.toHaveBeenCalled();
    expect(User.findOne).not.toHaveBeenCalled();
    expect(User.findOneAndUpdate).not.toHaveBeenCalled();
    expect(User.findOneAndDelete).not.toHaveBeenCalled();
  });
});
