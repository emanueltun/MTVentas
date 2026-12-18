import { afterEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrator.js';
import { createServer } from '../app.js';

const migrationsDir = path.resolve(process.cwd(), 'server/db/migrations');

describe('Phase 3 — Cash Sessions, Expenses & Corte de Caja', () => {
  let db: Database.Database;

  afterEach(() => {
    db?.close();
  });

  async function bootstrap() {
    db = openDatabase({ filePath: ':memory:' });
    runMigrations(db, migrationsDir);
    const app = await createServer({ db, mode: 'monocaja', version: '0.1.0' });

    await app.inject({
      method: 'POST',
      url: '/api/setup/complete',
      payload: {
        mode: 'monocaja',
        storeName: 'Tienda La Lupita',
        terminalName: 'Caja 1',
        adminName: 'Admin',
        adminPin: '1234',
      },
    });

    const sessionId = (
      await app.inject({
        method: 'POST',
        url: '/api/cash-sessions/open',
        payload: { openingFloatCents: 100000 }, // $1,000.00
      })
    ).json().id as string;

    const cust = (
      await app.inject({
        method: 'POST',
        url: '/api/customers',
        payload: { name: 'Cliente Test', creditLimitCents: 100000 },
      })
    ).json();

    return { app, sessionId, custId: cust.id as string };
  }

  function saleBody(sessionId: string, method: string, amountCents: number, customerId?: string) {
    return {
      id: crypto.randomUUID(),
      cashSessionId: sessionId,
      customerId: customerId ?? null,
      discountCents: 0,
      items: [
        {
          productId: null,
          barcode: 'COMUN',
          name: 'Artículo',
          unit: 'pieza',
          quantityMilli: 1000,
          unitPriceCents: amountCents,
          discountCents: 0,
        },
      ],
      payment: {
        method,
        amountCents,
        receivedCents: amountCents,
        changeCents: 0,
      },
    };
  }

  it('computes expected cash strictly excluding fiado sales, non-cash abonos, and cancelled sales', async () => {
    const { app, sessionId, custId } = await bootstrap();

    // Cash sale: +$485.00
    await app.inject({ method: 'POST', url: '/api/sales', payload: saleBody(sessionId, 'efectivo', 48500) });
    // Cancelled cash sale: $200.00 (must NOT count)
    const cancelledBody = saleBody(sessionId, 'efectivo', 20000);
    await app.inject({ method: 'POST', url: '/api/sales', payload: cancelledBody });
    await app.inject({
      method: 'POST',
      url: `/api/sales/${cancelledBody.id}/cancel`,
      payload: { reason: 'Error' },
    });
    // Card sale: $162.00 (must NOT add to expected cash)
    await app.inject({ method: 'POST', url: '/api/sales', payload: saleBody(sessionId, 'tarjeta', 16200) });
    // Transfer sale: $90.00 (must NOT add to expected cash)
    await app.inject({ method: 'POST', url: '/api/sales', payload: saleBody(sessionId, 'transferencia', 9000) });
    // Fiado sale: $300.00 (must NOT add to expected cash!)
    await app.inject({
      method: 'POST',
      url: '/api/sales',
      payload: saleBody(sessionId, 'fiado', 30000, custId),
    });

    // Cash abono: +$100.00 (MUST add to expected cash)
    const user = db.prepare('SELECT id FROM users LIMIT 1').get() as { id: string };
    const term = db.prepare('SELECT id FROM terminals LIMIT 1').get() as { id: string };
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO customer_movements (id, customer_id, type, amount_cents, payment_method, cash_session_id, user_id, terminal_id, created_at)
       VALUES (?, ?, 'abono', -10000, 'efectivo', ?, ?, ?, ?)`,
    ).run(crypto.randomUUID(), custId, sessionId, user.id, term.id, now);
    // Card abono: $50.00 (must NOT add to expected cash)
    db.prepare(
      `INSERT INTO customer_movements (id, customer_id, type, amount_cents, payment_method, cash_session_id, user_id, terminal_id, created_at)
       VALUES (?, ?, 'abono', -5000, 'tarjeta', ?, ?, ?, ?)`,
    ).run(crypto.randomUUID(), custId, sessionId, user.id, term.id, now);

    // Ingreso: +$200.00, Retiro: -$150.00
    await app.inject({
      method: 'POST',
      url: '/api/cash-movements',
      payload: { cashSessionId: sessionId, type: 'ingreso', amountCents: 20000, reason: 'Cambio' },
    });
    await app.inject({
      method: 'POST',
      url: '/api/cash-movements',
      payload: { cashSessionId: sessionId, type: 'retiro', amountCents: 15000, reason: 'Depósito' },
    });

    // Expense: -$35.00
    await app.inject({
      method: 'POST',
      url: '/api/expenses',
      payload: { cashSessionId: sessionId, amountCents: 3500, category: 'Insumos', reason: 'Bolsas' },
    });

    const summary = (await app.inject({ method: 'GET', url: '/api/cash-sessions/current/summary' })).json();

    // Expected: 100000 + 48500 + 10000 + 20000 - 15000 - 3500 = 160000 ($1,600.00)
    expect(summary.openingFloatCents).toBe(100000);
    expect(summary.cashSalesCents).toBe(48500);
    expect(summary.cardSalesCents).toBe(16200);
    expect(summary.transferSalesCents).toBe(9000);
    expect(summary.fiadoSalesCents).toBe(30000);
    expect(summary.cashAbonosCents).toBe(10000);
    expect(summary.nonCashAbonosCents).toBe(5000);
    expect(summary.ingresosCents).toBe(20000);
    expect(summary.retirosCents).toBe(15000);
    expect(summary.expensesCents).toBe(3500);
    expect(summary.expectedCashCents).toBe(160000);
    expect(summary.salesCount).toBe(4);

    // Close shift with $1,620.00 counted (+$20.00 sobrante)
    const closeRes = await app.inject({
      method: 'POST',
      url: '/api/cash-sessions/close',
      payload: { cashSessionId: sessionId, countedCashCents: 162000 },
    });
    expect(closeRes.statusCode).toBe(200);
    expect(closeRes.json().differenceCents).toBe(2000);

    // Second close fails
    const secondClose = await app.inject({
      method: 'POST',
      url: '/api/cash-sessions/close',
      payload: { cashSessionId: sessionId, countedCashCents: 162000 },
    });
    expect(secondClose.statusCode).toBe(409);

    // History returns the closed shift
    const history = (await app.inject({ method: 'GET', url: '/api/cash-sessions/history' })).json();
    expect(history).toHaveLength(1);
    expect(history[0].expectedCashCents).toBe(160000);
    expect(history[0].countedCashCents).toBe(162000);

    // Current summary is now null
    const afterSummary = await app.inject({ method: 'GET', url: '/api/cash-sessions/current/summary' });
    expect(afterSummary.json()).toBeNull();

    await app.close();
  });
});
