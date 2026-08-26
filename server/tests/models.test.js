describe('Mongoose models', () => {
  it('import without throwing and register the 6 expected models', () => {
    const models = require('../src/models');
    const expectedNames = ['Lead', 'Payment', 'Plan', 'Subscription', 'Tenant', 'User'];
    expect(Object.keys(models).sort()).toEqual(expectedNames.sort());
    for (const [name, Model] of Object.entries(models)) {
      expect(Model.modelName).toBe(name);
    }
  });

  it('every tenant-owned model schema declares tenantId', () => {
    const { Tenant, Lead, Subscription, Payment } = require('../src/models');
    for (const Model of [Lead, Subscription, Payment]) {
      expect(Model.schema.path('tenantId')).toBeDefined();
    }
    // Tenant itself is not tenant-owned.
    expect(Tenant.schema.path('tenantId')).toBeUndefined();
  });

  it('every model has timestamps enabled', () => {
    const models = require('../src/models');
    for (const Model of Object.values(models)) {
      expect(Model.schema.paths.createdAt).toBeDefined();
      expect(Model.schema.paths.updatedAt).toBeDefined();
    }
  });
});
