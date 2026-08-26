/**
 * Fast, no-DB unit tests for services/billingService.js — createOrderForPlan
 * and verifyAndActivate — with Payment/Subscription/Plan/Tenant mocked (see
 * tests/billing.integration.test.js for the same logic against a real
 * Mongo instance, RUN_LIVE_DB_TESTS=1 gated).
 *
 * `getRazorpayClient` is mocked so createOrderForPlan tests never touch the
 * real Razorpay network, but `computeOrderSignature`/`verifyOrderSignature`
 * are left as the REAL implementation (jest.requireActual) so
 * verifyAndActivate's signature check is exercised with genuine HMAC math,
 * not a stub that always says "valid".
 */
process.env.RAZORPAY_KEY_ID = 'rzp_test_fixture_id';
process.env.RAZORPAY_KEY_SECRET = 'fixture_billing_service_secret_do_not_use';

jest.mock('../src/models', () => ({
  Payment: {
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    create: jest.fn(),
  },
  Subscription: {
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    create: jest.fn(),
  },
  Plan: { findById: jest.fn() },
  Tenant: { findByIdAndUpdate: jest.fn() },
}));

jest.mock('../src/utils/razorpay', () => {
  const actual = jest.requireActual('../src/utils/razorpay');
  return { ...actual, getRazorpayClient: jest.fn() };
});

const { Payment, Subscription, Plan, Tenant } = require('../src/models');
const { getRazorpayClient, computeOrderSignature } = require('../src/utils/razorpay');
const config = require('../src/config/env');
const billingService = require('../src/services/billingService');
const { PAYMENT_STATUS, SUBSCRIPTION_STATUS, TENANT_STATUS } = require('../src/utils/constants');

const SECRET = process.env.RAZORPAY_KEY_SECRET;

function mockSortable(resolvedValue) {
  return { sort: jest.fn().mockResolvedValue(resolvedValue) };
}

afterEach(() => {
  jest.clearAllMocks();
  config.RAZORPAY_KEY_SECRET = SECRET;
  config.RAZORPAY_KEY_ID = 'rzp_test_fixture_id';
});

describe('createOrderForPlan', () => {
  it('derives the order amount from the DB plan price (paise) — never a client-supplied amount, since the function has no such parameter at all', async () => {
    const plan = { _id: 'planA', price: 499, currency: 'INR', isActive: true };
    Plan.findById.mockResolvedValue(plan);
    const ordersCreate = jest.fn().mockResolvedValue({ id: 'order_abc123', currency: 'INR' });
    getRazorpayClient.mockReturnValue({ orders: { create: ordersCreate } });
    Payment.create.mockResolvedValue({ _id: 'payment1' });
    Subscription.findOne.mockReturnValue(mockSortable(null));
    const saveSpy = jest.fn().mockResolvedValue(undefined);
    Subscription.create.mockResolvedValue({ _id: 'sub1', razorpayOrderId: null, save: saveSpy });

    const result = await billingService.createOrderForPlan({ tenantId: 'tenantA', planId: 'planA' });

    // 499 rupees -> 49900 paise, computed server-side from Plan.price.
    expect(ordersCreate).toHaveBeenCalledWith(expect.objectContaining({ amount: 49900, currency: 'INR' }));
    expect(Payment.create).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenantA', planId: 'planA', amount: 499, razorpayOrderId: 'order_abc123', status: PAYMENT_STATUS.CREATED })
    );
    expect(result).toEqual({ orderId: 'order_abc123', amount: 49900, currency: 'INR', keyId: 'rzp_test_fixture_id' });
    // The secret must never appear anywhere in the returned payload.
    expect(JSON.stringify(result)).not.toContain(SECRET);
  });

  it('attaches the new order id to the tenant\'s existing PENDING subscription instead of creating a duplicate one', async () => {
    Plan.findById.mockResolvedValue({ _id: 'planA', price: 1099, currency: 'INR', isActive: true });
    getRazorpayClient.mockReturnValue({ orders: { create: jest.fn().mockResolvedValue({ id: 'order_xyz', currency: 'INR' }) } });
    Payment.create.mockResolvedValue({ _id: 'payment1' });
    const existingPendingSub = { _id: 'subExisting', planId: { toString: () => 'planA' }, razorpayOrderId: null, save: jest.fn().mockResolvedValue(undefined) };
    Subscription.findOne.mockReturnValue(mockSortable(existingPendingSub));

    await billingService.createOrderForPlan({ tenantId: 'tenantA', planId: 'planA' });

    expect(Subscription.create).not.toHaveBeenCalled();
    expect(existingPendingSub.razorpayOrderId).toBe('order_xyz');
    expect(existingPendingSub.save).toHaveBeenCalled();
  });

  it('throws INVALID_PLAN for a missing plan and never calls Razorpay', async () => {
    Plan.findById.mockResolvedValue(null);
    await expect(billingService.createOrderForPlan({ tenantId: 't1', planId: 'bogus' })).rejects.toMatchObject({
      statusCode: 400,
      code: 'INVALID_PLAN',
    });
    expect(getRazorpayClient).not.toHaveBeenCalled();
    expect(Payment.create).not.toHaveBeenCalled();
  });

  it('throws INVALID_PLAN for a deactivated plan (Super Admin turned it off)', async () => {
    Plan.findById.mockResolvedValue({ _id: 'planA', price: 499, isActive: false });
    await expect(billingService.createOrderForPlan({ tenantId: 't1', planId: 'planA' })).rejects.toMatchObject({
      code: 'INVALID_PLAN',
    });
    expect(getRazorpayClient).not.toHaveBeenCalled();
  });

  it('surfaces a clear RAZORPAY_NOT_CONFIGURED error (not a silent null) when credentials are missing', async () => {
    Plan.findById.mockResolvedValue({ _id: 'planA', price: 499, isActive: true });
    getRazorpayClient.mockImplementation(() => {
      const ApiError = require('../src/utils/ApiError');
      throw new ApiError(500, 'Payment gateway is not configured', 'RAZORPAY_NOT_CONFIGURED');
    });

    await expect(billingService.createOrderForPlan({ tenantId: 't1', planId: 'planA' })).rejects.toMatchObject({
      code: 'RAZORPAY_NOT_CONFIGURED',
    });
  });

  it('wraps a Razorpay API failure as RAZORPAY_ORDER_FAILED instead of leaking the raw error', async () => {
    Plan.findById.mockResolvedValue({ _id: 'planA', price: 499, isActive: true });
    getRazorpayClient.mockReturnValue({
      orders: { create: jest.fn().mockRejectedValue(new Error('network exploded')) },
    });

    await expect(billingService.createOrderForPlan({ tenantId: 't1', planId: 'planA' })).rejects.toMatchObject({
      statusCode: 502,
      code: 'RAZORPAY_ORDER_FAILED',
    });
    expect(Payment.create).not.toHaveBeenCalled();
  });
});

