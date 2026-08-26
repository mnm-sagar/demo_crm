/**
 * Seed script (CLAUDE.md §15). Run with `npm run seed` from server/.
 *
 * Idempotent: safe to re-run. The Super Admin is looked up by email before
 * insert; Plans are upserted by name via findOneAndUpdate with
 * $setOnInsert so re-running never duplicates or clobbers manual edits
 * made later (e.g. by a Super Admin via the admin plan-management API).
 */
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const { User, Plan } = require('../models');
const { ROLES, FEATURES } = require('../utils/constants');

// DEV-ONLY credential — never used in production, never a real secret.
// Rotate (or delete this user and re-seed) before any real deployment.
const SUPER_ADMIN_EMAIL = 'admin@example.com';
const SUPER_ADMIN_PASSWORD = 'ChangeMe!Dev123';

const PLANS = [
  {
    name: 'Lead Management',
    price: 499,
    currency: 'INR',
    validityDays: 365,
    features: [FEATURES.LEAD_MANAGEMENT],
  },
  {
    name: 'Full CRM',
    price: 1099,
    currency: 'INR',
    validityDays: 365,
    features: [FEATURES.LEAD_MANAGEMENT, FEATURES.USER_MANAGEMENT],
  },
];

async function seedSuperAdmin() {
  const existing = await User.findOne({ email: SUPER_ADMIN_EMAIL });
  if (existing) {
    console.log(`[seed] Super Admin already exists (${SUPER_ADMIN_EMAIL}) — skipping.`);
    return;
  }
  const passwordHash = await User.hashPassword(SUPER_ADMIN_PASSWORD);
  await User.create({
    name: 'Super Admin',
    email: SUPER_ADMIN_EMAIL,
    passwordHash,
    role: ROLES.SUPER_ADMIN,
    tenantId: null,
    isActive: true,
  });
  console.log(`[seed] Created Super Admin ${SUPER_ADMIN_EMAIL}`);
  console.log(`[seed]   DEV-ONLY password: ${SUPER_ADMIN_PASSWORD} — rotate before any real use.`);
}

async function seedPlans() {
  for (const plan of PLANS) {
    const result = await Plan.findOneAndUpdate(
      { name: plan.name },
      { $setOnInsert: plan },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    console.log(`[seed] Plan ensured: ${result.name} (Rs.${result.price}, ${result.validityDays}d, [${result.features.join(', ')}])`);
  }
}

async function run() {
  // Seeding without a reachable DB is pointless — let this fail hard and
  // loudly, unlike server.js which stays up without one.
  await connectDB();
  await seedSuperAdmin();
  await seedPlans();
  await mongoose.disconnect();
  console.log('[seed] Done.');
  process.exit(0);
}

run().catch((err) => {
  console.error('[seed] Failed:', err.message);
  process.exit(1);
});
