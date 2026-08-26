const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const { ROLES } = require('../utils/constants');

const SALT_ROUNDS = 10;
// Matches an already-bcrypt-hashed value ($2a$/$2b$/$2y$ + cost + salt/hash).
const BCRYPT_HASH_PATTERN = /^\$2[aby]\$\d{2}\$/;

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    // Global uniqueness (docs/ARCHITECTURE.md §2 note #6) — login takes no
    // tenant selector, so email is one global identity space, including
    // Super Admin.
    email: { type: String, required: true, trim: true, lowercase: true },
    // Never store plaintext. select: false keeps it out of default query
    // results; callers must .select('+passwordHash') to read it back.
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: Object.values(ROLES), required: true },
    // null for SUPER_ADMIN; required in practice for TENANT_OWNER/TENANT_USER
    // (enforced by auth-rbac's registration/user-creation logic, not here).
    tenantId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', default: null },
    permissions: { type: [String], default: [] },
    isActive: { type: Boolean, default: true },
    // Incremented on logout / password change so previously issued JWTs
    // are rejected by authenticateJWT (docs/ARCHITECTURE.md §3).
    tokenVersion: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Hash passwordHash on create/modify unless it already looks like a bcrypt
// hash (lets the seed script pre-hash via User.hashPassword() and assign
// directly without being double-hashed).
userSchema.pre('save', async function hashPasswordIfNeeded(next) {
  if (!this.isModified('passwordHash')) return next();
  if (BCRYPT_HASH_PATTERN.test(this.passwordHash)) return next();
  try {
    this.passwordHash = await bcrypt.hash(this.passwordHash, SALT_ROUNDS);
    next();
  } catch (err) {
    next(err);
  }
});

userSchema.methods.comparePassword = function comparePassword(plainPassword) {
  return bcrypt.compare(plainPassword, this.passwordHash);
};

userSchema.statics.hashPassword = function hashPassword(plainPassword) {
  return bcrypt.hash(plainPassword, SALT_ROUNDS);
};

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ tenantId: 1, email: 1 });

module.exports = mongoose.models.User || mongoose.model('User', userSchema);
