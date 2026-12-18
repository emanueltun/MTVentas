import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import {
  CreateInventoryMovementRequestSchema,
  InventoryMovementTypeSchema,
  computeLineTotalCents,
  type InventoryMovementType,
  type ProductUnit,
  type ShoppingListItem,
  type ShoppingListResponse,
} from '@mtventas/shared';
import { resolveActiveActor } from '../../lib/actor.js';

interface MovementRow {
  id: string;
  product_id: string;
  product_name: string;
  barcode: string;
  unit: ProductUnit;
  type: InventoryMovementType;
  quantity_milli: number;
  stock_after_milli: number;
  reason: string;
  user_name: string | null;
  terminal_code: string | null;
  created_at: string;
}

function mapMovement(r: MovementRow) {
  return {
    id: r.id,
    productId: r.product_id,
    productName: r.product_name,
    barcode: r.barcode,
    unit: r.unit,
    type: r.type,
    quantityMilli: r.quantity_milli,
    stockAfterMilli: r.stock_after_milli,
    reason: r.reason,
    userName: r.user_name,
    terminalCode: r.terminal_code,
    createdAt: r.created_at,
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

export function buildShoppingList(db: Database.Database): ShoppingListResponse {
  const rows = db
    .prepare(
      `
      SELECT p.id, p.barcode, p.name, c.name AS category_name, p.unit,
             p.stock_milli, p.min_stock_milli, p.cost_cents
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.active = 1 AND p.stock_milli <= p.min_stock_milli
      ORDER BY (p.stock_milli - p.min_stock_milli) ASC, p.name COLLATE NOCASE ASC
    `,
    )
    .all() as Array<{
    id: string;
    barcode: string;
    name: string;
    category_name: string | null;
    unit: ProductUnit;
    stock_milli: number;
    min_stock_milli: number;
    cost_cents: number;
  }>;

  let totalEstimatedCostCents = 0;
  const items: ShoppingListItem[] = rows.map((r) => {
    // Reorder target: bring stock up to 2x minimum (or at least 1.000 unit if min is 0)
    const targetMilli = r.min_stock_milli > 0 ? r.min_stock_milli * 2 : 1000;
    const suggestedQtyMilli = Math.max(1000, targetMilli - r.stock_milli);
    const estimatedCostCents = computeLineTotalCents(suggestedQtyMilli, r.cost_cents);
    totalEstimatedCostCents += estimatedCostCents;
    return {
      productId: r.id,
      barcode: r.barcode,
      name: r.name,
      categoryName: r.category_name,
      unit: r.unit,
      stockMilli: r.stock_milli,
      minStockMilli: r.min_stock_milli,
      suggestedQtyMilli,
      unitCostCents: r.cost_cents,
      estimatedCostCents,
    };
  });

  return { items, totalEstimatedCostCents };
}

const SELECT_MOVEMENT_SQL = `
  SELECT m.id, m.product_id, p.name AS product_name, p.barcode, p.unit,
         m.type, m.quantity_milli, m.stock_after_milli, m.reason,
         u.name AS user_name, t.code AS terminal_code, m.created_at
  FROM inventory_movements m
  JOIN products p ON p.id = m.product_id
  LEFT JOIN users u ON u.id = m.user_id
  LEFT JOIN terminals t ON t.id = m.terminal_id
`;

export function registerInventoryRoutes(app: FastifyInstance, db: Database.Database): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    '/api/inventory/movements',
    {
      schema: {
        querystring: z.object({
          productId: z.string().uuid().optional(),
          type: InventoryMovementTypeSchema.optional(),
          limit: z.coerce.number().int().min(1).max(300).optional(),
        }),
      },
    },
    async (req) => {
      const conditions: string[] = [];
      const params: unknown[] = [];

      if (req.query.productId) {
        conditions.push('m.product_id = ?');
        params.push(req.query.productId);
      }
      if (req.query.type) {
        conditions.push('m.type = ?');
        params.push(req.query.type);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const limit = req.query.limit ?? 100;

      const rows = db
        .prepare(`${SELECT_MOVEMENT_SQL} ${where} ORDER BY m.created_at DESC LIMIT ?`)
        .all(...params, limit) as MovementRow[];
      return rows.map(mapMovement);
    },
  );

  typed.post(
    '/api/inventory/movements',
    { schema: { body: CreateInventoryMovementRequestSchema } },
    async (req, reply) => {
      const actor = resolveActiveActor(db);
      const allowNegative = getAllowNegativeStock(db);
      const { productId, type, quantityMilli, reason } = req.body;

      // Compute signed delta: entrada > 0, salida/merma < 0, ajuste uses provided sign
      const deltaMilli =
        type === 'entrada'
          ? Math.abs(quantityMilli)
          : type === 'salida' || type === 'merma'
            ? -Math.abs(quantityMilli)
            : quantityMilli;

      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      const tx = db.transaction(() => {
        const product = db
          .prepare('SELECT id, name, stock_milli, active FROM products WHERE id = ?')
          .get(productId) as
          | { id: string; name: string; stock_milli: number; active: number }
          | undefined;

        if (!product || product.active !== 1) {
          throw Object.assign(new Error('Producto no encontrado o inactivo'), {
            statusCode: 404,
            code: 'PRODUCT_NOT_FOUND',
          });
        }

        const nextStock = product.stock_milli + deltaMilli;
        if (!allowNegative && deltaMilli < 0 && nextStock < 0) {
          throw Object.assign(
            new Error(`Existencia insuficiente para "${product.name}"`),
            { statusCode: 409, code: 'INSUFFICIENT_STOCK' },
          );
        }

        db.prepare('UPDATE products SET stock_milli = ?, updated_at = ? WHERE id = ?').run(
          nextStock,
          now,
          productId,
        );

        db.prepare(
          `INSERT INTO inventory_movements (
             id, product_id, type, quantity_milli, stock_after_milli,
             reason, user_id, terminal_id, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(id, productId, type, deltaMilli, nextStock, reason, actor.userId, actor.terminalId, now);
      });

      tx.immediate();

      const created = db
        .prepare(`${SELECT_MOVEMENT_SQL} WHERE m.id = ?`)
        .get(id) as MovementRow;
      return reply.status(201).send(mapMovement(created));
    },
  );

  typed.get('/api/inventory/shopping-list', async () => buildShoppingList(db));

  typed.get(
    '/api/inventory/shopping-list/export',
    {
      schema: {
        querystring: z.object({
          format: z.enum(['xlsx', 'csv']).default('xlsx'),
        }),
      },
    },
    async (req, reply) => {
      const list = buildShoppingList(db);
      const data = list.items.map((item) => ({
        Código: item.barcode,
        Producto: item.name,
        Categoría: item.categoryName ?? '',
        Unidad: item.unit,
        Existencia: item.stockMilli / 1000,
        Mínimo: item.minStockMilli / 1000,
        'Cantidad sugerida': item.suggestedQtyMilli / 1000,
        'Costo unitario': (item.unitCostCents / 100).toFixed(2),
        'Costo estimado': (item.estimatedCostCents / 100).toFixed(2),
      }));

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(data);
      XLSX.utils.book_append_sheet(wb, ws, 'Lista de compras');

      if (req.query.format === 'csv') {
        const csv = XLSX.utils.sheet_to_csv(ws);
        return reply
          .header('Content-Type', 'text/csv; charset=utf-8')
          .header('Content-Disposition', 'attachment; filename="lista-de-compras.csv"')
          .send(`\uFEFF${csv}`);
      }

      const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        .header('Content-Disposition', 'attachment; filename="lista-de-compras.xlsx"')
        .send(buffer);
    },
  );
}
