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
const { ROLES, SUBSCRIPTION_STATUS, FEATURES, PERMISSIONS } = require('../src/utils/constants');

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

/**
 * SELF-ESCALATION — the security invariant of the whole module-wise
 * permission model.
 *
 * Widening /api/users from TENANT_OWNER-only to "any tenant role with the
 * right permission" makes PATCH /api/users/:id reachable by a TENANT_USER
 * for ANY member of their tenant, INCLUDING THEIR OWN ID — a route that was
 * structurally unreachable for them before. Without a guard, a user granted
 * USERS_UPDATE could simply PATCH themselves with the full permission matrix
 * and self-promote, which would make every other permission check in the
 * codebase decorative.
 *
 * Rule enforced by users.controller.js's assertPermissionsGrantAllowed:
 * ONLY a TENANT_OWNER may set or modify the `permissions` field, on create
 * or on update. A non-owner supplying it is rejected outright with
 * 403 PERMISSION_GRANT_DENIED — deliberately an explicit rejection rather
 * than a silent strip, so the attempt is visible and auditable instead of
 * appearing to succeed.
 */
describe('permissions field is TENANT_OWNER-only (self-escalation guard)', () => {
  const GRANTED_USER_ID = '507f1f77bcf86cd799439055';
  const GRANTED_USER = {
    _id: GRANTED_USER_ID,
    role: ROLES.TENANT_USER,
    tenantId: 'tenantA',
    isActive: true,
    tokenVersion: 0,
    // Deliberately holds BOTH mutating users permissions — so any rejection
    // below is provably the permissions-field guard, not requirePermission.
    permissions: [PERMISSIONS.USERS_READ, PERMISSIONS.USERS_CREATE, PERMISSIONS.USERS_UPDATE, PERMISSIONS.USERS_DELETE],
  };

  function authAsGrantedUser() {
    mockAuthenticatedUser(GRANTED_USER);
    mockTenant();
    mockFullCrmSubscription();
    User.findOne.mockReset();
    User.findOneAndUpdate = jest.fn();
    User.create.mockReset();
  }

  const GRANTED_HEADER = () => `Bearer ${tokenFor(GRANTED_USER)}`;

  it('THE ATTACK: a TENANT_USER with USERS_UPDATE patching THEIR OWN id with the full permission matrix is 403 PERMISSION_GRANT_DENIED, and nothing is written', async () => {
    authAsGrantedUser();

    const res = await request(app)
      .patch(`/api/users/${GRANTED_USER_ID}`) // their own id
      .set('Authorization', GRANTED_HEADER())
      .send({ permissions: Object.values(PERMISSIONS) });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_GRANT_DENIED');
    expect(User.findOneAndUpdate).not.toHaveBeenCalled();
    // The guard runs BEFORE the target lookup, so the response is identical
    // whether the id is their own, a teammate's, another tenant's, or fake —
    // it cannot be used to probe for real ids either.
    expect(User.findOne).not.toHaveBeenCalled();
  });

  it('the same rejection for a TEAMMATE’s id — the rule is about the FIELD, not the target', async () => {
    authAsGrantedUser();

    const res = await request(app)
      .patch(`/api/users/${VALID_ID}`)
      .set('Authorization', GRANTED_HEADER())
      .send({ permissions: [PERMISSIONS.LEADS_READ] });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_GRANT_DENIED');
    expect(User.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('even a seemingly harmless `permissions: []` (a downgrade) is rejected for a non-owner — no bypass by degrees', async () => {
    authAsGrantedUser();

    const res = await request(app)
      .patch(`/api/users/${VALID_ID}`)
      .set('Authorization', GRANTED_HEADER())
      .send({ permissions: [] });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_GRANT_DENIED');
    expect(User.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('a TENANT_USER with USERS_CREATE cannot mint a privileged peer either — POST with `permissions` is 403 and User.create is never reached', async () => {
    authAsGrantedUser();

    const res = await request(app)
      .post('/api/users')
      .set('Authorization', GRANTED_HEADER())
      .send({
        name: 'Puppet',
        email: 'puppet@acme.test',
        password: 'Sup3rSecret!',
        permissions: Object.values(PERMISSIONS),
      });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_GRANT_DENIED');
    expect(User.create).not.toHaveBeenCalled();
  });

  it('a TENANT_USER with USERS_CREATE CAN still create a user without the field — which then gets the least-privilege default', async () => {
    authAsGrantedUser();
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

    const res = await request(app)
      .post('/api/users')
      .set('Authorization', GRANTED_HEADER())
      .send({ name: 'Colleague', email: 'colleague@acme.test', password: 'Sup3rSecret!' });

    expect(res.status).toBe(201);
    const createArg = User.create.mock.calls[0][0];
    expect(createArg.permissions).toEqual([PERMISSIONS.LEADS_READ, PERMISSIONS.LEADS_UPDATE]);
    // ...and still cannot be an owner or an admin: role is hardcoded server-side.
    expect(createArg.role).toBe(ROLES.TENANT_USER);
    expect(createArg.tenantId).toBe('tenantA');
  });

  it('the guard is narrow: a granted TENANT_USER CAN still edit name/email — only the privilege field is owner-reserved', async () => {
    authAsGrantedUser();
    User.findOne.mockImplementation((filter) => {
      if (filter && Object.prototype.hasOwnProperty.call(filter, 'email')) {
        return { select: jest.fn().mockResolvedValue(null) };
      }
      return Promise.resolve({ _id: VALID_ID, tenantId: 'tenantA', role: ROLES.TENANT_USER });
    });
    User.findOneAndUpdate = jest.fn().mockResolvedValue({
      _id: VALID_ID,
      tenantId: 'tenantA',
      name: 'Renamed',
      role: ROLES.TENANT_USER,
      toObject() {
        return this;
      },
    });

    const res = await request(app)
      .patch(`/api/users/${VALID_ID}`)
      .set('Authorization', GRANTED_HEADER())
      .send({ name: 'Renamed' });

    expect(res.status).toBe(200);
    expect(User.findOneAndUpdate.mock.calls[0][1].permissions).toBeUndefined();
  });

  it('a granted TENANT_USER still cannot touch the OWNER account — assertNotOwner is unchanged', async () => {
    authAsGrantedUser();
    mockUserFindOne({ byId: { _id: VALID_ID, tenantId: 'tenantA', role: ROLES.TENANT_OWNER } });

    const patch = await request(app)
      .patch(`/api/users/${VALID_ID}`)
      .set('Authorization', GRANTED_HEADER())
      .send({ name: 'Hijack' });
    expect(patch.status).toBe(403);
    expect(patch.body.code).toBe('CANNOT_MODIFY_OWNER');

    const status = await request(app)
      .patch(`/api/users/${VALID_ID}/status`)
      .set('Authorization', GRANTED_HEADER())
      .send({ isActive: false });
    expect(status.status).toBe(403);
    expect(status.body.code).toBe('CANNOT_MODIFY_OWNER');

    const del = await request(app).delete(`/api/users/${VALID_ID}`).set('Authorization', GRANTED_HEADER());
    expect(del.status).toBe(403);
    expect(del.body.code).toBe('CANNOT_MODIFY_OWNER');
  });

  it('THE OWNER is unaffected — a TENANT_OWNER may set permissions on update, and the value reaches the atomic tenant-scoped write', async () => {
    authAsOwner();
    const granted = [PERMISSIONS.LEADS_READ, PERMISSIONS.LEADS_READ_ALL, PERMISSIONS.USERS_READ];
    mockUserFindOne({ byId: { _id: VALID_ID, tenantId: 'tenantA', role: ROLES.TENANT_USER } });
    User.findOneAndUpdate = jest.fn().mockResolvedValue({
      _id: VALID_ID,
      tenantId: 'tenantA',
      permissions: granted,
      role: ROLES.TENANT_USER,
      toObject() {
        return this;
      },
    });

    const res = await request(app)
      .patch(`/api/users/${VALID_ID}`)
      .set('Authorization', AUTH_HEADER())
      .send({ permissions: granted });

    expect(res.status).toBe(200);
    expect(User.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: VALID_ID, tenantId: 'tenantA' },
      { permissions: granted },
      expect.any(Object)
    );
    expect(res.body.data.user.permissions).toEqual(granted);
  });

  it('an unknown permission string is 422 even from the owner — the matrix is closed at validation', async () => {
    authAsOwner();
    User.findOneAndUpdate = jest.fn();

    const res = await request(app)
      .patch(`/api/users/${VALID_ID}`)
      .set('Authorization', AUTH_HEADER())
      .send({ permissions: ['SUPER_ADMIN_EVERYTHING'] });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(User.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
