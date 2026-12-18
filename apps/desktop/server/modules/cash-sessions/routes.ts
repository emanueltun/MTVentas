import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import {
  CashMovementCreateSchema,
  OpenCashSessionRequestSchema,
} from '@mtventas/shared';
import { resolveActiveActor } from '../../lib/actor.js';

interface CashSessionRow {
  id: string;
  terminal_id: string;
  terminal_code: string;
  user_id: string;
  user_name: string;
  opened_at: string;
  closed_at: string | null;
  opening_float_cents: number;
  notes: string | null;
}

function mapSession(row: CashSessionRow) {
  return {
    id: row.id,
    terminalId: row.terminal_id,
    terminalCode: row.terminal_code,
    userId: row.user_id,
    userName: row.user_name,
    openedAt: row.opened_at,
    closedAt: row.closed_at,
    openingFloatCents: row.opening_float_cents,
    notes: row.notes,
  };
}

export function registerCashSessionRoutes(app: FastifyInstance, db: Database.Database): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get('/api/cash-sessions/current', async () => {
    const actor = resolveActiveActor(db);
    const row = db
      .prepare(
        `
        SELECT cs.id, cs.terminal_id, t.code AS terminal_code,
               cs.user_id, u.name AS user_name,
               cs.opened_at, cs.closed_at, cs.opening_float_cents, cs.notes
        FROM cash_sessions cs
        JOIN terminals t ON t.id = cs.terminal_id
        JOIN users u ON u.id = cs.user_id
        WHERE cs.terminal_id = ? AND cs.closed_at IS NULL
        ORDER BY cs.opened_at DESC
        LIMIT 1
      `,
      )
      .get(actor.terminalId) as CashSessionRow | undefined;

    return row ? mapSession(row) : null;
  });

  typed.post(
    '/api/cash-sessions/open',
    { schema: { body: OpenCashSessionRequestSchema } },
    async (req, reply) => {
      const actor = resolveActiveActor(db);
      const existing = db
        .prepare(
          'SELECT id FROM cash_sessions WHERE terminal_id = ? AND closed_at IS NULL LIMIT 1',
        )
        .get(actor.terminalId) as { id: string } | undefined;
      if (existing) {
        return reply.status(409).send({
          error: 'SESSION_ALREADY_OPEN',
          message: 'Ya existe un turno abierto en esta caja',
        });
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO cash_sessions (id, terminal_id, user_id, opened_at, opening_float_cents, notes)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, actor.terminalId, actor.userId, now, req.body.openingFloatCents, req.body.notes ?? null);

      db.prepare(
        `INSERT INTO audit_log (id, action, entity_type, entity_id, user_id, terminal_id, payload_json, created_at)
         VALUES (?, 'cash_session.opened', 'cash_session', ?, ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        id,
        actor.userId,
        actor.terminalId,
        JSON.stringify({ openingFloatCents: req.body.openingFloatCents }),
        now,
      );

      const created = db
        .prepare(
          `
          SELECT cs.id, cs.terminal_id, t.code AS terminal_code,
                 cs.user_id, u.name AS user_name,
                 cs.opened_at, cs.closed_at, cs.opening_float_cents, cs.notes
          FROM cash_sessions cs
          JOIN terminals t ON t.id = cs.terminal_id
          JOIN users u ON u.id = cs.user_id
          WHERE cs.id = ?
        `,
        )
        .get(id) as CashSessionRow;

      return reply.status(201).send(mapSession(created));
    },
  );

  typed.post(
    '/api/cash-movements',
    { schema: { body: CashMovementCreateSchema } },
    async (req, reply) => {
      const actor = resolveActiveActor(db);
      const session = db
        .prepare('SELECT id, closed_at FROM cash_sessions WHERE id = ?')
        .get(req.body.cashSessionId) as { id: string; closed_at: string | null } | undefined;
      if (!session || session.closed_at !== null) {
        return reply.status(409).send({
          error: 'SESSION_CLOSED',
          message: 'El turno de caja no está abierto',
        });
      }

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO cash_movements (id, cash_session_id, terminal_id, user_id, type, amount_cents, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        req.body.cashSessionId,
        actor.terminalId,
        actor.userId,
        req.body.type,
        req.body.amountCents,
        req.body.reason,
        now,
      );

      return reply.status(201).send({
        id,
        cashSessionId: req.body.cashSessionId,
        type: req.body.type,
        amountCents: req.body.amountCents,
        reason: req.body.reason,
        createdAt: now,
      });
    },
  );
}
