import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { openDatabase } from '../db/connection.js';
import { runMigrations } from '../db/migrator.js';
import { createServer } from '../app.js';

const migrationsDir = path.resolve(process.cwd(), 'server/db/migrations');

describe('Phase 8 — Users/PIN Auth & Encrypted Backups/Restore', () => {
  let db: Database.Database;
  let tmpDir: string | null = null;

  afterEach(() => {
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
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mostrador-p8-'));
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
        storeName: 'Tienda La Lupita',
        terminalName: 'Caja 1',
        adminName: 'Sofía',
        adminPin: '1234',
      },
    });
    return { app, dbPath, backupsDir };
  }

  it('manages users, authenticates with scrypt PIN, and protects the last admin', async () => {
    const { app } = await bootstrap(false);

    const initialUsers = (await app.inject({ method: 'GET', url: '/api/users' })).json();
    expect(initialUsers).toHaveLength(1);
    const adminId = initialUsers[0].id as string;

    // Cannot deactivate last active admin
    const blockDeact = await app.inject({
      method: 'PATCH',
      url: `/api/users/${adminId}`,
      payload: { active: false },
    });
    expect(blockDeact.statusCode).toBe(409);

    // Create cajero user
    const cajeroRes = await app.inject({
      method: 'POST',
      url: '/api/users',
      payload: { name: 'Luis', pin: '5678', role: 'cajero' },
    });
    expect(cajeroRes.statusCode).toBe(201);
    const cajeroId = cajeroRes.json().id as string;

    // PIN login works for valid PINs and fails for invalid PIN
    const okLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/pin-login',
      payload: { pin: '5678' },
    });
    expect(okLogin.statusCode).toBe(200);
    expect(okLogin.json().name).toBe('Luis');
    expect(okLogin.json().role).toBe('cajero');

    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/pin-login',
      payload: { pin: '9999' },
    });
    expect(badLogin.statusCode).toBe(401);

    // Deactivated user can no longer log in
    await app.inject({
      method: 'PATCH',
      url: `/api/users/${cajeroId}`,
      payload: { active: false },
    });
    const inactiveLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/pin-login',
      payload: { pin: '5678' },
    });
    expect(inactiveLogin.statusCode).toBe(401);

    await app.close();
  });

  it('creates encrypted AES-256-GCM backups, prunes old ones, rejects wrong passphrase, and restores safely', async () => {
    const { app, dbPath, backupsDir } = await bootstrap(true);

    // Add customer PII to verify backup includes it
    await app.inject({
      method: 'POST',
      url: '/api/customers',
      payload: { name: 'Doña Martha', phone: '5511223344', address: 'Hidalgo #14', creditLimitCents: 100000 },
    });

    // Keep last 2 backups
    await app.inject({
      method: 'PUT',
      url: '/api/backups/config',
      payload: { enabled: true, keepLast: 2, directory: backupsDir! },
    });

    const encBackup = (
      await app.inject({
        method: 'POST',
        url: '/api/backups/run',
        payload: { passphrase: 'clave-secreta-tienda' },
      })
    ).json();
    expect(encBackup.encrypted).toBe(true);
    expect(encBackup.filename.endsWith('.db.enc')).toBe(true);

    // Create 2 more plain backups -> retention keeps only 2 total
    await new Promise((r) => setTimeout(r, 15));
    await app.inject({ method: 'POST', url: '/api/backups/run', payload: {} });
    await new Promise((r) => setTimeout(r, 15));
    await app.inject({ method: 'POST', url: '/api/backups/run', payload: {} });

    const listed = (await app.inject({ method: 'GET', url: '/api/backups' })).json();
    expect(listed.length).toBeLessThanOrEqual(2);

    // Fresh encrypted backup for restore test
    await new Promise((r) => setTimeout(r, 15));
    const restoreSrc = (
      await app.inject({
        method: 'POST',
        url: '/api/backups/run',
        payload: { passphrase: 'mi-password' },
      })
    ).json();

    // Missing passphrase -> 400
    const missingPass = await app.inject({
      method: 'POST',
      url: '/api/backups/restore',
      payload: { filename: restoreSrc.filename },
    });
    expect(missingPass.statusCode).toBe(400);

    // Wrong passphrase -> 403
    const wrongPass = await app.inject({
      method: 'POST',
      url: '/api/backups/restore',
      payload: { filename: restoreSrc.filename, passphrase: 'wrong' },
    });
    expect(wrongPass.statusCode).toBe(403);

    // Verify restored file is valid SQLite containing customer PII
    // Mutate after backup so we confirm restore actually replaces live WAL state
    await app.inject({
      method: 'POST',
      url: '/api/customers',
      payload: { name: 'Cliente Posterior', phone: '5500000000', creditLimitCents: 10000 },
    });

    // Valid restore succeeds and creates safety backup
    const okRestore = await app.inject({
      method: 'POST',
      url: '/api/backups/restore',
      payload: { filename: restoreSrc.filename, passphrase: 'mi-password' },
    });
    expect(okRestore.statusCode).toBe(200);
    expect(okRestore.json().safetyBackup).toContain('safety-before-restore-');
    expect(fs.existsSync(dbPath)).toBe(true);

    // Verify restored file is valid SQLite containing original customer PII and NOT later row
    const restoredDb = openDatabase({ filePath: dbPath });
    const custRows = restoredDb
      .prepare('SELECT name, phone FROM customers ORDER BY name ASC')
      .all() as Array<{ name: string; phone: string }>;
    expect(custRows).toEqual([{ name: 'Doña Martha', phone: '5511223344' }]);
    restoredDb.close();

    await app.close();
  });
});
