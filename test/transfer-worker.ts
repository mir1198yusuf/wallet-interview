import { parentPort, workerData } from 'node:worker_threads';
import { CustomError } from '../src/customError.ts';

const { dbPath, fromAccountId, toAccountId, requestNumber } = workerData as {
  dbPath: string;
  fromAccountId: number;
  toAccountId: number;
  requestNumber: number;
};

process.env.DB_PATH = dbPath;
// Set DB_PATH before importing the service so this worker opens its own connection.
const { transfer } = await import('../src/walletService.ts');

parentPort?.postMessage({ outcome: 'waiting' });

try {
  transfer(fromAccountId, toAccountId, 80, `concurrent-${requestNumber}`, `request-${requestNumber}`);
  parentPort?.postMessage({ outcome: 'success' });
} catch (err) {
  if (err instanceof CustomError && err.httpStatusCode === 400) {
    parentPort?.postMessage({ outcome: 'refused' });
  } else {
    parentPort?.postMessage({ outcome: 'error', error: err instanceof Error ? err.message : String(err) });
  }
}
