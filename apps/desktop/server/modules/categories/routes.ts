import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { z } from 'zod';
import { CategoryCreateSchema, CategoryUpdateSchema } from '@mtventas/shared';

interface CategoryRow {
  id: string;
  name: string;
  color: string | null;
  product_count: number;
  created_at: string;
}

function mapCategory(row: CategoryRow) {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    productCount: row.product_count,
    createdAt: row.created_at,
  };
}

export function registerCategoryRoutes(app: FastifyInstance, db: Database.Database): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get('/api/categories', async () => {
    const rows = db
      .prepare(
        `
        SELECT c.id, c.name, c.color, c.created_at,
               COUNT(CASE WHEN p.active = 1 THEN 1 END) AS product_count
        FROM categories c
        LEFT JOIN products p ON p.category_id = c.id
        GROUP BY c.id
        ORDER BY c.name COLLATE NOCASE ASC
      `,
      )
      .all() as CategoryRow[];
    return rows.map(mapCategory);
  });

  typed.post(
    '/api/categories',
    { schema: { body: CategoryCreateSchema } },
    async (req, reply) => {
      const existing = db
        .prepare('SELECT id FROM categories WHERE LOWER(name) = LOWER(?)')
        .get(req.body.name) as { id: string } | undefined;
      if (existing) {
        return reply.status(409).send({
          error: 'DUPLICATE_CATEGORY',
          message: 'Ya existe una categoría con ese nombre',
        });
      }
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      db.prepare('INSERT INTO categories (id, name, color, created_at) VALUES (?, ?, ?, ?)').run(
        id,
        req.body.name,
        req.body.color ?? null,
        now,
      );
      return reply.status(201).send({
        id,
        name: req.body.name,
        color: req.body.color ?? null,
        productCount: 0,
        createdAt: now,
      });
    },
  );

  typed.patch(
    '/api/categories/:id',
    {
      schema: {
        params: z.object({ id: z.string().uuid() }),
        body: CategoryUpdateSchema,
      },
    },
    async (req, reply) => {
      const current = db
        .prepare('SELECT id, name, color, created_at FROM categories WHERE id = ?')
        .get(req.params.id) as Omit<CategoryRow, 'product_count'> | undefined;
      if (!current) {
        return reply.status(404).send({
          error: 'CATEGORY_NOT_FOUND',
          message: 'Categoría no encontrada',
        });
      }
      const nextName = req.body.name ?? current.name;
      const nextColor = req.body.color !== undefined ? req.body.color : current.color;

      const conflict = db
        .prepare('SELECT id FROM categories WHERE LOWER(name) = LOWER(?) AND id != ?')
        .get(nextName, req.params.id) as { id: string } | undefined;
      if (conflict) {
        return reply.status(409).send({
          error: 'DUPLICATE_CATEGORY',
          message: 'Ya existe otra categoría con ese nombre',
        });
      }

      db.prepare('UPDATE categories SET name = ?, color = ? WHERE id = ?').run(
        nextName,
        nextColor,
        req.params.id,
      );

      const countRow = db
        .prepare('SELECT COUNT(*) AS cnt FROM products WHERE category_id = ? AND active = 1')
        .get(req.params.id) as { cnt: number };

      return {
        id: current.id,
        name: nextName,
        color: nextColor,
        productCount: countRow.cnt,
        createdAt: current.created_at,
      };
    },
  );

  typed.delete(
    '/api/categories/:id',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req, reply) => {
      const info = db.prepare('DELETE FROM categories WHERE id = ?').run(req.params.id);
      if (info.changes === 0) {
        return reply.status(404).send({
          error: 'CATEGORY_NOT_FOUND',
          message: 'Categoría no encontrada',
        });
      }
      return { ok: true };
    },
  );
}
