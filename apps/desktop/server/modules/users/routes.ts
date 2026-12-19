import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  PinLoginRequestSchema,
  UserCreateSchema,
  UserUpdateSchema,
  type UserRole,
  type UserSummary,
} from '@mtventas/shared';
import { hashPin, verifyPin } from '../../lib/crypto.js';
import { createUserSession, deleteUserSession } from '../../lib/user-sessions.js';

interface UserRow {
  id: string;
  name: string;
  pin_hash: string;
  role: UserRole;
  active: number;
  created_at: string;
}

function mapUser(r: UserRow): UserSummary {
  return {
    id: r.id,
    name: r.name,
    role: r.role,
    active: r.active === 1,
    createdAt: r.created_at,
  };
}

export function registerUserRoutes(app: FastifyInstance, db: Database.Database): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get('/api/users', async () => {
    const rows = db
      .prepare('SELECT id, name, pin_hash, role, active, created_at FROM users ORDER BY created_at ASC')
      .all() as UserRow[];
    return rows.map(mapUser);
  });

  typed.post(
    '/api/users',
    { schema: { body: UserCreateSchema } },
    async (req, reply) => {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const pinHash = hashPin(req.body.pin);

      db.prepare(
        `INSERT INTO users (id, name, pin_hash, role, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
      ).run(id, req.body.name, pinHash, req.body.role, now, now);

      const created = db
        .prepare('SELECT id, name, pin_hash, role, active, created_at FROM users WHERE id = ?')
        .get(id) as UserRow;
      return reply.status(201).send(mapUser(created));
    },
  );

  typed.patch(
    '/api/users/:id',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: UserUpdateSchema,
      },
    },
    async (req, reply) => {
      const current = db
        .prepare('SELECT id, name, pin_hash, role, active, created_at FROM users WHERE id = ?')
        .get(req.params.id) as UserRow | undefined;

      if (!current) {
        return reply.status(404).send({
          error: 'USER_NOT_FOUND',
          message: 'Usuario no encontrado',
        });
      }

      const nextRole = req.body.role ?? current.role;
      const nextActive =
        req.body.active !== undefined ? (req.body.active ? 1 : 0) : current.active;

      // Prevent removing or deactivating the last active administrator
      if (current.role === 'admin' && current.active === 1 && (nextRole !== 'admin' || nextActive === 0)) {
        const otherAdmins = db
          .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND active = 1 AND id != ?")
          .get(current.id) as { cnt: number };
        if (otherAdmins.cnt === 0) {
          return reply.status(409).send({
            error: 'LAST_ADMIN_REQUIRED',
            message: 'Debe existir al menos un administrador activo',
          });
        }
      }

      const nextName = req.body.name ?? current.name;
      const nextPinHash = req.body.pin ? hashPin(req.body.pin) : current.pin_hash;
      const now = new Date().toISOString();

      db.prepare(
        'UPDATE users SET name = ?, pin_hash = ?, role = ?, active = ?, updated_at = ? WHERE id = ?',
      ).run(nextName, nextPinHash, nextRole, nextActive, now, current.id);

      const updated = db
        .prepare('SELECT id, name, pin_hash, role, active, created_at FROM users WHERE id = ?')
        .get(current.id) as UserRow;
      return mapUser(updated);
    },
  );

  typed.post(
    '/api/auth/pin-login',
    { schema: { body: PinLoginRequestSchema } },
    async (req, reply) => {
      const users = db
        .prepare('SELECT id, name, pin_hash, role, active, created_at FROM users WHERE active = 1')
        .all() as UserRow[];

      for (const user of users) {
        if (verifyPin(req.body.pin, user.pin_hash)) {
          const sessionToken = createUserSession({
            id: user.id,
            role: user.role,
            name: user.name,
          });
          return { ...mapUser(user), sessionToken };
        }
      }

      return reply.status(401).send({
        error: 'INVALID_PIN',
        message: 'PIN incorrecto o usuario inactivo',
      });
    },
  );

  typed.get('/api/auth/me', async (req, reply) => {
    if (!req.userId) {
      return reply.status(401).send({
        error: 'USER_SESSION_INVALID',
        message: 'No hay sesión de usuario activa',
      });
    }
    const user = db
      .prepare('SELECT id, name, pin_hash, role, active, created_at FROM users WHERE id = ? AND active = 1')
      .get(req.userId) as UserRow | undefined;
    if (!user) {
      return reply.status(401).send({
        error: 'USER_SESSION_INVALID',
        message: 'Usuario inactivo o no encontrado',
      });
    }
    return mapUser(user);
  });

  typed.post('/api/auth/logout', async (req) => {
    const rawHeader = req.headers['x-user-token'];
    if (typeof rawHeader === 'string' && rawHeader.trim().length > 0) {
      deleteUserSession(rawHeader.trim());
    }
    return { ok: true };
  });
}
