import { afterEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrator.js';
import { checkCustomerBalanceConsistency } from '../db/consistency.js';
import { createServer } from '../app.js';
import { buildEscPosTicket, PrintQueue } from '../../electron/printer.js';

const migrationsDir = path.resolve(process.cwd(), 'server/db/migrations');

describe('Phase 6 — Clientes/Crédito, Ticket Settings & ESC/POS Printing', () => {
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
        adminPin: '2468',
      },
    });

    const sessionId = (
      await app.inject({
        method: 'POST',
        url: '/api/cash-sessions/open',
        payload: { openingFloatCents: 100000 },
      })
    ).json().id as string;

    return { app, sessionId };
  }

  it('handles full customer credit lifecycle, abono rules, admin ajuste, and soft deactivation', async () => {
    const { app, sessionId } = await bootstrap();

    const cust = (
      await app.inject({
        method: 'POST',
        url: '/api/customers',
        payload: { name: 'Doña Martha', phone: '5512345678', creditLimitCents: 50000 },
      })
    ).json();

    // Credit sale of $300.00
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
            productId: null,
            barcode: 'COMUN',
            name: 'Despensa',
            unit: 'pieza',
            quantityMilli: 1000,
            unitPriceCents: 30000,
            discountCents: 0,
          },
        ],
        payment: { method: 'fiado', amountCents: 30000, receivedCents: 0, changeCents: 0 },
      },
    });

    // Filter with_balance returns Doña Martha
    const withBal = (await app.inject({ method: 'GET', url: '/api/customers?filter=with_balance' })).json();
    expect(withBal).toHaveLength(1);
    expect(withBal[0].balanceCents).toBe(30000);

    // Abono exceeding balance is rejected
    const overAbono = await app.inject({
      method: 'POST',
      url: `/api/customers/${cust.id}/abonos`,
      payload: { amountCents: 40000, paymentMethod: 'efectivo' },
    });
    expect(overAbono.statusCode).toBe(400);
    expect(overAbono.json().error).toBe('ABONO_EXCEEDS_BALANCE');

    // Cash abono $100.00 + Card abono $50.00
    await app.inject({
      method: 'POST',
      url: `/api/customers/${cust.id}/abonos`,
      payload: { amountCents: 10000, paymentMethod: 'efectivo' },
    });
    await app.inject({
      method: 'POST',
      url: `/api/customers/${cust.id}/abonos`,
      payload: { amountCents: 5000, paymentMethod: 'tarjeta' },
    });

    // Expected cash includes ONLY cash abono ($1,000 + $100 = $1,100)
    const summary = (await app.inject({ method: 'GET', url: '/api/cash-sessions/current/summary' })).json();
    expect(summary.cashAbonosCents).toBe(10000);
    expect(summary.nonCashAbonosCents).toBe(5000);
    expect(summary.fiadoSalesCents).toBe(30000);
    expect(summary.expectedCashCents).toBe(110000);

    // Admin ajuste requires valid PIN
    const badAjuste = await app.inject({
      method: 'POST',
      url: `/api/customers/${cust.id}/ajustes`,
      payload: { amountCents: -5000, note: 'Corrección', adminPin: '0000' },
    });
    expect(badAjuste.statusCode).toBe(403);

    const okAjuste = await app.inject({
      method: 'POST',
      url: `/api/customers/${cust.id}/ajustes`,
      payload: { amountCents: -5000, note: 'Descuento autorizado', adminPin: '2468' },
    });
    expect(okAjuste.statusCode).toBe(201);
    expect(okAjuste.json().customer.balanceCents).toBe(10000);
    expect(checkCustomerBalanceConsistency(db)).toEqual([]);

    // Deactivate sets active = 0 and never hard deletes
    const deact = await app.inject({ method: 'POST', url: `/api/customers/${cust.id}/deactivate` });
    expect(deact.statusCode).toBe(200);
    expect(deact.json().active).toBe(false);
    const dbRow = db.prepare('SELECT active FROM customers WHERE id = ?').get(cust.id) as { active: number };
    expect(dbRow.active).toBe(0);

    await app.close();
  });

  it('persists store/ticket settings and builds ESC/POS buffers non-blockingly', async () => {
    const { app } = await bootstrap();

    const saved = (
      await app.inject({
        method: 'PUT',
        url: '/api/settings/store-profile',
        payload: {
          storeName: 'Abarrotes El Sol',
          address: 'Av. Juárez #10',
          phone: '55 9999 0000',
          footerText: 'Vuelva pronto',
          paperWidth: '58',
          autoPrint: true,
          openDrawer: true,
        },
      })
    ).json();
    expect(saved.paperWidth).toBe('58');
    expect(saved.storeName).toBe('Abarrotes El Sol');

    const bytes = buildEscPosTicket(
      {
        folio: 'C1-000001',
        createdAt: '18/12/2026 12:30',
        items: [
          {
            name: 'Coca-Cola 600ml',
            quantityMilli: 2000,
            unit: 'pieza',
            unitPriceCents: 1800,
            lineTotalCents: 3600,
          },
        ],
        subtotalCents: 3600,
        discountCents: 0,
        totalCents: 3600,
        paymentMethod: 'efectivo',
        receivedCents: 5000,
        changeCents: 1400,
      },
      saved,
    );

    // Starts with ESC @ (0x1b 0x40), includes drawer kick ESC p (0x1b 0x70), ends with GS V 0
    expect(bytes[0]).toBe(0x1b);
    expect(bytes[1]).toBe(0x40);
    expect(bytes.includes(Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]))).toBe(true);
    expect(bytes.toString('ascii')).toContain('Abarrotes El Sol');
    expect(bytes[bytes.length - 3]).toBe(0x1d);
    expect(bytes[bytes.length - 2]).toBe(0x56);

    // Non-blocking queue drains asynchronously
    const printed: number[] = [];
    const queue = new PrintQueue(async (buf) => {
      printed.push(buf.length);
    });
    queue.enqueue(bytes);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(printed).toEqual([bytes.length]);

    await app.close();
  });
});
