import { ZodError } from 'zod';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

export function notFound(req, _res, next) {
  next(new AppError(404, `Route ${req.method} ${req.originalUrl} not found`, 'NOT_FOUND'));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, _next) {
  let error = err;

  if (err instanceof ZodError) {
    error = new AppError(400, 'Validation failed', 'VALIDATION_ERROR', err.flatten());
  } else if (err?.name === 'CastError') {
    error = new AppError(400, 'Invalid identifier', 'INVALID_ID');
  } else if (err?.code === 11000) {
    error = new AppError(409, 'Resource already exists', 'DUPLICATE', err.keyValue);
  } else if (err?.type === 'entity.parse.failed') {
    error = new AppError(400, 'Malformed JSON body', 'INVALID_JSON');
  } else if (!(err instanceof AppError)) {
    logger.error('Unhandled error', { path: req.originalUrl, err: err?.stack ?? String(err) });
    error = new AppError(500, 'Something went wrong on our side', 'INTERNAL_ERROR');
  }

  res.status(error.status).json({
    error: { code: error.code, message: error.message, ...(error.details && { details: error.details }) },
  });
}
