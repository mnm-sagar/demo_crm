/**
 * Fast, no-DB unit tests for requireFeature (middleware/requireFeature.js)
 * and services/subscriptionService.js. Subscription.findOne / Plan.findById
 * are mocked — these always run regardless of live-Mongo availability (see
 * multitenancy.integration.test.js for DB-backed end-to-end coverage of the
 * same feature-gating behavior, gated behind RUN_LIVE_DB_TESTS=1).
 */
const express = require('express');
const request = require('supertest');

jest.mock('../src/models', () => ({
  Subscription: { findOne: jest.fn() },
  Plan: { findById: jest.fn() },
}));

const { Subscription, Plan } = require('../src/models');
const requireFeature = require('../src/middleware/requireFeature');
const errorHandler = require('../src/middleware/errorHandler');
const { SUBSCRIPTION_STATUS, FEATURES } = require('../src/utils/constants');

function mockSortable(resolvedValue) {
  return { sort: jest.fn().mockResolvedValue(resolvedValue) };
}

function buildApp(stubUser, feature) {
  const app = express();
  app.use(express.json());
  app.get(
    '/protected',
    (req, res, next) => {
      req.user = stubUser;
      next();
    },
    requireFeature(feature),
    (req, res) => {
      res.json({
        success: true,
        data: { planId: req.plan._id, subscriptionId: req.subscription._id },
      });
    }
  );
  app.use(errorHandler);
  return app;
}

afterEach(() => {
  jest.clearAllMocks();
});

