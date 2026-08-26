/**
 * Tenant user-management controllers (docs/ARCHITECTURE.md §6/§9).
 * Route/middleware wiring lives in routes/users.routes.js:
 *   authenticate + resolveTenantContext + requireRole(TENANT_OWNER) +
 *   requireFeature(USER_MANAGEMENT)
 *
 * Only GET (list) and POST (create TENANT_USER) are implemented here —
 * PATCH /:id, PATCH /:id/status, and DELETE /:id are intentionally left for
 * a later step (see this agent's final report / WORKFLOW.md Step 7). Both
 * handlers below use utils/tenantScope.js so the same atomic, tenant-safe
 * pattern the later PATCH/DELETE handlers must also follow is already
 * proven end-to-end.
 */
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { sendSuccess } = require('../utils/apiResponse');
const sanitizeUser = require('../utils/sanitizeUser');
const { User } = require('../models');
const { ROLES } = require('../utils/constants');
const { listTenantScoped, countTenantScoped } = require('../utils/tenantScope');

/**
 * GET /api/users
 *
 * tenantId is ALWAYS req.user.tenantId (from the authenticated,
 * DB-reloaded user) — never accepted from query/body/params. Pagination
 * params are the only thing read from req.query.
 */
const listUsers = catchAsync(async (req, res) => {
  const { page, limit } = req.query;
  const tenantId = req.user.tenantId;

  const [users, total] = await Promise.all([
    listTenantScoped(User, tenantId)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    countTenantScoped(User, tenantId),
  ]);

  sendSuccess(res, {
    data: {
      users: users.map(sanitizeUser),
      pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
    },
  });
});

/**
 * POST /api/users
 *
 * Always creates role: TENANT_USER under req.user.tenantId — the request
 * body cannot supply role or tenantId at all (validators/user.validator.js
 * has no such fields), so there is nothing to "reject", the elevation
 * vector doesn't exist at the schema level.
 */
const createUser = catchAsync(async (req, res) => {
  const { name, email, password } = req.body;
  const tenantId = req.user.tenantId;

  const existing = await User.findOne({ email }).select('_id');
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists', 'EMAIL_TAKEN');
  }

  const passwordHash = await User.hashPassword(password);

  let user;
  try {
    user = await User.create({
      name,
      email,
      passwordHash,
      role: ROLES.TENANT_USER,
      tenantId,
      isActive: true,
    });
  } catch (err) {
    if (err && err.code === 11000) {
      throw new ApiError(409, 'An account with this email already exists', 'EMAIL_TAKEN');
    }
    throw err;
  }

  sendSuccess(res, { statusCode: 201, data: { user: sanitizeUser(user) } });
});

module.exports = { listUsers, createUser };
