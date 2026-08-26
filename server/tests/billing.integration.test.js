/**
 * DB-backed billing tests, run against a real Mongo instance — proves two
 * things a mocked-model test cannot:
 *
 *   1. The Payment.js sparse-index regression (see that model's comment):
 *      two Payments created back-to-back with the default
 *      `razorpayPaymentId: null` must NOT collide with E11000.
 *   2. The full createOrderForPlan -> verifyAndActivate write path against
 *      real Mongoose documents/indexes — including repeated-verification
 *      idempotency and invalid-signature rejection — persists exactly what
 *      it claims to.
 *
 * The Razorpay NETWORK call itself (client.orders.create) is mocked via
 * jest.mock('../src/utils/razorpay') so this suite runs without needing
 * live network access to Razorpay's API — but `verifyOrderSignature`/
 * `computeOrderSignature` are the REAL implementation, and the signature
 * used in the "valid" tests is computed with the SAME RAZORPAY_KEY_SECRET
 * fixture value billingService reads from config, so the HMAC check itself
 * is genuine, not stubbed to always pass.
 *
 * Same two-strategy connection approach as tests/multitenancy.integration.test.js
 * (external MONGO_URI_DIRECT/MONGO_URI first, mongodb-memory-server
 * fallback), gated behind RUN_LIVE_DB_TESTS=1 for portability. See that
 * file's header comment for the full rationale and this sandbox's specific
 * network notes.
 */
process.env.RAZORPAY_KEY_ID = 'rzp_test_integration_fixture_id';
process.env.RAZORPAY_KEY_SECRET = 'integration_fixture_secret_do_not_use_in_prod';

jest.mock('../src/utils/razorpay', () => {
  const actual = jest.requireActual('../src/utils/razorpay');
  return { ...actual, getRazorpayClient: jest.fn() };
});

const mongoose = require('mongoose');
const config = require('../src/config/env');
const { User, Tenant, Plan, Subscription, Payment } = require('../src/models');
const { ROLES, FEATURES, PAYMENT_STATUS, SUBSCRIPTION_STATUS, TENANT_STATUS } = require('../src/utils/constants');
const { getRazorpayClient, computeOrderSignature } = require('../src/utils/razorpay');
const billingService = require('../src/services/billingService');
const { startMemoryDb, stopMemoryDb, clearCollections } = require('./helpers/memoryDb');

jest.setTimeout(120000);

let dbReady = false;
let dbMode = null; // 'external' | 'memory-server'
let orderCounter = 0;

function withTestDatabase(uri, dbName) {
  const [base, query] = uri.split('?');
  const lastSlash = base.lastIndexOf('/');
  const newBase = `${base.slice(0, lastSlash + 1)}${dbName}`;
  return query ? `${newBase}?${query}` : newBase;
}

function looksLikeLocalPlaceholder(uri) {
  return !uri || uri.includes('127.0.0.1') || uri.includes('localhost');
}

beforeAll(async () => {
  if (process.env.RUN_LIVE_DB_TESTS !== '1') {
    // eslint-disable-next-line no-console
    console.warn(
      '[billing.integration.test] SKIPPING live-DB tests by default. Set RUN_LIVE_DB_TESTS=1 to run them — see ' +
        "this file's header comment. tests/billingService.test.js and tests/billing.routes.test.js (mocked) still " +
        'cover this logic without a DB on every default run.'
    );
    return;
  }

  const externalUri = process.env.MONGO_URI_DIRECT || config.MONGO_URI;
  if (!looksLikeLocalPlaceholder(externalUri)) {
    try {
      const testUri = withTestDatabase(externalUri, 'warrgyizmorsch_test_billing');
      await mongoose.connect(testUri);
      dbReady = true;
      dbMode = 'external';
      // eslint-disable-next-line no-console
      console.warn('[billing.integration.test] Connected to external MONGO_URI (isolated test database).');
      return;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(`[billing.integration.test] External MONGO_URI connect failed (${err.message}), falling back to mongodb-memory-server.`);
    }
  }

  try {
    await startMemoryDb();
    dbReady = true;
    dbMode = 'memory-server';
  } catch (err) {
    dbReady = false;
    // eslint-disable-next-line no-console
    console.warn(`[billing.integration.test] SKIPPING live-DB tests: startMemoryDb() failed (${err.message}).`);
  }
});

