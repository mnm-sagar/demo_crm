const bcrypt = require('bcrypt');
const User = require('../src/models/User');

describe('User password handling (no DB connection required)', () => {
  it('hashPassword() produces a real bcrypt hash, never the plaintext', async () => {
    const hash = await User.hashPassword('Sup3rSecret!');
    expect(hash).toMatch(/^\$2[aby]\$/);
    expect(hash).not.toBe('Sup3rSecret!');
    await expect(bcrypt.compare('Sup3rSecret!', hash)).resolves.toBe(true);
  });

  it('comparePassword() validates the plaintext against passwordHash', async () => {
    const hash = await User.hashPassword('Sup3rSecret!');
    const user = new User({
      name: 'Test User',
      email: 'test-user@example.com',
      passwordHash: hash,
      role: 'TENANT_OWNER',
      tenantId: null,
    });

    await expect(user.comparePassword('Sup3rSecret!')).resolves.toBe(true);
    await expect(user.comparePassword('wrong-password')).resolves.toBe(false);
  });
});
