import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { test } from 'node:test';

type TransferResult = { outcome: 'success' | 'refused' | 'error'; error?: string };
type TransferAttempt = { waiting: Promise<void>; result: Promise<TransferResult> };

const directory = mkdtempSync(join(tmpdir(), 'wallet-'));
const dbPath = join(directory, 'wallet.db');
process.env.DB_PATH = dbPath;
const [{ db }, { runMigrations }, service] = await Promise.all([
  import('../src/db.ts'), import('../src/migrate.ts'), import('../src/walletService.ts'),
]);
runMigrations(db);

function startTransfer(fromAccountId: number, toAccountId: number, requestNumber: number): TransferAttempt {
  let markWaiting!: () => void;
  let failWaiting!: (error: Error) => void;
  let finish!: (result: TransferResult) => void;
  let fail!: (error: Error) => void;
  const waiting = new Promise<void>((resolve, reject) => { markWaiting = resolve; failWaiting = reject; });
  const result = new Promise<TransferResult>((resolve, reject) => { finish = resolve; fail = reject; });

  const worker = new Worker(new URL('./transfer-worker.ts', import.meta.url), {
    execArgv: ['--disable-warning=ExperimentalWarning', '--import', 'tsx'],
    workerData: { dbPath, fromAccountId, toAccountId, requestNumber },
  });
  worker.on('message', (message: TransferResult | { outcome: 'waiting' }) => {
    if (message.outcome === 'waiting') markWaiting();
    else finish(message);
  });
  worker.once('error', (error) => { failWaiting(error); fail(error); });
  return { waiting, result };
}

test('7. concurrent transfers from one account never overspend its balance', async () => {
  const sender = service.createAccount('sender');
  const recipients = [service.createAccount('recipient_a'), service.createAccount('recipient_b'), service.createAccount('recipient_c')];
  service.deposit(sender.id, 100, 'concurrency-seed', 'concurrency-seed');

  console.log('Starting 3 transfers of 80 paise each from one account with 100 paise.');
  console.log('The test holds the SQLite write lock while all 3 separate connections wait.');
  db.exec('BEGIN IMMEDIATE');
  const attempts = recipients.map((recipient, index) => startTransfer(sender.id, recipient.id, index));
  await Promise.all(attempts.map((attempt) => attempt.waiting));
  console.log('All 3 requests are waiting. Releasing the lock; SQLite will run the writes one at a time.');
  db.exec('COMMIT');

  const results = await Promise.all(attempts.map((attempt) => attempt.result));
  const successfulRequest = results.findIndex((result) => result.outcome === 'success');
  console.log(`Request ${successfulRequest + 1} succeeded; the other 2 were refused after seeing the updated balance.`);

  assert.equal(results.filter((result) => result.outcome === 'success').length, 1);
  assert.equal(results.filter((result) => result.outcome === 'refused').length, 2);
  assert.deepEqual(results.filter((result) => result.outcome === 'error'), []);

  // One 80-paise transfer leaves 20 paise. The other requests see that updated
  // balance and are refused, preserving the original total.
  assert.equal(service.getAccount(sender.id).balance, 20);
  const recipientTotal = recipients.reduce((total, recipient) => total + service.getAccount(recipient.id).balance, 0);
  assert.equal(recipientTotal, 80);
  assert.equal((service.getAccount(sender.id).balance + recipientTotal), 100);
  assert.equal((db.prepare("SELECT COUNT(*) AS count FROM transactions WHERE type = 'transfer'").get() as { count: number }).count, 1);
});

test.after(() => { db.close(); });
