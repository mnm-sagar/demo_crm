/**
 * Operational error type for the API error envelope (CLAUDE.md §17):
 *   { success: false, message, code }
 *
 * Throw/pass this (via next()) from anywhere — controllers, services,
 * middleware — and the central errorHandler will render it consistently.
 * Use catchAsync() to forward rejected promises from async handlers here
 * automatically.
 */
class ApiError extends Error {
  /**
   * @param {number} statusCode HTTP status code.
   * @param {string} message Human-readable message (safe to show to a client).
   * @param {string} [code] Machine-readable error code, e.g. "NOT_FOUND".
   * @param {unknown} [details] Optional extra detail (e.g. validation issues).
   *   Only ever surfaced to the client outside production — see errorHandler.
   */
  constructor(statusCode, message, code = 'ERROR', details) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

module.exports = ApiError;
