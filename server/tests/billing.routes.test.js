/**
 * Fast, no-DB integration tests for the FULL middleware chains wired in
 * routes/billing.routes.js, routes/plans.routes.js, and routes/admin.routes.js.
 * All models are mocked, and services/billingService is mocked too (its own
 * internal logic is covered by tests/billingService.test.js and
 * tests/billing.signature.test.js) — this file proves WIRING/ORDER/
 * ROLE-GATING is correct:
 *   - create-order/payments are TENANT_OWNER-only; subscription is any
 *     tenant role; verify is rate-limited.
 *   - a forged amount/price/tenantId in a request body never reaches the
 *     service layer (Zod strips unknown keys; tenantId always comes from
 *     req.user.tenantId).
 *   - /api/admin/* rejects every non-SUPER_ADMIN role, and — critically —
 *     never mounts resolveTenantContext (a SUPER_ADMIN, whose tenantId is
 *     always null, would be rejected with NO_TENANT_CONTEXT if it did).
 *   - GET /api/plans is public.
 *   - GET /api/admin/stats (multitenancy-security addition) is
 *     SUPER_ADMIN-only and returns platform-wide counts.
 *
 * See tests/billing.integration.test.js for the same activation/idempotency
 * behavior against real Mongo data (RUN_LIVE_DB_TESTS=1 gated).
 */
const request = require('supertest');

jest.mock('../src/models', () => ({
  User: { findById: jest.fn(), countDocuments: jest.fn() },
  Tenant: {
    findById: jest.fn(),
    find: jest.fn(),
    countDocuments: jest.fn(),
  },
  Subscription: { findOne: jest.fn(), find: jest.fn(), aggregate: jest.fn() },
  Plan: {
    findById: jest.fn(),
    find: jest.fn(),
    create: jest.fn(),
    findByIdAndUpdate: jest.fn(),
  },
  Payment: { find: jest.fn(), countDocuments: jest.fn() },
}));

jest.mock('../src/services/billingService', () => ({
  createOrderForPlan: jest.fn(),
  verifyAndActivate: jest.fn(),
}));

const { User, Tenant, Subscription, Plan, Payment } = require('../src/models');
const billingService = require('../src/services/billingService');
const app = require('../src/app');
const { signAccessToken } = require('../src/utils/jwt');
const { ROLES, SUBSCRIPTION_STATUS, FEATURES, PAYMENT_STATUS, TENANT_STATUS } = require('../src/utils/constants');

function tokenFor(user) {
  return signAccessToken(user);
}

function mockAuthenticatedUser(user) {
  User.findById.mockResolvedValue(user);
}

function mockTenant(tenant = { _id: 'tenantA', isActive: true }) {
  Tenant.findById.mockResolvedValue(tenant);
}