afterAll(async () => {
  if (!dbReady) return;
  if (dbMode === 'memory-server') {
    await stopMemoryDb();
  } else {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

afterEach(async () => {
  if (dbReady) await clearCollections();
  jest.clearAllMocks();
});

async function seedPlan(overrides = {}) {
  return Plan.create({
    name: 'Full CRM',
    price: 1099,
    currency: 'INR',
    validityDays: 365,
    features: [FEATURES.LEAD_MANAGEMENT, FEATURES.USER_MANAGEMENT],
    isActive: true,
    ...overrides,
  });
}

async function seedPendingTenant(plan) {
  const tenant = await Tenant.create({ name: 'Acme Live', status: TENANT_STATUS.PENDING_PAYMENT, isActive: true });
  const owner = await User.create({
    name: 'Ada Owner',
    email: `owner-${new mongoose.Types.ObjectId()}@acme.test`,
    passwordHash: await User.hashPassword('Sup3rSecret!'),
    role: ROLES.TENANT_OWNER,
    tenantId: tenant._id,
    isActive: true,
  });
  tenant.ownerId = owner._id;
  await tenant.save();
  const subscription = await Subscription.create({
    tenantId: tenant._id,
    planId: plan._id,
    status: SUBSCRIPTION_STATUS.PENDING,
    startDate: null,
    endDate: null,
  });
  return { tenant, owner, subscription };
}

function mockRazorpayOrder() {
  orderCounter += 1;
  const orderId = `order_live_fixture_${orderCounter}`;
  getRazorpayClient.mockReturnValue({
    orders: { create: jest.fn().mockResolvedValue({ id: orderId, currency: 'INR' }) },
  });
  return orderId;
}

describe('Payment.js sparse-index fix (regression)', () => {
  it('creates two Payment documents with the default razorpayPaymentId:null and does NOT throw E11000', async () => {
    if (!dbReady) return;
    const plan = await seedPlan();
    const tenantId = new mongoose.Types.ObjectId();

    const first = await Payment.create({
      tenantId,
      planId: plan._id,
      razorpayOrderId: 'order_A',
      amount: plan.price,
      status: PAYMENT_STATUS.CREATED,
    });
    expect(first.razorpayPaymentId).toBeNull();

    // The second Payment ever created anywhere in this DB, also with the
    // default null razorpayPaymentId — this is exactly the row that used
    // to fail with E11000 under the old `sparse: true` index.
    const second = await Payment.create({
      tenantId,
      planId: plan._id,
      razorpayOrderId: 'order_B',
      amount: plan.price,
      status: PAYMENT_STATUS.CREATED,
    });
    expect(second.razorpayPaymentId).toBeNull();

    expect(await Payment.countDocuments({ tenantId })).toBe(2);
  });

  it('still enforces uniqueness once razorpayPaymentId is a real string (a genuine duplicate payment id is rejected)', async () => {
    if (!dbReady) return;
    const plan = await seedPlan();
    const tenantId = new mongoose.Types.ObjectId();

    await Payment.create({
      tenantId,
      planId: plan._id,
      razorpayOrderId: 'order_C',
      razorpayPaymentId: 'pay_duplicate_test',
      amount: plan.price,
      status: PAYMENT_STATUS.VERIFIED,
    });

    await expect(
      Payment.create({
        tenantId,
        planId: plan._id,
        razorpayOrderId: 'order_D',
        razorpayPaymentId: 'pay_duplicate_test',
        amount: plan.price,
        status: PAYMENT_STATUS.VERIFIED,
      })
    ).rejects.toMatchObject({ code: 11000 });
  });
});

describe('createOrderForPlan -> verifyAndActivate (real Mongo writes, mocked Razorpay network call)', () => {
  it('happy path: order creation persists a real Payment{CREATED} + Subscription.razorpayOrderId, and a genuinely valid signature activates the subscription with real dates', async () => {
    if (!dbReady) return;
    const plan = await seedPlan();
    const { tenant, subscription } = await seedPendingTenant(plan);
    const orderId = mockRazorpayOrder();

    const order = await billingService.createOrderForPlan({ tenantId: tenant._id, planId: plan._id });
    expect(order.orderId).toBe(orderId);
    expect(order.amount).toBe(Math.round(plan.price * 100));
    expect(order.keyId).toBe(process.env.RAZORPAY_KEY_ID);

    const paymentInDb = await Payment.findOne({ tenantId: tenant._id, razorpayOrderId: orderId });
    expect(paymentInDb).not.toBeNull();
    expect(paymentInDb.status).toBe(PAYMENT_STATUS.CREATED);
    expect(paymentInDb.amount).toBe(plan.price);

    const subInDb = await Subscription.findById(subscription._id);
    expect(subInDb.razorpayOrderId).toBe(orderId);
    expect(subInDb.status).toBe(SUBSCRIPTION_STATUS.PENDING);

    // Genuine HMAC signature computed with the SAME secret billingService
    // reads from config.RAZORPAY_KEY_SECRET — proves the real crypto path,
    // not a stub.
    const paymentId = 'pay_live_fixture_1';
    const signature = computeOrderSignature(orderId, paymentId, process.env.RAZORPAY_KEY_SECRET);

    const result = await billingService.verifyAndActivate({
      tenantId: tenant._id,
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      razorpaySignature: signature,
    });

    expect(result.alreadyVerified).toBe(false);
    expect(result.subscription.status).toBe(SUBSCRIPTION_STATUS.ACTIVE);

    const paymentAfter = await Payment.findById(paymentInDb._id);
    expect(paymentAfter.status).toBe(PAYMENT_STATUS.VERIFIED);
    expect(paymentAfter.razorpayPaymentId).toBe(paymentId);
    expect(paymentAfter.verifiedAt).not.toBeNull();

    const subAfter = await Subscription.findById(subscription._id);
    expect(subAfter.status).toBe(SUBSCRIPTION_STATUS.ACTIVE);
    expect(subAfter.startDate).not.toBeNull();
    expect(subAfter.endDate.getTime() - subAfter.startDate.getTime()).toBe(plan.validityDays * 24 * 60 * 60 * 1000);

    const tenantAfter = await Tenant.findById(tenant._id);
    expect(tenantAfter.status).toBe(TENANT_STATUS.ACTIVE);
    // isActive is the Super Admin kill-switch — verification must never
    // touch it (it was already true from creation, and stays true, but not
    // BECAUSE of this call).
    expect(tenantAfter.isActive).toBe(true);
  });

  it('an invalid signature is rejected: Payment becomes FAILED, Subscription stays PENDING, Tenant stays PENDING_PAYMENT', async () => {
    if (!dbReady) return;
    const plan = await seedPlan();
    const { tenant, subscription } = await seedPendingTenant(plan);
    const orderId = mockRazorpayOrder();

    await billingService.createOrderForPlan({ tenantId: tenant._id, planId: plan._id });

    await expect(
      billingService.verifyAndActivate({
        tenantId: tenant._id,
        razorpayOrderId: orderId,
        razorpayPaymentId: 'pay_attacker_guess',
        razorpaySignature: 'not-a-real-signature-at-all',
      })
    ).rejects.toMatchObject({ code: 'INVALID_SIGNATURE' });

    const paymentAfter = await Payment.findOne({ tenantId: tenant._id, razorpayOrderId: orderId });
    expect(paymentAfter.status).toBe(PAYMENT_STATUS.FAILED);
    expect(paymentAfter.razorpayPaymentId).toBeNull();

    const subAfter = await Subscription.findById(subscription._id);
    expect(subAfter.status).toBe(SUBSCRIPTION_STATUS.PENDING);
    expect(subAfter.startDate).toBeNull();

    const tenantAfter = await Tenant.findById(tenant._id);
    expect(tenantAfter.status).toBe(TENANT_STATUS.PENDING_PAYMENT);
  });

  it('repeated verification with the same valid payload is idempotent: calling verify twice does not extend/duplicate the subscription or payment', async () => {
    if (!dbReady) return;
    const plan = await seedPlan();
    const { tenant, subscription } = await seedPendingTenant(plan);
    const orderId = mockRazorpayOrder();
    await billingService.createOrderForPlan({ tenantId: tenant._id, planId: plan._id });

    const paymentId = 'pay_live_fixture_repeat';
    const signature = computeOrderSignature(orderId, paymentId, process.env.RAZORPAY_KEY_SECRET);
    const verifyPayload = {
      tenantId: tenant._id,
      razorpayOrderId: orderId,
      razorpayPaymentId: paymentId,
      razorpaySignature: signature,
    };

    const first = await billingService.verifyAndActivate(verifyPayload);
    expect(first.alreadyVerified).toBe(false);
    const firstEndDate = (await Subscription.findById(subscription._id)).endDate.getTime();

    // Second call: identical payload, simulating a retried/double-submitted
    // frontend callback or a Razorpay webhook retry.
    const second = await billingService.verifyAndActivate(verifyPayload);
    expect(second.alreadyVerified).toBe(true);

    const secondEndDate = (await Subscription.findById(subscription._id)).endDate.getTime();
    expect(secondEndDate).toBe(firstEndDate); // not extended a second time

    expect(await Payment.countDocuments({ tenantId: tenant._id, razorpayOrderId: orderId })).toBe(1);
    expect(await Subscription.countDocuments({ tenantId: tenant._id })).toBe(1);
  });

  it('a tenant cannot verify using another tenant\'s real order id (scoped lookup returns PAYMENT_NOT_FOUND, not someone else\'s payment)', async () => {
    if (!dbReady) return;
    const plan = await seedPlan();
    const tenantA = await seedPendingTenant(plan);
    const tenantB = await seedPendingTenant(plan);
    const orderIdForB = mockRazorpayOrder();
    await billingService.createOrderForPlan({ tenantId: tenantB.tenant._id, planId: plan._id });

    const paymentId = 'pay_cross_tenant_attempt';
    const signature = computeOrderSignature(orderIdForB, paymentId, process.env.RAZORPAY_KEY_SECRET);

    await expect(
      billingService.verifyAndActivate({
        tenantId: tenantA.tenant._id, // Tenant A trying to claim Tenant B's order
        razorpayOrderId: orderIdForB,
        razorpayPaymentId: paymentId,
        razorpaySignature: signature,
      })
    ).rejects.toMatchObject({ statusCode: 404, code: 'PAYMENT_NOT_FOUND' });

    const tenantASub = await Subscription.findOne({ tenantId: tenantA.tenant._id });
    expect(tenantASub.status).toBe(SUBSCRIPTION_STATUS.PENDING);
  });
});
