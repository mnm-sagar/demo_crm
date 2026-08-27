/**
 * Unit tests for utils/tenantScope.js — the shared helper that leads,
 * users, and every future tenant-owned resource are required to use
 * instead of hand-rolled find-by-id-then-compare-then-write logic
 * (docs/ARCHITECTURE.md §5 rules 2-3, §10 risk #3).
 *
 * These test the QUERY SHAPE each helper builds (via a fake Mongoose-like
 * Model whose methods just record their arguments), not real Mongo
 * behavior — that a Tenant-B document is genuinely excluded is proven by
 * the atomic `{ _id, tenantId }` filter shape itself (Mongo can only
 * return/mutate documents matching every clause) and is exercised against
 * real data in multitenancy.integration.test.js.
 */
const {
  withTenant,
  listTenantScoped,
  countTenantScoped,
  findOneTenantScoped,
  findByIdTenantScoped,
  updateByIdTenantScoped,
  deleteByIdTenantScoped,
} = require('../src/utils/tenantScope');

function fakeModel() {
  return {
    find: jest.fn().mockReturnValue('find-result'),
    countDocuments: jest.fn().mockReturnValue('count-result'),
    findOne: jest.fn().mockReturnValue('findOne-result'),
    findOneAndUpdate: jest.fn().mockReturnValue('update-result'),
    findOneAndDelete: jest.fn().mockReturnValue('delete-result'),
  };
}

describe('withTenant', () => {
  it('injects tenantId into an empty filter', () => {
    expect(withTenant({}, 'tenantA')).toEqual({ tenantId: 'tenantA' });
  });

  it('the authoritative tenantId always wins even if the filter object already carries a tenantId key', () => {
    // Simulates a malicious/careless caller spreading raw query params
    // (e.g. ?tenantId=tenantB-attempt) into the filter — tenantId must
    // still resolve to the trusted, server-derived value.
    const merged = withTenant({ status: 'NEW', tenantId: 'tenantB-attempt' }, 'tenantA');
    expect(merged).toEqual({ status: 'NEW', tenantId: 'tenantA' });
  });
});

describe('listTenantScoped / countTenantScoped', () => {
  it('always includes tenantId in Model.find(), merged with any extra filter', () => {
    const Model = fakeModel();
    const result = listTenantScoped(Model, 'tenantA', { status: 'NEW' });
    expect(Model.find).toHaveBeenCalledWith({ status: 'NEW', tenantId: 'tenantA' });
    expect(result).toBe('find-result');
  });

  it('countDocuments is scoped identically', () => {
    const Model = fakeModel();
    countTenantScoped(Model, 'tenantA', { status: 'NEW' });
    expect(Model.countDocuments).toHaveBeenCalledWith({ status: 'NEW', tenantId: 'tenantA' });
  });
});

describe('findOneTenantScoped / findByIdTenantScoped', () => {
  it('findOneTenantScoped merges tenantId into an arbitrary filter', () => {
    const Model = fakeModel();
    findOneTenantScoped(Model, 'tenantA', { email: 'x@y.test' });
    expect(Model.findOne).toHaveBeenCalledWith({ email: 'x@y.test', tenantId: 'tenantA' });
  });

  it('findByIdTenantScoped builds an atomic { _id, tenantId } filter — a real Tenant-B id resolves to no match, not a fetch-then-compare', () => {
    const Model = fakeModel();
    findByIdTenantScoped(Model, 'tenantBLeadId', 'tenantA');
    expect(Model.findOne).toHaveBeenCalledWith({ _id: 'tenantBLeadId', tenantId: 'tenantA' });
    // Critically: this is a single findOne call, not findById() followed by
    // a second read/compare step.
    expect(Model.findOne).toHaveBeenCalledTimes(1);
  });

  it('findByIdTenantScoped merges an optional extraFilter into the same atomic query (e.g. leads.controller.js\'s TENANT_USER assignedUserId scoping)', () => {
    const Model = fakeModel();
    findByIdTenantScoped(Model, 'leadId1', 'tenantA', { assignedUserId: 'userA' });
    expect(Model.findOne).toHaveBeenCalledWith({ assignedUserId: 'userA', _id: 'leadId1', tenantId: 'tenantA' });
    expect(Model.findOne).toHaveBeenCalledTimes(1);
  });

  it('findByIdTenantScoped: extraFilter cannot override _id/tenantId even if it names those keys itself', () => {
    const Model = fakeModel();
    findByIdTenantScoped(Model, 'leadId1', 'tenantA', { _id: 'attacker-id', tenantId: 'tenantB-attempt' });
    expect(Model.findOne).toHaveBeenCalledWith({ _id: 'leadId1', tenantId: 'tenantA' });
  });

  it('findByIdTenantScoped: omitting extraFilter behaves exactly as the pre-existing 3-arg call (backward compatible)', () => {
    const Model = fakeModel();
    findByIdTenantScoped(Model, 'leadId1', 'tenantA');
    expect(Model.findOne).toHaveBeenCalledWith({ _id: 'leadId1', tenantId: 'tenantA' });
  });
});