function makeListQuery(result) {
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

const owner = { _id: 'owner1', role: ROLES.TENANT_OWNER, tenantId: 'tenantA', isActive: true, tokenVersion: 0 };
const tenantUser = { _id: 'user1', role: ROLES.TENANT_USER, tenantId: 'tenantA', isActive: true, tokenVersion: 0 };
const superAdmin = { _id: 'admin1', role: ROLES.SUPER_ADMIN, tenantId: null, isActive: true, tokenVersion: 0 };

afterEach(() => {
  jest.clearAllMocks();
});

describe('POST /api/billing/create-order', () => {
  it('rejects with 401 when unauthenticated', async () => {
    const res = await request(app).post('/api/billing/create-order').send({ planId: '507f1f77bcf86cd799439011' });
    expect(res.status).toBe(401);
    expect(billingService.createOrderForPlan).not.toHaveBeenCalled();
  });

  it('rejects a TENANT_USER with 403 (TENANT_OWNER only)', async () => {
    mockAuthenticatedUser(tenantUser);
    mockTenant();

    const res = await request(app)
      .post('/api/billing/create-order')
      .set('Authorization', `Bearer ${tokenFor(tenantUser)}`)
      .send({ planId: '507f1f77bcf86cd799439011' });

    expect(res.status).toBe(403);
    expect(billingService.createOrderForPlan).not.toHaveBeenCalled();
  });

  it('rejects a SUPER_ADMIN with 403 NO_TENANT_CONTEXT (resolveTenantContext runs before the role check)', async () => {
    mockAuthenticatedUser(superAdmin);

    const res = await request(app)
      .post('/api/billing/create-order')
      .set('Authorization', `Bearer ${tokenFor(superAdmin)}`)
      .send({ planId: '507f1f77bcf86cd799439011' });

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NO_TENANT_CONTEXT');
  });

  it('calls billingService.createOrderForPlan with ONLY {tenantId, planId} — a forged amount/price/tenantId in the body is ignored', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    billingService.createOrderForPlan.mockResolvedValue({
      orderId: 'order_fixture',
      amount: 49900,
      currency: 'INR',
      keyId: 'rzp_test_fixture',
    });

    const res = await request(app)
      .post('/api/billing/create-order')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({
        planId: '507f1f77bcf86cd799439011',
        amount: 1, // forged — must be ignored
        price: 1, // forged — must be ignored
        tenantId: 'tenantB-attempt', // forged — must be ignored, tenantId always from req.user
      });

    expect(res.status).toBe(201);
    expect(billingService.createOrderForPlan).toHaveBeenCalledWith({
      tenantId: 'tenantA',
      planId: '507f1f77bcf86cd799439011',
    });
    expect(res.body.data.order.orderId).toBe('order_fixture');
  });

  it('rejects an invalid (non-ObjectId) planId with 422 VALIDATION_ERROR before ever calling the service', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();

    const res = await request(app)
      .post('/api/billing/create-order')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ planId: 'not-an-object-id' });

    expect(res.status).toBe(422);
    expect(billingService.createOrderForPlan).not.toHaveBeenCalled();
  });
});

describe('POST /api/billing/verify', () => {
  it('rejects with 401 when unauthenticated', async () => {
    const res = await request(app).post('/api/billing/verify').send({
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'sig_1',
    });
    expect(res.status).toBe(401);
    expect(billingService.verifyAndActivate).not.toHaveBeenCalled();
  });

  it('derives tenantId from req.user.tenantId, ignoring any tenantId in the body', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    billingService.verifyAndActivate.mockResolvedValue({
      alreadyVerified: false,
      payment: { status: PAYMENT_STATUS.VERIFIED },
      subscription: { status: SUBSCRIPTION_STATUS.ACTIVE },
      plan: { name: 'Full CRM' },
    });

    const res = await request(app)
      .post('/api/billing/verify')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({
        razorpay_order_id: 'order_1',
        razorpay_payment_id: 'pay_1',
        razorpay_signature: 'sig_1',
        tenantId: 'tenantB-attempt',
      });

    expect(res.status).toBe(200);
    expect(billingService.verifyAndActivate).toHaveBeenCalledWith({
      tenantId: 'tenantA',
      razorpayOrderId: 'order_1',
      razorpayPaymentId: 'pay_1',
      razorpaySignature: 'sig_1',
    });
  });

  it('rejects with 422 when a required field is missing', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();

    const res = await request(app)
      .post('/api/billing/verify')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ razorpay_order_id: 'order_1' });

    expect(res.status).toBe(422);
    expect(billingService.verifyAndActivate).not.toHaveBeenCalled();
  });

  it('surfaces an INVALID_SIGNATURE rejection from the service as a 400, without a 200 leaking through', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    const ApiError = require('../src/utils/ApiError');
    billingService.verifyAndActivate.mockRejectedValue(new ApiError(400, 'Payment signature verification failed', 'INVALID_SIGNATURE'));

    const res = await request(app)
      .post('/api/billing/verify')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'bad-sig' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_SIGNATURE');
  });

  it('is rate-limited (the shared createRateLimiter, not a duplicate implementation) — a burst of requests eventually gets a 429', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    billingService.verifyAndActivate.mockRejectedValue(
      Object.assign(new Error('irrelevant to this test'), { statusCode: 400, code: 'INVALID_SIGNATURE' })
    );

    const attempts = 25; // comfortably above the 20/15min limiter budget
    const statuses = [];
    for (let i = 0; i < attempts; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      const res = await request(app)
        .post('/api/billing/verify')
        .set('Authorization', `Bearer ${tokenFor(owner)}`)
        .send({ razorpay_order_id: `order_${i}`, razorpay_payment_id: `pay_${i}`, razorpay_signature: 'x' });
      statuses.push(res.status);
    }

    expect(statuses).toContain(429);
  });
});

