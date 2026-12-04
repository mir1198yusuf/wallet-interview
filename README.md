# Wallet Service

A small Express wallet API that stores balances in paise and supports safe, retryable money movements with SQLite.

## Quick start

**Requirement:** Node.js 22.13 or newer.

### Start the server

```sh
npm start
```

The `prestart` script runs `npm install` automatically. Then `npm start` checks the Node version, applies pending migrations, and starts the server. Open the playground URL printed in the terminal (default: [http://127.0.0.1:3000](http://127.0.0.1:3000)). Use the forms to call the APIs; the Accounts and Transactions tables refresh to show created records. No manual `curl` commands or database inspection are needed.

### Run the tests

```sh
npm test
```

The `pretest` script runs `npm install` automatically. The test suite covers money movement, idempotency, concurrent transfers, and restart persistence. All 8 tests pass.

## Technology

- Node.js 22.13+
- TypeScript, run directly with `tsx`
- Express 5
- Node.js built-in `node:sqlite` and SQLite
- Node.js built-in `node:test`
- AWS EC2 for deployment

SQLite uses WAL mode and `synchronous=FULL`; committed writes are persisted to the database file on disk.

## Links

- **Live application (EC2):** To be added

## Core APIs

All amounts are whole paise. Money movement endpoints require an `Idempotency-Key` header.

| Method and path | Purpose | Request body | Response body |
|---|---|---|---|
| `POST /accounts` | Create an account | `{ "username": "asha" }` | `{ "id": 1, "username": "asha", "balance": 0, "isEnabled": true, "createdAt": "..." }` |
| `POST /accounts/:id/deposit` | Deposit to an account | `{ "amount": 50000 }` | `{ "type": "deposit", "accountId": 1, "amount": 50000, "balance": 50000, "createdAt": "..." }` |
| `POST /accounts/:id/withdraw` | Withdraw from an account | `{ "amount": 20000 }` | `{ "type": "withdraw", "accountId": 1, "amount": 20000, "balance": 30000, "createdAt": "..." }` |
| `POST /transfers` | Transfer between accounts | `{ "fromAccountId": 1, "toAccountId": 2, "amount": 10000 }` | `{ "type": "transfer", "fromAccountId": 1, "toAccountId": 2, "amount": 10000, "fromBalance": 20000, "toBalance": 10000, "createdAt": "..." }` |
| `GET /accounts/:id` | Read an account and its balance | — | Account object with `id`, `username`, `balance`, `isEnabled`, and `createdAt` |

Helper endpoints are `GET /accounts` (list accounts) and `GET /transactions` (recent transactions, including source/destination IDs and usernames, idempotency key, and request hash).

## Idempotency

Every deposit, withdrawal, and transfer requires an `Idempotency-Key`. The server hashes the operation and validated request values. Repeating the same key and request returns the original response with the `Idempotent-Replayed: true` response header, and moves the money only once. Reusing a key for a different request returns `409 Conflict`. Refused requests are not saved, so they can be retried with the same key. The money movement and its idempotency record are committed in the same database transaction.

## SQLite concurrency

`node:sqlite` is synchronous, and service functions do not use `await`. Every write begins with `BEGIN IMMEDIATE`, taking SQLite's write lock before the service reads a balance. Other connections wait up to the configured 5-second `busy_timeout`, then read the latest committed balance. The balance check and update happen under the same lock, and the database also enforces `balance >= 0`.

SQLite permits only one writer for the entire database at a time, so unrelated transfers queue behind one another. The database uses a WAL-backed file at `data/wallet.db` by default. Migrations are applied once and tracked in `schema_migrations`; restarting the server preserves data.

## Frontend

The playground is one plain HTML file with inline CSS and JavaScript. It is for demonstration and testing; the forms call the API directly and the tables display account and transaction records.

## Future improvements

- Use PostgreSQL with row-level locks so unrelated transfers can write concurrently without locking the whole database.
- Add authentication and authorization. The server listens on all network interfaces, so anyone who can reach it can create accounts and move money.
- Add HTTPS, including certificate provisioning and renewal, before exposing the service publicly.
- Add explicit migration up/down commands so individual migrations can be applied or rolled back as needed, instead of always running all pending migrations.
- Move SQL out of the service functions into a focused data-access layer, such as repositories or an ORM, so database queries are not scattered through the business logic.
- Add a detailed root `AGENTS.md` with the architecture, commands, conventions, and constraints so future coding agents have the project context they need.
- Improve the code organization as the service grows.

## Test scenarios

1. **Transfer succeeds:** deposit to one account, transfer part of it, and check both balances and the transfer record.
2. **Insufficient funds:** reject an oversized transfer and confirm balances, transactions, and idempotency records stay unchanged.
3. **Withdrawal cannot overdraw:** reject a withdrawal larger than the balance and confirm the balance is unchanged.
4. **Zero amount is invalid:** reject zero-value deposits, withdrawals, and transfers without creating transactions.
5. **Same request replays:** repeat a deposit with the same key and confirm it changes the balance only once.
6. **Changed request conflicts:** reuse a key with a different request and confirm it returns a conflict without moving more money.
7. **Concurrent transfers serialize:** three separate connections try to transfer 80 paise from an account holding 100 paise. One succeeds; the other two wait for the SQLite write lock, then are refused against the updated balance.
8. **Data survives restart:** reopen the database and confirm balances, transactions, and migration history remain intact.
