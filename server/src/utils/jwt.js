/**
 * JWT sign/verify helpers (docs/ARCHITECTURE.md §3).
 *
 * Payload shape: { sub, role, tenantId, tokenVersion, iat, exp }.
 *
 * `tenantId`/`role`/`tokenVersion` in the token are convenience only — every
 * protected route re-derives authorization truth by reloading the User from
 * the DB (see middleware/auth.js). A forged or stale claim here can never by
 * itself widen access.
 */
const jwt = require('jsonwebtoken');
const config = require('../config/env');

/**
 * @param {import('../models/User')} user A Mongoose User document (or plain
 *   object) with _id, role, tenantId, tokenVersion.
 * @returns {string} signed access token
 */
function signAccessToken(user) {
  const payload = {
    sub: user._id.toString(),
    role: user.role,
    tenantId: user.tenantId ? user.tenantId.toString() : null,
    tokenVersion: user.tokenVersion,
  };
  return jwt.sign(payload, config.JWT_SECRET, { expiresIn: config.JWT_EXPIRES_IN });
}

/**
 * @param {string} token
 * @returns {{ sub: string, role: string, tenantId: string|null, tokenVersion: number, iat: number, exp: number }}
 * @throws {Error} if the token is missing, malformed, expired, or has a bad signature.
 */
function verifyAccessToken(token) {
  return jwt.verify(token, config.JWT_SECRET);
}

module.exports = { signAccessToken, verifyAccessToken };
