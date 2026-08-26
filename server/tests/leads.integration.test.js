/**
 * DB-backed lead-management tests — the core deliverable of the `leads`
 * agent (CLAUDE.md §1 Leads, §14 "Tenant Isolation — highest priority").
 *
 * Two real tenants (Tenant A, Tenant B) are registered via the real
 * register-company -> real Mongo transaction flow, each with a real JWT and
 * an ACTIVE subscription activated directly in the DB (bypassing Razorpay,
 * which isn't this agent's scope — same pattern as
 * tests/multitenancy.integration.test.js). Tenant B's real ObjectIds are
 * then used from Tenant A's authenticated session (and vice versa) to prove
 * every read/write on a Lead — get, edit, delete, assign, status-change —
 * is rejected or scoped away, never leaked or mutated.
 *
 * Connection strategy, DB isolation approach, and the documented sandbox
 * DNS/mongodb-memory-server caveats are identical to
 * tests/multitenancy.integration.test.js — see that file's header comment
 * for the full writeup. This file uses its own isolated database name
 * (`warrgyizmorsch_test_leads`) so it never touches the dev/prod database or
 * multitenancy-security's own isolated test database.
 *
 * Gated behind RUN_LIVE_DB_TESTS=1 for the same portability reason as every
 * other *.integration.test.js file in this suite; when neither an external
 * MONGO_URI nor mongodb-memory-server is available, dbReady stays false and
 * every test below short-circuits with a `return` instead of failing.
 * tests/leads.routes.test.js (mocked, no DB) covers the same
 * wiring/validation/authorization logic unconditionally on every run.
 */
const request = require('supertest');
const mongoose = require('mongoose');

const app = require('../src/app');
const config = require('../src/config/env');
const { User, Tenant, Subscription, Lead } = require('../src/models');
const { ROLES, FEATURES, SUBSCRIPTION_STATUS, LEAD_STATUS } = require('../src/utils/constants');
const { signAccessToken } = require('../src/utils/jwt');
const { startMemoryDb, stopMemoryDb, clearCollections } = require('./helpers/memoryDb');
const Plan = require('../src/models/Plan');

jest.setTimeout(120000);

let dbReady = false;
let dbMode = null; // 'external' | 'memory-server'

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
      '[leads.integration.test] SKIPPING live-DB tests by default. Set RUN_LIVE_DB_TESTS=1 to run them — see this ' +
        "file's header comment. tests/leads.routes.test.js (mocked) still covers wiring/validation without a DB."
    );
    return;
  }

  const externalUri = process.env.MONGO_URI_DIRECT || config.MONGO_URI;
  if (!looksLikeLocalPlaceholder(externalUri)) {
    try {
      const testUri = withTestDatabase(externalUri, 'warrgyizmorsch_test_leads');
      await mongoose.connect(testUri);
      dbReady = true;
      dbMode = 'external';
      // eslint-disable-next-line no-console
      console.warn('[leads.integration.test] Connected to external MONGO_URI (isolated test database).');
      return;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(`[leads.integration.test] External MONGO_URI connect failed (${err.message}), falling back to mongodb-memory-server.`);
    }
  }

  try {
    await startMemoryDb();
    dbReady = true;
    dbMode = 'memory-server';
  } catch (err) {
    dbReady = false;
    // eslint-disable-next-line no-console
    console.warn(`[leads.integration.test] SKIPPING live-DB tests: startMemoryDb() failed (${err.message}).`);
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
});

async function seedPlans() {
  const leadPlan = await Plan.create({
    name: 'Lead Management',
    price: 499,
    currency: 'INR',
    validityDays: 365,
    features: [FEATURES.LEAD_MANAGEMENT],
    isActive: true,
  });
  const fullCrmPlan = await Plan.create({
    name: 'Full CRM',
    price: 1099,
    currency: 'INR',
    validityDays: 365,
    features: [FEATURES.LEAD_MANAGEMENT, FEATURES.USER_MANAGEMENT],
    isActive: true,
  });
  return { leadPlan, fullCrmPlan };
}

/** Registers a tenant owner, then activates their subscription directly in
 * the DB (bypassing Razorpay, out of scope for this agent). */