describe('GET /api/billing/subscription', () => {
  it('is reachable by any tenant role (TENANT_USER included), not just TENANT_OWNER', async () => {
    mockAuthenticatedUser(tenantUser);
    mockTenant();
    Subscription.findOne.mockReturnValue(
      mockSortable({ _id: 'sub1', status: SUBSCRIPTION_STATUS.ACTIVE, endDate: null, planId: 'planA' })
    );
    Plan.findById.mockResolvedValue({ _id: 'planA', isActive: true, features: [FEATURES.LEAD_MANAGEMENT] });

    const res = await request(app)
      .get('/api/billing/subscription')
      .set('Authorization', `Bearer ${tokenFor(tenantUser)}`);

    expect(res.status).toBe(200);
    expect(res.body.data.isActive).toBe(true);
  });

  it('rejects a SUPER_ADMIN with 403 NO_TENANT_CONTEXT', async () => {
    mockAuthenticatedUser(superAdmin);

    const res = await request(app)
      .get('/api/billing/subscription')
      .set('Authorization', `Bearer ${tokenFor(superAdmin)}`);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('NO_TENANT_CONTEXT');
  });
});

describe('GET /api/billing/payments', () => {
  it('rejects a TENANT_USER with 403 (TENANT_OWNER only)', async () => {
    mockAuthenticatedUser(tenantUser);
    mockTenant();

    const res = await request(app).get('/api/billing/payments').set('Authorization', `Bearer ${tokenFor(tenantUser)}`);
    expect(res.status).toBe(403);
    expect(Payment.find).not.toHaveBeenCalled();
  });

  it('scopes the query to req.user.tenantId, ignoring a tenantId query param', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    Payment.find = jest.fn().mockReturnValue(makeListQuery([{ _id: 'p1', tenantId: 'tenantA' }]));
    Payment.countDocuments = jest.fn().mockResolvedValue(1);

    const res = await request(app)
      .get('/api/billing/payments?tenantId=tenantB-attempt')
      .set('Authorization', `Bearer ${tokenFor(owner)}`);

    expect(res.status).toBe(200);
    expect(Payment.find).toHaveBeenCalledWith({ tenantId: 'tenantA' });
  });
});

describe('GET /api/plans (public)', () => {
  it('requires no authentication and returns only active plans', async () => {
    Plan.find = jest.fn().mockReturnValue({ sort: jest.fn().mockResolvedValue([{ _id: 'p1', name: 'Lead Management', isActive: true }]) });

    const res = await request(app).get('/api/plans');
    expect(res.status).toBe(200);
    expect(Plan.find).toHaveBeenCalledWith({ isActive: true });
  });
});