describe('requireFeature', () => {
  it('rejects (403 NO_TENANT_CONTEXT) a user with no tenantId instead of crashing', async () => {
    const res = await request(buildApp({ _id: 'super1', tenantId: null }, FEATURES.LEAD_MANAGEMENT)).get(
      '/protected'
    );
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NO_TENANT_CONTEXT');
    expect(Subscription.findOne).not.toHaveBeenCalled();
  });

  it('rejects (403 SUBSCRIPTION_REQUIRED) when the tenant has no Subscription row at all', async () => {
    Subscription.findOne.mockReturnValue(mockSortable(null));
    const res = await request(buildApp({ _id: 'u1', tenantId: 'tenantA' }, FEATURES.LEAD_MANAGEMENT)).get(
      '/protected'
    );
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SUBSCRIPTION_REQUIRED');
  });

  it('rejects (403 SUBSCRIPTION_REQUIRED) a PENDING subscription (payment not yet verified)', async () => {
    Subscription.findOne.mockReturnValue(mockSortable({ status: SUBSCRIPTION_STATUS.PENDING }));
    const res = await request(buildApp({ _id: 'u1', tenantId: 'tenantA' }, FEATURES.LEAD_MANAGEMENT)).get(
      '/protected'
    );
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SUBSCRIPTION_REQUIRED');
    expect(Plan.findById).not.toHaveBeenCalled();
  });

  it('lazily flips a stale ACTIVE-but-past-endDate subscription to EXPIRED and rejects the request', async () => {
    const save = jest.fn().mockResolvedValue(undefined);
    const staleSub = {
      _id: 'sub1',
      status: SUBSCRIPTION_STATUS.ACTIVE,
      endDate: new Date(Date.now() - 1000 * 60 * 60), // 1 hour in the past
      planId: 'planA',
      save,
    };
    Subscription.findOne.mockReturnValue(mockSortable(staleSub));

    const res = await request(buildApp({ _id: 'u1', tenantId: 'tenantA' }, FEATURES.LEAD_MANAGEMENT)).get(
      '/protected'
    );

    expect(staleSub.status).toBe(SUBSCRIPTION_STATUS.EXPIRED);
    expect(save).toHaveBeenCalled();
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SUBSCRIPTION_REQUIRED');
  });

  it('rejects (403 SUBSCRIPTION_REQUIRED) when the associated Plan was deactivated by Super Admin', async () => {
    Subscription.findOne.mockReturnValue(
      mockSortable({ _id: 'sub1', status: SUBSCRIPTION_STATUS.ACTIVE, endDate: null, planId: 'planA' })
    );
    Plan.findById.mockResolvedValue({ _id: 'planA', isActive: false, features: [FEATURES.LEAD_MANAGEMENT] });

    const res = await request(buildApp({ _id: 'u1', tenantId: 'tenantA' }, FEATURES.LEAD_MANAGEMENT)).get(
      '/protected'
    );
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('SUBSCRIPTION_REQUIRED');
  });

  it('rejects (403 FEATURE_NOT_AVAILABLE) a Lead-Management-only plan calling a USER_MANAGEMENT route', async () => {
    Subscription.findOne.mockReturnValue(
      mockSortable({ _id: 'sub1', status: SUBSCRIPTION_STATUS.ACTIVE, endDate: null, planId: 'planLead' })
    );
    Plan.findById.mockResolvedValue({ _id: 'planLead', isActive: true, features: [FEATURES.LEAD_MANAGEMENT] });

    const res = await request(buildApp({ _id: 'u1', tenantId: 'tenantA' }, FEATURES.USER_MANAGEMENT)).get(
      '/protected'
    );
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FEATURE_NOT_AVAILABLE');
  });

  it('allows a Full CRM plan through both LEAD_MANAGEMENT and USER_MANAGEMENT routes and attaches req.subscription/req.plan', async () => {
    Subscription.findOne.mockReturnValue(
      mockSortable({ _id: 'sub1', status: SUBSCRIPTION_STATUS.ACTIVE, endDate: null, planId: 'planFull' })
    );
    Plan.findById.mockResolvedValue({
      _id: 'planFull',
      isActive: true,
      features: [FEATURES.LEAD_MANAGEMENT, FEATURES.USER_MANAGEMENT],
    });

    const resUsers = await request(buildApp({ _id: 'u1', tenantId: 'tenantA' }, FEATURES.USER_MANAGEMENT)).get(
      '/protected'
    );
    expect(resUsers.status).toBe(200);
    expect(resUsers.body.data.planId).toBe('planFull');
    expect(resUsers.body.data.subscriptionId).toBe('sub1');

    const resLeads = await request(buildApp({ _id: 'u1', tenantId: 'tenantA' }, FEATURES.LEAD_MANAGEMENT)).get(
      '/protected'
    );
    expect(resLeads.status).toBe(200);
  });

  it('never queries Subscription/Plan using anything other than req.user.tenantId', async () => {
    Subscription.findOne.mockReturnValue(
      mockSortable({ _id: 'sub1', status: SUBSCRIPTION_STATUS.ACTIVE, endDate: null, planId: 'planFull' })
    );
    Plan.findById.mockResolvedValue({ _id: 'planFull', isActive: true, features: [FEATURES.USER_MANAGEMENT] });

    await request(buildApp({ _id: 'u1', tenantId: 'tenantA' }, FEATURES.USER_MANAGEMENT))
      .get('/protected')
      .query({ tenantId: 'tenantB-attempt' });

    // getCurrentSubscription's first query prefers a genuinely-ACTIVE row
    // (see services/subscriptionService.js) — tenantId is still always
    // req.user.tenantId, never anything from the query string.
    expect(Subscription.findOne).toHaveBeenCalledWith({ tenantId: 'tenantA', status: SUBSCRIPTION_STATUS.ACTIVE });
  });

  it('resolves a genuinely-ACTIVE subscription over a newer PENDING renewal/upgrade row (regression test for the shadowing bug found in security review)', async () => {
    // Simulates POST /api/billing/create-order having just created a new
    // PENDING row for a tenant that is still genuinely ACTIVE and paid up —
    // getCurrentSubscription's first query (status: ACTIVE) must find the
    // real active row directly, never falling through to "most recent by
    // createdAt" (which would incorrectly pick the newer PENDING row).
    Subscription.findOne.mockImplementation((filter) => {
      if (filter.status === SUBSCRIPTION_STATUS.ACTIVE) {
        return mockSortable({ _id: 'subActive', status: SUBSCRIPTION_STATUS.ACTIVE, endDate: null, planId: 'planFull' });
      }
      // Only reached if the code incorrectly falls back to the "any status"
      // query — would return the shadowing newer PENDING row.
      return mockSortable({ _id: 'subPendingRenewal', status: SUBSCRIPTION_STATUS.PENDING, planId: 'planFull' });
    });
    Plan.findById.mockResolvedValue({
      _id: 'planFull',
      isActive: true,
      features: [FEATURES.LEAD_MANAGEMENT, FEATURES.USER_MANAGEMENT],
    });

    const res = await request(buildApp({ _id: 'u1', tenantId: 'tenantA' }, FEATURES.LEAD_MANAGEMENT)).get(
      '/protected'
    );

    expect(res.status).toBe(200);
    expect(res.body.data.subscriptionId).toBe('subActive');
  });
});