async function registerActiveTenant({ planId, companyName, ownerEmail }) {
  const res = await request(app).post('/api/auth/register-company').send({
    companyName,
    ownerName: `${companyName} Owner`,
    ownerEmail,
    password: 'Sup3rSecret!',
    planId: planId.toString(),
  });
  expect(res.status).toBe(201);

  await Subscription.updateOne(
    { tenantId: res.body.data.tenant._id },
    { status: SUBSCRIPTION_STATUS.ACTIVE, startDate: new Date(), endDate: new Date(Date.now() + 365 * 86400000) }
  );

  return {
    token: res.body.data.token,
    tenantId: res.body.data.tenant._id,
    ownerId: res.body.data.user._id,
  };
}

/** Creates a TENANT_USER directly in the DB (bypasses /api/users, which
 * requires USER_MANAGEMENT — irrelevant to proving leads access) and
 * returns a signed JWT for them, to prove TENANT_USER (not just
 * TENANT_OWNER) can use the leads API. */
async function createTenantUser(tenantId, email) {
  const passwordHash = await User.hashPassword('Sup3rSecret!');
  const user = await User.create({
    name: 'Team Member',
    email,
    passwordHash,
    role: ROLES.TENANT_USER,
    tenantId,
    isActive: true,
  });
  return { user, token: signAccessToken(user) };
}

