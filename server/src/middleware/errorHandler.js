const ApiError = require('../utils/ApiError');
const config = require('../config/env');

/**
 * Central error handler (CLAUDE.md §4 pipeline, §17 error envelope).
 * Must be the LAST middleware registered in app.js. Every agent should
 * throw/next(new ApiError(...)) — or let a thrown error bubble through
 * catchAsync() — rather than writing its own res.status(...).json(...).
 *
 * Never leaks a stack trace to the client. In non-production it logs the
 * full error server-side for debugging; in production it logs only a
 * one-line message for 5xx errors.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  const isApiError = err instanceof ApiError;
  const statusCode = isApiError ? err.statusCode : err.statusCode || 500;
  const code = isApiError ? err.code : err.code || 'INTERNAL_ERROR';
  const isServerError = statusCode >= 500;

  const message =
    !isApiError && isServerError && config.NODE_ENV === 'production'
      ? 'Something went wrong. Please try again later.'
      : err.message || 'Something went wrong.';

  if (config.NODE_ENV === 'development') {
    console.error(err);
  } else if (isServerError) {
    // 'test' and 'production' both get a one-line message instead of a
    // full stack dump — keeps test output readable and prod logs sane.
    console.error(`[error] [${code}] ${err.message}`);
  }

  const body = { success: false, message, code };
  if (err.details && config.NODE_ENV !== 'production') {
    body.details = err.details;
  }

  res.status(statusCode).json(body);
}

module.exports = errorHandler;
