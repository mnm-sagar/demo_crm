/**
 * Fast, no-DB unit tests for requirePermission (middleware/requirePermission.js).
 * No models are touched at all — this middleware only reads req.user.role/
 * req.user.permissions, both already resolved by earlier middleware — so
 * unlike requireFeature.test.js there is nothing to mock.
 */
const express = require('express');
const request = require('supertest');

const requirePermission = require('../src/middleware/requirePermission');
const errorHandler = require('../src/middleware/errorHandler');
const { ROLES, PERMISSIONS } = require('../src/utils/constants');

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
    const res = await request(buildApp(owner, PERMISSIONS.MANAGE_LEADS)).get('/protected');
    expect(res.status).toBe(200);
  });

  it('passes a TENANT_OWNER even with no permissions field at all', async () => {
    const owner = { _id: 'owner1', role: ROLES.TENANT_OWNER };
    const res = await request(buildApp(owner, PERMISSIONS.MANAGE_LEADS)).get('/protected');
    expect(res.status).toBe(200);
  });

  it('passes a TENANT_USER whose permissions array includes the required permission', async () => {
    const user = { _id: 'u1', role: ROLES.TENANT_USER, permissions: [PERMISSIONS.MANAGE_LEADS] };
    const res = await request(buildApp(user, PERMISSIONS.MANAGE_LEADS)).get('/protected');
    expect(res.status).toBe(200);
  });

  it('rejects (403 PERMISSION_DENIED) a TENANT_USER whose permissions array does not include it', async () => {
    const user = { _id: 'u1', role: ROLES.TENANT_USER, permissions: [] };
    const res = await request(buildApp(user, PERMISSIONS.MANAGE_LEADS)).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('rejects (403 PERMISSION_DENIED) a TENANT_USER with no permissions field at all, instead of crashing', async () => {
    const user = { _id: 'u1', role: ROLES.TENANT_USER };
    const res = await request(buildApp(user, PERMISSIONS.MANAGE_LEADS)).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('fails closed (403 PERMISSION_DENIED) for a role other than TENANT_OWNER/TENANT_USER instead of crashing (defensive — should be unreachable given requireRole already ran)', async () => {
    const admin = { _id: 'admin1', role: ROLES.SUPER_ADMIN, permissions: [PERMISSIONS.MANAGE_LEADS] };
    const res = await request(buildApp(admin, PERMISSIONS.MANAGE_LEADS)).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PERMISSION_DENIED');
  });

  it('rejects (401 UNAUTHENTICATED) when req.user is missing entirely, instead of crashing', async () => {
    const res = await request(buildApp(undefined, PERMISSIONS.MANAGE_LEADS)).get('/protected');
    expect(res.status).toBe(401);
  });
});