describe('Lead CRUD, search, filter, pagination, status (Lead Management plan)', () => {
  it('supports the full create -> read -> update -> status-change -> delete lifecycle, tenant-scoped', async () => {
    if (!dbReady) return;
    const { leadPlan } = await seedPlans();
    const tenant = await registerActiveTenant({ planId: leadPlan._id, companyName: 'Acme Leads', ownerEmail: 'owner@acme-leads.test' });

    const create = await request(app)
      .post('/api/leads')
      .set('Authorization', `Bearer ${tenant.token}`)
      .send({ name: 'Jane Prospect', email: 'jane@prospect.test', phone: '555-0100', company: 'Prospect Co', source: 'Website' });
    expect(create.status).toBe(201);
    expect(create.body.data.lead.tenantId).toBe(tenant.tenantId);
    expect(create.body.data.lead.status).toBe(LEAD_STATUS.NEW);
    const leadId = create.body.data.lead._id;

    const get = await request(app).get(`/api/leads/${leadId}`).set('Authorization', `Bearer ${tenant.token}`);
    expect(get.status).toBe(200);
    expect(get.body.data.lead.name).toBe('Jane Prospect');

    const update = await request(app)
      .patch(`/api/leads/${leadId}`)
      .set('Authorization', `Bearer ${tenant.token}`)
      .send({ company: 'Renamed Co', notes: 'called once' });
    expect(update.status).toBe(200);
    expect(update.body.data.lead.company).toBe('Renamed Co');
    expect(update.body.data.lead.notes).toBe('called once');
    expect(update.body.data.lead.name).toBe('Jane Prospect'); // untouched fields preserved

    const statusChange = await request(app)
      .patch(`/api/leads/${leadId}/status`)
      .set('Authorization', `Bearer ${tenant.token}`)
      .send({ status: LEAD_STATUS.CONTACTED });
    expect(statusChange.status).toBe(200);
    expect(statusChange.body.data.lead.status).toBe(LEAD_STATUS.CONTACTED);

    const del = await request(app).delete(`/api/leads/${leadId}`).set('Authorization', `Bearer ${tenant.token}`);
    expect(del.status).toBe(200);

    const getAfterDelete = await request(app).get(`/api/leads/${leadId}`).set('Authorization', `Bearer ${tenant.token}`);
    expect(getAfterDelete.status).toBe(404);
    expect(getAfterDelete.body.code).toBe('LEAD_NOT_FOUND');
  });

  it('a TENANT_USER (not just TENANT_OWNER) can create/list leads — no assigned-to-me restriction', async () => {
    if (!dbReady) return;
    const { leadPlan } = await seedPlans();
    const tenant = await registerActiveTenant({ planId: leadPlan._id, companyName: 'Team Co', ownerEmail: 'owner@team-co.test' });
    const { token: userToken } = await createTenantUser(tenant.tenantId, 'member@team-co.test');

    const createByOwner = await request(app)
      .post('/api/leads')
      .set('Authorization', `Bearer ${tenant.token}`)
      .send({ name: 'Owner Lead' });
    expect(createByOwner.status).toBe(201);

    const listByUser = await request(app).get('/api/leads').set('Authorization', `Bearer ${userToken}`);
    expect(listByUser.status).toBe(200);
    expect(listByUser.body.data.leads.map((l) => l.name)).toContain('Owner Lead');

    const createByUser = await request(app)
      .post('/api/leads')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ name: 'User Lead' });
    expect(createByUser.status).toBe(201);
  });

  it('search matches a case-insensitive substring across name/email/phone/company', async () => {
    if (!dbReady) return;
    const { leadPlan } = await seedPlans();
    const tenant = await registerActiveTenant({ planId: leadPlan._id, companyName: 'Search Co', ownerEmail: 'owner@search-co.test' });

    await request(app).post('/api/leads').set('Authorization', `Bearer ${tenant.token}`).send({ name: 'Alpha Prospect', company: 'Zylo Inc' });
    await request(app).post('/api/leads').set('Authorization', `Bearer ${tenant.token}`).send({ name: 'Beta Lead', email: 'beta@matchme.test' });
    await request(app).post('/api/leads').set('Authorization', `Bearer ${tenant.token}`).send({ name: 'Gamma Lead', phone: '555-9999' });

    const byName = await request(app).get('/api/leads?search=alpha').set('Authorization', `Bearer ${tenant.token}`);
    expect(byName.body.data.leads.map((l) => l.name)).toEqual(['Alpha Prospect']);

    const byCompany = await request(app).get('/api/leads?search=zylo').set('Authorization', `Bearer ${tenant.token}`);
    expect(byCompany.body.data.leads.map((l) => l.name)).toEqual(['Alpha Prospect']);

    const byEmail = await request(app).get('/api/leads?search=matchme').set('Authorization', `Bearer ${tenant.token}`);
    expect(byEmail.body.data.leads.map((l) => l.name)).toEqual(['Beta Lead']);

    const byPhone = await request(app).get('/api/leads?search=5559999').set('Authorization', `Bearer ${tenant.token}`);
    // Phone stored as-is ("555-9999"); a search without the dash should NOT
    // match — substring match, not fuzzy — confirming no false positives.
    expect(byPhone.body.data.leads).toHaveLength(0);

    const byPhoneExact = await request(app).get('/api/leads?search=555-9999').set('Authorization', `Bearer ${tenant.token}`);
    expect(byPhoneExact.body.data.leads.map((l) => l.name)).toEqual(['Gamma Lead']);
  });

  it('filters by status and source, and paginates with predictable metadata', async () => {
    if (!dbReady) return;
    const { leadPlan } = await seedPlans();
    const tenant = await registerActiveTenant({ planId: leadPlan._id, companyName: 'Filter Co', ownerEmail: 'owner@filter-co.test' });

    for (let i = 0; i < 5; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await request(app)
        .post('/api/leads')
        .set('Authorization', `Bearer ${tenant.token}`)
        .send({ name: `Website Lead ${i}`, source: 'Website' });
    }
    for (let i = 0; i < 3; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      await request(app)
        .post('/api/leads')
        .set('Authorization', `Bearer ${tenant.token}`)
        .send({ name: `Referral Lead ${i}`, source: 'Referral' });
    }

    const bySource = await request(app).get('/api/leads?source=Website').set('Authorization', `Bearer ${tenant.token}`);
    expect(bySource.body.data.leads).toHaveLength(5);
    expect(bySource.body.data.pagination.total).toBe(5);

    const bySourceCaseInsensitive = await request(app)
      .get('/api/leads?source=website')
      .set('Authorization', `Bearer ${tenant.token}`);
    expect(bySourceCaseInsensitive.body.data.leads).toHaveLength(5);

    const page1 = await request(app).get('/api/leads?limit=3&page=1').set('Authorization', `Bearer ${tenant.token}`);
    expect(page1.body.data.leads).toHaveLength(3);
    expect(page1.body.data.pagination).toEqual({ page: 1, limit: 3, total: 8, pages: 3 });

    const page3 = await request(app).get('/api/leads?limit=3&page=3').set('Authorization', `Bearer ${tenant.token}`);
    expect(page3.body.data.leads).toHaveLength(2); // 8 total, last page has the remainder
    expect(page3.body.data.pagination).toEqual({ page: 3, limit: 3, total: 8, pages: 3 });

    const statusChangeRes = await request(app).get('/api/leads?limit=3&page=1').set('Authorization', `Bearer ${tenant.token}`);
    const firstLeadId = statusChangeRes.body.data.leads[0]._id;
    await request(app)
      .patch(`/api/leads/${firstLeadId}/status`)
      .set('Authorization', `Bearer ${tenant.token}`)
      .send({ status: LEAD_STATUS.QUALIFIED });

    const byStatus = await request(app).get('/api/leads?status=QUALIFIED').set('Authorization', `Bearer ${tenant.token}`);
    expect(byStatus.body.data.leads).toHaveLength(1);
    expect(byStatus.body.data.leads[0]._id).toBe(firstLeadId);
  });

  it('rejects an invalid status transition value with 422 and leaves the lead unchanged', async () => {
    if (!dbReady) return;
    const { leadPlan } = await seedPlans();
    const tenant = await registerActiveTenant({ planId: leadPlan._id, companyName: 'BadStatus Co', ownerEmail: 'owner@badstatus.test' });
    const create = await request(app).post('/api/leads').set('Authorization', `Bearer ${tenant.token}`).send({ name: 'Lead X' });
    const leadId = create.body.data.lead._id;

    const res = await request(app)
      .patch(`/api/leads/${leadId}/status`)
      .set('Authorization', `Bearer ${tenant.token}`)
      .send({ status: 'NOT_REAL' });
    expect(res.status).toBe(422);

    const stillNew = await Lead.findById(leadId);
    expect(stillNew.status).toBe(LEAD_STATUS.NEW);
  });
});

