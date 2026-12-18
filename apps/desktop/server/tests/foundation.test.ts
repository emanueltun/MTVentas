import { describe, expect, it, afterEach } from 'vitest';
import path from 'node:path';
import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { openDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrator.js';
import { checkCustomerBalanceConsistency } from '../db/consistency.js';
import { createServer } from '../app.js';

const migrationsDir = path.resolve(process.cwd(), 'server/db/migrations');

describe('Phase 0 — Database & API Foundation', () => {
  let db: Database.Database;

  afterEach(() => {
    db?.close();
  });

  function setupDb(): Database.Database {
    db = openDatabase({ filePath: ':memory:' });
    const first = runMigrations(db, migrationsDir);
    expect(first.applied).toContain('001_initial.sql');
    // Idempotency check
    const second = runMigrations(db, migrationsDir);
    expect(second.applied).toHaveLength(0);
    return db;
  }

  it('serves /api/health and completes initial setup idempotently in monocaja mode', async () => {
    setupDb();
    const app = await createServer({ db, mode: 'monocaja', version: '0.1.0' });

    const healthRes = await app.inject({ method: 'GET', url: '/api/health' });
    expect(healthRes.statusCode).toBe(200);
    const health = healthRes.json();
    expect(health.ok).toBe(true);
    expect(health.app).toBe('mostrador');
    expect(health.setupCompleted).toBe(false);

    const setupRes = await app.inject({
      method: 'POST',
      url: '/api/setup/complete',
      payload: {
        mode: 'monocaja',
        storeName: 'Tienda La Lupita',
        terminalName: 'Caja Principal',
        adminName: 'Sofía Hernández',
        adminPin: '1234',
      },
    });
    expect(setupRes.statusCode).toBe(200);
    expect(setupRes.json().setupCompleted).toBe(true);
    expect(setupRes.json().terminalCode).toBe('C1');

    // Second setup attempt must be rejected with 409
    const duplicateRes = await app.inject({
      method: 'POST',
      url: '/api/setup/complete',
      payload: {
        mode: 'monocaja',
        storeName: 'Otra',
        terminalName: 'Caja 2',
        adminName: 'Otro',
        adminPin: '5678',
      },
    });
    expect(duplicateRes.statusCode).toBe(409);

    await app.close();
  });

  it('enforces append-only customer_movements triggers and balance consistency', () => {
    setupDb();
    const now = new Date().toISOString();
    const terminalId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    const customerId = crypto.randomUUID();
    const movId = crypto.randomUUID();

    db.prepare(
      `INSERT INTO terminals (id, code, name, mode, created_at) VALUES (?, 'C1', 'Caja 1', 'monocaja', ?)`,
    ).run(terminalId, now);
    db.prepare(
      `INSERT INTO users (id, name, pin_hash, role, active, created_at, updated_at) VALUES (?, 'Admin', 'scrypt:a:b', 'admin', 1, ?, ?)`,
    ).run(userId, now, now);

    // credit_limit_cents < 0 must fail
    expect(() => {
      db.prepare(
        `INSERT INTO customers (id, name, credit_limit_cents, balance_cents, active, created_at, updated_at)
         VALUES (?, 'Bad Limit', -100, 0, 1, ?, ?)`,
      ).run(crypto.randomUUID(), now, now);
    }).toThrow();

    db.prepare(
      `INSERT INTO customers (id, name, credit_limit_cents, balance_cents, active, created_at, updated_at)
       VALUES (?, 'Doña Martha', 100000, 0, 1, ?, ?)`,
    ).run(customerId, now, now);

    // Insert cargo (+34500 cents) and update cached balance
    db.prepare(
      `INSERT INTO customer_movements (id, customer_id, type, amount_cents, user_id, terminal_id, created_at)
       VALUES (?, ?, 'cargo', 34500, ?, ?, ?)`,
    ).run(movId, customerId, userId, terminalId, now);
    db.prepare('UPDATE customers SET balance_cents = 34500 WHERE id = ?').run(customerId);

    // Ledger matches cache
    expect(checkCustomerBalanceConsistency(db)).toEqual([]);

    // Append-only triggers block UPDATE and DELETE
    expect(() => {
      db.prepare('UPDATE customer_movements SET amount_cents = 100 WHERE id = ?').run(movId);
    }).toThrow(/append-only/);
    expect(() => {
      db.prepare('DELETE FROM customer_movements WHERE id = ?').run(movId);
    }).toThrow(/append-only/);

    // Drift detector catches mismatch
    db.prepare('UPDATE customers SET balance_cents = 99999 WHERE id = ?').run(customerId);
    const drift = checkCustomerBalanceConsistency(db);
    expect(drift).toEqual([
      { customerId, cachedBalanceCents: 99999, ledgerBalanceCents: 34500 },
    ]);
  });

  it('enforces cash_movements CHECK constraints', () => {
    setupDb();
    const now = new Date().toISOString();
    const terminalId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    const sessionId = crypto.randomUUID();

    db.prepare(
      `INSERT INTO terminals (id, code, name, mode, created_at) VALUES (?, 'C1', 'Caja 1', 'monocaja', ?)`,
    ).run(terminalId, now);
    db.prepare(
      `INSERT INTO users (id, name, pin_hash, role, active, created_at, updated_at) VALUES (?, 'Admin', 'scrypt:a:b', 'admin', 1, ?, ?)`,
    ).run(userId, now, now);
    db.prepare(
      `INSERT INTO cash_sessions (id, terminal_id, user_id, opened_at, opening_float_cents)
       VALUES (?, ?, ?, ?, 100000)`,
    ).run(sessionId, terminalId, userId, now);

    // amount_cents must be > 0
    expect(() => {
      db.prepare(
        `INSERT INTO cash_movements (id, cash_session_id, terminal_id, user_id, type, amount_cents, reason, created_at)
         VALUES (?, ?, ?, ?, 'ingreso', 0, 'Test', ?)`,
      ).run(crypto.randomUUID(), sessionId, terminalId, userId, now);
    }).toThrow();

    // Valid ingreso works
    db.prepare(
      `INSERT INTO cash_movements (id, cash_session_id, terminal_id, user_id, type, amount_cents, reason, created_at)
       VALUES (?, ?, ?, ?, 'ingreso', 50000, 'Cambio monedas', ?)`,
    ).run(crypto.randomUUID(), sessionId, terminalId, userId, now);

    const row = db
      .prepare('SELECT type, amount_cents FROM cash_movements WHERE cash_session_id = ?')
      .get(sessionId) as { type: string; amount_cents: number };
    expect(row).toEqual({ type: 'ingreso', amount_cents: 50000 });
  });
});