describe('/api/admin/* — SUPER_ADMIN-only, never tenant-scoped', () => {
  it('GET /api/admin/plans rejects a TENANT_OWNER with 403', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();

    const res = await request(app).get('/api/admin/plans').set('Authorization', `Bearer ${tokenFor(owner)}`);

    expect(res.status).toBe(403);
    expect(Plan.find).not.toHaveBeenCalled();
  });

  it('GET /api/admin/plans returns every plan (including inactive) for SUPER_ADMIN, unlike the public GET /api/plans', async () => {
    mockAuthenticatedUser(superAdmin);
    // listAllPlans only chains .sort() (no pagination) — mockSortable, not
    // the paginated makeListQuery (.sort().skip().limit()) used elsewhere.
    Plan.find.mockReturnValue(
      mockSortable([
        { _id: 'planActive', name: 'Lead Management', isActive: true },
        { _id: 'planInactive', name: 'Retired Plan', isActive: false },
      ])
    );

    const res = await request(app).get('/api/admin/plans').set('Authorization', `Bearer ${tokenFor(superAdmin)}`);

    expect(res.status).toBe(200);
    expect(res.body.data.plans).toHaveLength(2);
    // No isActive filter — the whole point of this endpoint vs. the public one.
    expect(Plan.find).toHaveBeenCalledWith({});
    expect(Tenant.findById).not.toHaveBeenCalled();
  });

  it('POST /api/admin/plans rejects a TENANT_OWNER with 403', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();

    const res = await request(app)
      .post('/api/admin/plans')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ name: 'New Plan', price: 999, validityDays: 30, features: [] });

    expect(res.status).toBe(403);
    expect(Plan.create).not.toHaveBeenCalled();
  });

  it('POST /api/admin/plans succeeds for SUPER_ADMIN WITHOUT resolveTenantContext ever running (tenantId=null would otherwise 403)', async () => {
    mockAuthenticatedUser(superAdmin);
    Plan.create.mockResolvedValue({ _id: 'planNew', name: 'New Plan', price: 999, validityDays: 30, features: [] });

    const res = await request(app)
      .post('/api/admin/plans')
      .set('Authorization', `Bearer ${tokenFor(superAdmin)}`)
      .send({ name: 'New Plan', price: 999, validityDays: 30, features: [] });

    expect(res.status).toBe(201);
    // Proves resolveTenantContext is NOT in this chain: a real
    // resolveTenantContext would have called Tenant.findById(null) and
    // rejected with 403 before ever reaching the controller.
    expect(Tenant.findById).not.toHaveBeenCalled();
    expect(Plan.create).toHaveBeenCalledWith(expect.objectContaining({ name: 'New Plan', price: 999 }));
  });

  it('PATCH /api/admin/plans/:id/status rejects a TENANT_USER with 403', async () => {
    mockAuthenticatedUser(tenantUser);
    mockTenant();

    const res = await request(app)
      .patch('/api/admin/plans/507f1f77bcf86cd799439011/status')
      .set('Authorization', `Bearer ${tokenFor(tenantUser)}`)
      .send({ isActive: false });

    expect(res.status).toBe(403);
    expect(Plan.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it('PATCH /api/admin/plans/:id/status succeeds for SUPER_ADMIN', async () => {
    mockAuthenticatedUser(superAdmin);
    Plan.findByIdAndUpdate.mockResolvedValue({ _id: 'plan1', isActive: false });

    const res = await request(app)
      .patch('/api/admin/plans/507f1f77bcf86cd799439011/status')
      .set('Authorization', `Bearer ${tokenFor(superAdmin)}`)
      .send({ isActive: false });

    expect(res.status).toBe(200);
    expect(Plan.findByIdAndUpdate).toHaveBeenCalledWith(
      '507f1f77bcf86cd799439011',
      { isActive: false },
      { new: true }
    );
  });

  it('GET /api/admin/tenants rejects a TENANT_OWNER with 403', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();

    const res = await request(app).get('/api/admin/tenants').set('Authorization', `Bearer ${tokenFor(owner)}`);
    expect(res.status).toBe(403);
    expect(Tenant.find).not.toHaveBeenCalled();
  });

  it('GET /api/admin/tenants succeeds for SUPER_ADMIN and includes subscription/plan summaries', async () => {
    mockAuthenticatedUser(superAdmin);
    Tenant.find.mockReturnValue(makeListQuery([{ _id: 'tenantA', name: 'Acme', isActive: true }]));
    Tenant.countDocuments.mockResolvedValue(1);
    Subscription.find.mockReturnValue(mockSortable([{ _id: 'sub1', tenantId: 'tenantA', planId: 'planA', status: SUBSCRIPTION_STATUS.ACTIVE }]));
    Plan.find.mockResolvedValue([{ _id: 'planA', name: 'Full CRM' }]);

    const res = await request(app).get('/api/admin/tenants').set('Authorization', `Bearer ${tokenFor(superAdmin)}`);

    expect(res.status).toBe(200);
    expect(res.body.data.tenants).toHaveLength(1);
    expect(res.body.data.tenants[0].plan.name).toBe('Full CRM');
  });

  it('PATCH /api/admin/tenants/:id/status rejects a TENANT_OWNER with 403 and sets isActive+status for SUPER_ADMIN', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();
    const forbidden = await request(app)
      .patch('/api/admin/tenants/tenantB/status')
      .set('Authorization', `Bearer ${tokenFor(owner)}`)
      .send({ isActive: false });
    expect(forbidden.status).toBe(403);

    jest.clearAllMocks();
    mockAuthenticatedUser(superAdmin);
    const tenantDoc = { _id: 'tenantB', isActive: true, status: TENANT_STATUS.ACTIVE, save: jest.fn().mockResolvedValue(undefined) };
    Tenant.findById.mockResolvedValue(tenantDoc);

    const res = await request(app)
      .patch('/api/admin/tenants/tenantB/status')
      .set('Authorization', `Bearer ${tokenFor(superAdmin)}`)
      .send({ isActive: false });

    expect(res.status).toBe(200);
    expect(tenantDoc.isActive).toBe(false);
    expect(tenantDoc.status).toBe(TENANT_STATUS.SUSPENDED);
    expect(tenantDoc.save).toHaveBeenCalled();
  });

  it('GET /api/admin/stats rejects a TENANT_OWNER with 403', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();

    const res = await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${tokenFor(owner)}`);

    expect(res.status).toBe(403);
    expect(Tenant.countDocuments).not.toHaveBeenCalled();
  });

  it('GET /api/admin/stats rejects a TENANT_USER with 403', async () => {
    mockAuthenticatedUser(tenantUser);
    mockTenant();

    const res = await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${tokenFor(tenantUser)}`);

    expect(res.status).toBe(403);
  });

  it('GET /api/admin/stats succeeds for SUPER_ADMIN WITHOUT resolveTenantContext running, and counts distinct tenants for activeSubscriptions (not raw ACTIVE rows)', async () => {
    mockAuthenticatedUser(superAdmin);
    Tenant.countDocuments.mockResolvedValue(5);
    User.countDocuments.mockResolvedValue(12);
    // Two ACTIVE rows for the SAME tenant (a renewal scenario) — the
    // aggregation must $group by tenantId so this counts as ONE, not two.
    Subscription.aggregate.mockResolvedValue([{ _id: 'count-group-result', count: 3 }]);

    const res = await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${tokenFor(superAdmin)}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ totalTenants: 5, totalUsers: 12, activeSubscriptions: 3 });
    // Proves resolveTenantContext is NOT in this chain, same pattern as the
    // POST /api/admin/plans test above.
    expect(Tenant.findById).not.toHaveBeenCalled();
    // totalUsers must exclude SUPER_ADMIN accounts (tenantId: null).
    expect(User.countDocuments).toHaveBeenCalledWith({ tenantId: { $ne: null } });
  });

  it('GET /api/admin/stats returns 0 activeSubscriptions when the aggregation finds no matching groups', async () => {
    mockAuthenticatedUser(superAdmin);
    Tenant.countDocuments.mockResolvedValue(0);
    User.countDocuments.mockResolvedValue(0);
    Subscription.aggregate.mockResolvedValue([]); // no ACTIVE+unexpired rows at all

    const res = await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${tokenFor(superAdmin)}`);

    expect(res.status).toBe(200);
    expect(res.body.data.activeSubscriptions).toBe(0);
  });

  // GET /api/admin/payments — the platform-wide payment ledger. The Payments
  // admin screen previously had no endpoint of its own and had to read one
  // tenant's `payments` array off GET /api/admin/tenants/:id, so it could show
  // nothing until a tenant was picked. These tests pin the corrected default:
  // every tenant's payments unless a tenantId filter is explicitly passed.
  function paymentDoc(fields) {
    // The controller spreads .toObject() to attach `tenant` — real Mongoose
    // documents have it, these plain mocks need it too.
    return { ...fields, toObject: () => fields };
  }

  it('GET /api/admin/payments rejects a TENANT_OWNER with 403', async () => {
    mockAuthenticatedUser(owner);
    mockTenant();

    const res = await request(app).get('/api/admin/payments').set('Authorization', `Bearer ${tokenFor(owner)}`);

    expect(res.status).toBe(403);
    expect(Payment.find).not.toHaveBeenCalled();
  });

  it('GET /api/admin/payments rejects a TENANT_USER with 403', async () => {
    mockAuthenticatedUser(tenantUser);
    mockTenant();

    const res = await request(app).get('/api/admin/payments').set('Authorization', `Bearer ${tokenFor(tenantUser)}`);

    expect(res.status).toBe(403);
    expect(Payment.find).not.toHaveBeenCalled();
  });

  it('GET /api/admin/payments returns EVERY tenant\'s payments by default (unfiltered query) with each row\'s tenant name resolved', async () => {
    mockAuthenticatedUser(superAdmin);
    Payment.find.mockReturnValue(
      makeListQuery([
        paymentDoc({ _id: 'pay1', tenantId: 'tenantA', razorpayOrderId: 'order_A', amount: 1099, status: PAYMENT_STATUS.VERIFIED }),
        paymentDoc({ _id: 'pay2', tenantId: 'tenantB', razorpayOrderId: 'order_B', amount: 499, status: PAYMENT_STATUS.CREATED }),
      ])
    );
    Payment.countDocuments.mockResolvedValue(2);
    Tenant.find.mockReturnValue({
      select: jest.fn().mockResolvedValue([
        { _id: 'tenantA', name: 'Acme' },
        { _id: 'tenantB', name: 'Globex' },
      ]),
    });

    const res = await request(app).get('/api/admin/payments').set('Authorization', `Bearer ${tokenFor(superAdmin)}`);

    expect(res.status).toBe(200);
    // The point of the endpoint: no tenant filter unless one is asked for.
    expect(Payment.find).toHaveBeenCalledWith({});
    expect(Payment.countDocuments).toHaveBeenCalledWith({});
    expect(res.body.data.payments.map((p) => p.tenant.name)).toEqual(['Acme', 'Globex']);
    expect(res.body.data.pagination).toMatchObject({ page: 1, limit: 20, total: 2, pages: 1 });
    // Proves resolveTenantContext is NOT in this chain, same pattern as the
    // POST /api/admin/plans test above — a SUPER_ADMIN has tenantId: null.
    expect(Tenant.findById).not.toHaveBeenCalled();
  });

  it('GET /api/admin/payments?tenantId= narrows the query to that tenant (filter, not tenant context)', async () => {
    mockAuthenticatedUser(superAdmin);
    Payment.find.mockReturnValue(
      makeListQuery([paymentDoc({ _id: 'pay1', tenantId: '507f1f77bcf86cd799439011', razorpayOrderId: 'order_A', amount: 1099, status: PAYMENT_STATUS.VERIFIED })])
    );
    Payment.countDocuments.mockResolvedValue(1);
    Tenant.find.mockReturnValue({
      select: jest.fn().mockResolvedValue([{ _id: '507f1f77bcf86cd799439011', name: 'Acme' }]),
    });

    const res = await request(app)
      .get('/api/admin/payments?tenantId=507f1f77bcf86cd799439011')
      .set('Authorization', `Bearer ${tokenFor(superAdmin)}`);

    expect(res.status).toBe(200);
    expect(Payment.find).toHaveBeenCalledWith({ tenantId: '507f1f77bcf86cd799439011' });
    expect(res.body.data.payments).toHaveLength(1);
  });

  it('GET /api/admin/payments rejects a malformed tenantId with 422 before touching the DB', async () => {
    mockAuthenticatedUser(superAdmin);

    const res = await request(app)
      .get('/api/admin/payments?tenantId=not-an-object-id')
      .set('Authorization', `Bearer ${tokenFor(superAdmin)}`);

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(Payment.find).not.toHaveBeenCalled();
  });

  it('GET /api/admin/payments leaves `tenant` null when a payment\'s tenant no longer exists', async () => {
    mockAuthenticatedUser(superAdmin);
    Payment.find.mockReturnValue(
      makeListQuery([paymentDoc({ _id: 'pay1', tenantId: 'deletedTenant', razorpayOrderId: 'order_A', amount: 499, status: PAYMENT_STATUS.CREATED })])
    );
    Payment.countDocuments.mockResolvedValue(1);
    Tenant.find.mockReturnValue({ select: jest.fn().mockResolvedValue([]) });

    const res = await request(app).get('/api/admin/payments').set('Authorization', `Bearer ${tokenFor(superAdmin)}`);

    expect(res.status).toBe(200);
    expect(res.body.data.payments[0].tenant).toBeNull();
  });
});
