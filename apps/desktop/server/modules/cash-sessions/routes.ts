import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import {
  CashMovementCreateSchema,
  CloseCashSessionRequestSchema,
  ExpenseCreateSchema,
  OpenCashSessionRequestSchema,
  type CashSessionSummary,
  type PaymentMethod,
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
  counted_cash_cents: number | null;
  expected_cash_cents: number | null;
  difference_cents: number | null;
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

function mapClosedSession(row: CashSessionRow) {
  return {
    ...mapSession(row),
    countedCashCents: row.counted_cash_cents,
    expectedCashCents: row.expected_cash_cents,
    differenceCents: row.difference_cents,
  };
}

const SELECT_SESSION_SQL = `
  SELECT cs.id, cs.terminal_id, t.code AS terminal_code,
         cs.user_id, u.name AS user_name,
         cs.opened_at, cs.closed_at, cs.opening_float_cents,
         cs.counted_cash_cents, cs.expected_cash_cents, cs.difference_cents, cs.notes
  FROM cash_sessions cs
  JOIN terminals t ON t.id = cs.terminal_id
  JOIN users u ON u.id = cs.user_id
`;

export function computeSessionSummary(
  db: Database.Database,
  sessionRow: CashSessionRow,
): CashSessionSummary {
  const salesAgg = db
    .prepare(
      `
      SELECT p.method, COALESCE(SUM(p.amount_cents), 0) AS total_cents, COUNT(DISTINCT s.id) AS cnt
      FROM sales s
      JOIN payments p ON p.sale_id = s.id
      WHERE s.cash_session_id = ? AND s.status = 'completada'
      GROUP BY p.method
    `,
    )
    .all(sessionRow.id) as Array<{ method: PaymentMethod; total_cents: number; cnt: number }>;

  let cashSalesCents = 0;
  let cardSalesCents = 0;
  let transferSalesCents = 0;
  let fiadoSalesCents = 0;
  let salesCount = 0;

  for (const row of salesAgg) {
    salesCount += row.cnt;
    if (row.method === 'efectivo') cashSalesCents = row.total_cents;
    else if (row.method === 'tarjeta') cardSalesCents = row.total_cents;
    else if (row.method === 'transferencia') transferSalesCents = row.total_cents;
    else if (row.method === 'fiado') fiadoSalesCents = row.total_cents;
  }

  // Only efectivo abonos increase expected cash in drawer (abono amount_cents is negative in ledger)
  const abonosAgg = db
    .prepare(
      `
      SELECT payment_method, COALESCE(SUM(ABS(amount_cents)), 0) AS total_cents
      FROM customer_movements
      WHERE cash_session_id = ? AND type = 'abono'
      GROUP BY payment_method
    `,
    )
    .all(sessionRow.id) as Array<{ payment_method: string | null; total_cents: number }>;

  let cashAbonosCents = 0;
  let nonCashAbonosCents = 0;
  for (const row of abonosAgg) {
    if (row.payment_method === 'efectivo') cashAbonosCents += row.total_cents;
    else nonCashAbonosCents += row.total_cents;
  }

  const movements = db
    .prepare(
      `SELECT id, cash_session_id, type, amount_cents, reason, created_at
       FROM cash_movements WHERE cash_session_id = ? ORDER BY created_at DESC`,
    )
    .all(sessionRow.id) as Array<{
    id: string;
    cash_session_id: string;
    type: 'ingreso' | 'retiro';
    amount_cents: number;
    reason: string;
    created_at: string;
  }>;

  let ingresosCents = 0;
  let retirosCents = 0;
  for (const m of movements) {
    if (m.type === 'ingreso') ingresosCents += m.amount_cents;
    else retirosCents += m.amount_cents;
  }

  const expenses = db
    .prepare(
      `SELECT id, cash_session_id, amount_cents, category, reason, created_at
       FROM expenses WHERE cash_session_id = ? ORDER BY created_at DESC`,
    )
    .all(sessionRow.id) as Array<{
    id: string;
    cash_session_id: string;
    amount_cents: number;
    category: string;
    reason: string;
    created_at: string;
  }>;

  const expensesCents = expenses.reduce((sum, e) => sum + e.amount_cents, 0);

  // Fiado sales do NOT count as money received; only cash abonos increase expected cash
  const expectedCashCents =
    sessionRow.opening_float_cents +
    cashSalesCents +
    cashAbonosCents +
    ingresosCents -
    retirosCents -
    expensesCents;

  return {
    session: mapSession(sessionRow),
    salesCount,
    openingFloatCents: sessionRow.opening_float_cents,
    cashSalesCents,
    cardSalesCents,
    transferSalesCents,
    fiadoSalesCents,
    cashAbonosCents,
    nonCashAbonosCents,
    ingresosCents,
    retirosCents,
    expensesCents,
    expectedCashCents,
    movements: movements.map((m) => ({
      id: m.id,
      cashSessionId: m.cash_session_id,
      type: m.type,
      amountCents: m.amount_cents,
      reason: m.reason,
      createdAt: m.created_at,
    })),
    expenses: expenses.map((e) => ({
      id: e.id,
      cashSessionId: e.cash_session_id,
      amountCents: e.amount_cents,
      category: e.category,
      reason: e.reason,
      createdAt: e.created_at,
    })),
  };
}

export function registerCashSessionRoutes(app: FastifyInstance, db: Database.Database): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get('/api/cash-sessions/current', async (req) => {
    const actor = resolveActiveActor(db, req.terminalId, req.userId);
    const row = db
      .prepare(
        `${SELECT_SESSION_SQL} WHERE cs.terminal_id = ? AND cs.closed_at IS NULL ORDER BY cs.opened_at DESC LIMIT 1`,
      )
      .get(actor.terminalId) as CashSessionRow | undefined;

    return row ? mapSession(row) : null;
  });

  typed.get('/api/cash-sessions/current/summary', async (req) => {
    const actor = resolveActiveActor(db, req.terminalId, req.userId);
    const row = db
      .prepare(
        `${SELECT_SESSION_SQL} WHERE cs.terminal_id = ? AND cs.closed_at IS NULL ORDER BY cs.opened_at DESC LIMIT 1`,
      )
      .get(actor.terminalId) as CashSessionRow | undefined;

    return row ? computeSessionSummary(db, row) : null;
  });

  typed.get('/api/cash-sessions/history', async (req) => {
    const actor = resolveActiveActor(db, req.terminalId, req.userId);
    const rows = db
      .prepare(
        `${SELECT_SESSION_SQL} WHERE cs.terminal_id = ? AND cs.closed_at IS NOT NULL ORDER BY cs.closed_at DESC LIMIT 30`,
      )
      .all(actor.terminalId) as CashSessionRow[];
    return rows.map(mapClosedSession);
  });

  typed.post(
    '/api/cash-sessions/open',
    { schema: { body: OpenCashSessionRequestSchema } },
    async (req, reply) => {
      const actor = resolveActiveActor(db, req.terminalId, req.userId);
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
      ).run(
        id,
        actor.terminalId,
        actor.userId,
        now,
        req.body.openingFloatCents,
        req.body.notes ?? null,
      );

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
        .prepare(`${SELECT_SESSION_SQL} WHERE cs.id = ?`)
        .get(id) as CashSessionRow;

      return reply.status(201).send(mapSession(created));
    },
  );

  typed.post(
    '/api/cash-sessions/close',
    { schema: { body: CloseCashSessionRequestSchema } },
    async (req, reply) => {
      const actor = resolveActiveActor(db, req.terminalId, req.userId);
      const now = new Date().toISOString();

      const tx = db.transaction(() => {
        const sessionRow = db
          .prepare(`${SELECT_SESSION_SQL} WHERE cs.id = ?`)
          .get(req.body.cashSessionId) as CashSessionRow | undefined;

        if (!sessionRow) {
          throw Object.assign(new Error('Turno no encontrado'), {
            statusCode: 404,
            code: 'SESSION_NOT_FOUND',
          });
        }
        if (sessionRow.closed_at !== null) {
          throw Object.assign(new Error('Este turno ya fue cerrado'), {
            statusCode: 409,
            code: 'SESSION_ALREADY_CLOSED',
          });
        }

        const summary = computeSessionSummary(db, sessionRow);
        const differenceCents = req.body.countedCashCents - summary.expectedCashCents;

        db.prepare(
          `UPDATE cash_sessions
           SET closed_at = ?, counted_cash_cents = ?, expected_cash_cents = ?,
               difference_cents = ?, notes = COALESCE(?, notes)
           WHERE id = ?`,
        ).run(
          now,
          req.body.countedCashCents,
          summary.expectedCashCents,
          differenceCents,
          req.body.notes ?? null,
          sessionRow.id,
        );

        db.prepare(
          `INSERT INTO audit_log (id, action, entity_type, entity_id, user_id, terminal_id, payload_json, created_at)
           VALUES (?, 'cash_session.closed', 'cash_session', ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          sessionRow.id,
          actor.userId,
          actor.terminalId,
          JSON.stringify({
            expectedCashCents: summary.expectedCashCents,
            countedCashCents: req.body.countedCashCents,
            differenceCents,
          }),
          now,
        );
      });

      tx.immediate();

      const closed = db
        .prepare(`${SELECT_SESSION_SQL} WHERE cs.id = ?`)
        .get(req.body.cashSessionId) as CashSessionRow;
      return reply.status(200).send(mapClosedSession(closed));
    },
  );

  typed.post(
    '/api/cash-movements',
    { schema: { body: CashMovementCreateSchema } },
    async (req, reply) => {
      const actor = resolveActiveActor(db, req.terminalId, req.userId);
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

  typed.post(
    '/api/expenses',
    { schema: { body: ExpenseCreateSchema } },
    async (req, reply) => {
      const actor = resolveActiveActor(db, req.terminalId, req.userId);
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
        `INSERT INTO expenses (id, cash_session_id, terminal_id, user_id, amount_cents, category, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        req.body.cashSessionId,
        actor.terminalId,
        actor.userId,
        req.body.amountCents,
        req.body.category,
        req.body.reason,
        now,
      );

      return reply.status(201).send({
        id,
        cashSessionId: req.body.cashSessionId,
        amountCents: req.body.amountCents,
        category: req.body.category,
        reason: req.body.reason,
        createdAt: now,
      });
    },
  );
}
