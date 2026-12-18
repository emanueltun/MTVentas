import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrator.js';
import { checkCustomerBalanceConsistency } from '../db/consistency.js';
import { createServer } from '../app.js';

const migrationsDir = path.resolve(process.cwd(), 'server/db/migrations');

describe('Phase 1 — Catalog & Data Import Engine', () => {
  let db: Database.Database;
  let tmpDir: string | null = null;

  afterEach(() => {
    db?.close();
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      tmpDir = null;
    }
  });

  async function bootstrap(options?: { onDisk?: boolean }) {
    let backupsDir: string | null = null;
    if (options?.onDisk) {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mostrador-p1-'));
      const dbPath = path.join(tmpDir, 'test.db');
      backupsDir = path.join(tmpDir, 'backups');
      db = openDatabase({ filePath: dbPath });
    } else {
      db = openDatabase({ filePath: ':memory:' });
    }
    runMigrations(db, migrationsDir);
    const app = await createServer({ db, mode: 'monocaja', version: '0.1.0', backupsDir });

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
    return { app, backupsDir };
  }

  it('supports categories & products CRUD, barcode lookup, ajuste movement, soft delete, and export', async () => {
    const { app } = await bootstrap();

    const catRes = await app.inject({
      method: 'POST',
      url: '/api/categories',
      payload: { name: 'Bebidas' },
    });
    expect(catRes.statusCode).toBe(201);
    const catId = catRes.json().id as string;

    const prodRes = await app.inject({
      method: 'POST',
      url: '/api/products',
      payload: {
        barcode: '7501055300075',
        name: 'Coca-Cola 600ml',
        categoryId: catId,
        unit: 'pieza',
        priceCents: 1800,
        costCents: 1320,
        stockMilli: 48000,
        minStockMilli: 12000,
      },
    });
    expect(prodRes.statusCode).toBe(201);
    const prodId = prodRes.json().id as string;

    // Duplicate barcode rejected
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/products',
      payload: {
        barcode: '7501055300075',
        name: 'Duplicado',
        unit: 'pieza',
        priceCents: 1000,
      },
    });
    expect(dupRes.statusCode).toBe(409);

    // Barcode lookup
    const lookupRes = await app.inject({
      method: 'GET',
      url: '/api/products/by-barcode/7501055300075',
    });
    expect(lookupRes.statusCode).toBe(200);
    expect(lookupRes.json().name).toBe('Coca-Cola 600ml');

    // Manual stock change logs an ajuste movement
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/products/${prodId}`,
      payload: { stockMilli: 40000 },
    });
    expect(patchRes.statusCode).toBe(200);
    const mov = db
      .prepare("SELECT type, quantity_milli, stock_after_milli FROM inventory_movements WHERE product_id = ? AND type = 'ajuste'")
      .get(prodId) as { type: string; quantity_milli: number; stock_after_milli: number };
    expect(mov).toEqual({ type: 'ajuste', quantity_milli: -8000, stock_after_milli: 40000 });

    // Export xlsx & csv
    const xlsxRes = await app.inject({ method: 'GET', url: '/api/products/export?format=xlsx' });
    expect(xlsxRes.statusCode).toBe(200);
    expect(xlsxRes.rawPayload.length).toBeGreaterThan(100);

    const csvRes = await app.inject({ method: 'GET', url: '/api/products/export?format=csv' });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.body).toContain('Coca-Cola 600ml');

    // Soft delete preserves row with active=0
    const delRes = await app.inject({ method: 'DELETE', url: `/api/products/${prodId}` });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().active).toBe(false);

    const listRes = await app.inject({ method: 'GET', url: '/api/products' });
    expect(listRes.json().total).toBe(0);

    await app.close();
  });

  it('imports messy accented CSV, handles duplicate policies, and creates pre-import backup on disk', async () => {
    const { app, backupsDir } = await bootstrap({ onDisk: true });

    const csv = [
      'Código,Descripción,Precio Venta,Costo,Existencia,Departamento,Unidad',
      '75001,Azúcar estándar 1kg,"$ 32,50","$ 24.00",10,Abarrotes,kg',
      '75002,Leche entera Lala 1L,"$ 26.00",,24,Lácteos,LTS',
      '75003,Artículo sin unidad,$15.00,$10.00,5,Varios,botella',
      ',Producto sin código,10.00,5.00,1,Abarrotes,pza',
      '75001,Azúcar estándar duplicada,"$ 35.00","$ 25.00",12,Abarrotes,kg',
    ].join('\n');

    const parseRes = await app.inject({
      method: 'POST',
      url: '/api/imports/parse',
      payload: {
        entity: 'productos',
        filename: 'eleventa.csv',
        contentBase64: Buffer.from(csv, 'utf8').toString('base64'),
      },
    });
    expect(parseRes.statusCode).toBe(200);
    const parsed = parseRes.json();
    expect(parsed.suggestedMapping.barcode).toBe('Código');
    expect(parsed.suggestedMapping.name).toBe('Descripción');

    const previewRes = await app.inject({
      method: 'POST',
      url: '/api/imports/preview',
      payload: {
        uploadId: parsed.uploadId,
        entity: 'productos',
        mapping: parsed.suggestedMapping,
      },
    });
    expect(previewRes.statusCode).toBe(200);
    const preview = previewRes.json();
    expect(preview.errorCount).toBe(1);
    expect(preview.duplicateCount).toBe(1);
    expect(preview.warningCount).toBeGreaterThanOrEqual(2);

    // Execute with skip policy
    const execRes = await app.inject({
      method: 'POST',
      url: '/api/imports/execute',
      payload: {
        uploadId: parsed.uploadId,
        entity: 'productos',
        mapping: parsed.suggestedMapping,
        policy: 'skip',
      },
    });
    expect(execRes.statusCode).toBe(200);
    const batch = execRes.json();
    expect(batch.createdCount).toBe(3);
    expect(batch.skippedCount).toBe(1);
    expect(batch.errorCount).toBe(1);
    expect(batch.backupPath).toBeTruthy();
    expect(fs.existsSync(batch.backupPath)).toBe(true);
    expect(backupsDir && fs.readdirSync(backupsDir).length).toBe(1);

    // Check initial stock movement reason
    const movs = db
      .prepare("SELECT reason FROM inventory_movements WHERE import_batch_id = ?")
      .all(batch.id) as Array<{ reason: string }>;
    expect(movs.length).toBe(3);
    expect(movs[0]?.reason).toBe('Inventario inicial (importación)');

    // Report CSV export
    const reportRes = await app.inject({
      method: 'GET',
      url: `/api/imports/batches/${batch.id}/report.csv`,
    });
    expect(reportRes.statusCode).toBe(200);
    expect(reportRes.body).toContain('Código de barras vacío');

    // Re-import with update policy
    const parse2 = (
      await app.inject({
        method: 'POST',
        url: '/api/imports/parse',
        payload: {
          entity: 'productos',
          filename: 'update.csv',
          contentBase64: Buffer.from(
            'Código,Descripción,Precio Venta\n75001,Azúcar 1kg Updated,39.00\n',
            'utf8',
          ).toString('base64'),
        },
      })
    ).json();
    const exec2 = (
      await app.inject({
        method: 'POST',
        url: '/api/imports/execute',
        payload: {
          uploadId: parse2.uploadId,
          entity: 'productos',
          mapping: parse2.suggestedMapping,
          policy: 'update',
        },
      })
    ).json();
    expect(exec2.updatedCount).toBe(1);
    const updatedRow = db
      .prepare("SELECT name, price_cents FROM products WHERE barcode = '75001'")
      .get() as { name: string; price_cents: number };
    expect(updatedRow).toEqual({ name: 'Azúcar 1kg Updated', price_cents: 3900 });

    await app.close();
  });

  it('imports clientes with initial ajuste movement keeping ledger consistent', async () => {
    const { app } = await bootstrap();
    const csv = [
      'Nombre,Teléfono,Dirección,Límite,Saldo',
      'Doña Martha Sánchez,55 2341 8810,Hidalgo #14,$ 1000.00,$ 345.00',
      'Carlos Mendoza,55 4912 0374,Juárez #88,1500,0',
    ].join('\n');

    const parsed = (
      await app.inject({
        method: 'POST',
        url: '/api/imports/parse',
        payload: {
          entity: 'clientes',
          filename: 'clientes.csv',
          contentBase64: Buffer.from(csv, 'utf8').toString('base64'),
        },
      })
    ).json();

    const batch = (
      await app.inject({
        method: 'POST',
        url: '/api/imports/execute',
        payload: {
          uploadId: parsed.uploadId,
          entity: 'clientes',
          mapping: parsed.suggestedMapping,
          policy: 'skip',
        },
      })
    ).json();

    expect(batch.createdCount).toBe(2);
    expect(checkCustomerBalanceConsistency(db)).toEqual([]);

    const mov = db
      .prepare("SELECT type, amount_cents FROM customer_movements WHERE import_batch_id = ?")
      .get(batch.id) as { type: string; amount_cents: number };
    expect(mov).toEqual({ type: 'ajuste', amount_cents: 34500 });

    await app.close();
  });

  it('rejects malformed or unsupported files cleanly', async () => {
    const { app } = await bootstrap();

    const badExt = await app.inject({
      method: 'POST',
      url: '/api/imports/parse',
      payload: {
        entity: 'productos',
        filename: 'database.fdb',
        contentBase64: Buffer.from('binary', 'utf8').toString('base64'),
      },
    });
    expect(badExt.statusCode).toBe(400);

    const corruptXlsx = await app.inject({
      method: 'POST',
      url: '/api/imports/parse',
      payload: {
        entity: 'productos',
        filename: 'broken.xlsx',
        contentBase64: Buffer.from('not a real zip/xlsx', 'utf8').toString('base64'),
      },
    });
    expect(corruptXlsx.statusCode).toBe(400);

    await app.close();
  });

  it('imports 50,000 product rows in a single transaction', async () => {
    const { app } = await bootstrap();
    const lines = ['Código,Descripción,Precio,Costo,Existencia,Departamento,Unidad'];
    for (let i = 1; i <= 50_000; i++) {
      lines.push(`SKU${i},Producto #${i},19.50,12.00,5,Depto ${i % 10},pza`);
    }
    const buffer = Buffer.from(lines.join('\n'), 'utf8');

    const parseRes = await app.inject({
      method: 'POST',
      url: '/api/imports/parse',
      payload: {
        entity: 'productos',
        filename: 'big-50k.csv',
        contentBase64: buffer.toString('base64'),
      },
    });
    expect(parseRes.statusCode).toBe(200);
    const parsed = parseRes.json();
    expect(parsed.totalRows).toBe(50_000);

    const execRes = await app.inject({
      method: 'POST',
      url: '/api/imports/execute',
      payload: {
        uploadId: parsed.uploadId,
        entity: 'productos',
        mapping: parsed.suggestedMapping,
        policy: 'skip',
      },
    });
    expect(execRes.statusCode).toBe(200);
    const batch = execRes.json();
    expect(batch.createdCount).toBe(50_000);
    expect(batch.errorCount).toBe(0);

    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM products').get() as { cnt: number };
    expect(countRow.cnt).toBe(50_000);

    await app.close();
  }, 30_000);
});
