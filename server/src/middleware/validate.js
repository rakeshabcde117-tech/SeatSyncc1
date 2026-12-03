/**
 * Validates and coerces req.body / req.params / req.query with zod schemas.
 * Errors are ZodErrors, turned into 400 responses by the error handler.
 */
export const validate = (schemas) => (req, _res, next) => {
  try {
    for (const part of ['params', 'query', 'body']) {
      if (schemas[part]) req[part] = schemas[part].parse(req[part] ?? {});
    }
    next();
  } catch (err) {
    next(err);
  }
};
