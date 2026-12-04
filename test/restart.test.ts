import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const directory = mkdtempSync(join(tmpdir(), 'wallet-'));
process.env.DB_PATH = join(directory, 'wallet.db');
const [{ db, closeDb }, { runMigrations }, service] = await Promise.all([
  import('../src/db.ts'), import('../src/migrate.ts'), import('../src/walletService.ts'),
]);
runMigrations(db);

test('8. data and migration history survive reopening the database', () => {
  const account = service.createAccount('restart_user');
  service.deposit(account.id, 7000, 'restart-deposit', 'restart-hash');
  closeDb();
  const reopened = new DatabaseSync(process.env.DB_PATH!);
  reopened.exec('PRAGMA foreign_keys = ON');
  runMigrations(reopened);
  assert.equal((reopened.prepare('SELECT balance FROM accounts WHERE id = ?').get(account.id) as { balance: number }).balance, 7000);
  assert.equal((reopened.prepare('SELECT COUNT(*) AS count FROM transactions WHERE dest_account_id = ?').get(account.id) as { count: number }).count, 1);
  assert.equal((reopened.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get() as { count: number }).count, 1);
  reopened.close();
});

