/**
 * Fast, no-DB unit tests for the auth middleware chain
 * (authenticateJWT / loadAuthenticatedUser / ensureActiveUser / requireRole).
 * User.findById is mocked — these always run, regardless of whether a live
 * Mongo instance is reachable (see auth.integration.test.js for the
 * DB-backed end-to-end coverage).
 */
const express = require('express');
const request = require('supertest');

jest.mock('../src/models', () => ({
  User: { findById: jest.fn() },
}));

const { User } = require('../src/models');
const { authenticateJWT, loadAuthenticatedUser, ensureActiveUser } = require('../src/middleware/auth');
const requireRole = require('../src/middleware/requireRole');
const errorHandler = require('../src/middleware/errorHandler');
const { signAccessToken } = require('../src/utils/jwt');

function buildApp(...middlewares) {
  const app = express();
  app.use(express.json());
  app.get('/protected', ...middlewares, (req, res) => {
    res.json({ success: true, data: { ok: true, tokenPayload: req.tokenPayload || null } });
  });
  app.use(errorHandler);
  return app;
}

afterEach(() => {
  jest.clearAllMocks();
});

describe('authenticateJWT', () => {
  it('rejects a request with no Authorization header (missing token)', async () => {
    const res = await request(buildApp(authenticateJWT)).get('/protected');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, code: 'UNAUTHENTICATED' });
  });

  it('rejects a malformed/invalid token', async () => {
    const res = await request(buildApp(authenticateJWT))
      .get('/protected')
      .set('Authorization', 'Bearer not-a-real-jwt');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ success: false, code: 'UNAUTHENTICATED' });
  });

  it('accepts a validly signed token and decodes it onto req.tokenPayload', async () => {
    const token = signAccessToken({ _id: 'abc123', role: 'TENANT_OWNER', tenantId: 'tenant1', tokenVersion: 0 });
    const res = await request(buildApp(authenticateJWT))
      .get('/protected')
      .set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.tokenPayload).toMatchObject({ sub: 'abc123', role: 'TENANT_OWNER', tokenVersion: 0 });
  });
});

describe('loadAuthenticatedUser + ensureActiveUser', () => {
  function stubTokenPayload(payload) {
    return (req, res, next) => {
      req.tokenPayload = payload;
      next();
    };
  }

  it('rejects when the user no longer exists in the DB', async () => {
    User.findById.mockResolvedValue(null);
    const app = buildApp(stubTokenPayload({ sub: 'gone', tokenVersion: 0 }), loadAuthenticatedUser, ensureActiveUser);
    const res = await request(app).get('/protected');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHENTICATED');
  });

  it('rejects an inactive user (isActive=false)', async () => {
    User.findById.mockResolvedValue({ _id: 'u1', isActive: false, tokenVersion: 0, role: 'TENANT_USER' });
    const app = buildApp(stubTokenPayload({ sub: 'u1', tokenVersion: 0 }), loadAuthenticatedUser, ensureActiveUser);
    const res = await request(app).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('INACTIVE_USER');
  });

  it('rejects a token whose tokenVersion is stale (post-logout reuse)', async () => {
    User.findById.mockResolvedValue({ _id: 'u1', isActive: true, tokenVersion: 5, role: 'TENANT_USER' });
    const app = buildApp(stubTokenPayload({ sub: 'u1', tokenVersion: 4 }), loadAuthenticatedUser, ensureActiveUser);
    const res = await request(app).get('/protected');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('TOKEN_REVOKED');
  });

  it('passes through for an active user with a matching tokenVersion', async () => {
    User.findById.mockResolvedValue({ _id: 'u1', isActive: true, tokenVersion: 0, role: 'TENANT_USER' });
    const app = buildApp(stubTokenPayload({ sub: 'u1', tokenVersion: 0 }), loadAuthenticatedUser, ensureActiveUser);
    const res = await request(app).get('/protected');
    expect(res.status).toBe(200);
  });
});

describe('requireRole', () => {
  function stubUser(role) {
    return (req, res, next) => {
      req.user = { role };
      next();
    };
  }

  it('denies a role that is not in the allow-list', async () => {
    const app = buildApp(stubUser('TENANT_USER'), requireRole('SUPER_ADMIN'));
    const res = await request(app).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('denies a TENANT_OWNER on a SUPER_ADMIN-only route (tenant roles cannot reach Super Admin routes)', async () => {
    const app = buildApp(stubUser('TENANT_OWNER'), requireRole('SUPER_ADMIN'));
    const res = await request(app).get('/protected');
    expect(res.status).toBe(403);
  });

  it('allows a role that is in the allow-list', async () => {
    const app = buildApp(stubUser('SUPER_ADMIN'), requireRole('SUPER_ADMIN'));
    const res = await request(app).get('/protected');
    expect(res.status).toBe(200);
  });

  it('allows any of multiple allowed roles', async () => {
    const app = buildApp(stubUser('TENANT_USER'), requireRole('TENANT_OWNER', 'TENANT_USER'));
    const res = await request(app).get('/protected');
    expect(res.status).toBe(200);
  });
});
