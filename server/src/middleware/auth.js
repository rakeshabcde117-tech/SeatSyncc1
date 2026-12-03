import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';

export function signToken(user) {
  return jwt.sign({ sub: String(user._id), role: user.role, name: user.name }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN,
  });
}

function readUser(req) {
  const header = req.get('Authorization') ?? '';
  if (!header.startsWith('Bearer ')) return null;
  const payload = jwt.verify(header.slice(7), env.JWT_SECRET);
  return { id: payload.sub, role: payload.role, name: payload.name };
}

export function requireAuth(req, _res, next) {
  try {
    const user = readUser(req);
    if (!user) return next(new AppError(401, 'Authentication required', 'UNAUTHENTICATED'));
    req.user = user;
    return next();
  } catch {
    return next(new AppError(401, 'Invalid or expired token', 'INVALID_TOKEN'));
  }
}

/** Attaches req.user when a valid token is present, but never rejects. */
export function optionalAuth(req, _res, next) {
  try {
    req.user = readUser(req) ?? undefined;
  } catch {
    req.user = undefined;
  }
  next();
}

export const requireRole =
  (...roles) =>
  (req, _res, next) =>
    roles.includes(req.user?.role) ? next() : next(new AppError(403, 'You do not have access to this resource', 'FORBIDDEN'));
