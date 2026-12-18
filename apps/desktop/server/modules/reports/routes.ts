import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import * as XLSX from 'xlsx';
import {
  ReportQuerySchema,
  computeLineTotalCents,
  type PaymentMethod,
  type ProductUnit,
  type ReportQuery,
  type ReportSummary,
} from '@mtventas/shared';

function buildDateFilter(query: ReportQuery): { where: string; params: unknown[] } {
  const fromIso = `${query.from}T00:00:00.000Z`;
  const toIso = `${query.to}T23:59:59.999Z`;
  const conditions = [
    "s.status = 'completada'",
    's.created_at >= ?',
    's.created_at <= ?',
  ];
  const params: unknown[] = [fromIso, toIso];

  if (query.terminalId) {
    conditions.push('s.terminal_id = ?');
    params.push(query.terminalId);
  }
  if (query.userId) {
    conditions.push('s.user_id = ?');
    params.push(query.userId);
  }

  return { where: `WHERE ${conditions.join(' AND ')}`, params };
}

export function computeReportSummary(db: Database.Database, query: ReportQuery): ReportSummary {
  const { where, params } = buildDateFilter(query);

  const totalsRow = db
    .prepare(
      `
      SELECT COUNT(*) AS tickets_count, COALESCE(SUM(s.total_cents), 0) AS sales_total_cents
      FROM sales s
      ${where}
    `,
    )
    .get(...params) as { tickets_count: number; sales_total_cents: number };

  const itemRows = db
    .prepare(
      `
      SELECT si.name, si.unit, si.quantity_milli, si.unit_cost_cents, si.line_total_cents
      FROM sale_items si
      JOIN sales s ON s.id = si.sale_id
      ${where}
    `,
    )
    .all(...params) as Array<{
    name: string;
    unit: ProductUnit;
    quantity_milli: number;
    unit_cost_cents: number;
    line_total_cents: number;
  }>;

  let costTotalCents = 0;
  const productMap = new Map<
    string,
    { name: string; unit: ProductUnit; quantityMilli: number; revenueCents: number; costCents: number }
  >();

  for (const row of itemRows) {
    const itemCost = computeLineTotalCents(row.quantity_milli, row.unit_cost_cents);
    costTotalCents += itemCost;
    const key = `${row.name}|${row.unit}`;
    const existing = productMap.get(key);
    if (existing) {
      existing.quantityMilli += row.quantity_milli;
      existing.revenueCents += row.line_total_cents;
      existing.costCents += itemCost;
    } else {
      productMap.set(key, {
        name: row.name,
        unit: row.unit,
        quantityMilli: row.quantity_milli,
        revenueCents: row.line_total_cents,
        costCents: itemCost,
      });
    }
  }

  const topProducts = [...productMap.values()]
    .map((p) => ({
      name: p.name,
      unit: p.unit,
      quantityMilli: p.quantityMilli,
      revenueCents: p.revenueCents,
      profitCents: p.revenueCents - p.costCents,
    }))
    .sort((a, b) => b.revenueCents - a.revenueCents)
    .slice(0, 15);

  const byDayRows = db
    .prepare(
      `
      SELECT substr(s.created_at, 1, 10) AS day,
             COALESCE(SUM(s.total_cents), 0) AS total_cents,
             COUNT(*) AS tickets_count
      FROM sales s
      ${where}
      GROUP BY day
      ORDER BY day ASC
    `,
    )
    .all(...params) as Array<{ day: string; total_cents: number; tickets_count: number }>;

  const byMethodRows = db
    .prepare(
      `
      SELECT p.method, COALESCE(SUM(p.amount_cents), 0) AS total_cents, COUNT(DISTINCT s.id) AS tickets_count
      FROM sales s
      JOIN payments p ON p.sale_id = s.id
      ${where}
      GROUP BY p.method
      ORDER BY total_cents DESC
    `,
    )
    .all(...params) as Array<{ method: PaymentMethod; total_cents: number; tickets_count: number }>;

  const customersWithBalanceRows = db
    .prepare(
      `
      SELECT id, name, phone, balance_cents, credit_limit_cents
      FROM customers
      WHERE active = 1 AND balance_cents > 0
      ORDER BY balance_cents DESC
    `,
    )
    .all() as Array<{
    id: string;
    name: string;
    phone: string | null;
    balance_cents: number;
    credit_limit_cents: number;
  }>;

  const salesTotalCents = totalsRow.sales_total_cents;
  const ticketsCount = totalsRow.tickets_count;
  const averageTicketCents =
    ticketsCount > 0 ? Math.round(salesTotalCents / ticketsCount) : 0;
  const profitCents = salesTotalCents - costTotalCents;
  const totalReceivableCents = customersWithBalanceRows.reduce(
    (sum, c) => sum + c.balance_cents,
    0,
  );

  return {
    from: query.from,
    to: query.to,
    salesTotalCents,
    costTotalCents,
    profitCents,
    ticketsCount,
    averageTicketCents,
    byDay: byDayRows.map((d) => ({
      date: d.day,
      totalCents: d.total_cents,
      ticketsCount: d.tickets_count,
    })),
    byPaymentMethod: byMethodRows.map((m) => ({
      method: m.method,
      totalCents: m.total_cents,
      ticketsCount: m.tickets_count,
    })),
    topProducts,
    customersWithBalance: customersWithBalanceRows.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      balanceCents: c.balance_cents,
      creditLimitCents: c.credit_limit_cents,
    })),
    totalReceivableCents,
  };
}

