import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  CancelSaleRequestSchema,
  CreateSaleRequestSchema,
  SaleListQuerySchema,
  computeLineTotalCents,
  computeTaxBreakdownCents,
  type PaymentMethod,
  type ProductUnit,
  type SaleResponse,
  type SaleStatus,
} from '@mtventas/shared';
import { resolveActiveActor } from '../../lib/actor.js';
import { verifyPin } from '../../lib/crypto.js';
import { getStoreProfile } from '../settings/routes.js';

interface SaleRow {
  id: string;
  folio: string;
  terminal_id: string;
  terminal_code: string;
  cash_session_id: string;
  user_id: string;
  cashier_name: string;
  customer_id: string | null;
  customer_name: string | null;
  status: SaleStatus;
  subtotal_cents: number;
  discount_cents: number;
  tax_cents: number;
  tax_rate_bps: number;
  tax_included: number;
  total_cents: number;
  created_at: string;
  cancelled_at: string | null;
  cancel_reason: string | null;
}

interface SaleItemRow {
  id: string;
  product_id: string | null;
  barcode: string;
  name: string;
  unit: ProductUnit;
  quantity_milli: number;
  unit_price_cents: number;
  unit_cost_cents: number;
  discount_cents: number;
  line_total_cents: number;
}

interface PaymentRow {
  id: string;
  method: PaymentMethod;
  amount_cents: number;
  received_cents: number;
  change_cents: number;
  reference: string | null;
}

function loadSaleResponse(db: Database.Database, saleId: string, idempotentReplay = false): SaleResponse {
  const sale = db
    .prepare(
      `SELECT s.id, s.folio, s.terminal_id, t.code AS terminal_code,
              s.cash_session_id, s.user_id, u.name AS cashier_name,
              s.customer_id, c.name AS customer_name, s.status,
              s.subtotal_cents, s.discount_cents, s.tax_cents, s.tax_rate_bps, s.tax_included,
              s.total_cents, s.created_at, s.cancelled_at, s.cancel_reason
       FROM sales s
       JOIN terminals t ON t.id = s.terminal_id
       JOIN users u ON u.id = s.user_id
       LEFT JOIN customers c ON c.id = s.customer_id
       WHERE s.id = ?`,
    )
    .get(saleId) as SaleRow;

  const items = db
    .prepare('SELECT * FROM sale_items WHERE sale_id = ?')
    .all(saleId) as SaleItemRow[];
  const payment = db
    .prepare('SELECT * FROM payments WHERE sale_id = ? LIMIT 1')
    .get(saleId) as PaymentRow;

  return {
    id: sale.id,
    folio: sale.folio,
    terminalId: sale.terminal_id,
    terminalCode: sale.terminal_code,
    cashSessionId: sale.cash_session_id,
    userId: sale.user_id,
    cashierName: sale.cashier_name,
    customerId: sale.customer_id,
    customerName: sale.customer_name ?? null,
    status: sale.status,
    subtotalCents: sale.subtotal_cents,
    discountCents: sale.discount_cents,
    taxCents: sale.tax_cents ?? 0,
    taxRateBps: sale.tax_rate_bps ?? 0,
    taxIncluded: (sale.tax_included ?? 1) === 1,
    totalCents: sale.total_cents,
    createdAt: sale.created_at,
    cancelledAt: sale.cancelled_at,
    cancelReason: sale.cancel_reason,
    items: items.map((it) => ({
      id: it.id,
      productId: it.product_id,
      barcode: it.barcode,
      name: it.name,
      unit: it.unit,
      quantityMilli: it.quantity_milli,
      unitPriceCents: it.unit_price_cents,
      unitCostCents: it.unit_cost_cents,
      discountCents: it.discount_cents,
      lineTotalCents: it.line_total_cents,
    })),
    payment: {
      id: payment.id,
      method: payment.method,
      amountCents: payment.amount_cents,
      receivedCents: payment.received_cents,
      changeCents: payment.change_cents,
      reference: payment.reference,
    },
    ...(idempotentReplay ? { idempotentReplay: true } : {}),
  };
}

function getAllowNegativeStock(db: Database.Database): boolean {
  const row = db
    .prepare("SELECT value_json FROM settings WHERE key = 'inventory.allow_negative_stock'")
    .get() as { value_json: string } | undefined;
  if (!row) return false;
  try {
    return Boolean(JSON.parse(row.value_json));
  } catch {
    return false;
  }
}

