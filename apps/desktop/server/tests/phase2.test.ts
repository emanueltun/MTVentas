import { afterEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrator.js';
import { checkCustomerBalanceConsistency } from '../db/consistency.js';
import { createServer } from '../app.js';

const migrationsDir = path.resolve(process.cwd(), 'server/db/migrations');

describe('Phase 2 — Sales, Idempotency, Folios & Fiado Ledger', () => {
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
        adminPin: '4321',
      },
    });

    const sessionRes = await app.inject({
      method: 'POST',
      url: '/api/cash-sessions/open',
      payload: { openingFloatCents: 100000 },
    });
    expect(sessionRes.statusCode).toBe(201);
    const sessionId = sessionRes.json().id as string;

    const prod1 = (
      await app.inject({
        method: 'POST',
        url: '/api/products',
        payload: {
          barcode: '7501',
          name: 'Coca-Cola 600ml',
          unit: 'pieza',
          priceCents: 1800,
          costCents: 1300,
          stockMilli: 10000,
        },
      })
    ).json();

    const prodWeighed = (
      await app.inject({
        method: 'POST',
        url: '/api/products',
        payload: {
          barcode: '2001',
          name: 'Huevo a granel',
          unit: 'kg',
          priceCents: 3000,
          costCents: 2200,
          stockMilli: 5000,
        },
      })
    ).json();

    return { app, sessionId, prod1, prodWeighed };
  }

  it('completes cash sale atomically under 100ms, generates folio, decrements stock, and stays idempotent', async () => {
    const { app, sessionId, prod1, prodWeighed } = await bootstrap();
    const saleId = crypto.randomUUID();

    const payload = {
      id: saleId,
      cashSessionId: sessionId,
      discountCents: 0,
      items: [
        {
          productId: prod1.id,
          barcode: prod1.barcode,
          name: prod1.name,
          unit: 'pieza',
          quantityMilli: 2000,
          unitPriceCents: 1800,
          discountCents: 0,
        },
        {
          productId: prodWeighed.id,
          barcode: prodWeighed.barcode,
          name: prodWeighed.name,
          unit: 'kg',
          quantityMilli: 333,
          unitPriceCents: 3000,
          discountCents: 0,
        },
      ],
      payment: {
        method: 'efectivo',
        amountCents: 4599,
        receivedCents: 5000,
        changeCents: 401,
      },
    };

    const t0 = performance.now();
    const res = await app.inject({ method: 'POST', url: '/api/sales', payload });
    const elapsedMs = performance.now() - t0;

    expect(res.statusCode).toBe(201);
    expect(elapsedMs).toBeLessThan(100);

    const sale = res.json();
    expect(sale.folio).toBe('C1-000001');
    // 2 * $18.00 ($36.00) + 0.333 * $30.00 ($9.99) = $45.99
    expect(sale.totalCents).toBe(4599);
    expect(sale.payment.changeCents).toBe(401);

    // Stock decremented inside the same transaction
    const p1 = db.prepare('SELECT stock_milli FROM products WHERE id = ?').get(prod1.id) as {
      stock_milli: number;
    };
    expect(p1.stock_milli).toBe(8000);

    // Replay with identical UUID must return existing sale without double-decrement
    const replay = await app.inject({ method: 'POST', url: '/api/sales', payload });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().folio).toBe('C1-000001');
    expect(replay.json().idempotentReplay).toBe(true);

    const p1After = db.prepare('SELECT stock_milli FROM products WHERE id = ?').get(prod1.id) as {
      stock_milli: number;
    };
    expect(p1After.stock_milli).toBe(8000);

    await app.close();
  });

  it('blocks overselling when allow_negative_stock is false', async () => {
    const { app, sessionId, prod1 } = await bootstrap();

    const res = await app.inject({
      method: 'POST',
      url: '/api/sales',
      payload: {
        id: crypto.randomUUID(),
        cashSessionId: sessionId,
        discountCents: 0,
        items: [
          {
            productId: prod1.id,
            barcode: prod1.barcode,
            name: prod1.name,
            unit: 'pieza',
            quantityMilli: 99000,
            unitPriceCents: 1800,
            discountCents: 0,
          },
        ],
        payment: {
          method: 'efectivo',
          amountCents: 178200,
          receivedCents: 178200,
          changeCents: 0,
        },
      },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('INSUFFICIENT_STOCK');
    expect(res.json().details?.productId).toBe(prod1.id);

    // Verify no folio consumed or half-saved sale left behind
    const salesCount = db.prepare('SELECT COUNT(*) AS cnt FROM sales').get() as { cnt: number };
    expect(salesCount.cnt).toBe(0);

    // Quick per-sale override allows selling without stock
    const overrideRes = await app.inject({
      method: 'POST',
      url: '/api/sales',
      payload: {
        id: crypto.randomUUID(),
        cashSessionId: sessionId,
        discountCents: 0,
        allowNegativeStockOverride: true,
        items: [
          {
            productId: prod1.id,
            barcode: prod1.barcode,
            name: prod1.name,
            unit: 'pieza',
            quantityMilli: 12000,
            unitPriceCents: 1800,
            discountCents: 0,
          },
        ],
        payment: {
          method: 'efectivo',
          amountCents: 21600,
          receivedCents: 21600,
          changeCents: 0,
        },
      },
    });
    expect(overrideRes.statusCode).toBe(201);
    const p1Stock = db.prepare('SELECT stock_milli FROM products WHERE id = ?').get(prod1.id) as {
      stock_milli: number;
    };
    expect(p1Stock.stock_milli).toBe(-2000);

    await app.close();
  });

  it('allows selling without stock automatically when product allowNegativeStock is enabled', async () => {
    const { app, sessionId } = await bootstrap();

    const prod = (
      await app.inject({
        method: 'POST',
        url: '/api/products',
        payload: {
          barcode: 'NOSTOCK-1',
          name: 'Hielo bolsa',
          unit: 'pieza',
          priceCents: 2500,
          stockMilli: 0,
          allowNegativeStock: true,
        },
      })
    ).json();
    expect(prod.allowNegativeStock).toBe(true);

    const saleRes = await app.inject({
      method: 'POST',
      url: '/api/sales',
      payload: {
        id: crypto.randomUUID(),
        cashSessionId: sessionId,
        discountCents: 0,
        items: [
          {
            productId: prod.id,
            barcode: prod.barcode,
            name: prod.name,
            unit: 'pieza',
            quantityMilli: 2000,
            unitPriceCents: 2500,
            discountCents: 0,
          },
        ],
        payment: {
          method: 'efectivo',
          amountCents: 5000,
          receivedCents: 5000,
          changeCents: 0,
        },
      },
    });
    expect(saleRes.statusCode).toBe(201);
    const stockRow = db.prepare('SELECT stock_milli FROM products WHERE id = ?').get(prod.id) as {
      stock_milli: number;
    };
    expect(stockRow.stock_milli).toBe(-2000);

    await app.close();
  });

  it('enforces fiado credit limits, supports admin PIN override, and reverses on cancel', async () => {
    const { app, sessionId, prod1 } = await bootstrap();

    const cust = (
      await app.inject({
        method: 'POST',
        url: '/api/customers',
        payload: { name: 'Doña Martha', phone: '5512345678', creditLimitCents: 3000 },
      })
    ).json();

    const basePayload = {
      cashSessionId: sessionId,
      customerId: cust.id,
      discountCents: 0,
      items: [
        {
          productId: prod1.id,
          barcode: prod1.barcode,
          name: prod1.name,
          unit: 'pieza',
          quantityMilli: 2000, // $36.00 > $30.00 credit limit
          unitPriceCents: 1800,
          discountCents: 0,
        },
      ],
      payment: {
        method: 'fiado',
        amountCents: 3600,
        receivedCents: 0,
        changeCents: 0,
      },
    };

    // Exceeds limit without PIN -> 403
    const blocked = await app.inject({
      method: 'POST',
      url: '/api/sales',
      payload: { id: crypto.randomUUID(), ...basePayload },
    });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error).toBe('CREDIT_LIMIT_EXCEEDED');

    // Wrong admin PIN -> 403
    const badPin = await app.inject({
      method: 'POST',
      url: '/api/sales',
      payload: { id: crypto.randomUUID(), ...basePayload, adminOverridePin: '0000' },
    });
    expect(badPin.statusCode).toBe(403);

    // Valid admin PIN -> 201 and cargo movement recorded
    const saleId = crypto.randomUUID();
    const approved = await app.inject({
      method: 'POST',
      url: '/api/sales',
      payload: { id: saleId, ...basePayload, adminOverridePin: '4321' },
    });
    expect(approved.statusCode).toBe(201);

    const afterCargo = db
      .prepare('SELECT balance_cents FROM customers WHERE id = ?')
      .get(cust.id) as { balance_cents: number };
    expect(afterCargo.balance_cents).toBe(3600);
    expect(checkCustomerBalanceConsistency(db)).toEqual([]);

    // Cancel sale -> restores stock AND appends reversing ajuste movement
    const cancelRes = await app.inject({
      method: 'POST',
      url: `/api/sales/${saleId}/cancel`,
      payload: { reason: 'Cliente canceló pedido' },
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json().status).toBe('cancelada');

    const afterCancel = db
      .prepare('SELECT balance_cents FROM customers WHERE id = ?')
      .get(cust.id) as { balance_cents: number };
    expect(afterCancel.balance_cents).toBe(0);
    expect(checkCustomerBalanceConsistency(db)).toEqual([]);

    const prodAfter = db.prepare('SELECT stock_milli FROM products WHERE id = ?').get(prod1.id) as {
      stock_milli: number;
    };
    expect(prodAfter.stock_milli).toBe(10000);

    await app.close();
  });

  it('persists held sales and cash drawer movements', async () => {
    const { app, sessionId } = await bootstrap();

    const movRes = await app.inject({
      method: 'POST',
      url: '/api/cash-movements',
      payload: {
        cashSessionId: sessionId,
        type: 'ingreso',
        amountCents: 20000,
        reason: 'Cambio en monedas',
      },
    });
    expect(movRes.statusCode).toBe(201);

    const heldRes = await app.inject({
      method: 'POST',
      url: '/api/held-sales',
      payload: {
        label: 'Cuenta #1',
        discountCents: 0,
        items: [
          {
            productId: null,
            barcode: 'COMUN',
            name: 'Bolsa de hielo',
            unit: 'pieza',
            quantityMilli: 1000,
            unitPriceCents: 2500,
            stockMilli: null,
            discountCents: 0,
          },
        ],
      },
    });
    expect(heldRes.statusCode).toBe(201);
    const heldId = heldRes.json().id as string;

    const listRes = await app.inject({ method: 'GET', url: '/api/held-sales' });
    expect(listRes.json()).toHaveLength(1);

    const delRes = await app.inject({ method: 'DELETE', url: `/api/held-sales/${heldId}` });
    expect(delRes.statusCode).toBe(200);

    await app.close();
  });
});
