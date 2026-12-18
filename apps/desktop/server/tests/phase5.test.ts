import { afterEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrator.js';
import { createServer } from '../app.js';

const migrationsDir = path.resolve(process.cwd(), 'server/db/migrations');

describe('Phase 5 — Reports Aggregation & Export', () => {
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
        payload: { openingFloatCents: 100000 },
      })
    ).json().id as string;

    const p1 = (
      await app.inject({
        method: 'POST',
        url: '/api/products',
        payload: {
          barcode: '7501',
          name: 'Coca-Cola 600ml',
          unit: 'pieza',
          priceCents: 1800,
          costCents: 1200,
          stockMilli: 50000,
        },
      })
    ).json();

    const cust = (
      await app.inject({
        method: 'POST',
        url: '/api/customers',
        payload: { name: 'Doña Martha', phone: '5511223344', creditLimitCents: 50000 },
      })
    ).json();

    return { app, sessionId, p1, cust };
  }

  it('aggregates sales, profit, avg ticket, top products, customers with balance, and exports Excel', async () => {
    const { app, sessionId, p1, cust } = await bootstrap();
    const today = new Date().toISOString().slice(0, 10);

    // Sale 1: 2x Coca-Cola cash = $36.00 (cost $24.00, profit $12.00)
    await app.inject({
      method: 'POST',
      url: '/api/sales',
      payload: {
        id: crypto.randomUUID(),
        cashSessionId: sessionId,
        discountCents: 0,
        items: [
          {
            productId: p1.id,
            barcode: p1.barcode,
            name: p1.name,
            unit: 'pieza',
            quantityMilli: 2000,
            unitPriceCents: 1800,
            discountCents: 0,
          },
        ],
        payment: { method: 'efectivo', amountCents: 3600, receivedCents: 5000, changeCents: 1400 },
      },
    });

    // Sale 2: 3x Coca-Cola fiado = $54.00 (cost $36.00, profit $18.00)
    await app.inject({
      method: 'POST',
      url: '/api/sales',
      payload: {
        id: crypto.randomUUID(),
        cashSessionId: sessionId,
        customerId: cust.id,
        discountCents: 0,
        items: [
          {
            productId: p1.id,
            barcode: p1.barcode,
            name: p1.name,
            unit: 'pieza',
            quantityMilli: 3000,
            unitPriceCents: 1800,
            discountCents: 0,
          },
        ],
        payment: { method: 'fiado', amountCents: 5400, receivedCents: 0, changeCents: 0 },
      },
    });

    // Cancelled sale (must be excluded)
    const cancelledId = crypto.randomUUID();
    await app.inject({
      method: 'POST',
      url: '/api/sales',
      payload: {
        id: cancelledId,
        cashSessionId: sessionId,
        discountCents: 0,
        items: [
          {
            productId: p1.id,
            barcode: p1.barcode,
            name: p1.name,
            unit: 'pieza',
            quantityMilli: 1000,
            unitPriceCents: 1800,
            discountCents: 0,
          },
        ],
        payment: { method: 'efectivo', amountCents: 1800, receivedCents: 1800, changeCents: 0 },
      },
    });
    await app.inject({
      method: 'POST',
      url: `/api/sales/${cancelledId}/cancel`,
      payload: { reason: 'Cancelada' },
    });

    const summaryRes = await app.inject({
      method: 'GET',
      url: `/api/reports/summary?from=${today}&to=${today}`,
    });
    expect(summaryRes.statusCode).toBe(200);
    const s = summaryRes.json();

    expect(s.ticketsCount).toBe(2);
    expect(s.salesTotalCents).toBe(9000);
    expect(s.costTotalCents).toBe(6000);
    expect(s.profitCents).toBe(3000);
    expect(s.averageTicketCents).toBe(4500);
    expect(s.topProducts[0].quantityMilli).toBe(5000);
    expect(s.topProducts[0].profitCents).toBe(3000);
    expect(s.byDay).toHaveLength(1);
    expect(s.customersWithBalance).toHaveLength(1);
    expect(s.customersWithBalance[0].balanceCents).toBe(5400);
    expect(s.totalReceivableCents).toBe(5400);

    const exportRes = await app.inject({
      method: 'GET',
      url: `/api/reports/export?from=${today}&to=${today}`,
    });
    expect(exportRes.statusCode).toBe(200);
    expect(exportRes.rawPayload.length).toBeGreaterThan(100);

    await app.close();
  });
});