export function registerReportRoutes(app: FastifyInstance, db: Database.Database): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    '/api/reports/summary',
    { schema: { querystring: ReportQuerySchema } },
    async (req) => computeReportSummary(db, req.query),
  );

  typed.get(
    '/api/reports/export',
    { schema: { querystring: ReportQuerySchema } },
    async (req, reply) => {
      const summary = computeReportSummary(db, req.query);
      const wb = XLSX.utils.book_new();

      const kpiSheet = XLSX.utils.json_to_sheet([
        { Métrica: 'Periodo', Valor: `${summary.from} — ${summary.to}` },
        { Métrica: 'Ventas totales', Valor: (summary.salesTotalCents / 100).toFixed(2) },
        { Métrica: 'Costo estimado', Valor: (summary.costTotalCents / 100).toFixed(2) },
        { Métrica: 'Ganancia estimada', Valor: (summary.profitCents / 100).toFixed(2) },
        { Métrica: 'Tickets', Valor: summary.ticketsCount },
        { Métrica: 'Ticket promedio', Valor: (summary.averageTicketCents / 100).toFixed(2) },
        { Métrica: 'Por cobrar (Fiado)', Valor: (summary.totalReceivableCents / 100).toFixed(2) },
      ]);
      XLSX.utils.book_append_sheet(wb, kpiSheet, 'Resumen');

      const daySheet = XLSX.utils.json_to_sheet(
        summary.byDay.map((d) => ({
          Fecha: d.date,
          Tickets: d.ticketsCount,
          Ventas: (d.totalCents / 100).toFixed(2),
        })),
      );
      XLSX.utils.book_append_sheet(wb, daySheet, 'Por día');

      const prodSheet = XLSX.utils.json_to_sheet(
        summary.topProducts.map((p) => ({
          Producto: p.name,
          Unidad: p.unit,
          Cantidad: p.quantityMilli / 1000,
          Ingresos: (p.revenueCents / 100).toFixed(2),
          Ganancia: (p.profitCents / 100).toFixed(2),
        })),
      );
      XLSX.utils.book_append_sheet(wb, prodSheet, 'Más vendidos');

      const fiadoSheet = XLSX.utils.json_to_sheet(
        summary.customersWithBalance.map((c) => ({
          Cliente: c.name,
          Teléfono: c.phone ?? '',
          Saldo: (c.balanceCents / 100).toFixed(2),
          Límite: (c.creditLimitCents / 100).toFixed(2),
        })),
      );
      XLSX.utils.book_append_sheet(wb, fiadoSheet, 'Clientes con saldo');

      const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        .header(
          'Content-Disposition',
          `attachment; filename="reporte-mostrador-${summary.from}-${summary.to}.xlsx"`,
        )
        .send(buffer);
    },
  );
}
