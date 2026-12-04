import { db, inTransaction } from './db.ts';
import { CustomError } from './customError.ts';

type AccountRow = { id: number; username: string; balance: number; is_enabled: number; created_at: string };
export type WalletServiceResult = { status: number; body: Record<string, unknown>; replayed: boolean };

/* ===================== CORE SERVICES ===================== */

export function createAccount(username: string) {
  return inTransaction(() => {
    if (db.prepare('SELECT id FROM accounts WHERE username = ?').get(username)) throw new CustomError(409, 'Username already taken');
    const row = db.prepare(`INSERT INTO accounts (username) VALUES (?)
      RETURNING id, username, balance, is_enabled, created_at`).get(username) as AccountRow;
    return toAccountJson(row);
  });
}

export function deposit(accountId: number, amount: number, idempotencyKey: string, requestHash: string): WalletServiceResult {
  return runIdempotent(idempotencyKey, requestHash, () => {
    checkAmount(amount);
    getActiveAccount(accountId);
    const updated = db.prepare('UPDATE accounts SET balance = balance + ? WHERE id = ? RETURNING balance').get(amount, accountId) as { balance: number };
    const tx = db.prepare(`INSERT INTO transactions (type, dest_account_id, amount) VALUES ('deposit', ?, ?)
      RETURNING id, created_at`).get(accountId, amount) as { id: number; created_at: string };
    return { transactionId: tx.id, body: { type: 'deposit', accountId, amount, balance: updated.balance, createdAt: tx.created_at } };
  });
}

export function withdraw(accountId: number, amount: number, idempotencyKey: string, requestHash: string): WalletServiceResult {
  return runIdempotent(idempotencyKey, requestHash, () => {
    checkAmount(amount);
    const account = getActiveAccount(accountId);
    if (account.balance < amount) throw new CustomError(400, 'Insufficient balance');
    const updated = db.prepare('UPDATE accounts SET balance = balance - ? WHERE id = ? RETURNING balance').get(amount, accountId) as { balance: number };
    const tx = db.prepare(`INSERT INTO transactions (type, src_account_id, amount) VALUES ('withdraw', ?, ?)
      RETURNING id, created_at`).get(accountId, amount) as { id: number; created_at: string };
    return { transactionId: tx.id, body: { type: 'withdraw', accountId, amount, balance: updated.balance, createdAt: tx.created_at } };
  });
}

export function transfer(fromAccountId: number, toAccountId: number, amount: number, idempotencyKey: string, requestHash: string): WalletServiceResult {
  return runIdempotent(idempotencyKey, requestHash, () => {
    checkAmount(amount);
    if (fromAccountId === toAccountId) throw new CustomError(400, 'Cannot transfer to the same account');
    const fromAccount = getActiveAccount(fromAccountId);
    getActiveAccount(toAccountId);
    if (fromAccount.balance < amount) throw new CustomError(400, 'Insufficient balance');
    const from = db.prepare('UPDATE accounts SET balance = balance - ? WHERE id = ? RETURNING balance').get(amount, fromAccountId) as { balance: number };
    const to = db.prepare('UPDATE accounts SET balance = balance + ? WHERE id = ? RETURNING balance').get(amount, toAccountId) as { balance: number };
    const tx = db.prepare(`INSERT INTO transactions (type, src_account_id, dest_account_id, amount)
      VALUES ('transfer', ?, ?, ?) RETURNING id, created_at`).get(fromAccountId, toAccountId, amount) as { id: number; created_at: string };
    return { transactionId: tx.id, body: { type: 'transfer', fromAccountId, toAccountId, amount, fromBalance: from.balance, toBalance: to.balance, createdAt: tx.created_at } };
  });
}

export function getAccount(accountId: number) {
  const row = db.prepare('SELECT id, username, balance, is_enabled, created_at FROM accounts WHERE id = ?').get(accountId) as AccountRow | undefined;
  if (!row) throw new CustomError(404, `Account ${accountId} not found`);
  return toAccountJson(row);
}

export function listAccounts() {
  return (db.prepare('SELECT id, username, balance, is_enabled, created_at FROM accounts ORDER BY id').all() as AccountRow[]).map(toAccountJson);
}

export function listTransactions() {
  const rows = db.prepare(`SELECT t.id, t.type, t.amount, t.created_at,
    t.src_account_id AS from_account_id, t.dest_account_id AS to_account_id,
    s.username AS from_username, d.username AS to_username,
    k.idempotency_key, k.request_hash
    FROM transactions t
    LEFT JOIN accounts s ON s.id = t.src_account_id
    LEFT JOIN accounts d ON d.id = t.dest_account_id
    LEFT JOIN idempotency_keys k ON k.transaction_id = t.id
    ORDER BY t.id DESC LIMIT 100`).all() as Array<{
      id: number; type: string; amount: number; created_at: string; from_account_id: number | null;
      to_account_id: number | null; from_username: string | null;
      to_username: string | null; idempotency_key: string | null; request_hash: string | null;
    }>;
  return rows.map((row) => ({
    id: row.id, type: row.type, amount: row.amount, createdAt: row.created_at,
    fromAccountId: row.from_account_id, toAccountId: row.to_account_id,
    fromUsername: row.from_username, toUsername: row.to_username,
    idempotencyKey: row.idempotency_key, requestHash: row.request_hash,
  }));
}

/* ==================== HELPER FUNCTIONS ==================== */

function toAccountJson(row: AccountRow) {
  return { id: row.id, username: row.username, balance: row.balance, isEnabled: Boolean(row.is_enabled), createdAt: row.created_at };
}

function runIdempotent(idempotencyKey: string, requestHash: string, work: () => { transactionId: number; body: Record<string, unknown> }): WalletServiceResult {
  return inTransaction(() => {
    const saved = db.prepare('SELECT request_hash, response_status, response_body FROM idempotency_keys WHERE idempotency_key = ?').get(idempotencyKey) as
      | { request_hash: string; response_status: number; response_body: string }
      | undefined;
    if (saved) {
      if (saved.request_hash !== requestHash) throw new CustomError(409, 'This Idempotency-Key was already used with a different request');
      return { status: saved.response_status, body: JSON.parse(saved.response_body) as Record<string, unknown>, replayed: true };
    }
    const { transactionId, body } = work();
    db.prepare(`INSERT INTO idempotency_keys (idempotency_key, request_hash, transaction_id, response_status, response_body)
      VALUES (?, ?, ?, 200, ?)`).run(idempotencyKey, requestHash, transactionId, JSON.stringify(body));
    return { status: 200, body, replayed: false };
  });
}

function getActiveAccount(accountId: number): { id: number; balance: number; is_enabled: number } {
  const account = db.prepare('SELECT id, balance, is_enabled FROM accounts WHERE id = ?').get(accountId) as
    | { id: number; balance: number; is_enabled: number }
    | undefined;
  if (!account) throw new CustomError(404, `Account ${accountId} not found`);
  if (account.is_enabled === 0) throw new CustomError(400, `Account ${accountId} is disabled`);
  return account;
}

function checkAmount(amount: number): void {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 1_000_000_000) throw new CustomError(400, 'Invalid amount');
}
