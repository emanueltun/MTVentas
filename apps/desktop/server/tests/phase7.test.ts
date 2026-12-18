import { afterEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrator.js';
import { createServer } from '../app.js';

const migrationsDir = path.resolve(process.cwd(), 'server/db/migrations');

describe('Phase 7 — Multi-caja Pairing, Revocation & Concurrent Sales', () => {
  let db: Database.Database;

  afterEach(() => {
    db?.close();
  });

  async function bootstrapServer() {
    db = openDatabase({ filePath: ':memory:' });
    runMigrations(db, migrationsDir);
    const localToken = 'owner-local-secret-token';
    const app = await createServer({
      db,
      mode: 'server',
      version: '0.1.0',
      port: 47831,
      localToken,
    });

    await app.inject({
      method: 'POST',
      url: '/api/setup/complete',
      payload: {
        mode: 'server',
        storeName: 'Abarrotes Central',
        terminalName: 'Caja Principal',
        adminName: 'Admin',
        adminPin: '1234',
      },
    });

    return { app, localToken };
  }

  it('requires auth, pairs C2 with one-time code, and rejects revoked tokens', async () => {
    const { app, localToken } = await bootstrapServer();

    // Unauthenticated access blocked with 401
    const unauth = await app.inject({ method: 'GET', url: '/api/products' });
    expect(unauth.statusCode).toBe(401);

    // Generate pairing code using owner localToken
    const codeRes = await app.inject({
      method: 'POST',
      url: '/api/terminals/pairing-code',
      headers: { authorization: `Bearer ${localToken}` },
    });
    expect(codeRes.statusCode).toBe(200);
    const { code } = codeRes.json() as { code: string };
    expect(code).toMatch(/^\d{6}$/);

    // Client claims code -> receives C2 and token
    const claimRes = await app.inject({
      method: 'POST',
      url: '/api/pairing/claim',
      payload: { code, terminalName: 'Caja Pasillo' },
    });
    expect(claimRes.statusCode).toBe(201);
    const { token: c2Token, terminal: c2 } = claimRes.json() as {
      token: string;
      terminal: { id: string; code: string };
    };
    expect(c2.code).toBe('C2');

    // Reusing the same pairing code fails
    const reuseRes = await app.inject({
      method: 'POST',
      url: '/api/pairing/claim',
      payload: { code, terminalName: 'Caja Intrusa' },
    });
    expect(reuseRes.statusCode).toBe(400);

    // C2 token works
    const okProducts = await app.inject({
      method: 'GET',
      url: '/api/products',
      headers: { authorization: `Bearer ${c2Token}` },
    });
    expect(okProducts.statusCode).toBe(200);

    // Admin revokes C2 -> subsequent requests return 401
    const revokeRes = await app.inject({
      method: 'POST',
      url: `/api/terminals/${c2.id}/revoke`,
      headers: { authorization: `Bearer ${localToken}` },
    });
    expect(revokeRes.statusCode).toBe(200);

    const revokedReq = await app.inject({
      method: 'GET',
      url: '/api/products',
      headers: { authorization: `Bearer ${c2Token}` },
    });
    expect(revokedReq.statusCode).toBe(401);
    expect(revokedReq.json().error).toBe('TERMINAL_REVOKED');

    await app.close();
  });

  it('prevents overselling and folio collisions when two terminals sell concurrently', async () => {
    const { app, localToken } = await bootstrapServer();

    // Pair C2
    const { code } = (
      await app.inject({
        method: 'POST',
        url: '/api/terminals/pairing-code',
        headers: { authorization: `Bearer ${localToken}` },
      })
    ).json() as { code: string };
    const { token: c2Token } = (
      await app.inject({
        method: 'POST',
        url: '/api/pairing/claim',
        payload: { code, terminalName: 'Caja 2' },
      })
    ).json() as { token: string };

    // Open independent cash sessions for C1 and C2
    const c1SessionId = (
      await app.inject({
        method: 'POST',
        url: '/api/cash-sessions/open',
        headers: { authorization: `Bearer ${localToken}` },
        payload: { openingFloatCents: 100000 },
      })
    ).json().id as string;

    const c2SessionId = (
      await app.inject({
        method: 'POST',
        url: '/api/cash-sessions/open',
        headers: { authorization: `Bearer ${c2Token}` },
        payload: { openingFloatCents: 100000 },
      })
    ).json().id as string;

    // Product A has only 1 unit left (race for last unit)
    const lastUnitProd = (
      await app.inject({
        method: 'POST',
        url: '/api/products',
        headers: { authorization: `Bearer ${localToken}` },
        payload: {
          barcode: 'LAST-1',
          name: 'Última pieza',
          unit: 'pieza',
          priceCents: 2000,
          stockMilli: 1000,
        },
      })
    ).json();

    // Both terminals try to sell the last unit at the same instant
    const [r1, r2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/sales',
        headers: { authorization: `Bearer ${localToken}` },
        payload: {
          id: crypto.randomUUID(),
          cashSessionId: c1SessionId,
          discountCents: 0,
          items: [
            {
              productId: lastUnitProd.id,
              barcode: 'LAST-1',
              name: 'Última pieza',
              unit: 'pieza',
              quantityMilli: 1000,
              unitPriceCents: 2000,
              discountCents: 0,
            },
          ],
          payment: { method: 'efectivo', amountCents: 2000, receivedCents: 2000, changeCents: 0 },
        },
      }),
      app.inject({
        method: 'POST',
        url: '/api/sales',
        headers: { authorization: `Bearer ${c2Token}` },
        payload: {
          id: crypto.randomUUID(),
          cashSessionId: c2SessionId,
          discountCents: 0,
          items: [
            {
              productId: lastUnitProd.id,
              barcode: 'LAST-1',
              name: 'Última pieza',
              unit: 'pieza',
              quantityMilli: 1000,
              unitPriceCents: 2000,
              discountCents: 0,
            },
          ],
          payment: { method: 'efectivo', amountCents: 2000, receivedCents: 2000, changeCents: 0 },
        },
      }),
    ]);

    const statuses = [r1.statusCode, r2.statusCode].sort();
    expect(statuses).toEqual([201, 409]);

    const stockRow = db
      .prepare('SELECT stock_milli FROM products WHERE id = ?')
      .get(lastUnitProd.id) as { stock_milli: number };
    expect(stockRow.stock_milli).toBe(0);

    // Product B has plenty of stock -> both succeed simultaneously with unique folios (C1-*, C2-*)
    const ampleProd = (
      await app.inject({
        method: 'POST',
        url: '/api/products',
        headers: { authorization: `Bearer ${localToken}` },
        payload: {
          barcode: 'AMPLE-1',
          name: 'Refresco',
          unit: 'pieza',
          priceCents: 1500,
          stockMilli: 20000,
        },
      })
    ).json();

    const [b1, b2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/sales',
        headers: { authorization: `Bearer ${localToken}` },
        payload: {
          id: crypto.randomUUID(),
          cashSessionId: c1SessionId,
          discountCents: 0,
          items: [
            {
              productId: ampleProd.id,
              barcode: 'AMPLE-1',
              name: 'Refresco',
              unit: 'pieza',
              quantityMilli: 1000,
              unitPriceCents: 1500,
              discountCents: 0,
            },
          ],
          payment: { method: 'efectivo', amountCents: 1500, receivedCents: 1500, changeCents: 0 },
        },
      }),
      app.inject({
        method: 'POST',
        url: '/api/sales',
        headers: { authorization: `Bearer ${c2Token}` },
        payload: {
          id: crypto.randomUUID(),
          cashSessionId: c2SessionId,
          discountCents: 0,
          items: [
            {
              productId: ampleProd.id,
              barcode: 'AMPLE-1',
              name: 'Refresco',
              unit: 'pieza',
              quantityMilli: 1000,
              unitPriceCents: 1500,
              discountCents: 0,
            },
          ],
          payment: { method: 'efectivo', amountCents: 1500, receivedCents: 1500, changeCents: 0 },
        },
      }),
    ]);

    expect(b1.statusCode).toBe(201);
    expect(b2.statusCode).toBe(201);
    expect(b1.json().folio.startsWith('C1-')).toBe(true);
    expect(b2.json().folio.startsWith('C2-')).toBe(true);
    expect(b1.json().folio).not.toBe(b2.json().folio);

    await app.close();
  });
});
