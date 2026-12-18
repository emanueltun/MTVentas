import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import * as XLSX from 'xlsx';
import { z } from 'zod';
import {
  ProductCreateSchema,
  ProductListQuerySchema,
  ProductUpdateSchema,
  type Product,
  type ProductUnit,
} from '@mtventas/shared';
import { resolveActiveActor } from '../../lib/actor.js';

interface ProductRow {
  id: string;
  barcode: string;
  name: string;
  category_id: string | null;
  category_name: string | null;
  unit: ProductUnit;
  price_cents: number;
  cost_cents: number;
  stock_milli: number;
  min_stock_milli: number;
  allow_negative_stock: number;
  active: number;
  created_at: string;
  updated_at: string;
}

function mapProduct(row: ProductRow): Product {
  return {
    id: row.id,
    barcode: row.barcode,
    name: row.name,
    categoryId: row.category_id,
    categoryName: row.category_name ?? null,
    unit: row.unit,
    priceCents: row.price_cents,
    costCents: row.cost_cents,
    stockMilli: row.stock_milli,
    minStockMilli: row.min_stock_milli,
    allowNegativeStock: row.allow_negative_stock === 1,
    active: row.active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const SELECT_PRODUCT_SQL = `
  SELECT p.id, p.barcode, p.name, p.category_id, c.name AS category_name,
         p.unit, p.price_cents, p.cost_cents, p.stock_milli, p.min_stock_milli,
         p.allow_negative_stock, p.active, p.created_at, p.updated_at
  FROM products p
  LEFT JOIN categories c ON c.id = p.category_id
`;

export function registerProductRoutes(app: FastifyInstance, db: Database.Database): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get(
    '/api/products',
    { schema: { querystring: ProductListQuerySchema } },
    async (req) => {
      const {
        search,
        categoryId,
        status = 'all',
        includeInactive = false,
        limit = 100,
        offset = 0,
      } = req.query;

      const conditions: string[] = [];
      const params: unknown[] = [];

      if (!includeInactive) {
        conditions.push('p.active = 1');
      }
      if (categoryId) {
        conditions.push('p.category_id = ?');
        params.push(categoryId);
      }
      if (search && search.trim()) {
        const pattern = `%${search.trim()}%`;
        conditions.push('(p.barcode LIKE ? OR p.name LIKE ?)');
        params.push(pattern, pattern);
      }
      if (status === 'out') {
        conditions.push('p.stock_milli <= 0');
      } else if (status === 'low') {
        conditions.push('p.stock_milli > 0 AND p.stock_milli <= p.min_stock_milli');
      } else if (status === 'ok') {
        conditions.push('p.stock_milli > p.min_stock_milli');
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const countRow = db
        .prepare(`SELECT COUNT(*) AS total FROM products p ${where}`)
        .get(...params) as { total: number };

      const rows = db
        .prepare(
          `${SELECT_PRODUCT_SQL} ${where} ORDER BY p.name COLLATE NOCASE ASC LIMIT ? OFFSET ?`,
        )
        .all(...params, limit, offset) as ProductRow[];

      return {
        items: rows.map(mapProduct),
        total: countRow.total,
        limit,
        offset,
      };
    },
  );

  typed.get(
    '/api/products/export',
    {
      schema: {
        querystring: z.object({
          format: z.enum(['xlsx', 'csv']).default('xlsx'),
        }),
      },
    },
    async (req, reply) => {
      const rows = db
        .prepare(`${SELECT_PRODUCT_SQL} WHERE p.active = 1 ORDER BY p.name COLLATE NOCASE ASC`)
        .all() as ProductRow[];

      const data = rows.map((r) => ({
        Código: r.barcode,
        Descripción: r.name,
        Categoría: r.category_name ?? '',
        Unidad: r.unit,
        'Precio Venta': (r.price_cents / 100).toFixed(2),
        Costo: (r.cost_cents / 100).toFixed(2),
        Existencia: r.stock_milli / 1000,
        Mínimo: r.min_stock_milli / 1000,
      }));

      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(data);
      XLSX.utils.book_append_sheet(wb, ws, 'Productos');

      if (req.query.format === 'csv') {
        const csv = XLSX.utils.sheet_to_csv(ws);
        return reply
          .header('Content-Type', 'text/csv; charset=utf-8')
          .header('Content-Disposition', 'attachment; filename="productos-mostrador.csv"')
          .send(`\uFEFF${csv}`);
      }

      const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
      return reply
        .header(
          'Content-Type',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        .header('Content-Disposition', 'attachment; filename="productos-mostrador.xlsx"')
        .send(buffer);
    },
  );

  typed.get(
    '/api/products/by-barcode/:code',
    { schema: { params: z.object({ code: z.string().min(1) }) } },
    async (req, reply) => {
      const row = db
        .prepare(`${SELECT_PRODUCT_SQL} WHERE p.barcode = ? AND p.active = 1 LIMIT 1`)
        .get(req.params.code.trim()) as ProductRow | undefined;

      if (!row) {
        return reply.status(404).send({
          error: 'PRODUCT_NOT_FOUND',
          message: 'Producto no encontrado',
        });
      }
      return mapProduct(row);
    },
  );

  typed.post(
    '/api/products',
    { schema: { body: ProductCreateSchema } },
    async (req, reply) => {
      const existing = db
        .prepare('SELECT id FROM products WHERE barcode = ?')
        .get(req.body.barcode) as { id: string } | undefined;
      if (existing) {
        return reply.status(409).send({
          error: 'DUPLICATE_BARCODE',
          message: 'Ya existe un producto con ese código de barras',
        });
      }

      const actor = resolveActiveActor(db);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();

      const tx = db.transaction(() => {
        db.prepare(
          `INSERT INTO products (
             id, barcode, name, category_id, unit, price_cents, cost_cents,
             stock_milli, min_stock_milli, allow_negative_stock, active, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        ).run(
          id,
          req.body.barcode,
          req.body.name,
          req.body.categoryId ?? null,
          req.body.unit,
          req.body.priceCents,
          req.body.costCents,
          req.body.stockMilli,
          req.body.minStockMilli,
          req.body.allowNegativeStock ? 1 : 0,
          now,
          now,
        );

        if (req.body.stockMilli !== 0) {
          db.prepare(
            `INSERT INTO inventory_movements (
               id, product_id, type, quantity_milli, stock_after_milli,
               reason, user_id, terminal_id, created_at
             ) VALUES (?, ?, 'entrada', ?, ?, 'Inventario inicial (alta manual)', ?, ?, ?)`,
          ).run(
            crypto.randomUUID(),
            id,
            req.body.stockMilli,
            req.body.stockMilli,
            actor.userId,
            actor.terminalId,
            now,
          );
        }
      });

      tx.immediate();

      const created = db
        .prepare(`${SELECT_PRODUCT_SQL} WHERE p.id = ?`)
        .get(id) as ProductRow;
      return reply.status(201).send(mapProduct(created));
    },
  );

  typed.patch(
    '/api/products/:id',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: ProductUpdateSchema,
      },
    },
    async (req, reply) => {
      const current = db
        .prepare('SELECT * FROM products WHERE id = ?')
        .get(req.params.id) as ProductRow | undefined;
      if (!current) {
        return reply.status(404).send({
          error: 'PRODUCT_NOT_FOUND',
          message: 'Producto no encontrado',
        });
      }

      const nextBarcode = req.body.barcode ?? current.barcode;
      if (nextBarcode !== current.barcode) {
        const conflict = db
          .prepare('SELECT id FROM products WHERE barcode = ? AND id != ?')
          .get(nextBarcode, req.params.id) as { id: string } | undefined;
        if (conflict) {
          return reply.status(409).send({
            error: 'DUPLICATE_BARCODE',
            message: 'Ya existe otro producto con ese código de barras',
          });
        }
      }

      const nextName = req.body.name ?? current.name;
      const nextCategoryId =
        req.body.categoryId !== undefined ? req.body.categoryId : current.category_id;
      const nextUnit = req.body.unit ?? current.unit;
      const nextPrice = req.body.priceCents ?? current.price_cents;
      const nextCost = req.body.costCents ?? current.cost_cents;
      const nextStock = req.body.stockMilli ?? current.stock_milli;
      const nextMinStock = req.body.minStockMilli ?? current.min_stock_milli;
      const nextAllowNegative =
        req.body.allowNegativeStock !== undefined
          ? req.body.allowNegativeStock
            ? 1
            : 0
          : current.allow_negative_stock;
      const nextActive = req.body.active !== undefined ? (req.body.active ? 1 : 0) : current.active;

      const stockDelta = nextStock - current.stock_milli;
      const now = new Date().toISOString();

      const tx = db.transaction(() => {
        db.prepare(
          `UPDATE products
           SET barcode = ?, name = ?, category_id = ?, unit = ?,
               price_cents = ?, cost_cents = ?, stock_milli = ?, min_stock_milli = ?,
               allow_negative_stock = ?, active = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          nextBarcode,
          nextName,
          nextCategoryId,
          nextUnit,
          nextPrice,
          nextCost,
          nextStock,
          nextMinStock,
          nextAllowNegative,
          nextActive,
          now,
          req.params.id,
        );

        // Log an ajuste movement whenever stock is manually edited on an existing product
        if (stockDelta !== 0) {
          const actor = resolveActiveActor(db);
          db.prepare(
            `INSERT INTO inventory_movements (
               id, product_id, type, quantity_milli, stock_after_milli,
               reason, user_id, terminal_id, created_at
             ) VALUES (?, ?, 'ajuste', ?, ?, 'Ajuste manual desde catálogo', ?, ?, ?)`,
          ).run(
            crypto.randomUUID(),
            req.params.id,
            stockDelta,
            nextStock,
            actor.userId,
            actor.terminalId,
            now,
          );
        }
      });

      tx.immediate();

      const updated = db
        .prepare(`${SELECT_PRODUCT_SQL} WHERE p.id = ?`)
        .get(req.params.id) as ProductRow;
      return mapProduct(updated);
    },
  );

  typed.delete(
    '/api/products/:id',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req, reply) => {
      const current = db
        .prepare('SELECT id FROM products WHERE id = ?')
        .get(req.params.id) as { id: string } | undefined;
      if (!current) {
        return reply.status(404).send({
          error: 'PRODUCT_NOT_FOUND',
          message: 'Producto no encontrado',
        });
      }
      db.prepare('UPDATE products SET active = 0, updated_at = ? WHERE id = ?').run(
        new Date().toISOString(),
        req.params.id,
      );
      const updated = db
        .prepare(`${SELECT_PRODUCT_SQL} WHERE p.id = ?`)
        .get(req.params.id) as ProductRow;
      return mapProduct(updated);
    },
  );
}
