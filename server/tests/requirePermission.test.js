/**
 * Fast, no-DB unit tests for requirePermission (middleware/requirePermission.js).
 * No models are touched at all — this middleware only reads req.user.role/
 * req.user.permissions, both already resolved by earlier middleware — so
 * unlike requireFeature.test.js there is nothing to mock.
 *
 * The middleware itself is generic and did not change when the coarse
 * single-`MANAGE_LEADS` model was replaced by the module-wise CRUD matrix
 * (utils/constants.js PERMISSIONS); these tests assert exactly that — the
 * SPECIFIC permission a route names is the one checked, and holding a
 * different permission from the same module is not a substitute.
 */
const express = require('express');
const request = require('supertest');

const requirePermission = require('../src/middleware/requirePermission');
const errorHandler = require('../src/middleware/errorHandler');
const { ROLES, PERMISSIONS, PERMISSION_GROUPS } = require('../src/utils/constants');

function buildApp(stubUser, permission) {
  const app = express();
  app.use(express.json());
  app.get(
    '/protected',
    (req, res, next) => {
      req.user = stubUser;
      next();
    },
    requirePermission(permission),
    (req, res) => {
      res.json({ success: true, data: { ok: true } });
    }
  );
  app.use(errorHandler);
  return app;
}

describe('requirePermission', () => {
  it('always passes a TENANT_OWNER regardless of its permissions array (missing, empty, or not containing the permission)', async () => {
    const owner = { _id: 'owner1', role: ROLES.TENANT_OWNER, permissions: [] };
    const res = await request(buildApp(owner, PERMISSIONS.LEADS_READ)).get('/protected');
    expect(res.status).toBe(200);
  });

  it('passes a TENANT_OWNER even with no permissions field at all', async () => {
    const owner = { _id: 'owner1', role: ROLES.TENANT_OWNER };
    const res = await request(buildApp(owner, PERMISSIONS.USERS_DELETE)).get('/protected');
    expect(res.status).toBe(200);
  });

  it('passes a TENANT_USER whose permissions array includes the required permission', async () => {
    const user = { _id: 'u1', role: ROLES.TENANT_USER, permissions: [PERMISSIONS.LEADS_READ] };
    const res = await request(buildApp(user, PERMISSIONS.LEADS_READ)).get('/protected');
    expect(res.status).toBe(200);
  });

  it('rejects (403 PERMISSION_DENIED) a TENANT_USER whose permissions array does not include it', async () => {
    const user = { _id: 'u1', role: ROLES.TENANT_USER, permissions: [] };
    const res = await request(buildApp(user, PERMISSIONS.LEADS_READ)).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('rejects (403 PERMISSION_DENIED) a TENANT_USER with no permissions field at all, instead of crashing', async () => {
    const user = { _id: 'u1', role: ROLES.TENANT_USER };
    const res = await request(buildApp(user, PERMISSIONS.LEADS_READ)).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('fails closed (403 PERMISSION_DENIED) for a role other than TENANT_OWNER/TENANT_USER instead of crashing (defensive — should be unreachable given requireRole already ran)', async () => {
    const admin = { _id: 'admin1', role: ROLES.SUPER_ADMIN, permissions: [PERMISSIONS.LEADS_READ] };
    const res = await request(buildApp(admin, PERMISSIONS.LEADS_READ)).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('rejects (401 UNAUTHENTICATED) when req.user is missing entirely, instead of crashing', async () => {
    const res = await request(buildApp(undefined, PERMISSIONS.LEADS_READ)).get('/protected');
    expect(res.status).toBe(401);
  });
});

describe('requirePermission — the module-wise matrix is checked per-permission, not per-module', () => {
  it('holding LEADS_READ does NOT satisfy LEADS_DELETE (same module, different action)', async () => {
    const user = { _id: 'u1', role: ROLES.TENANT_USER, permissions: [PERMISSIONS.LEADS_READ] };
    const res = await request(buildApp(user, PERMISSIONS.LEADS_DELETE)).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('holding every LEADS_* permission does NOT satisfy a USERS_* one (different module)', async () => {
    const user = {
      _id: 'u1',
      role: ROLES.TENANT_USER,
      permissions: PERMISSION_GROUPS[0].permissions.slice(),
    };
    const res = await request(buildApp(user, PERMISSIONS.USERS_READ)).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('every permission in the matrix is independently enforceable — granting exactly one permits exactly that one', async () => {
    const all = PERMISSION_GROUPS.flatMap((group) => group.permissions);
    for (const granted of all) {
      for (const required of all) {
        const user = { _id: 'u1', role: ROLES.TENANT_USER, permissions: [granted] };
        // eslint-disable-next-line no-await-in-loop
        const res = await request(buildApp(user, required)).get('/protected');
        expect(res.status).toBe(granted === required ? 200 : 403);
      }
    }
  });
});

describe('PERMISSIONS / PERMISSION_GROUPS export shape (consumed by the frontend checkbox matrix)', () => {
  it('every PERMISSIONS value appears in exactly one group, and every grouped value is a real permission', () => {
    const declared = Object.values(PERMISSIONS);
    const grouped = PERMISSION_GROUPS.flatMap((group) => group.permissions);

    expect(new Set(grouped).size).toBe(grouped.length); // no duplicates across groups
    expect(grouped.slice().sort()).toEqual(declared.slice().sort());
  });

  it('each group names a real FEATURES module, so a UI can gate the group by the tenant plan', () => {
    const { FEATURES } = require('../src/utils/constants');
    for (const group of PERMISSION_GROUPS) {
      expect(Object.values(FEATURES)).toContain(group.module);
      expect(typeof group.label).toBe('string');
      expect(group.permissions.length).toBeGreaterThan(0);
    }
  });

  it('is frozen — a consumer cannot mutate the matrix at runtime', () => {
    expect(Object.isFrozen(PERMISSIONS)).toBe(true);
    expect(Object.isFrozen(PERMISSION_GROUPS)).toBe(true);
    PERMISSION_GROUPS.forEach((group) => {
      expect(Object.isFrozen(group)).toBe(true);
      expect(Object.isFrozen(group.permissions)).toBe(true);
    });
  });
});