describe('verifyAndActivate', () => {
  function buildPayment(overrides = {}) {
    return {
      _id: 'payment1',
      tenantId: 'tenantA',
      planId: 'planA',
      razorpayOrderId: 'order_valid',
      status: PAYMENT_STATUS.CREATED,
      ...overrides,
    };
  }

  it('rejects an invalid signature: Payment marked FAILED, Subscription/Tenant never touched, error surfaced', async () => {
    Payment.findOne.mockResolvedValue(buildPayment());
    Payment.findOneAndUpdate.mockResolvedValue({ ...buildPayment(), status: PAYMENT_STATUS.FAILED });

    await expect(
      billingService.verifyAndActivate({
        tenantId: 'tenantA',
        razorpayOrderId: 'order_valid',
        razorpayPaymentId: 'pay_1',
        razorpaySignature: 'totally-forged-signature',
      })
    ).rejects.toMatchObject({ statusCode: 400, code: 'INVALID_SIGNATURE' });

    expect(Payment.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'payment1', status: { $ne: PAYMENT_STATUS.VERIFIED } },
      expect.objectContaining({ status: PAYMENT_STATUS.FAILED })
    );
    expect(Subscription.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Tenant.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects a wrong-amount-style forgery the same way as any other tampered signature (signature never matches a different order/payment pairing)', async () => {
    // A signature that is genuinely valid for a DIFFERENT order id — e.g. an
    // attacker replaying a real signature from a cheaper plan's order
    // against this (potentially higher-priced) order.
    const foreignSignature = computeOrderSignature('order_other', 'pay_1', SECRET);
    Payment.findOne.mockResolvedValue(buildPayment());
    Payment.findOneAndUpdate.mockResolvedValue({ ...buildPayment(), status: PAYMENT_STATUS.FAILED });

    await expect(
      billingService.verifyAndActivate({
        tenantId: 'tenantA',
        razorpayOrderId: 'order_valid',
        razorpayPaymentId: 'pay_1',
        razorpaySignature: foreignSignature,
      })
    ).rejects.toMatchObject({ code: 'INVALID_SIGNATURE' });
    expect(Subscription.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('on a valid signature: activates the subscription with correct startDate/endDate and sets Tenant.status=ACTIVE only (never touches isActive)', async () => {
    const validSignature = computeOrderSignature('order_valid', 'pay_1', SECRET);
    const payment = buildPayment();
    Payment.findOne.mockResolvedValue(payment);
    const claimed = { ...payment, status: PAYMENT_STATUS.VERIFIED, razorpayPaymentId: 'pay_1' };
    Payment.findOneAndUpdate.mockResolvedValue(claimed);
    Plan.findById.mockResolvedValue({ _id: 'planA', validityDays: 365 });
    const activatedSub = { _id: 'sub1', status: SUBSCRIPTION_STATUS.ACTIVE };
    Subscription.findOneAndUpdate.mockResolvedValue(activatedSub);
    Tenant.findByIdAndUpdate.mockResolvedValue({ _id: 'tenantA', status: TENANT_STATUS.ACTIVE });

    const result = await billingService.verifyAndActivate({
      tenantId: 'tenantA',
      razorpayOrderId: 'order_valid',
      razorpayPaymentId: 'pay_1',
      razorpaySignature: validSignature,
    });

    expect(result.alreadyVerified).toBe(false);
    expect(result.subscription).toBe(activatedSub);

    expect(Payment.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'payment1', status: { $ne: PAYMENT_STATUS.VERIFIED } },
      expect.objectContaining({ status: PAYMENT_STATUS.VERIFIED, razorpayPaymentId: 'pay_1' }),
      { new: true }
    );

    const [subFilter, subUpdate] = Subscription.findOneAndUpdate.mock.calls[0];
    expect(subFilter).toEqual({ tenantId: 'tenantA', razorpayOrderId: 'order_valid' });
    expect(subUpdate.status).toBe(SUBSCRIPTION_STATUS.ACTIVE);
    expect(subUpdate.startDate).toBeInstanceOf(Date);
    expect(subUpdate.endDate).toBeInstanceOf(Date);
    expect(subUpdate.endDate.getTime() - subUpdate.startDate.getTime()).toBe(365 * 24 * 60 * 60 * 1000);

    // Tenant.status is set — but isActive (the Super Admin kill-switch) is
    // never part of this update at all.
    expect(Tenant.findByIdAndUpdate).toHaveBeenCalledWith('tenantA', { status: TENANT_STATUS.ACTIVE });
    const tenantUpdatePayload = Tenant.findByIdAndUpdate.mock.calls[0][1];
    expect(Object.keys(tenantUpdatePayload)).not.toContain('isActive');
  });

  it('repeated verification with the same valid payload is idempotent: second call short-circuits on Payment.status===VERIFIED, no re-activation', async () => {
    const validSignature = computeOrderSignature('order_valid', 'pay_1', SECRET);
    const verifiedPayment = buildPayment({ status: PAYMENT_STATUS.VERIFIED, razorpayPaymentId: 'pay_1' });
    Payment.findOne.mockResolvedValue(verifiedPayment);
    Subscription.findOne.mockReturnValue(mockSortable({ _id: 'sub1', status: SUBSCRIPTION_STATUS.ACTIVE }));
    Plan.findById.mockResolvedValue({ _id: 'planA', validityDays: 365 });

    const result = await billingService.verifyAndActivate({
      tenantId: 'tenantA',
      razorpayOrderId: 'order_valid',
      razorpayPaymentId: 'pay_1',
      razorpaySignature: validSignature,
    });

    expect(result.alreadyVerified).toBe(true);
    // No write attempted at all — signature isn't even re-checked, and
    // Subscription/Tenant are never touched a second time.
    expect(Payment.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Subscription.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Tenant.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it('a concurrent duplicate that loses the atomic compare-and-swap race also returns alreadyVerified instead of double-activating', async () => {
    const validSignature = computeOrderSignature('order_valid', 'pay_1', SECRET);
    Payment.findOne
      .mockResolvedValueOnce(buildPayment()) // initial lookup: still CREATED
      .mockResolvedValueOnce(buildPayment({ status: PAYMENT_STATUS.VERIFIED, razorpayPaymentId: 'pay_1' })); // re-fetch after losing the race
    Payment.findOneAndUpdate.mockResolvedValue(null); // another request already claimed it
    Subscription.findOne.mockReturnValue(mockSortable({ _id: 'sub1', status: SUBSCRIPTION_STATUS.ACTIVE }));
    Plan.findById.mockResolvedValue({ _id: 'planA', validityDays: 365 });

    const result = await billingService.verifyAndActivate({
      tenantId: 'tenantA',
      razorpayOrderId: 'order_valid',
      razorpayPaymentId: 'pay_1',
      razorpaySignature: validSignature,
    });

    expect(result.alreadyVerified).toBe(true);
    expect(Subscription.findOneAndUpdate).not.toHaveBeenCalled();
    expect(Tenant.findByIdAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects with PAYMENT_NOT_FOUND when no Payment matches {tenantId, razorpayOrderId} — including a cross-tenant order id guess', async () => {
    Payment.findOne.mockResolvedValue(null);

    await expect(
      billingService.verifyAndActivate({
        tenantId: 'tenantA',
        razorpayOrderId: 'order_belongs_to_tenant_b',
        razorpayPaymentId: 'pay_1',
        razorpaySignature: 'anything',
      })
    ).rejects.toMatchObject({ statusCode: 404, code: 'PAYMENT_NOT_FOUND' });

    expect(Payment.findOne).toHaveBeenCalledWith({ tenantId: 'tenantA', razorpayOrderId: 'order_belongs_to_tenant_b' });
  });

  it('refuses to verify (RAZORPAY_NOT_CONFIGURED) rather than checking a signature against a missing/empty secret', async () => {
    config.RAZORPAY_KEY_SECRET = '';

    await expect(
      billingService.verifyAndActivate({
        tenantId: 'tenantA',
        razorpayOrderId: 'order_valid',
        razorpayPaymentId: 'pay_1',
        razorpaySignature: 'anything',
      })
    ).rejects.toMatchObject({ statusCode: 500, code: 'RAZORPAY_NOT_CONFIGURED' });

    expect(Payment.findOne).not.toHaveBeenCalled();
  });
});
