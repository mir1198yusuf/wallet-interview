import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { NextFunction, Request, Response } from 'express';
import * as walletService from './walletService.ts';
import type { WalletServiceResult } from './walletService.ts';

/* ===================== CORE CONTROLLERS ===================== */

export function createAccount(req: Request, res: Response, next: NextFunction): void {
  try {
    const bodyResult = validateBody(req.body);
    if (bodyResult.error) {
      res.status(400).json({ error: bodyResult.error });
      return;
    }
    const username = validateUsername(req.body.username);
    if (username.error) {
      res.status(400).json({ error: username.error });
      return;
    }
    res.status(200).json(walletService.createAccount(req.body.username));
  } catch (err) {
    next(err);
  }
}

export function deposit(req: Request, res: Response, next: NextFunction): void {
  try {
    const key = validateIdempotencyKey(req.get('Idempotency-Key'));
    if (key.error) { res.status(400).json({ error: key.error }); return; }
    const id = validatePathId(req.params.id);
    if (id.error) { res.status(400).json({ error: id.error }); return; }
    const body = validateBody(req.body);
    if (body.error) { res.status(400).json({ error: body.error }); return; }
    const amount = validateAmount(req.body.amount);
    if (amount.error) { res.status(400).json({ error: amount.error }); return; }
    const accountId = Number(req.params.id);
    const amountValue = req.body.amount as number;
    const idempotencyKey = req.get('Idempotency-Key') ?? '';
    const result = walletService.deposit(accountId, amountValue, idempotencyKey, buildRequestHash(`deposit|${accountId}|${amountValue}`));
    sendMoneyResult(res, result);
  } catch (err) {
    next(err);
  }
}

export function withdraw(req: Request, res: Response, next: NextFunction): void {
  try {
    const key = validateIdempotencyKey(req.get('Idempotency-Key'));
    if (key.error) { res.status(400).json({ error: key.error }); return; }
    const id = validatePathId(req.params.id);
    if (id.error) { res.status(400).json({ error: id.error }); return; }
    const body = validateBody(req.body);
    if (body.error) { res.status(400).json({ error: body.error }); return; }
    const amount = validateAmount(req.body.amount);
    if (amount.error) { res.status(400).json({ error: amount.error }); return; }
    const accountId = Number(req.params.id);
    const amountValue = req.body.amount as number;
    const idempotencyKey = req.get('Idempotency-Key') ?? '';
    const result = walletService.withdraw(accountId, amountValue, idempotencyKey, buildRequestHash(`withdraw|${accountId}|${amountValue}`));
    sendMoneyResult(res, result);
  } catch (err) {
    next(err);
  }
}

export function transfer(req: Request, res: Response, next: NextFunction): void {
  try {
    const key = validateIdempotencyKey(req.get('Idempotency-Key'));
    if (key.error) { res.status(400).json({ error: key.error }); return; }
    const body = validateBody(req.body);
    if (body.error) { res.status(400).json({ error: body.error }); return; }
    const fromAccountId = req.body.fromAccountId as number;
    const toAccountId = req.body.toAccountId as number;
    const from = validateAccountId(fromAccountId, 'fromAccountId');
    if (from.error) { res.status(400).json({ error: from.error }); return; }
    const to = validateAccountId(toAccountId, 'toAccountId');
    if (to.error) { res.status(400).json({ error: to.error }); return; }
    if (fromAccountId === toAccountId) { res.status(400).json({ error: 'Cannot transfer to the same account' }); return; }
    const amount = validateAmount(req.body.amount);
    if (amount.error) { res.status(400).json({ error: amount.error }); return; }
    const amountValue = req.body.amount as number;
    const idempotencyKey = req.get('Idempotency-Key') ?? '';
    const result = walletService.transfer(fromAccountId, toAccountId, amountValue, idempotencyKey, buildRequestHash(`transfer|${fromAccountId}|${toAccountId}|${amountValue}`));
    sendMoneyResult(res, result);
  } catch (err) {
    next(err);
  }
}

export function getAccount(req: Request, res: Response, next: NextFunction): void {
  try {
    const id = validatePathId(req.params.id);
    if (id.error) { res.status(400).json({ error: id.error }); return; }
    res.status(200).json(walletService.getAccount(Number(req.params.id)));
  } catch (err) {
    next(err);
  }
}

export function listAccounts(_req: Request, res: Response, next: NextFunction): void {
  try { res.status(200).json(walletService.listAccounts()); } catch (err) { next(err); }
}

export function listTransactions(_req: Request, res: Response, next: NextFunction): void {
  try { res.status(200).json(walletService.listTransactions()); } catch (err) { next(err); }
}

export function servePage(_req: Request, res: Response, next: NextFunction): void {
  try { res.type('html').send(readFileSync(fileURLToPath(new URL('../public/index.html', import.meta.url)), 'utf8')); } catch (err) { next(err); }
}

/* ==================== HELPER FUNCTIONS ==================== */

type ValidationResult = { error: string | null };

function isObjectBody(body: unknown): body is Record<string, unknown> {
  return typeof body === 'object' && body !== null && !Array.isArray(body);
}

function validateBody(body: unknown): ValidationResult {
  if (!isObjectBody(body)) return { error: 'Request body must be a JSON object' };
  return { error: null };
}

function validateUsername(raw: unknown): ValidationResult {
  if (typeof raw !== 'string' || !/^[a-z0-9_]{3,100}$/.test(raw)) {
    return { error: 'username must be 3–100 characters: a-z, 0-9 or _' };
  }
  return { error: null };
}

function validatePathId(raw: unknown): ValidationResult {
  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
    return { error: 'Account id must be a positive whole number' };
  }
  return { error: null };
}

function validateAmount(raw: unknown): ValidationResult {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw <= 0 || raw > 1_000_000_000) {
    return { error: 'amount must be a whole number of paise between 1 and 1000000000' };
  }
  return { error: null };
}

function validateIdempotencyKey(raw: unknown): ValidationResult {
  if (typeof raw !== 'string' || raw.length === 0) return { error: 'Idempotency-Key header is required' };
  if (raw.length > 100 || !/^[A-Za-z0-9_-]+$/.test(raw)) {
    return { error: 'Idempotency-Key must be 1–100 characters: A-Z, a-z, 0-9, _ or -' };
  }
  return { error: null };
}

function validateAccountId(raw: unknown, field: string): ValidationResult {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw <= 0) {
    return { error: `${field} must be a positive whole number` };
  }
  return { error: null };
}

function sendMoneyResult(res: Response, result: WalletServiceResult): void {
  if (result.replayed) res.set('Idempotent-Replayed', 'true');
  res.status(result.status).json(result.body);
}

function buildRequestHash(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}
