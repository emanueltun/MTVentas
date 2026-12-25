import { afterEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { computeTaxBreakdownCents, formatTaxRateBps } from '@mtventas/shared';
import { openDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrator.js';
import { createServer } from '../app.js';
import { resetPinRateLimit } from '../modules/users/routes.js';

const migrationsDir = path.resolve(process.cwd(), 'server/db/migrations');

describe('Transactions Module & Configurable Taxes', () => {
  let db: Database.Database;

  afterEach(() => {
    resetPinRateLimit();
    db?.close();
  });

  async function bootstrap() {
    db = openDatabase({ filePath: ':memory:' });
    runMigrations(db, migrationsDir);
    const app = await createServer({ db, mode: 'monocaja', version: '0.2.0' });

    await app.inject({
      method: 'POST',
      url: '/api/setup/complete',
      payload: {
        mode: 'monocaja',
        storeName: 'Abarrotes MTVentas',
        terminalName: 'Caja 1',
        adminName: 'Admin',
        adminPin: '1234',
      },
    });

    const prod = (
      await app.inject({
        method: 'POST',
        url: '/api/products',
        payload: {
          barcode: '750111',
          name: 'Producto $100',
          unit: 'pieza',
          priceCents: 10000,
          costCents: 6000,
          stockMilli: 20000,
          minStockMilli: 2000,
        },
      })
    ).json();

    const cajero = (
      await app.inject({
        method: 'POST',
        url: '/api/users',
        payload: { name: 'Luis', pin: '5678', role: 'cajero' },
      })
    ).json();

    const session = (
      await app.inject({
        method: 'POST',
        url: '/api/cash-sessions/open',
        payload: { openingFloatCents: 50000 },
      })
    ).json();

    const adminToken = (
      await app.inject({ method: 'POST', url: '/api/auth/pin-login', payload: { pin: '1234' } })
    ).json().sessionToken as string;
    const cajeroToken = (
      await app.inject({ method: 'POST', url: '/api/auth/pin-login', payload: { pin: '5678' } })
    ).json().sessionToken as string;

    return { app, prod, cajero, session, adminToken, cajeroToken };
  }

  it('computes integer tax breakdowns with zero rounding drift', () => {
    expect(
      computeTaxBreakdownCents(10000, { taxEnabled: false, taxRateBps: 1600, taxIncluded: true }),
    ).toEqual({ baseSubtotalCents: 10000, taxCents: 0, totalCents: 10000 });

    const incl = computeTaxBreakdownCents(10000, {
      taxEnabled: true,
      taxRateBps: 1600,
      taxIncluded: true,
    });
    expect(incl.totalCents).toBe(10000);
    expect(incl.baseSubtotalCents + incl.taxCents).toBe(incl.totalCents);
    expect(incl.taxCents).toBe(1379);

    const excl = computeTaxBreakdownCents(10000, {
      taxEnabled: true,
      taxRateBps: 1600,
      taxIncluded: false,
    });
    expect(excl).toEqual({ baseSubtotalCents: 10000, taxCents: 1600, totalCents: 11600 });
    expect(formatTaxRateBps(1600)).toBe('16%');
    expect(formatTaxRateBps(850)).toBe('8.5%');
  });

  it('applies configured tax (included & added) strictly on server and stores tax snapshot', async () => {
    const { app, prod, session, adminToken } = await bootstrap();
    const h = { 'x-user-token': adminToken };

    // 1) Tax included (16% IVA)
    const putIncl = await app.inject({
      method: 'PUT',
      url: '/api/settings/store-profile',
      headers: h,
      payload: {
        storeName: 'Abarrotes MTVentas',
        address: '',
        phone: '',
        footerText: 'Gracias',
        paperWidth: '80',
        autoPrint: false,
        openDrawer: false,
        taxEnabled: true,
        taxName: 'IVA',
        taxRateBps: 1600,
        taxIncluded: true,
      },
    });
    expect(putIncl.statusCode).toBe(200);
    expect(putIncl.json().taxEnabled).toBe(true);

    const s1 = await app.inject({
      method: 'POST',
      url: '/api/sales',
      headers: h,
      payload: {
        id: crypto.randomUUID(),
        cashSessionId: session.id,
        discountCents: 0,
        items: [
          {
            productId: prod.id,
            barcode: '750111',
            name: 'Producto $100',
            unit: 'pieza',
            quantityMilli: 1000,
            unitPriceCents: 10000,
            discountCents: 0,
          },
        ],
        payment: { method: 'efectivo', amountCents: 10000, receivedCents: 10000, changeCents: 0 },
      },
    });
    expect(s1.statusCode).toBe(201);
    expect(s1.json().taxCents).toBe(1379);
    expect(s1.json().totalCents).toBe(10000);
    expect(s1.json().taxIncluded).toBe(true);

    // 2) Tax added on top (16% IVA)
    await app.inject({
      method: 'PUT',
      url: '/api/settings/store-profile',
      headers: h,
      payload: {
        storeName: 'Abarrotes MTVentas',
        address: '',
        phone: '',
        footerText: 'Gracias',
        paperWidth: '80',
        autoPrint: false,
        openDrawer: false,
        taxEnabled: true,
        taxName: 'IVA',
        taxRateBps: 1600,
        taxIncluded: false,
      },
    });

    const s2 = await app.inject({
      method: 'POST',
      url: '/api/sales',
      headers: h,
      payload: {
        id: crypto.randomUUID(),
        cashSessionId: session.id,
        discountCents: 0,
        items: [
          {
            productId: prod.id,
            barcode: '750111',
            name: 'Producto $100',
            unit: 'pieza',
            quantityMilli: 1000,
            unitPriceCents: 10000,
            discountCents: 0,
          },
        ],
        payment: { method: 'efectivo', amountCents: 11600, receivedCents: 12000, changeCents: 400 },
      },
    });
    expect(s2.statusCode).toBe(201);
    expect(s2.json().taxCents).toBe(1600);
    expect(s2.json().totalCents).toBe(11600);
    expect(s2.json().taxIncluded).toBe(false);
    expect(s2.json().payment.changeCents).toBe(400);

    await app.close();
  });

  it('lists tickets with filters/summary and scopes cashier visibility to own tickets', async () => {
    const { app, prod, session, adminToken, cajeroToken } = await bootstrap();

    const makeSale = (token: string, method: 'efectivo' | 'tarjeta') =>
      app.inject({
        method: 'POST',
        url: '/api/sales',
        headers: { 'x-user-token': token },
        payload: {
          id: crypto.randomUUID(),
          cashSessionId: session.id,
          discountCents: 0,
          items: [
            {
              productId: prod.id,
              barcode: '750111',
              name: 'Producto $100',
              unit: 'pieza',
              quantityMilli: 1000,
              unitPriceCents: 10000,
              discountCents: 0,
            },
          ],
          payment: { method, amountCents: 10000, receivedCents: 10000, changeCents: 0 },
        },
      });

    const adminSale = (await makeSale(adminToken, 'efectivo')).json();
    const cajeroSale = (await makeSale(cajeroToken, 'tarjeta')).json();

    // Admin sees both tickets
    const adminList = (
      await app.inject({
        method: 'GET',
        url: '/api/sales',
        headers: { 'x-user-token': adminToken },
      })
    ).json();
    expect(adminList.items).toHaveLength(2);
    expect(adminList.summary.totalCents).toBe(20000);

    // Filter by method
    const cardOnly = (
      await app.inject({
        method: 'GET',
        url: '/api/sales?method=tarjeta',
        headers: { 'x-user-token': adminToken },
      })
    ).json();
    expect(cardOnly.items).toHaveLength(1);
    expect(cardOnly.items[0].folio).toBe(cajeroSale.folio);

    // Cashier only sees their own ticket and gets 403 on admin's ticket detail
    const cajeroList = (
      await app.inject({
        method: 'GET',
        url: '/api/sales',
        headers: { 'x-user-token': cajeroToken },
      })
    ).json();
    expect(cajeroList.items).toHaveLength(1);
    expect(cajeroList.items[0].id).toBe(cajeroSale.id);

    const ownDetail = await app.inject({
      method: 'GET',
      url: `/api/sales/${cajeroSale.id as string}`,
      headers: { 'x-user-token': cajeroToken },
    });
    expect(ownDetail.statusCode).toBe(200);

    const otherDetail = await app.inject({
      method: 'GET',
      url: `/api/sales/${adminSale.id as string}`,
      headers: { 'x-user-token': cajeroToken },
    });
    expect(otherDetail.statusCode).toBe(403);

    // Admin cancels ticket -> summary updates
    await app.inject({
      method: 'POST',
      url: `/api/sales/${adminSale.id as string}/cancel`,
      headers: { 'x-user-token': adminToken },
      payload: { reason: 'Devolución' },
    });
    const afterCancel = (
      await app.inject({
        method: 'GET',
        url: '/api/sales',
        headers: { 'x-user-token': adminToken },
      })
    ).json();
    expect(afterCancel.summary.completedCount).toBe(1);
    expect(afterCancel.summary.cancelledCount).toBe(1);
    expect(afterCancel.summary.totalCents).toBe(10000);

    await app.close();
  });
});
