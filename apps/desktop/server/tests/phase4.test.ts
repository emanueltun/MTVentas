import { afterEach, describe, expect, it } from 'vitest';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrator.js';
import { createServer } from '../app.js';

const migrationsDir = path.resolve(process.cwd(), 'server/db/migrations');

describe('Phase 4 — Inventory Movements & Shopping List', () => {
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

    const p1 = (
      await app.inject({
        method: 'POST',
        url: '/api/products',
        payload: {
          barcode: '7501',
          name: 'Sabritas 45g',
          unit: 'pieza',
          priceCents: 1950,
          costCents: 1400,
          stockMilli: 6000,
          minStockMilli: 15000,
        },
      })
    ).json();

    const p2 = (
      await app.inject({
        method: 'POST',
        url: '/api/products',
        payload: {
          barcode: '2001',
          name: 'Frijol negro',
          unit: 'kg',
          priceCents: 3600,
          costCents: 2800,
          stockMilli: 4000,
          minStockMilli: 10000,
        },
      })
    ).json();

    const pOk = (
      await app.inject({
        method: 'POST',
        url: '/api/products',
        payload: {
          barcode: '7502',
          name: 'Coca-Cola 600ml',
          unit: 'pieza',
          priceCents: 1800,
          costCents: 1300,
          stockMilli: 48000,
          minStockMilli: 12000,
        },
      })
    ).json();

    return { app, p1, p2, pOk };
  }

  it('applies entrada, salida, merma, and signed ajuste with negative stock protection', async () => {
    const { app, p1, p2 } = await bootstrap();

    // Entrada +10 pza -> 16 pza
    const inRes = await app.inject({
      method: 'POST',
      url: '/api/inventory/movements',
      payload: {
        productId: p1.id,
        type: 'entrada',
        quantityMilli: 10000,
        reason: 'Surtido proveedor',
      },
    });
    expect(inRes.statusCode).toBe(201);
    expect(inRes.json().stockAfterMilli).toBe(16000);

    // Merma -1.5 kg -> 2.5 kg
    const mermaRes = await app.inject({
      method: 'POST',
      url: '/api/inventory/movements',
      payload: {
        productId: p2.id,
        type: 'merma',
        quantityMilli: 1500,
        reason: 'Bolsa rota',
      },
    });
    expect(mermaRes.statusCode).toBe(201);
    expect(mermaRes.json().stockAfterMilli).toBe(2500);
    expect(mermaRes.json().quantityMilli).toBe(-1500);

    // Signed ajuste -0.5 kg -> 2.0 kg
    const adjRes = await app.inject({
      method: 'POST',
      url: '/api/inventory/movements',
      payload: {
        productId: p2.id,
        type: 'ajuste',
        quantityMilli: -500,
        reason: 'Conteo físico',
      },
    });
    expect(adjRes.statusCode).toBe(201);
    expect(adjRes.json().stockAfterMilli).toBe(2000);

    // Salida greater than stock blocked
    const blockRes = await app.inject({
      method: 'POST',
      url: '/api/inventory/movements',
      payload: {
        productId: p2.id,
        type: 'salida',
        quantityMilli: 50000,
        reason: 'Intento excesivo',
      },
    });
    expect(blockRes.statusCode).toBe(409);

    // Movements history lists filtered entries
    const listRes = await app.inject({
      method: 'GET',
      url: `/api/inventory/movements?productId=${p2.id}&type=merma`,
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json()).toHaveLength(1);
    expect(listRes.json()[0].reason).toBe('Bolsa rota');

    await app.close();
  });

  it('builds accurate shopping list and exports CSV/Excel', async () => {
    const { app } = await bootstrap();

    const listRes = await app.inject({ method: 'GET', url: '/api/inventory/shopping-list' });
    expect(listRes.statusCode).toBe(200);
    const list = listRes.json();

    // Only Sabritas (6/15) and Frijol (4/10) are below min; Coca-Cola (48/12) is excluded
    expect(list.items).toHaveLength(2);

    const sabritas = list.items.find((i: { barcode: string }) => i.barcode === '7501');
    // target = 2 * 15 = 30, stock = 6 -> suggested = 24 pza -> 24 * $14.00 = $336.00 (33600 cents)
    expect(sabritas.suggestedQtyMilli).toBe(24000);
    expect(sabritas.estimatedCostCents).toBe(33600);

    const frijol = list.items.find((i: { barcode: string }) => i.barcode === '2001');
    // target = 2 * 10 = 20, stock = 4 -> suggested = 16 kg -> 16 * $28.00 = $448.00 (44800 cents)
    expect(frijol.suggestedQtyMilli).toBe(16000);
    expect(frijol.estimatedCostCents).toBe(44800);

    expect(list.totalEstimatedCostCents).toBe(78400);

    const csvRes = await app.inject({
      method: 'GET',
      url: '/api/inventory/shopping-list/export?format=csv',
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.body).toContain('Sabritas 45g');

    const xlsxRes = await app.inject({
      method: 'GET',
      url: '/api/inventory/shopping-list/export?format=xlsx',
    });
    expect(xlsxRes.statusCode).toBe(200);
    expect(xlsxRes.rawPayload.length).toBeGreaterThan(100);

    await app.close();
  });
});
