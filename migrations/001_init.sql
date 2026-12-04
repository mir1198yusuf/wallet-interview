CREATE TABLE accounts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  username    TEXT    NOT NULL UNIQUE CHECK (length(username) BETWEEN 3 AND 100),
  balance     INTEGER NOT NULL DEFAULT 0 CHECK (typeof(balance) = 'integer' AND balance >= 0),
  is_enabled  INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
  created_at  TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE transactions (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  type             TEXT    NOT NULL CHECK (type IN ('deposit', 'withdraw', 'transfer')),
  src_account_id   INTEGER REFERENCES accounts(id),
  dest_account_id  INTEGER REFERENCES accounts(id),
  amount           INTEGER NOT NULL CHECK (typeof(amount) = 'integer' AND amount > 0 AND amount <= 1000000000),
  created_at       TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
       (type = 'deposit'  AND src_account_id IS NULL     AND dest_account_id IS NOT NULL)
    OR (type = 'withdraw' AND src_account_id IS NOT NULL AND dest_account_id IS NULL)
    OR (type = 'transfer' AND src_account_id IS NOT NULL AND dest_account_id IS NOT NULL
                          AND src_account_id <> dest_account_id)
  )
);

CREATE TABLE idempotency_keys (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  idempotency_key  TEXT    NOT NULL UNIQUE,
  request_hash     TEXT    NOT NULL,
  transaction_id   INTEGER NOT NULL UNIQUE REFERENCES transactions(id),
  response_status  INTEGER NOT NULL,
  response_body    TEXT    NOT NULL,
  created_at       TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP
);
