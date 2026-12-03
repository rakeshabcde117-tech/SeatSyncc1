export class AppError extends Error {
  /**
   * @param {number} status  HTTP status code
   * @param {string} message Human readable message
   * @param {string} code    Stable machine readable code the client can switch on
   * @param {object} [details]
   */
  constructor(status, message, code = 'ERROR', details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Wraps an async Express handler so rejected promises reach the error middleware. */
export const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};
