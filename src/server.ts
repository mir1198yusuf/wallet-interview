import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import router from './router.ts';
import { errorMiddleware } from './errorMiddleware.ts';

const app = express();

function requestLogger(req: Request, _res: Response, next: NextFunction): void {
  const headers = { ...req.headers };
  console.log('[REQ]', JSON.stringify({
    method: req.method,
    path: req.path,
    headers,
    body: req.body ?? null,
  }));
  next();
}

app.use(express.json());
app.use(requestLogger);
app.use(router);
app.use(errorMiddleware);

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => {
  console.log(`Wallet running at http://127.0.0.1:${port}`);
});
