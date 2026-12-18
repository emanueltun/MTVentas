import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { z } from 'zod';
import { CustomerCreateSchema, type Customer } from '@mtventas/shared';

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

export function registerCustomerRoutes(app: FastifyInstance, db: Database.Database): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    '/api/customers',
    {
      schema: {
        querystring: z.object({
          search: z.string().optional(),
        }),
      },
    },
    async (req) => {
      const search = req.query.search?.trim();
      const rows = (
        search
          ? db
              .prepare(
                `SELECT * FROM customers
                 WHERE active = 1 AND (name LIKE ? OR COALESCE(phone, '') LIKE ?)
                 ORDER BY name COLLATE NOCASE ASC LIMIT 100`,
              )
              .all(`%${search}%`, `%${search}%`)
          : db
              .prepare('SELECT * FROM customers WHERE active = 1 ORDER BY name COLLATE NOCASE ASC LIMIT 100')
              .all()
      ) as CustomerRow[];

      return rows.map(mapCustomer);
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
}
