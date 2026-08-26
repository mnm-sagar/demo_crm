const ApiError = require('../utils/ApiError');

/**
 * Mounted after all routers. Anything that reaches here matched no route.
 */
function notFound(req, res, next) {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`, 'NOT_FOUND'));
}

module.exports = notFound;