function verifyAdminPin(db: Database.Database, pin: string): string | null {
  const admins = db
    .prepare("SELECT id, pin_hash FROM users WHERE role = 'admin' AND active = 1")
    .all() as Array<{ id: string; pin_hash: string }>;
  for (const admin of admins) {
    if (verifyPin(pin, admin.pin_hash)) {
      return admin.id;
    }
  }
  return null;
}

export function registerSaleRoutes(app: FastifyInstance, db: Database.Database): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    '/api/sales',
    { schema: { querystring: SaleListQuerySchema } },
    async (req) => {
      const q = req.query;
      const conditions: string[] = [];
      const params: unknown[] = [];

      // Cashiers can only browse their own tickets
      if (req.userRole === 'cajero' && req.userId) {
        conditions.push('s.user_id = ?');
        params.push(req.userId);
      }

      if (q.search && q.search.trim()) {
        const like = `%${q.search.trim()}%`;
        conditions.push('(s.folio LIKE ? OR COALESCE(c.name, \'\') LIKE ? OR u.name LIKE ?)');
        params.push(like, like, like);
      }
      if (q.from) {
        conditions.push('substr(s.created_at, 1, 10) >= ?');
        params.push(q.from);
      }
      if (q.to) {
        conditions.push('substr(s.created_at, 1, 10) <= ?');
        params.push(q.to);
      }
      if (q.status && q.status !== 'all') {
        conditions.push('s.status = ?');
        params.push(q.status);
      }
      if (q.method && q.method !== 'all') {
        conditions.push('p.method = ?');
        params.push(q.method);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const limit = q.limit ?? 150;

      const rows = db
        .prepare(
          `SELECT s.id, s.folio, t.code AS terminal_code, u.name AS cashier_name,
                  c.name AS customer_name, s.status, p.method AS payment_method,
                  (SELECT COUNT(*) FROM sale_items si WHERE si.sale_id = s.id) AS item_count,
                  s.subtotal_cents, s.discount_cents, s.tax_cents, s.tax_rate_bps,
                  s.total_cents, s.created_at
           FROM sales s
           JOIN terminals t ON t.id = s.terminal_id
           JOIN users u ON u.id = s.user_id
           LEFT JOIN customers c ON c.id = s.customer_id
           JOIN payments p ON p.sale_id = s.id
           ${where}
           ORDER BY s.created_at DESC
           LIMIT ?`,
        )
        .all(...params, limit) as Array<{
        id: string;
        folio: string;
        terminal_code: string;
        cashier_name: string;
        customer_name: string | null;
        status: SaleStatus;
        payment_method: PaymentMethod;
        item_count: number;
        subtotal_cents: number;
        discount_cents: number;
        tax_cents: number;
        tax_rate_bps: number;
        total_cents: number;
        created_at: string;
      }>;

      const items = rows.map((r) => ({
        id: r.id,
        folio: r.folio,
        terminalCode: r.terminal_code,
        cashierName: r.cashier_name,
        customerName: r.customer_name,
        status: r.status,
        paymentMethod: r.payment_method,
        itemCount: Number(r.item_count),
        subtotalCents: r.subtotal_cents,
        discountCents: r.discount_cents,
        taxCents: r.tax_cents ?? 0,
        taxRateBps: r.tax_rate_bps ?? 0,
        totalCents: r.total_cents,
        createdAt: r.created_at,
      }));

      let completedCount = 0;
      let cancelledCount = 0;
      let totalCents = 0;
      let taxCents = 0;
      for (const item of items) {
        if (item.status === 'completada') {
          completedCount += 1;
          totalCents += item.totalCents;
          taxCents += item.taxCents;
        } else {
          cancelledCount += 1;
        }
      }

      return {
        items,
        summary: {
          count: items.length,
          completedCount,
          cancelledCount,
          totalCents,
          taxCents,
        },
      };
    },
  );

  typed.get(
    '/api/sales/:id',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req, reply) => {
      const exists = db
        .prepare('SELECT id, user_id FROM sales WHERE id = ?')
        .get(req.params.id) as { id: string; user_id: string } | undefined;
      if (!exists) {
        return reply.status(404).send({
          error: 'SALE_NOT_FOUND',
          message: 'Ticket no encontrado',
        });
      }
      if (req.userRole === 'cajero' && req.userId && exists.user_id !== req.userId) {
        return reply.status(403).send({
          error: 'FORBIDDEN',
          message: 'Solo puedes consultar tus propios tickets',
        });
      }
      return loadSaleResponse(db, exists.id);
    },
  );

  typed.post(
    '/api/sales',
    { schema: { body: CreateSaleRequestSchema } },
    async (req, reply) => {
      // Idempotency: if sale UUID already exists, return it cleanly without double-charging
      const existingSale = db
        .prepare('SELECT id FROM sales WHERE id = ?')
        .get(req.body.id) as { id: string } | undefined;
      if (existingSale) {
        return reply.status(200).send(loadSaleResponse(db, existingSale.id, true));
      }

      const actor = resolveActiveActor(db, req.terminalId, req.userId);
      const allowNegativeStock = getAllowNegativeStock(db);
      const body = req.body;
      const now = new Date().toISOString();

      // Recompute subtotal & total strictly on server with integer math
      let subtotalCents = 0;
      const computedItems = body.items.map((item) => {
        const lineGross = computeLineTotalCents(item.quantityMilli, item.unitPriceCents);
        const lineNet = Math.max(0, lineGross - item.discountCents);
        subtotalCents += lineNet;
        return { ...item, lineTotalCents: lineNet };
      });
      const netSubtotalCents = Math.max(0, subtotalCents - body.discountCents);
      const profile = getStoreProfile(db);
      const tax = computeTaxBreakdownCents(netSubtotalCents, {
        taxEnabled: profile.taxEnabled,
        taxRateBps: profile.taxRateBps,
        taxIncluded: profile.taxIncluded,
      });
      const taxRateBps = profile.taxEnabled ? profile.taxRateBps : 0;
      const taxIncluded = profile.taxIncluded ? 1 : 0;
      const totalCents = tax.totalCents;

      if (body.payment.method === 'efectivo' && body.payment.receivedCents < totalCents) {
        return reply.status(400).send({
          error: 'INSUFFICIENT_PAYMENT',
          message: 'El monto recibido en efectivo es menor al total',
        });
      }

      if (body.payment.method === 'fiado' && !body.customerId) {
        return reply.status(400).send({
          error: 'CUSTOMER_REQUIRED',
          message: 'Selecciona un cliente para registrar una venta a crédito',
        });
      }

      const tx = db.transaction(() => {
        // Validate open cash session
        const session = db
          .prepare('SELECT id, closed_at FROM cash_sessions WHERE id = ?')
          .get(body.cashSessionId) as { id: string; closed_at: string | null } | undefined;
        if (!session || session.closed_at !== null) {
          throw Object.assign(new Error('El turno de caja no está abierto'), {
            statusCode: 409,
            code: 'SESSION_CLOSED',
          });
        }

        // Validate fiado credit limit before modifying anything
        let overrideByUserId: string | null = null;
        if (body.payment.method === 'fiado' && body.customerId) {
          const customer = db
            .prepare('SELECT id, name, credit_limit_cents, balance_cents, active FROM customers WHERE id = ?')
            .get(body.customerId) as
            | {
                id: string;
                name: string;
                credit_limit_cents: number;
                balance_cents: number;
                active: number;
              }
            | undefined;

          if (!customer || customer.active !== 1) {
            throw Object.assign(new Error('Cliente no encontrado o inactivo'), {
              statusCode: 404,
              code: 'CUSTOMER_NOT_FOUND',
            });
          }

          const nextBalance = customer.balance_cents + totalCents;
          const exceedsLimit =
            customer.credit_limit_cents === 0 || nextBalance > customer.credit_limit_cents;

          if (exceedsLimit) {
            if (!body.adminOverridePin) {
              throw Object.assign(
                new Error('Límite de crédito excedido. Se requiere PIN de administrador.'),
                { statusCode: 403, code: 'CREDIT_LIMIT_EXCEEDED' },
              );
            }
            const verifiedAdminId = verifyAdminPin(db, body.adminOverridePin);
            if (!verifiedAdminId) {
              throw Object.assign(new Error('PIN de administrador inválido'), {
                statusCode: 403,
                code: 'INVALID_ADMIN_PIN',
              });
            }
            overrideByUserId = verifiedAdminId;
          }
        }

        // Generate atomic collision-free folio per terminal (e.g. C1-000001)
        const terminal = db
          .prepare('SELECT code FROM terminals WHERE id = ?')
          .get(actor.terminalId) as { code: string };
        db.prepare(
          'UPDATE folio_counters SET last_number = last_number + 1 WHERE terminal_id = ?',
        ).run(actor.terminalId);
        const counter = db
          .prepare('SELECT last_number FROM folio_counters WHERE terminal_id = ?')
          .get(actor.terminalId) as { last_number: number };
        const folio = `${terminal.code}-${String(counter.last_number).padStart(6, '0')}`;

        // Insert sale header
        db.prepare(
          `INSERT INTO sales (
             id, folio, terminal_id, cash_session_id, user_id, customer_id,
             status, subtotal_cents, discount_cents, tax_cents, tax_rate_bps, tax_included,
             total_cents, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'completada', ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          body.id,
          folio,
          actor.terminalId,
          body.cashSessionId,
          actor.userId,
          body.customerId ?? null,
          subtotalCents,
          body.discountCents,
          tax.taxCents,
          taxRateBps,
          taxIncluded,
          totalCents,
          now,
        );

        const insertItem = db.prepare(
          `INSERT INTO sale_items (
             id, sale_id, product_id, barcode, name, unit,
             quantity_milli, unit_price_cents, unit_cost_cents, discount_cents, line_total_cents
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        const insertInvMov = db.prepare(
          `INSERT INTO inventory_movements (
             id, product_id, type, quantity_milli, stock_after_milli,
             reason, reference_id, user_id, terminal_id, created_at
           ) VALUES (?, ?, 'venta', ?, ?, ?, ?, ?, ?, ?)`,
        );

        for (const item of computedItems) {
          let unitCostCents = 0;
          if (item.productId) {
            const product = db
              .prepare(
                'SELECT id, name, cost_cents, stock_milli, allow_negative_stock FROM products WHERE id = ?',
              )
              .get(item.productId) as
              | {
                  id: string;
                  name: string;
                  cost_cents: number;
                  stock_milli: number;
                  allow_negative_stock: number;
                }
              | undefined;
            if (!product) {
              throw Object.assign(new Error(`Producto no encontrado: ${item.name}`), {
                statusCode: 404,
                code: 'PRODUCT_NOT_FOUND',
              });
            }
            unitCostCents = product.cost_cents;

            const nextStock = product.stock_milli - item.quantityMilli;
            const canSellWithoutStock =
              allowNegativeStock ||
              product.allow_negative_stock === 1 ||
              body.allowNegativeStockOverride === true;
            if (!canSellWithoutStock && nextStock < 0) {
              throw Object.assign(
                new Error(`Existencia insuficiente para "${product.name}"`),
                {
                  statusCode: 409,
                  code: 'INSUFFICIENT_STOCK',
                  details: {
                    productId: product.id,
                    name: product.name,
                    stockMilli: product.stock_milli,
                    requestedMilli: item.quantityMilli,
                  },
                },
              );
            }

            if (nextStock < 0 && body.allowNegativeStockOverride === true && !allowNegativeStock && product.allow_negative_stock !== 1) {
              db.prepare(
                `INSERT INTO audit_log (id, action, entity_type, entity_id, user_id, terminal_id, payload_json, created_at)
                 VALUES (?, 'sale.negative_stock_override', 'sale', ?, ?, ?, ?, ?)`,
              ).run(
                crypto.randomUUID(),
                body.id,
                actor.userId,
                actor.terminalId,
                JSON.stringify({
                  folio,
                  productId: product.id,
                  productName: product.name,
                  previousStockMilli: product.stock_milli,
                  nextStockMilli: nextStock,
                }),
                now,
              );
            }

            db.prepare('UPDATE products SET stock_milli = ?, updated_at = ? WHERE id = ?').run(
              nextStock,
              now,
              product.id,
            );
            insertInvMov.run(
              crypto.randomUUID(),
              product.id,
              -item.quantityMilli,
              nextStock,
              `Venta ${folio}`,
              body.id,
              actor.userId,
              actor.terminalId,
              now,
            );
          }

          insertItem.run(
            crypto.randomUUID(),
            body.id,
            item.productId,
            item.barcode,
            item.name,
            item.unit,
            item.quantityMilli,
            item.unitPriceCents,
            unitCostCents,
            item.discountCents,
            item.lineTotalCents,
          );
        }

        const receivedCents =
          body.payment.method === 'efectivo' ? body.payment.receivedCents : totalCents;
        const changeCents =
          body.payment.method === 'efectivo' ? Math.max(0, receivedCents - totalCents) : 0;

        db.prepare(
          `INSERT INTO payments (
             id, sale_id, method, amount_cents, received_cents, change_cents, reference
           ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          body.id,
          body.payment.method,
          totalCents,
          receivedCents,
          changeCents,
          body.payment.reference ?? null,
        );

        // Append-only fiado ledger cargo inside the same transaction
        if (body.payment.method === 'fiado' && body.customerId && totalCents > 0) {
          db.prepare(
            `INSERT INTO customer_movements (
               id, customer_id, type, amount_cents, payment_method, sale_id,
               cash_session_id, override_by_user_id, note, user_id, terminal_id, created_at
             ) VALUES (?, ?, 'cargo', ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            crypto.randomUUID(),
            body.customerId,
            totalCents,
            body.id,
            body.cashSessionId,
            overrideByUserId,
            `Venta a crédito ${folio}`,
            actor.userId,
            actor.terminalId,
            now,
          );
          db.prepare(
            'UPDATE customers SET balance_cents = balance_cents + ?, updated_at = ? WHERE id = ?',
          ).run(totalCents, now, body.customerId);
        }
      });

      tx.immediate();
      return reply.status(201).send(loadSaleResponse(db, body.id));
    },
  );

  typed.post(
    '/api/sales/:id/cancel',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: CancelSaleRequestSchema,
      },
    },
    async (req, reply) => {
      const actor = resolveActiveActor(db, req.terminalId, req.userId);
      const now = new Date().toISOString();

      const tx = db.transaction(() => {
        const sale = db
          .prepare('SELECT id, folio, status, customer_id, total_cents, cash_session_id FROM sales WHERE id = ?')
          .get(req.params.id) as
          | {
              id: string;
              folio: string;
              status: SaleStatus;
              customer_id: string | null;
              total_cents: number;
              cash_session_id: string;
            }
          | undefined;

        if (!sale) {
          throw Object.assign(new Error('Venta no encontrada'), {
            statusCode: 404,
            code: 'SALE_NOT_FOUND',
          });
        }
        if (sale.status !== 'completada') {
          throw Object.assign(new Error('Esta venta ya fue cancelada'), {
            statusCode: 409,
            code: 'SALE_ALREADY_CANCELLED',
          });
        }

        db.prepare(
          `UPDATE sales SET status = 'cancelada', cancelled_at = ?, cancel_reason = ? WHERE id = ?`,
        ).run(now, req.body.reason, sale.id);

        // Restore stock for catalog items
        const items = db
          .prepare('SELECT product_id, quantity_milli FROM sale_items WHERE sale_id = ?')
          .all(sale.id) as Array<{ product_id: string | null; quantity_milli: number }>;

        for (const item of items) {
          if (!item.product_id) continue;
          const product = db
            .prepare('SELECT stock_milli FROM products WHERE id = ?')
            .get(item.product_id) as { stock_milli: number } | undefined;
          if (!product) continue;
          const nextStock = product.stock_milli + item.quantity_milli;
          db.prepare('UPDATE products SET stock_milli = ?, updated_at = ? WHERE id = ?').run(
            nextStock,
            now,
            item.product_id,
          );
          db.prepare(
            `INSERT INTO inventory_movements (
               id, product_id, type, quantity_milli, stock_after_milli,
               reason, reference_id, user_id, terminal_id, created_at
             ) VALUES (?, ?, 'devolucion', ?, ?, ?, ?, ?, ?, ?)`,
          ).run(
            crypto.randomUUID(),
            item.product_id,
            item.quantity_milli,
            nextStock,
            `Cancelación ${sale.folio}: ${req.body.reason}`,
            sale.id,
            actor.userId,
            actor.terminalId,
            now,
          );
        }

        // If paid via fiado, automatically insert reversing ajuste movement in same transaction
        const payment = db
          .prepare('SELECT method, amount_cents FROM payments WHERE sale_id = ? LIMIT 1')
          .get(sale.id) as { method: PaymentMethod; amount_cents: number } | undefined;

        if (payment?.method === 'fiado' && sale.customer_id && payment.amount_cents > 0) {
          db.prepare(
            `INSERT INTO customer_movements (
               id, customer_id, type, amount_cents, payment_method, sale_id,
               cash_session_id, override_by_user_id, note, user_id, terminal_id, created_at
             ) VALUES (?, ?, 'ajuste', ?, NULL, ?, ?, NULL, ?, ?, ?, ?)`,
          ).run(
            crypto.randomUUID(),
            sale.customer_id,
            -payment.amount_cents,
            sale.id,
            sale.cash_session_id,
            `Reverso cancelación ${sale.folio}: ${req.body.reason}`,
            actor.userId,
            actor.terminalId,
            now,
          );
          db.prepare(
            'UPDATE customers SET balance_cents = balance_cents - ?, updated_at = ? WHERE id = ?',
          ).run(payment.amount_cents, now, sale.customer_id);
        }
      });

      tx.immediate();
      return reply.status(200).send(loadSaleResponse(db, req.params.id));
    },
  );
}
