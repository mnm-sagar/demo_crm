/**
 * Fast, no-DB unit tests for resolveTenantContext (middleware/tenantContext.js).
 * Tenant.findById is mocked — these always run, regardless of whether a live
 * Mongo instance is reachable (see multitenancy.integration.test.js for the
 * DB-backed end-to-end coverage of the same middleware, gated behind
 * RUN_LIVE_DB_TESTS=1 per the pattern established in
 * tests/auth.integration.test.js).
 */
const express = require('express');
const request = require('supertest');

jest.mock('../src/models', () => ({
  Tenant: { findById: jest.fn() },
}));

const { Tenant } = require('../src/models');
const resolveTenantContext = require('../src/middleware/tenantContext');
const errorHandler = require('../src/middleware/errorHandler');

function buildApp(stubUser) {
  const app = express();
  app.use(express.json());
  app.get(
    '/protected',
    (req, res, next) => {
      req.user = stubUser;
      next();
    },
    resolveTenantContext,
    (req, res) => {
      res.json({ success: true, data: { tenantId: req.tenant._id } });
    }
  );
  app.use(errorHandler);
  return app;
}

afterEach(() => {
  jest.clearAllMocks();
});

describe('resolveTenantContext', () => {
  it('rejects cleanly (403 NO_TENANT_CONTEXT) for a user with tenantId=null (e.g. SUPER_ADMIN) instead of crashing', async () => {
    const res = await request(buildApp({ _id: 'super1', role: 'SUPER_ADMIN', tenantId: null })).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ success: false, code: 'NO_TENANT_CONTEXT' });
    expect(Tenant.findById).not.toHaveBeenCalled();
  });

  it('rejects cleanly (403) for a user with tenantId=undefined instead of crashing', async () => {
    const res = await request(buildApp({ _id: 'u1', role: 'TENANT_OWNER' })).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NO_TENANT_CONTEXT');
  });

  it('rejects with 404 TENANT_NOT_FOUND if the Tenant document no longer exists (data-integrity edge case)', async () => {
    Tenant.findById.mockResolvedValue(null);
    const res = await request(buildApp({ _id: 'u1', role: 'TENANT_OWNER', tenantId: 'tenantA' })).get('/protected');
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('TENANT_NOT_FOUND');
  });

  it('rejects with 403 TENANT_INACTIVE if the tenant has been deactivated', async () => {
    Tenant.findById.mockResolvedValue({ _id: 'tenantA', isActive: false });
    const res = await request(buildApp({ _id: 'u1', role: 'TENANT_OWNER', tenantId: 'tenantA' })).get('/protected');
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('TENANT_INACTIVE');
  });

  it('sets req.tenant from user.tenantId (never from body/query/params) and calls next()', async () => {
    Tenant.findById.mockResolvedValue({ _id: 'tenantA', isActive: true });
    const res = await request(buildApp({ _id: 'u1', role: 'TENANT_OWNER', tenantId: 'tenantA' }))
      .get('/protected')
      .query({ tenantId: 'tenantB-attempt' }); // must be ignored entirely
    expect(res.status).toBe(200);
    expect(res.body.data.tenantId).toBe('tenantA');
    expect(Tenant.findById).toHaveBeenCalledWith('tenantA');
  });
});
