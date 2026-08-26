/**
 * Success envelope helper (CLAUDE.md §17):
 *   { success: true, data: {} }
 *
 * Every controller across every agent should call sendSuccess() instead of
 * hand-rolling res.json({...}) so the response shape stays consistent.
 */
function sendSuccess(res, { statusCode = 200, data = null, message } = {}) {
  const body = { success: true, data };
  if (message) body.message = message;
  return res.status(statusCode).json(body);
}

module.exports = { sendSuccess };
