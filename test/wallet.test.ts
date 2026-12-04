import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const directory = mkdtempSync(join(tmpdir(), 'wallet-'));
process.env.DB_PATH = join(directory, 'wallet.db');
const [{ db }, { runMigrations }, service, { CustomError }] = await Promise.all([
  import('../src/db.ts'), import('../src/migrate.ts'), import('../src/walletService.ts'), import('../src/customError.ts'),
]);
runMigrations(db);
let usernameCounter = 0;
function account() { return service.createAccount(`user_${++usernameCounter}`); }
function hash(text: string) { return text; }
function transactionCount() { return (db.prepare('SELECT COUNT(*) AS count FROM transactions').get() as { count: number }).count; }

test('1. transfer moves money between accounts', () => {
  const a = account(); const b = account();
  service.deposit(a.id, 10000, 'deposit-one', hash('deposit-a'));
  service.transfer(a.id, b.id, 4000, 'transfer-one', hash('transfer-ab'));
  assert.equal(service.getAccount(a.id).balance, 6000);
  assert.equal(service.getAccount(b.id).balance, 4000);
  assert.equal((db.prepare("SELECT COUNT(*) AS count FROM transactions WHERE type = 'transfer'").get() as { count: number }).count, 1);
});

test('2. insufficient transfer rolls back without saving key or transaction', () => {
  const a = account(); const b = account();
  service.deposit(a.id, 1000, 'deposit-two', hash('deposit-b'));
  const before = transactionCount();
  assert.throws(() => service.transfer(a.id, b.id, 5000, 'refused-transfer', hash('refused')), (err) => err instanceof CustomError && err.httpStatusCode === 400);
  assert.equal(service.getAccount(a.id).balance, 1000);
  assert.equal(service.getAccount(b.id).balance, 0);
  assert.equal(transactionCount(), before);
  assert.equal((db.prepare('SELECT COUNT(*) AS count FROM idempotency_keys WHERE idempotency_key = ?').get('refused-transfer') as { count: number }).count, 0);
});

test('3. withdraw below zero is refused', () => {
  const a = account(); service.deposit(a.id, 1000, 'deposit-three', hash('deposit-c'));
  assert.throws(() => service.withdraw(a.id, 1001, 'withdraw-too-much', hash('withdraw-c')), (err) => err instanceof CustomError && err.httpStatusCode === 400);
  assert.equal(service.getAccount(a.id).balance, 1000);
});

test('4. zero amounts are refused', () => {
  const a = account(); const b = account(); service.deposit(a.id, 1000, 'deposit-four', hash('deposit-d'));
  const before = transactionCount();
  assert.throws(() => service.transfer(a.id, b.id, 0, 'zero-transfer', hash('zero-transfer')), (err) => err instanceof CustomError && err.httpStatusCode === 400);
  assert.throws(() => service.deposit(a.id, 0, 'zero-deposit', hash('zero-deposit')), (err) => err instanceof CustomError && err.httpStatusCode === 400);
  assert.throws(() => service.withdraw(a.id, 0, 'zero-withdraw', hash('zero-withdraw')), (err) => err instanceof CustomError && err.httpStatusCode === 400);
  assert.equal(service.getAccount(a.id).balance, 1000); assert.equal(service.getAccount(b.id).balance, 0);
  assert.equal(transactionCount(), before);
});

test('5. identical idempotent request replays the saved response', () => {
  const a = account();
  const first = service.deposit(a.id, 100, 'k1', 'same-hash');
  const second = service.deposit(a.id, 100, 'k1', 'same-hash');
  assert.equal(first.replayed, false); assert.equal(second.replayed, true); assert.deepEqual(second.body, first.body);
  assert.equal(service.getAccount(a.id).balance, 100);
  assert.equal('transactionId' in first.body, false);
  assert.equal((db.prepare(`SELECT COUNT(*) AS count FROM transactions t
    INNER JOIN idempotency_keys k ON k.transaction_id = t.id
    WHERE k.idempotency_key = ?`).get('k1') as { count: number }).count, 1);
});

test('6. same key with a different request conflicts', () => {
  const a = account(); service.deposit(a.id, 100, 'k2', 'first');
  assert.throws(() => service.deposit(a.id, 200, 'k2', 'second'), (err) => err instanceof CustomError && err.httpStatusCode === 409);
  assert.equal(service.getAccount(a.id).balance, 100);
});

test.after(() => { db.close(); });
