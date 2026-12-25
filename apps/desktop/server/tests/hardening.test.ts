import { afterEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrator.js';
import { createServer } from '../app.js';
import { resetPinRateLimit } from '../modules/users/routes.js';
import { buildEscPosTicket, encodeCp850 } from '../../electron/printer.js';

const migrationsDir = path.resolve(process.cwd(), 'server/db/migrations');

describe('Security & Reliability Hardening', () => {
  let db: Database.Database;
  let tmpDir: string | null = null;

  afterEach(() => {
    resetPinRateLimit();
    db?.close();
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      tmpDir = null;
    }
  });

  async function bootstrap(onDisk = false) {
    let backupsDir: string | null = null;
    let dbPath = ':memory:';
    if (onDisk) {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtventas-harden-'));
      dbPath = path.join(tmpDir, 'mostrador.db');
      backupsDir = path.join(tmpDir, 'backups');
    }
    db = openDatabase({ filePath: dbPath });
    runMigrations(db, migrationsDir);
    const app = await createServer({ db, mode: 'monocaja', version: '0.1.0', backupsDir });

    await app.inject({
      method: 'POST',
      url: '/api/setup/complete',
      payload: {
        mode: 'monocaja',
        storeName: 'Tienda Doña María',
        terminalName: 'Caja 1',
        adminName: 'Sofía',
        adminPin: '1234',
      },
    });
    return { app, backupsDir };
  }

  it('rejects duplicate active PINs and rate-limits repeated failed PIN logins', async () => {
    const { app } = await bootstrap(false);

    const dup = await app.inject({
      method: 'POST',
      url: '/api/users',
      payload: { name: 'Clon', pin: '1234', role: 'cajero' },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error).toBe('DUPLICATE_PIN');

    // 5 failed attempts trigger 30s lockout (429 on 6th attempt)
    for (let i = 0; i < 5; i++) {
      const fail = await app.inject({
        method: 'POST',
        url: '/api/auth/pin-login',
        payload: { pin: '9999' },
      });
      expect(fail.statusCode).toBe(401);
    }

    const locked = await app.inject({
      method: 'POST',
      url: '/api/auth/pin-login',
      payload: { pin: '1234' },
    });
    expect(locked.statusCode).toBe(429);
    expect(locked.json().error).toBe('TOO_MANY_ATTEMPTS');

    await app.close();
  });

  it('rejects corrupt backup files via integrity_check before touching the live DB', async () => {
    const { app, backupsDir } = await bootstrap(true);
    fs.mkdirSync(backupsDir!, { recursive: true });
    const badFile = 'corrupt.db';
    fs.writeFileSync(path.join(backupsDir!, badFile), Buffer.from('not a sqlite database file'));

    const res = await app.inject({
      method: 'POST',
      url: '/api/backups/restore',
      payload: { filename: badFile },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('CORRUPT_BACKUP');

    // Live DB remains completely intact
    const users = (await app.inject({ method: 'GET', url: '/api/users' })).json();
    expect(users).toHaveLength(1);
    await app.close();
  });

  it('writes an audit_log entry when a sale uses one-time negative stock override', async () => {
    const { app } = await bootstrap(false);
    const prod = (
      await app.inject({
        method: 'POST',
        url: '/api/products',
        payload: {
          barcode: '750999',
          name: 'Café 250g',
          unit: 'pieza',
          priceCents: 6500,
          costCents: 4000,
          stockMilli: 0,
          minStockMilli: 1000,
        },
      })
    ).json();

    const session = (
      await app.inject({
        method: 'POST',
        url: '/api/cash-sessions/open',
        payload: { openingFloatCents: 50000 },
      })
    ).json();

    const saleId = crypto.randomUUID();
    const saleRes = await app.inject({
      method: 'POST',
      url: '/api/sales',
      payload: {
        id: saleId,
        cashSessionId: session.id,
        discountCents: 0,
        allowNegativeStockOverride: true,
        items: [
          {
            productId: prod.id,
            barcode: '750999',
            name: 'Café 250g',
            unit: 'pieza',
            quantityMilli: 1000,
            unitPriceCents: 6500,
            discountCents: 0,
          },
        ],
        payment: {
          method: 'efectivo',
          amountCents: 6500,
          receivedCents: 10000,
          changeCents: 3500,
        },
      },
    });
    expect(saleRes.statusCode).toBe(201);

    const audit = db
      .prepare(
        "SELECT action, entity_id FROM audit_log WHERE action = 'sale.negative_stock_override' AND entity_id = ?",
      )
      .get(saleId) as { action: string; entity_id: string } | undefined;
    expect(audit).toBeDefined();
    await app.close();
  });

  it('encodes Spanish accented ticket text using CP850 and emits ESC t 2 code page command', () => {
    const encoded = encodeCp850('Café Doña María ¡Gracias!');
    expect(encoded.includes(0x82)).toBe(true); // é
    expect(encoded.includes(0xa4)).toBe(true); // ñ
    expect(encoded.includes(0xa1)).toBe(true); // í
    expect(encoded.includes(0xad)).toBe(true); // ¡

    const bytes = buildEscPosTicket(
      {
        folio: 'C1-000001',
        createdAt: '19/12/2026 11:30',
        items: [
          {
            name: 'Azúcar 1kg',
            quantityMilli: 1000,
            unit: 'pieza',
            unitPriceCents: 2800,
            lineTotalCents: 2800,
          },
        ],
        subtotalCents: 2800,
        discountCents: 0,
        totalCents: 2800,
        paymentMethod: 'efectivo',
        receivedCents: 5000,
        changeCents: 2200,
      },
      {
        storeName: 'Tienda Doña María',
        address: 'Av. Niños Héroes #10',
        phone: '999 000 1111',
        footerText: '¡Gracias!',
        paperWidth: '58',
        autoPrint: true,
        openDrawer: false,
        taxEnabled: false,
        taxName: 'IVA',
        taxRateBps: 1600,
        taxIncluded: true,
      },
    );
    expect(bytes.includes(Buffer.from([0x1b, 0x74, 0x02]))).toBe(true); // ESC t 2
    expect(bytes.includes(0xa3)).toBe(true); // ú in Azúcar
    expect(bytes.includes(0xa4)).toBe(true); // ñ in Doña/Niños
  });
});