describe('Assignment — same-tenant succeeds, cross-tenant is rejected', () => {
  it('assigns a lead to a User in the same tenant', async () => {
    if (!dbReady) return;
    const { fullCrmPlan } = await seedPlans();
    const tenant = await registerActiveTenant({ planId: fullCrmPlan._id, companyName: 'Assign Co', ownerEmail: 'owner@assign-co.test' });
    const { user: teamUser } = await createTenantUser(tenant.tenantId, 'assignee@assign-co.test');

    const create = await request(app).post('/api/leads').set('Authorization', `Bearer ${tenant.token}`).send({ name: 'Assignable Lead' });
    const leadId = create.body.data.lead._id;

    const assign = await request(app)
      .patch(`/api/leads/${leadId}/assignment`)
      .set('Authorization', `Bearer ${tenant.token}`)
      .send({ assignedUserId: teamUser._id.toString() });
    expect(assign.status).toBe(200);
    expect(assign.body.data.lead.assignedUserId).toBe(teamUser._id.toString());

    const unassign = await request(app)
      .patch(`/api/leads/${leadId}/assignment`)
      .set('Authorization', `Bearer ${tenant.token}`)
      .send({ assignedUserId: null });
    expect(unassign.status).toBe(200);
    expect(unassign.body.data.lead.assignedUserId).toBeNull();
  });

  it('REJECTS assigning a lead to a User from a different tenant, and the lead is left unmodified', async () => {
    if (!dbReady) return;
    const { fullCrmPlan } = await seedPlans();
    const tenantA = await registerActiveTenant({ planId: fullCrmPlan._id, companyName: 'AssignA', ownerEmail: 'owner@assign-a.test' });
    const tenantB = await registerActiveTenant({ planId: fullCrmPlan._id, companyName: 'AssignB', ownerEmail: 'owner@assign-b.test' });

    const create = await request(app).post('/api/leads').set('Authorization', `Bearer ${tenantA.token}`).send({ name: 'A Lead' });
    const leadId = create.body.data.lead._id;

    // Tenant A attempts to assign its own lead to Tenant B's owner.
    const crossAssign = await request(app)
      .patch(`/api/leads/${leadId}/assignment`)
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({ assignedUserId: tenantB.ownerId });
    expect(crossAssign.status).toBe(400);
    expect(crossAssign.body.code).toBe('INVALID_ASSIGNEE');

    const leadAfter = await Lead.findById(leadId);
    expect(leadAfter.assignedUserId).toBeNull();
  });
});

