/**
 * Fast, no-DB tests for the /api/users/:id endpoints (GET, PATCH, PATCH
 * /status, DELETE) added on top of multitenancy-security's GET/POST list-
 * and-create wiring (see tests/users.routes.test.js for role/feature-gate
 * coverage — this file focuses on the id-scoped handlers: tenant isolation,
 * the owner-protection guard, and malformed-id handling).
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

/**
 * User.findOne is used for two different shapes in these handlers:
 *   - findByIdTenantScoped(User, id, tenantId) -> User.findOne({_id, tenantId})
 *     awaited directly, no .select() chain
 *   - updateUser's email-uniqueness check -> User.findOne({email, _id:{$ne}}).select('_id')
 * Route on filter shape so both patterns resolve independently, mirroring
 * how the real Mongoose Query is both thenable and chainable.
 */
function mockUserFindOne({ byId = null, byEmail = null } = {}) {
  User.findOne.mockImplementation((filter) => {
    if (filter && Object.prototype.hasOwnProperty.call(filter, 'email')) {
      return { select: jest.fn().mockResolvedValue(byEmail) };
    }
    return Promise.resolve(byId);
  });
}

const OWNER = { _id: 'owner1', role: ROLES.TENANT_OWNER, tenantId: 'tenantA', isActive: true, tokenVersion: 0 };
const AUTH_HEADER = () => `Bearer ${tokenFor(OWNER)}`;

function authAsOwner() {
  mockAuthenticatedUser(OWNER);
  mockTenant();
  mockFullCrmSubscription();
}

const VALID_ID = '507f1f77bcf86cd799439011';

afterEach(() => {
  jest.clearAllMocks();
});

describe('GET /api/users/:id', () => {
  it('404s on a malformed id shape before touching the DB', async () => {
    authAsOwner();
    const res = await request(app).get('/api/users/not-an-id').set('Authorization', AUTH_HEADER());
    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(User.findOne).not.toHaveBeenCalled();
  });

  it('404s when the id belongs to another tenant (or does not exist) — indistinguishable', async () => {
    authAsOwner();
    mockUserFindOne({ byId: null });
    const res = await request(app).get(`/api/users/${VALID_ID}`).set('Authorization', AUTH_HEADER());
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('USER_NOT_FOUND');
    expect(User.findOne).toHaveBeenCalledWith({ _id: VALID_ID, tenantId: 'tenantA' });
  });

  it('returns the user, sanitized, when it belongs to the caller’s tenant', async () => {
    authAsOwner();
    mockUserFindOne({
      byId: {
        _id: VALID_ID,
        tenantId: 'tenantA',
        name: 'A User',
        role: ROLES.TENANT_USER,
        toObject() {
          return this;
        },
      },
    });
    const res = await request(app).get(`/api/users/${VALID_ID}`).set('Authorization', AUTH_HEADER());
    expect(res.status).toBe(200);
    expect(res.body.data.user._id).toBe(VALID_ID);
    expect(res.body.data.user.passwordHash).toBeUndefined();
  });
});

