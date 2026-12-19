import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  CustomerAbonoRequestSchema,
  CustomerAjusteRequestSchema,
  CustomerCreateSchema,
  CustomerListQuerySchema,
  CustomerUpdateSchema,
  type AbonoMethod,
  type Customer,
  type CustomerMovement,
  type CustomerMovementType,
} from '@mtventas/shared';
import { resolveActiveActor } from '../../lib/actor.js';
import { verifyPin } from '../../lib/crypto.js';

interface CustomerRow {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  credit_limit_cents: number;
  balance_cents: number;
  active: number;
  created_at: string;
  updated_at: string;
}

interface MovementRow {
  id: string;
  customer_id: string;
  type: CustomerMovementType;
  amount_cents: number;
  payment_method: AbonoMethod | null;
  sale_id: string | null;
  cash_session_id: string | null;
  override_by_user_id: string | null;
  note: string | null;
  user_id: string;
  terminal_id: string;
  created_at: string;
}

function mapCustomer(row: CustomerRow): Customer {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    address: row.address,
    creditLimitCents: row.credit_limit_cents,
    balanceCents: row.balance_cents,
    active: row.active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMovement(row: MovementRow): CustomerMovement {
  return {
    id: row.id,
    customerId: row.customer_id,
    type: row.type,
    amountCents: row.amount_cents,
    paymentMethod: row.payment_method,
    saleId: row.sale_id,
    cashSessionId: row.cash_session_id,
    overrideByUserId: row.override_by_user_id,
    note: row.note,
    userId: row.user_id,
    terminalId: row.terminal_id,
    createdAt: row.created_at,
  };
}

function loadDetail(db: Database.Database, customerId: string) {
  const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId) as
    | CustomerRow
    | undefined;
  if (!row) return null;
  const movements = db
    .prepare(
      'SELECT * FROM customer_movements WHERE customer_id = ? ORDER BY created_at DESC LIMIT 200',
    )
    .all(customerId) as MovementRow[];
  return { customer: mapCustomer(row), movements: movements.map(mapMovement) };
}

function verifyAdminPin(db: Database.Database, pin: string): string | null {
  const admins = db
    .prepare("SELECT id, pin_hash FROM users WHERE role = 'admin' AND active = 1")
    .all() as Array<{ id: string; pin_hash: string }>;
  for (const admin of admins) {
    if (verifyPin(pin, admin.pin_hash)) return admin.id;
  }
  return null;
}

