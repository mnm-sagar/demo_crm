/**
 * Strips server-only fields (passwordHash, __v) from a User document before
 * it goes into any API response. `passwordHash` already has `select: false`
 * on the schema so it's excluded from normal queries, but any code path that
 * explicitly `.select('+passwordHash')`s the user (e.g. login) or holds an
 * in-memory doc from `.create()` must sanitize before responding — reuse
 * this everywhere instead of hand-rolling response shaping per controller.
 *
 * @param {import('mongoose').Document|object|null} userDoc
 * @returns {object|null}
 */
function sanitizeUser(userDoc) {
  if (!userDoc) return null;
  const obj = typeof userDoc.toObject === 'function' ? userDoc.toObject() : { ...userDoc };
  delete obj.passwordHash;
  delete obj.__v;
  return obj;
}

module.exports = sanitizeUser;
