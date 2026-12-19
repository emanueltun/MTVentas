import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import {
  CompleteSetupRequestSchema,
  type AppMode,
  type UserRole,
} from '@mtventas/shared';
import { hashPin, hashToken } from './lib/crypto.js';
import { isAllowedForCashier } from './lib/rbac.js';
import { deleteUserSession, getUserSession } from './lib/user-sessions.js';
import { registerCategoryRoutes } from './modules/categories/routes.js';
import { registerProductRoutes } from './modules/products/routes.js';
import { registerImportRoutes } from './modules/imports/routes.js';
import { registerCashSessionRoutes } from './modules/cash-sessions/routes.js';
import { registerCustomerRoutes } from './modules/customers/routes.js';
import { registerHeldSaleRoutes } from './modules/held-sales/routes.js';
import { registerInventoryRoutes } from './modules/inventory/routes.js';
import { registerReportRoutes } from './modules/reports/routes.js';
import { registerSaleRoutes } from './modules/sales/routes.js';
import { registerSettingsRoutes } from './modules/settings/routes.js';
import { registerTerminalRoutes } from './modules/terminals/routes.js';
import { registerUserRoutes } from './modules/users/routes.js';
import { registerBackupRoutes } from './modules/backups/routes.js';

declare module 'fastify' {
  interface FastifyRequest {
    terminalId?: string;
    userId?: string;
    userRole?: UserRole;
  }
}

export interface ServerOptions {
  db: Database.Database;
  mode: AppMode;
  version: string;
  port?: number;
  localToken?: string;
  backupsDir?: string | null;
}

function getSetting<T>(db: Database.Database, key: string, fallback: T): T {
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key) as
    | { value_json: string }
    | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

