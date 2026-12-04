import { Router } from 'express';
import { createAccount, deposit, getAccount, listAccounts, listTransactions, servePage, transfer, withdraw } from './controller.ts';

const router = Router();

/* ===================== CORE APIs ===================== */

// Create account
router.post('/accounts', createAccount);

// Deposit into an account
router.post('/accounts/:id/deposit', deposit);

// Withdraw from an account
router.post('/accounts/:id/withdraw', withdraw);

// Transfer between accounts
router.post('/transfers', transfer);

// Read one account (balance)
router.get('/accounts/:id', getAccount);

/* ==================== HELPER APIs ==================== */

// Serve the test page
router.get('/', servePage);

// List all accounts with balances
router.get('/accounts', listAccounts);

// List recent transactions joined with idempotency data
router.get('/transactions', listTransactions);

export default router;
