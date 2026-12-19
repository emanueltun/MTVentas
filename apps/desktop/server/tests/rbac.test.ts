import { afterEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrator.js';
import { createServer } from '../app.js';

const migrationsDir = path.resolve(process.cwd(), 'server/db/migrations');

describe('RBAC — Cashier vs Admin Permissions & User Sessions', () => {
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
        adminName: 'Sofía',
        adminPin: '1234',
      },
    });

    const catRes = await app.inject({
      method: 'POST',
      url: '/api/categories',
      payload: { name: 'Bebidas' },
    });
    const categoryId = catRes.json().id as string;

    const prodRes = await app.inject({
      method: 'POST',
      url: '/api/products',
      payload: {
        barcode: '75010001',
        name: 'Agua 1L',
        categoryId,
        unit: 'pieza',
        priceCents: 1500,
        costCents: 800,
        stockMilli: 10000,
        minStockMilli: 2000,
      },
    });
    const productId = prodRes.json().id as string;

    const custRes = await app.inject({
      method: 'POST',
      url: '/api/customers',
      payload: { name: 'Doña Carmen', phone: '9991112222', creditLimitCents: 50000 },
    });
    const customerId = custRes.json().id as string;

    const cajeroRes = await app.inject({
      method: 'POST',
      url: '/api/users',
      payload: { name: 'Luis', pin: '5678', role: 'cajero' },
    });
    const cajeroId = cajeroRes.json().id as string;

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/pin-login',
      payload: { pin: '1234' },
    });
    const adminToken = adminLogin.json().sessionToken as string;

    const cajeroLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/pin-login',
      payload: { pin: '5678' },
    });
    const cajeroToken = cajeroLogin.json().sessionToken as string;

    return { app, categoryId, productId, customerId, cajeroId, adminToken, cajeroToken };
  }

  it('issues sessionToken, serves /api/auth/me, rejects forged tokens, and invalidates on logout', async () => {
    const { app, cajeroToken, cajeroId } = await bootstrap();
    expect(cajeroToken).toBeTruthy();

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { 'x-user-token': cajeroToken },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().id).toBe(cajeroId);
    expect(meRes.json().role).toBe('cajero');

    const noTokenMe = await app.inject({ method: 'GET', url: '/api/auth/me' });
    expect(noTokenMe.statusCode).toBe(401);

    const forgedMe = await app.inject({
      method: 'GET',
      url: '/api/products',
      headers: { 'x-user-token': 'forged-token-123' },
    });
    expect(forgedMe.statusCode).toBe(401);

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: { 'x-user-token': cajeroToken },
    });
    expect(logoutRes.statusCode).toBe(200);

    const afterLogout = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { 'x-user-token': cajeroToken },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it('allows cashier operational routes and attributes sales & sessions to the cashier user_id', async () => {
    const { app, productId, cajeroId, cajeroToken } = await bootstrap();
    const h = { 'x-user-token': cajeroToken };

    expect((await app.inject({ method: 'GET', url: '/api/products', headers: h })).statusCode).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/api/products/by-barcode/75010001', headers: h }))
        .statusCode,
    ).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/api/categories', headers: h })).statusCode).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/api/settings/store-profile', headers: h }))
        .statusCode,
    ).toBe(200);

    // Open cash session as cajero
    const openRes = await app.inject({
      method: 'POST',
      url: '/api/cash-sessions/open',
      headers: h,
      payload: { openingFloatCents: 50000 },
    });
    expect(openRes.statusCode).toBe(201);
    const cashSessionId = openRes.json().id as string;

    expect(
      (await app.inject({ method: 'GET', url: '/api/cash-sessions/current', headers: h }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/api/cash-sessions/current/summary', headers: h }))
        .statusCode,
    ).toBe(200);

    // Cash movement & expense
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/cash-movements',
          headers: h,
          payload: { cashSessionId, type: 'ingreso', amountCents: 10000, reason: 'Cambio' },
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/expenses',
          headers: h,
          payload: { cashSessionId, category: 'General', amountCents: 5000, reason: 'Hielo' },
        })
      ).statusCode,
    ).toBe(201);

    // Held sales
    const heldRes = await app.inject({
      method: 'POST',
      url: '/api/held-sales',
      headers: h,
      payload: {
        label: 'Cliente 1',
        items: [
          {
            productId,
            barcode: '75010001',
            name: 'Agua 1L',
            unit: 'pieza',
            quantityMilli: 1000,
            unitPriceCents: 1500,
            stockMilli: 10000,
            discountCents: 0,
          },
        ],
        discountCents: 0,
      },
    });
    expect(heldRes.statusCode).toBe(201);
    expect(
      (await app.inject({ method: 'GET', url: '/api/held-sales', headers: h })).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: `/api/held-sales/${heldRes.json().id as string}`,
          headers: h,
        })
      ).statusCode,
    ).toBe(200);

    // Sale recorded under cashier's user_id
    const saleId = crypto.randomUUID();
    const saleRes = await app.inject({
      method: 'POST',
      url: '/api/sales',
      headers: h,
      payload: {
        id: saleId,
        cashSessionId,
        discountCents: 0,
        items: [
          {
            productId,
            barcode: '75010001',
            name: 'Agua 1L',
            unit: 'pieza',
            quantityMilli: 1000,
            unitPriceCents: 1500,
            discountCents: 0,
          },
        ],
        payment: {
          method: 'efectivo',
          amountCents: 1500,
          receivedCents: 2000,
          changeCents: 500,
        },
      },
    });
    expect(saleRes.statusCode).toBe(201);

    const saleRow = db.prepare('SELECT user_id FROM sales WHERE id = ?').get(saleId) as {
      user_id: string;
    };
    expect(saleRow.user_id).toBe(cajeroId);

    const sessionRow = db
      .prepare('SELECT user_id FROM cash_sessions WHERE id = ?')
      .get(cashSessionId) as { user_id: string };
    expect(sessionRow.user_id).toBe(cajeroId);

    // Customer create + read + abono
    const newCust = await app.inject({
      method: 'POST',
      url: '/api/customers',
      headers: h,
      payload: { name: 'Don José', creditLimitCents: 20000 },
    });
    expect(newCust.statusCode).toBe(201);
    const newCustId = newCust.json().id as string;

    expect((await app.inject({ method: 'GET', url: '/api/customers', headers: h })).statusCode).toBe(
      200,
    );
    expect(
      (await app.inject({ method: 'GET', url: `/api/customers/${newCustId}`, headers: h }))
        .statusCode,
    ).toBe(200);

    // Credit sale then abono
    const creditSaleId = crypto.randomUUID();
    const creditSale = await app.inject({
      method: 'POST',
      url: '/api/sales',
      headers: h,
      payload: {
        id: creditSaleId,
        cashSessionId,
        customerId: newCustId,
        discountCents: 0,
        items: [
          {
            productId,
            barcode: '75010001',
            name: 'Agua 1L',
            unit: 'pieza',
            quantityMilli: 1000,
            unitPriceCents: 1500,
            discountCents: 0,
          },
        ],
        payment: {
          method: 'fiado',
          amountCents: 1500,
          receivedCents: 0,
          changeCents: 0,
        },
      },
    });
    expect(creditSale.statusCode).toBe(201);

    const abonoRes = await app.inject({
      method: 'POST',
      url: `/api/customers/${newCustId}/abonos`,
      headers: h,
      payload: { amountCents: 1500, paymentMethod: 'efectivo', note: 'Pago total' },
    });
    expect(abonoRes.statusCode).toBe(201);

    // Close cash session as cajero
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/api/cash-sessions/close',
          headers: h,
          payload: { cashSessionId, countedCashCents: 58000 },
        })
      ).statusCode,
    ).toBe(200);

    // Cancelling a sale is admin-only
    const cancelBlocked = await app.inject({
      method: 'POST',
      url: `/api/sales/${saleId}/cancel`,
      headers: h,
      payload: { reason: 'Error' },
    });
    expect(cancelBlocked.statusCode).toBe(403);
  });

  it('blocks all admin-only endpoints for cashier with 403', async () => {
    const { app, categoryId, productId, customerId, cajeroToken, adminToken } = await bootstrap();
    const h = { 'x-user-token': cajeroToken };

    const blockedRequests: Array<{
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      url: string;
      payload?: Record<string, unknown>;
    }> = [
      {
        method: 'POST',
        url: '/api/products',
        payload: {
          barcode: '999',
          name: 'Blocked',
          unit: 'pieza',
          priceCents: 100,
          costCents: 50,
          stockMilli: 1000,
          minStockMilli: 0,
        },
      },
      { method: 'PATCH', url: `/api/products/${productId}`, payload: { priceCents: 2000 } },
      { method: 'DELETE', url: `/api/products/${productId}` },
      { method: 'GET', url: '/api/products/export' },
      { method: 'POST', url: '/api/categories', payload: { name: 'Nueva' } },
      { method: 'PATCH', url: `/api/categories/${categoryId}`, payload: { name: 'Otra' } },
      { method: 'DELETE', url: `/api/categories/${categoryId}` },
      { method: 'GET', url: '/api/inventory/movements' },
      {
        method: 'POST',
        url: '/api/inventory/movements',
        payload: { productId, type: 'entrada', quantityMilli: 1000, reason: 'Test' },
      },
      { method: 'GET', url: '/api/inventory/shopping-list' },
      { method: 'GET', url: '/api/inventory/shopping-list/export' },
      { method: 'GET', url: '/api/reports/summary' },
      { method: 'GET', url: '/api/reports/export' },
      {
        method: 'PUT',
        url: '/api/settings/store-profile',
        payload: { storeName: 'Hackeado' },
      },
      { method: 'GET', url: '/api/imports/batches' },
      { method: 'GET', url: '/api/imports/presets' },
      { method: 'GET', url: '/api/terminals' },
      { method: 'POST', url: '/api/terminals/pairing-code' },
      { method: 'GET', url: '/api/users' },
      {
        method: 'POST',
        url: '/api/users',
        payload: { name: 'Evil', pin: '0000', role: 'admin' },
      },
      { method: 'GET', url: '/api/backups/config' },
      { method: 'GET', url: '/api/backups' },
      { method: 'POST', url: '/api/backups/run', payload: {} },
      { method: 'GET', url: '/api/cash-sessions/history' },
      { method: 'PATCH', url: `/api/customers/${customerId}`, payload: { name: 'Changed' } },
      { method: 'POST', url: `/api/customers/${customerId}/deactivate` },
    ];

    for (const req of blockedRequests) {
      const res = await app.inject({
        method: req.method,
        url: req.url,
        headers: h,
        ...(req.payload !== undefined ? { payload: req.payload } : {}),
      });
      expect(res.statusCode, `${req.method} ${req.url} should be 403`).toBe(403);
      expect(res.json().error).toBe('FORBIDDEN');
    }

    // Admin token still has full access
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/users',
          headers: { 'x-user-token': adminToken },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/reports/summary?from=2026-01-01&to=2026-12-31',
          headers: { 'x-user-token': adminToken },
        })
      ).statusCode,
    ).toBe(200);
  });

  it('immediately invalidates cashier session on deactivation and allows PIN login with stale token', async () => {
    const { app, cajeroId, cajeroToken, adminToken } = await bootstrap();

    const deactRes = await app.inject({
      method: 'PATCH',
      url: `/api/users/${cajeroId}`,
      headers: { 'x-user-token': adminToken },
      payload: { active: false },
    });
    expect(deactRes.statusCode).toBe(200);

    const blocked = await app.inject({
      method: 'GET',
      url: '/api/products',
      headers: { 'x-user-token': cajeroToken },
    });
    expect(blocked.statusCode).toBe(401);

    // Switching back to admin using PIN login must still succeed even if sending the stale token
    const switchRes = await app.inject({
      method: 'POST',
      url: '/api/auth/pin-login',
      headers: { 'x-user-token': cajeroToken },
      payload: { pin: '1234' },
    });
    expect(switchRes.statusCode).toBe(200);
    expect(switchRes.json().role).toBe('admin');
  });

  it('applies role demotion immediately on existing session token', async () => {
    const { app, adminToken } = await bootstrap();

    // Create a second admin
    const secondAdmin = await app.inject({
      method: 'POST',
      url: '/api/users',
      headers: { 'x-user-token': adminToken },
      payload: { name: 'Ana', pin: '4321', role: 'admin' },
    });
    const secondAdminId = secondAdmin.json().id as string;

    const anaLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/pin-login',
      payload: { pin: '4321' },
    });
    const anaToken = anaLogin.json().sessionToken as string;

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/users',
          headers: { 'x-user-token': anaToken },
        })
      ).statusCode,
    ).toBe(200);

    // Demote Ana to cajero
    await app.inject({
      method: 'PATCH',
      url: `/api/users/${secondAdminId}`,
      headers: { 'x-user-token': adminToken },
      payload: { role: 'cajero' },
    });

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/users',
          headers: { 'x-user-token': anaToken },
        })
      ).statusCode,
    ).toBe(403);
  });
});