export function registerCustomerRoutes(app: FastifyInstance, db: Database.Database): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    '/api/customers',
    { schema: { querystring: CustomerListQuerySchema } },
    async (req) => {
      const conditions = ['active = 1'];
      const params: unknown[] = [];

      const search = req.query.search?.trim();
      if (search) {
        conditions.push("(name LIKE ? OR COALESCE(phone, '') LIKE ?)");
        params.push(`%${search}%`, `%${search}%`);
      }

      const filter = req.query.filter ?? 'all';
      if (filter === 'with_balance') {
        conditions.push('balance_cents > 0');
      } else if (filter === 'ok') {
        conditions.push('balance_cents <= 0');
      } else if (filter === 'exceeded') {
        conditions.push('balance_cents > credit_limit_cents');
      }

      const rows = db
        .prepare(
          `SELECT * FROM customers WHERE ${conditions.join(' AND ')} ORDER BY name COLLATE NOCASE ASC LIMIT 200`,
        )
        .all(...params) as CustomerRow[];

      return rows.map(mapCustomer);
    },
  );

  typed.get(
    '/api/customers/:id',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req, reply) => {
      const detail = loadDetail(db, req.params.id);
      if (!detail) {
        return reply.status(404).send({
          error: 'CUSTOMER_NOT_FOUND',
          message: 'Cliente no encontrado',
        });
      }
      return detail;
    },
  );

  typed.post(
    '/api/customers',
    { schema: { body: CustomerCreateSchema } },
    async (req, reply) => {
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO customers (
           id, name, phone, address, credit_limit_cents, balance_cents, active, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)`,
      ).run(
        id,
        req.body.name,
        req.body.phone ?? null,
        req.body.address ?? null,
        req.body.creditLimitCents,
        now,
        now,
      );

      const created = db.prepare('SELECT * FROM customers WHERE id = ?').get(id) as CustomerRow;
      return reply.status(201).send(mapCustomer(created));
    },
  );

  typed.patch(
    '/api/customers/:id',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: CustomerUpdateSchema,
      },
    },
    async (req, reply) => {
      const current = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id) as
        | CustomerRow
        | undefined;
      if (!current) {
        return reply.status(404).send({
          error: 'CUSTOMER_NOT_FOUND',
          message: 'Cliente no encontrado',
        });
      }

      const now = new Date().toISOString();
      // Note: balance_cents is NEVER directly editable; it only changes via customer_movements
      db.prepare(
        `UPDATE customers
         SET name = ?, phone = ?, address = ?, credit_limit_cents = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        req.body.name ?? current.name,
        req.body.phone !== undefined ? req.body.phone : current.phone,
        req.body.address !== undefined ? req.body.address : current.address,
        req.body.creditLimitCents ?? current.credit_limit_cents,
        now,
        req.params.id,
      );

      const updated = db
        .prepare('SELECT * FROM customers WHERE id = ?')
        .get(req.params.id) as CustomerRow;
      return mapCustomer(updated);
    },
  );

  typed.post(
    '/api/customers/:id/deactivate',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req, reply) => {
      const current = db.prepare('SELECT id FROM customers WHERE id = ?').get(req.params.id) as
        | { id: string }
        | undefined;
      if (!current) {
        return reply.status(404).send({
          error: 'CUSTOMER_NOT_FOUND',
          message: 'Cliente no encontrado',
        });
      }
      // Customers are always deactivated, never hard-deleted
      db.prepare('UPDATE customers SET active = 0, updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        req.params.id,
      );
      const updated = db
        .prepare('SELECT * FROM customers WHERE id = ?')
        .get(req.params.id) as CustomerRow;
      return mapCustomer(updated);
    },
  );

  typed.post(
    '/api/customers/:id/abonos',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: CustomerAbonoRequestSchema,
      },
    },
    async (req, reply) => {
      const actor = resolveActiveActor(db, req.terminalId, req.userId);
      const now = new Date().toISOString();

      const tx = db.transaction(() => {
        const customer = db
          .prepare('SELECT id, balance_cents, active FROM customers WHERE id = ?')
          .get(req.params.id) as { id: string; balance_cents: number; active: number } | undefined;

        if (!customer || customer.active !== 1) {
          throw Object.assign(new Error('Cliente no encontrado o inactivo'), {
            statusCode: 404,
            code: 'CUSTOMER_NOT_FOUND',
          });
        }

        // Rule: abono cannot exceed current balance unless type is "ajuste" by an admin
        if (req.body.amountCents > customer.balance_cents) {
          throw Object.assign(
            new Error('El abono no puede ser mayor al saldo actual del cliente'),
            { statusCode: 400, code: 'ABONO_EXCEEDS_BALANCE' },
          );
        }

        let cashSessionId = req.body.cashSessionId ?? null;
        if (!cashSessionId) {
          const openSession = db
            .prepare(
              'SELECT id FROM cash_sessions WHERE terminal_id = ? AND closed_at IS NULL ORDER BY opened_at DESC LIMIT 1',
            )
            .get(actor.terminalId) as { id: string } | undefined;
          cashSessionId = openSession?.id ?? null;
        }

        db.prepare(
          `INSERT INTO customer_movements (
             id, customer_id, type, amount_cents, payment_method, sale_id,
             cash_session_id, override_by_user_id, note, user_id, terminal_id, created_at
           ) VALUES (?, ?, 'abono', ?, ?, NULL, ?, NULL, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          customer.id,
          -req.body.amountCents,
          req.body.paymentMethod,
          cashSessionId,
          req.body.note ?? `Abono (${req.body.paymentMethod})`,
          actor.userId,
          actor.terminalId,
          now,
        );

        db.prepare(
          'UPDATE customers SET balance_cents = balance_cents - ?, updated_at = ? WHERE id = ?',
        ).run(req.body.amountCents, now, customer.id);
      });

      tx.immediate();
      return reply.status(201).send(loadDetail(db, req.params.id));
    },
  );

  typed.post(
    '/api/customers/:id/ajustes',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: CustomerAjusteRequestSchema,
      },
    },
    async (req, reply) => {
      const actor = resolveActiveActor(db, req.terminalId, req.userId);
      const adminId = verifyAdminPin(db, req.body.adminPin);
      if (!adminId) {
        return reply.status(403).send({
          error: 'INVALID_ADMIN_PIN',
          message: 'PIN de administrador inválido',
        });
      }
      const now = new Date().toISOString();

      const tx = db.transaction(() => {
        const customer = db
          .prepare('SELECT id FROM customers WHERE id = ?')
          .get(req.params.id) as { id: string } | undefined;
        if (!customer) {
          throw Object.assign(new Error('Cliente no encontrado'), {
            statusCode: 404,
            code: 'CUSTOMER_NOT_FOUND',
          });
        }

        db.prepare(
          `INSERT INTO customer_movements (
             id, customer_id, type, amount_cents, payment_method, sale_id,
             cash_session_id, override_by_user_id, note, user_id, terminal_id, created_at
           ) VALUES (?, ?, 'ajuste', ?, NULL, NULL, NULL, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          customer.id,
          req.body.amountCents,
          adminId,
          req.body.note,
          actor.userId,
          actor.terminalId,
          now,
        );

        db.prepare(
          'UPDATE customers SET balance_cents = balance_cents + ?, updated_at = ? WHERE id = ?',
        ).run(req.body.amountCents, now, customer.id);
      });

      tx.immediate();
      return reply.status(201).send(loadDetail(db, req.params.id));
    },
  );
}
