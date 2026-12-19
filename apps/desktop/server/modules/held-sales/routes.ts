import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { z } from 'zod';
import { HeldSaleCreateSchema, type HeldSale, type HeldSaleItem } from '@mtventas/shared';
import { resolveActiveActor } from '../../lib/actor.js';

interface HeldSaleRow {
  id: string;
  label: string;
  customer_id: string | null;
  items_json: string;
  discount_cents: number;
  created_at: string;
  updated_at: string;
}

function mapHeldSale(row: HeldSaleRow): HeldSale {
  return {
    id: row.id,
    label: row.label,
    customerId: row.customer_id,
    items: JSON.parse(row.items_json) as HeldSaleItem[],
    discountCents: row.discount_cents,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function registerHeldSaleRoutes(app: FastifyInstance, db: Database.Database): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get('/api/held-sales', async (req) => {
    const actor = resolveActiveActor(db, req.terminalId, req.userId);
    const rows = db
      .prepare('SELECT * FROM held_sales WHERE terminal_id = ? ORDER BY created_at DESC')
      .all(actor.terminalId) as HeldSaleRow[];
    return rows.map(mapHeldSale);
  });

  typed.post(
    '/api/held-sales',
    { schema: { body: HeldSaleCreateSchema } },
    async (req, reply) => {
      const actor = resolveActiveActor(db, req.terminalId, req.userId);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO held_sales (
           id, label, terminal_id, user_id, customer_id, items_json, discount_cents, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        req.body.label,
        actor.terminalId,
        actor.userId,
        req.body.customerId ?? null,
        JSON.stringify(req.body.items),
        req.body.discountCents,
        now,
        now,
      );
      const created = db.prepare('SELECT * FROM held_sales WHERE id = ?').get(id) as HeldSaleRow;
      return reply.status(201).send(mapHeldSale(created));
    },
  );

  typed.delete(
    '/api/held-sales/:id',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req, reply) => {
      const info = db.prepare('DELETE FROM held_sales WHERE id = ?').run(req.params.id);
      if (info.changes === 0) {
        return reply.status(404).send({
          error: 'HELD_SALE_NOT_FOUND',
          message: 'Cuenta pendiente no encontrada',
        });
      }
      return { ok: true };
    },
  );
}
