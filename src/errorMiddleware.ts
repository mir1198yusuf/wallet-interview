import type { ErrorRequestHandler } from 'express';
import { CustomError } from './customError.ts';

export const errorMiddleware: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof CustomError) {
    return res.status(err.httpStatusCode).json({ error: err.displayError });
  }
  console.error(err);
  return res.status(500).json({ error: 'Something went wrong' });
};