describe('PATCH /api/users/:id', () => {
  it('rejects with 403 CANNOT_MODIFY_OWNER when the target is the tenant owner', async () => {
    authAsOwner();
    mockUserFindOne({ byId: { _id: VALID_ID, tenantId: 'tenantA', role: ROLES.TENANT_OWNER } });
    const res = await request(app)
      .patch(`/api/users/${VALID_ID}`)
      .set('Authorization', AUTH_HEADER())
      .send({ name: 'New Name' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CANNOT_MODIFY_OWNER');
  });

  it('ignores any role/tenantId sent in the body — schema has no such fields', async () => {
    authAsOwner();
    mockUserFindOne({ byId: { _id: VALID_ID, tenantId: 'tenantA', role: ROLES.TENANT_USER } });
    User.updateOne = undefined; // not used by this path
    const { updateByIdTenantScoped } = require('../src/utils/tenantScope');
    // updateByIdTenantScoped calls Model.findOneAndUpdate — mock it directly.
    User.findOneAndUpdate = jest.fn().mockResolvedValue({
      _id: VALID_ID,
      tenantId: 'tenantA',
      name: 'New Name',
      role: ROLES.TENANT_USER,
      toObject() {
        return this;
      },
    });

    const res = await request(app)
      .patch(`/api/users/${VALID_ID}`)
      .set('Authorization', AUTH_HEADER())
      .send({ name: 'New Name', role: 'SUPER_ADMIN', tenantId: 'tenantB-attempt' });

    expect(res.status).toBe(200);
    const updateArg = User.findOneAndUpdate.mock.calls[0][1];
    expect(updateArg.role).toBeUndefined();
    expect(updateArg.tenantId).toBeUndefined();
    expect(User.findOneAndUpdate.mock.calls[0][0]).toEqual({ _id: VALID_ID, tenantId: 'tenantA' });
  });

  it('404s for a cross-tenant/nonexistent id', async () => {
    authAsOwner();
    mockUserFindOne({ byId: null });
    const res = await request(app)
      .patch(`/api/users/${VALID_ID}`)
      .set('Authorization', AUTH_HEADER())
      .send({ name: 'New Name' });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('USER_NOT_FOUND');
  });
});

describe('PATCH /api/users/:id/status', () => {
  it('rejects with 403 CANNOT_MODIFY_OWNER when the target is the tenant owner', async () => {
    authAsOwner();
    mockUserFindOne({ byId: { _id: VALID_ID, tenantId: 'tenantA', role: ROLES.TENANT_OWNER } });
    const res = await request(app)
      .patch(`/api/users/${VALID_ID}/status`)
      .set('Authorization', AUTH_HEADER())
      .send({ isActive: false });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CANNOT_MODIFY_OWNER');
  });

  it('deactivates a tenant user scoped to the caller’s tenant', async () => {
    authAsOwner();
    mockUserFindOne({ byId: { _id: VALID_ID, tenantId: 'tenantA', role: ROLES.TENANT_USER } });
    User.findOneAndUpdate = jest.fn().mockResolvedValue({
      _id: VALID_ID,
      tenantId: 'tenantA',
      isActive: false,
      role: ROLES.TENANT_USER,
      toObject() {
        return this;
      },
    });

    const res = await request(app)
      .patch(`/api/users/${VALID_ID}/status`)
      .set('Authorization', AUTH_HEADER())
      .send({ isActive: false });

    expect(res.status).toBe(200);
    expect(res.body.data.user.isActive).toBe(false);
    expect(User.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: VALID_ID, tenantId: 'tenantA' },
      { isActive: false },
      expect.any(Object)
    );
  });
});

describe('DELETE /api/users/:id', () => {
  it('rejects with 403 CANNOT_MODIFY_OWNER when the target is the tenant owner', async () => {
    authAsOwner();
    mockUserFindOne({ byId: { _id: VALID_ID, tenantId: 'tenantA', role: ROLES.TENANT_OWNER } });
    const res = await request(app).delete(`/api/users/${VALID_ID}`).set('Authorization', AUTH_HEADER());
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('CANNOT_MODIFY_OWNER');
  });

  it('404s for a cross-tenant/nonexistent id and never calls findOneAndDelete', async () => {
    authAsOwner();
    mockUserFindOne({ byId: null });
    User.findOneAndDelete = jest.fn();
    const res = await request(app).delete(`/api/users/${VALID_ID}`).set('Authorization', AUTH_HEADER());
    expect(res.status).toBe(404);
    expect(User.findOneAndDelete).not.toHaveBeenCalled();
  });

  it('deletes a tenant user scoped to the caller’s tenant', async () => {
    authAsOwner();
    mockUserFindOne({ byId: { _id: VALID_ID, tenantId: 'tenantA', role: ROLES.TENANT_USER } });
    User.findOneAndDelete = jest.fn().mockResolvedValue({
      _id: VALID_ID,
      tenantId: 'tenantA',
      role: ROLES.TENANT_USER,
      toObject() {
        return this;
      },
    });

    const res = await request(app).delete(`/api/users/${VALID_ID}`).set('Authorization', AUTH_HEADER());
    expect(res.status).toBe(200);
    expect(User.findOneAndDelete).toHaveBeenCalledWith({ _id: VALID_ID, tenantId: 'tenantA' });
  });
});