describe('updateByIdTenantScoped / deleteByIdTenantScoped (atomicity)', () => {
  it('update uses a single findOneAndUpdate with { _id, tenantId } in the filter — never find-then-save', () => {
    const Model = fakeModel();
    updateByIdTenantScoped(Model, 'leadId1', 'tenantA', { status: 'CONTACTED' });
    expect(Model.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'leadId1', tenantId: 'tenantA' },
      { status: 'CONTACTED' },
      { new: true, runValidators: true }
    );
    // Only one Mongo round trip for the whole read+write.
    expect(Model.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('update against a Tenant-B id must be attempted with tenantA in the filter, not the raw id alone', () => {
    const Model = fakeModel();
    updateByIdTenantScoped(Model, 'tenantBLeadId', 'tenantA', { status: 'LOST' });
    const [filter] = Model.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: 'tenantBLeadId', tenantId: 'tenantA' });
  });

  it('delete uses a single findOneAndDelete with { _id, tenantId } in the filter — never find-then-delete', () => {
    const Model = fakeModel();
    deleteByIdTenantScoped(Model, 'leadId1', 'tenantA');
    expect(Model.findOneAndDelete).toHaveBeenCalledWith({ _id: 'leadId1', tenantId: 'tenantA' });
    expect(Model.findOneAndDelete).toHaveBeenCalledTimes(1);
  });

  it('caller-supplied update options cannot override the tenant filter clause', () => {
    const Model = fakeModel();
    updateByIdTenantScoped(Model, 'leadId1', 'tenantA', { status: 'LOST' }, { new: false });
    const [, , options] = Model.findOneAndUpdate.mock.calls[0];
    // new:false from the caller is respected for options, but the FILTER
    // (first arg) is what actually enforces tenant scope and is untouched.
    expect(options.new).toBe(false);
    const [filter] = Model.findOneAndUpdate.mock.calls[0];
    expect(filter.tenantId).toBe('tenantA');
  });

  it('updateByIdTenantScoped merges an optional 6th-arg extraFilter into the same atomic query, and it cannot override _id/tenantId', () => {
    const Model = fakeModel();
    updateByIdTenantScoped(Model, 'leadId1', 'tenantA', { status: 'LOST' }, {}, { assignedUserId: 'userA' });
    expect(Model.findOneAndUpdate).toHaveBeenCalledWith(
      { assignedUserId: 'userA', _id: 'leadId1', tenantId: 'tenantA' },
      { status: 'LOST' },
      { new: true, runValidators: true }
    );
    expect(Model.findOneAndUpdate).toHaveBeenCalledTimes(1);

    const Model2 = fakeModel();
    updateByIdTenantScoped(Model2, 'leadId1', 'tenantA', { status: 'LOST' }, {}, { _id: 'attacker-id', tenantId: 'tenantB-attempt' });
    const [filter] = Model2.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ _id: 'leadId1', tenantId: 'tenantA' });
  });

  it('updateByIdTenantScoped: a TENANT_USER-style extraFilter that excludes a document produces the SAME single atomic query as a cross-tenant id — no separate read step', () => {
    const Model = fakeModel();
    Model.findOneAndUpdate.mockReturnValue(null);
    const result = updateByIdTenantScoped(Model, 'leadNotMine', 'tenantA', { status: 'LOST' }, {}, { assignedUserId: 'someoneElse' });
    expect(result).toBeNull();
    expect(Model.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('deleteByIdTenantScoped merges an optional extraFilter the same way, without overriding _id/tenantId', () => {
    const Model = fakeModel();
    deleteByIdTenantScoped(Model, 'leadId1', 'tenantA', { assignedUserId: 'userA' });
    expect(Model.findOneAndDelete).toHaveBeenCalledWith({ assignedUserId: 'userA', _id: 'leadId1', tenantId: 'tenantA' });
  });

  it('updateByIdTenantScoped/deleteByIdTenantScoped: omitting extraFilter behaves exactly as the pre-existing 4/3-arg call (backward compatible)', () => {
    const ModelU = fakeModel();
    updateByIdTenantScoped(ModelU, 'leadId1', 'tenantA', { status: 'LOST' });
    expect(ModelU.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'leadId1', tenantId: 'tenantA' },
      { status: 'LOST' },
      { new: true, runValidators: true }
    );

    const ModelD = fakeModel();
    deleteByIdTenantScoped(ModelD, 'leadId1', 'tenantA');
    expect(ModelD.findOneAndDelete).toHaveBeenCalledWith({ _id: 'leadId1', tenantId: 'tenantA' });
  });
});
