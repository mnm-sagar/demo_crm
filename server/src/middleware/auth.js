/**
 * Auth pipeline middleware (CLAUDE.md §4, docs/ARCHITECTURE.md §1/§3):
 *
 *   authenticateJWT       verify signature, decode payload onto
 *                         req.tokenPayload (never trusted as authorization
 *                         truth by itself)
 *   loadAuthenticatedUser re-fetch the User from the DB by id -> req.user
 *   ensureActiveUser      reject isActive=false; reject a stale
 *                         tokenVersion (this is what makes logout work)
 *
 * `resolveTenantContext` and `requireFeature` are NOT implemented here —
 * that is multitenancy-security's scope (docs/ARCHITECTURE.md §9). Nothing
 * below requires them to exist: auth-rbac's own routes only need
 * `req.user`, which `loadAuthenticatedUser` already provides.
 *
 * `authenticate` is the three of these composed, in order, for convenience
 * — any protected route can do `router.get('/x', ...authenticate, handler)`
 * instead of listing all three every time.
 */
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { verifyAccessToken } = require('../utils/jwt');
const { User } = require('../models');

function authenticateJWT(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    return next(new ApiError(401, 'Missing or malformed Authorization header', 'UNAUTHENTICATED'));
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch (err) {
    return next(new ApiError(401, 'Invalid or expired token', 'UNAUTHENTICATED'));
  }

  // Convenience only — every downstream check re-derives truth from the DB
  // (loadAuthenticatedUser, ensureActiveUser). Never branch authorization
  // logic on req.tokenPayload directly.
  req.tokenPayload = payload;
  next();
}

const loadAuthenticatedUser = catchAsync(async (req, res, next) => {
  const user = await User.findById(req.tokenPayload.sub);
  if (!user) {
    return next(new ApiError(401, 'User no longer exists', 'UNAUTHENTICATED'));
  }
  // Full DB-sourced Mongoose document. Every later middleware/controller
  // (this agent's and every later agent's) must read tenant/role/active
  // state from req.user, never from req.tokenPayload.
  req.user = user;
  next();
});

function ensureActiveUser(req, res, next) {
  if (!req.user.isActive) {
    return next(new ApiError(403, 'This account has been deactivated', 'INACTIVE_USER'));
  }
  // Logout / password-change invalidation: authenticateJWT already verified
  // the signature, but a token issued before the last logout carries a
  // stale tokenVersion claim and must be rejected here.
  if (req.user.tokenVersion !== req.tokenPayload.tokenVersion) {
    return next(new ApiError(401, 'Session has been invalidated, please log in again', 'TOKEN_REVOKED'));
  }
  next();
}

const authenticate = [authenticateJWT, loadAuthenticatedUser, ensureActiveUser];

module.exports = { authenticateJWT, loadAuthenticatedUser, ensureActiveUser, authenticate };