function setSetting(db: Database.Database, key: string, value: unknown, now: string): void {
  db.prepare(
    `INSERT INTO settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
  ).run(key, JSON.stringify(value), now);
}

export async function createServer(options: ServerOptions): Promise<FastifyInstance> {
  const { db, mode, version, port = 47831, localToken, backupsDir = null } = options;

  const app = Fastify({
    logger: false,
    bodyLimit: 50 * 1024 * 1024,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const privateLanOrigins = [
    /^https?:\/\/127\.0\.0\.1(:\d+)?$/,
    /^https?:\/\/localhost(:\d+)?$/,
    /^https?:\/\/10\.\d+\.\d+\.\d+(:\d+)?$/,
    /^https?:\/\/192\.168\.\d+\.\d+(:\d+)?$/,
    /^https?:\/\/172\.(1[6-9]|2\d|3[01])\.\d+\.\d+(:\d+)?$/,
    'null',
  ];

  await app.register(cors, {
    origin:
      mode === 'monocaja'
        ? [/^http:\/\/127\.0\.0\.1/, /^http:\/\/localhost/, 'null']
        : privateLanOrigins,
  });

  app.setErrorHandler((err, _req, reply) => {
    const anyErr = err as {
      statusCode?: number;
      validation?: unknown;
      code?: string;
      message?: string;
      details?: unknown;
    };
    if (anyErr.validation) {
      return reply.status(400).send({
        error: 'VALIDATION_ERROR',
        message: 'Datos inválidos',
        details: anyErr.validation,
      });
    }
    const status = anyErr.statusCode ?? 500;
    return reply.status(status).send({
      error: anyErr.code ?? 'INTERNAL_ERROR',
      message: status >= 500 ? 'Error interno del servidor' : (anyErr.message ?? 'Error'),
      ...(anyErr.details !== undefined ? { details: anyErr.details } : {}),
    });
  });

  // Auth & RBAC hook — runs in onRequest so unauthorized/forbidden requests
  // are rejected before body parsing or schema validation.
  app.addHook('onRequest', async (req, reply) => {
    const publicPaths = ['/api/health', '/api/setup/status', '/api/setup/complete', '/api/pairing/claim'];
    const path = req.url.split('?')[0] ?? req.url;
    if (publicPaths.includes(path)) return;

    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

    if (mode === 'monocaja') {
      // If a localToken is configured, require it strictly
      if (localToken && token !== localToken) {
        return reply.status(401).send({
          error: 'UNAUTHORIZED',
          message: 'Token local inválido',
        });
      }
    } else if (!(localToken && token === localToken)) {
      if (!token) {
        return reply.status(401).send({
          error: 'UNAUTHORIZED',
          message: 'Se requiere autenticación de terminal',
        });
      }
      const hashed = hashToken(token);
      const terminal = db
        .prepare('SELECT id, revoked_at FROM terminals WHERE token_hash = ?')
        .get(hashed) as { id: string; revoked_at: string | null } | undefined;

      if (!terminal || terminal.revoked_at !== null) {
        return reply.status(401).send({
          error: 'TERMINAL_REVOKED',
          message: 'Esta caja no está autorizada o fue revocada',
        });
      }
      req.terminalId = terminal.id;
      db.prepare('UPDATE terminals SET last_seen_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        terminal.id,
      );
    }

    // Allow PIN login/logout even if a previous user session token is stale or revoked
    if (
      (req.method === 'POST' && path === '/api/auth/pin-login') ||
      (req.method === 'POST' && path === '/api/auth/logout')
    ) {
      return;
    }

    const rawUserTokenHeader = req.headers['x-user-token'];
    const userToken =
      typeof rawUserTokenHeader === 'string' && rawUserTokenHeader.trim().length > 0
        ? rawUserTokenHeader.trim()
        : null;

    if (userToken) {
      const session = getUserSession(userToken);
      if (!session) {
        return reply.status(401).send({
          error: 'USER_SESSION_INVALID',
          message: 'Tu sesión expiró. Vuelve a iniciar sesión con tu PIN',
        });
      }

      const user = db
        .prepare('SELECT id, role, active FROM users WHERE id = ?')
        .get(session.userId) as { id: string; role: UserRole; active: number } | undefined;

      if (!user || user.active !== 1) {
        deleteUserSession(userToken);
        return reply.status(401).send({
          error: 'USER_SESSION_INVALID',
          message: 'Usuario inactivo. Vuelve a iniciar sesión con tu PIN',
        });
      }

      req.userId = user.id;
      req.userRole = user.role;

      if (req.userRole === 'cajero' && !isAllowedForCashier(req.method, path)) {
        return reply.status(403).send({
          error: 'FORBIDDEN',
          message: 'Esta acción requiere permisos de administrador',
        });
      }
    }
  });

  app.get('/api/health', async () => {
    const setupCompleted = getSetting<boolean>(db, 'setup.completed', false);
    const terminal = db
      .prepare('SELECT code FROM terminals ORDER BY created_at ASC LIMIT 1')
      .get() as { code: string } | undefined;

    return {
      ok: true,
      app: 'mostrador' as const,
      version,
      mode,
      terminalCode: terminal?.code ?? null,
      setupCompleted,
      timestamp: new Date().toISOString(),
    };
  });

  app.get('/api/setup/status', async () => {
    const setupCompleted = getSetting<boolean>(db, 'setup.completed', false);
    const storeName = getSetting<string>(db, 'store.name', '');
    const terminal = db
      .prepare('SELECT code, name FROM terminals ORDER BY created_at ASC LIMIT 1')
      .get() as { code: string; name: string } | undefined;

    return {
      setupCompleted,
      mode,
      storeName,
      terminalCode: terminal?.code ?? 'C1',
      terminalName: terminal?.name ?? 'Caja Principal',
    };
  });

  app.post(
    '/api/setup/complete',
    {
      schema: {
        body: CompleteSetupRequestSchema,
      },
    },
    async (req, reply) => {
      const alreadyDone = getSetting<boolean>(db, 'setup.completed', false);
      if (alreadyDone) {
        return reply.status(409).send({
          error: 'SETUP_ALREADY_COMPLETED',
          message: 'La configuración inicial ya fue completada',
        });
      }

      const { mode: selectedMode, storeName, terminalName, adminName, adminPin } = req.body;
      const now = new Date().toISOString();
      const terminalId = crypto.randomUUID();
      const adminId = crypto.randomUUID();
      const pinHash = hashPin(adminPin);

      const tx = db.transaction(() => {
        db.prepare(
          `INSERT INTO terminals (id, code, name, mode, token_hash, created_at)
           VALUES (?, 'C1', ?, ?, NULL, ?)`,
        ).run(terminalId, terminalName, selectedMode, now);

        db.prepare('INSERT INTO folio_counters (terminal_id, last_number) VALUES (?, 0)').run(
          terminalId,
        );

        db.prepare(
          `INSERT INTO users (id, name, pin_hash, role, active, created_at, updated_at)
           VALUES (?, ?, ?, 'admin', 1, ?, ?)`,
        ).run(adminId, adminName, pinHash, now, now);

        setSetting(db, 'setup.completed', true, now);
        setSetting(db, 'store.name', storeName, now);
        setSetting(db, 'app.mode', selectedMode, now);
        setSetting(db, 'inventory.allow_negative_stock', false, now);

        db.prepare(
          `INSERT INTO audit_log (id, action, entity_type, entity_id, user_id, terminal_id, payload_json, created_at)
           VALUES (?, 'setup.completed', 'system', ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          terminalId,
          adminId,
          terminalId,
          JSON.stringify({ mode: selectedMode, storeName, terminalName }),
          now,
        );
      });

      tx.immediate();

      return {
        setupCompleted: true,
        mode: selectedMode,
        storeName,
        terminalCode: 'C1',
        terminalName,
      };
    },
  );

  registerCategoryRoutes(app, db);
  registerProductRoutes(app, db);
  registerImportRoutes(app, db, backupsDir);
  registerCashSessionRoutes(app, db);
  registerCustomerRoutes(app, db);
  registerHeldSaleRoutes(app, db);
  registerInventoryRoutes(app, db);
  registerReportRoutes(app, db);
  registerSaleRoutes(app, db);
  registerSettingsRoutes(app, db);
  registerTerminalRoutes(app, db, port);
  registerUserRoutes(app, db);
  registerBackupRoutes(app, db, backupsDir);

  return app;
}