describe('Cross-tenant hostile tests (CLAUDE.md §14) — Tenant B, valid JWT, Tenant A\'s real Lead ObjectId', () => {
  async function setUpTwoTenantsWithATenantALead() {
    const { fullCrmPlan } = await seedPlans();
    const tenantA = await registerActiveTenant({ planId: fullCrmPlan._id, companyName: 'Hostile A', ownerEmail: 'owner@hostile-a.test' });
    const tenantB = await registerActiveTenant({ planId: fullCrmPlan._id, companyName: 'Hostile B', ownerEmail: 'owner@hostile-b.test' });
    const { user: tenantBUser } = await createTenantUser(tenantB.tenantId, 'member@hostile-b.test');

    const create = await request(app)
      .post('/api/leads')
      .set('Authorization', `Bearer ${tenantA.token}`)
      .send({ name: 'Tenant A Secret Lead', email: 'secret@hostile-a.test', notes: 'confidential' });
    expect(create.status).toBe(201);
    return { tenantA, tenantB, tenantBUser, leadId: create.body.data.lead._id };
  }

  it('GET by Tenant A\'s lead id from Tenant B is rejected with 404, not 200 — no leak', async () => {
    if (!dbReady) return;
    const { tenantB, leadId } = await setUpTwoTenantsWithATenantALead();

    const res = await request(app).get(`/api/leads/${leadId}`).set('Authorization', `Bearer ${tenantB.token}`);
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('LEAD_NOT_FOUND');
    expect(JSON.stringify(res.body)).not.toContain('confidential');
  });

  it('does not appear in Tenant B\'s list either', async () => {
    if (!dbReady) return;
    const { tenantB, leadId } = await setUpTwoTenantsWithATenantALead();

    const res = await request(app).get('/api/leads').set('Authorization', `Bearer ${tenantB.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.leads.map((l) => l._id)).not.toContain(leadId);
  });

  it('PATCH (edit) by Tenant A\'s lead id from Tenant B is rejected with 404 and the lead is unmodified', async () => {
    if (!dbReady) return;
    const { tenantB, leadId } = await setUpTwoTenantsWithATenantALead();

    const res = await request(app)
      .patch(`/api/leads/${leadId}`)
      .set('Authorization', `Bearer ${tenantB.token}`)
      .send({ name: 'HACKED BY TENANT B' });
    expect(res.status).toBe(404);

    const leadAfter = await Lead.findById(leadId);
    expect(leadAfter.name).toBe('Tenant A Secret Lead');
  });

  it('DELETE by Tenant A\'s lead id from Tenant B is rejected with 404 and the lead still exists', async () => {
    if (!dbReady) return;
    const { tenantB, leadId } = await setUpTwoTenantsWithATenantALead();

    const res = await request(app).delete(`/api/leads/${leadId}`).set('Authorization', `Bearer ${tenantB.token}`);
    expect(res.status).toBe(404);

    const stillExists = await Lead.findById(leadId);
    expect(stillExists).not.toBeNull();
  });

  it('PATCH .../status by Tenant A\'s lead id from Tenant B is rejected with 404 and status is unchanged', async () => {
    if (!dbReady) return;
    const { tenantB, leadId } = await setUpTwoTenantsWithATenantALead();

    const res = await request(app)
      .patch(`/api/leads/${leadId}/status`)
      .set('Authorization', `Bearer ${tenantB.token}`)
      .send({ status: LEAD_STATUS.CONVERTED });
    expect(res.status).toBe(404);

    const leadAfter = await Lead.findById(leadId);
    expect(leadAfter.status).toBe(LEAD_STATUS.NEW);
  });

  it('PATCH .../assignment by Tenant A\'s lead id from Tenant B (even with Tenant B\'s own valid user id) is rejected with 404, not silently reassigned to a Tenant-B owner', async () => {
    if (!dbReady) return;
    const { tenantB, tenantBUser, leadId } = await setUpTwoTenantsWithATenantALead();

    // The assignedUserId is a perfectly legitimate Tenant-B user — the
    // attack here is the LEAD id, not the assignee id. Confirms the Lead
    // write itself is tenant-scoped independently of the assignee check.
    const res = await request(app)
      .patch(`/api/leads/${leadId}/assignment`)
      .set('Authorization', `Bearer ${tenantB.token}`)
      .send({ assignedUserId: tenantBUser._id.toString() });
    expect(res.status).toBe(404);
    expect(res.body.code).toBe('LEAD_NOT_FOUND');

    const leadAfter = await Lead.findById(leadId);
    expect(leadAfter.assignedUserId).toBeNull();
  });

  it('a bogus/nonexistent ObjectId behaves identically (404, no 500) for every leads endpoint', async () => {
    if (!dbReady) return;
    const { tenantA } = await setUpTwoTenantsWithATenantALead();
    const bogusId = new mongoose.Types.ObjectId().toString();

    const get = await request(app).get(`/api/leads/${bogusId}`).set('Authorization', `Bearer ${tenantA.token}`);
    expect(get.status).toBe(404);

    const patch = await request(app).patch(`/api/leads/${bogusId}`).set('Authorization', `Bearer ${tenantA.token}`).send({ name: 'X' });
    expect(patch.status).toBe(404);

    const del = await request(app).delete(`/api/leads/${bogusId}`).set('Authorization', `Bearer ${tenantA.token}`);
    expect(del.status).toBe(404);
  });
});
