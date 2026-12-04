import express from 'express';
import router from './router.ts';
import { errorMiddleware } from './errorMiddleware.ts';

const app = express();
app.use(express.json());
app.use(router);
app.use(errorMiddleware);

const port = Number(process.env.PORT ?? 3000);
app.listen(port, () => {
  console.log(`Wallet running at http://127.0.0.1:${port}`);
});
