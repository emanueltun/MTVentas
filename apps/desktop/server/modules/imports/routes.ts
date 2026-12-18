import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  ImportEntitySchema,
  ImportExecuteRequestSchema,
  ImportParseRequestSchema,
  ImportPresetCreateSchema,
  ImportPreviewRequestSchema,
  type ImportBatch,
  type ImportEntity,
  type ImportMapping,
  type ImportPolicy,
  type ImportRowIssue,
} from '@mtventas/shared';
import {
  buildImportReportCsv,
  executeImport,
  getCachedUpload,
  getSuggestedMappingForUpload,
  parseSpreadsheetBuffer,
  previewImport,
} from './engine.js';

interface BatchDbRow {
  id: string;
  entity: ImportEntity;
  filename: string;
  policy: ImportPolicy;
  backup_path: string | null;
  created_count: number;
  updated_count: number;
  skipped_count: number;
  error_count: number;
  errors_json: string | null;
  created_at: string;
}

function mapBatch(row: BatchDbRow): ImportBatch {
  let errors: ImportRowIssue[] = [];
  if (row.errors_json) {
    try {
      errors = JSON.parse(row.errors_json) as ImportRowIssue[];
    } catch {
      errors = [];
    }
  }
  return {
    id: row.id,
    entity: row.entity,
    filename: row.filename,
    policy: row.policy,
    backupPath: row.backup_path,
    createdCount: row.created_count,
    updatedCount: row.updated_count,
    skippedCount: row.skipped_count,
    errorCount: row.error_count,
    errors,
    createdAt: row.created_at,
  };
}

export function registerImportRoutes(
  app: FastifyInstance,
  db: Database.Database,
  backupsDir: string | null,
): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.post(
    '/api/imports/parse',
    { schema: { body: ImportParseRequestSchema } },
    async (req) => {
      const buffer = Buffer.from(req.body.contentBase64, 'base64');
      const parsed = parseSpreadsheetBuffer(req.body.entity, req.body.filename, buffer);
      return {
        uploadId: parsed.uploadId,
        filename: parsed.filename,
        entity: parsed.entity,
        headers: parsed.headers,
        totalRows: parsed.rows.length,
        suggestedMapping: getSuggestedMappingForUpload(parsed),
        sampleRows: parsed.rows.slice(0, 5),
      };
    },
  );

  typed.post(
    '/api/imports/preview',
    { schema: { body: ImportPreviewRequestSchema } },
    async (req, reply) => {
      const parsed = getCachedUpload(req.body.uploadId);
      if (!parsed) {
        return reply.status(404).send({
          error: 'UPLOAD_EXPIRED',
          message: 'El archivo cargado expiró. Vuelve a seleccionarlo.',
        });
      }
      return previewImport(db, parsed, req.body.mapping);
    },
  );

  typed.post(
    '/api/imports/execute',
    { schema: { body: ImportExecuteRequestSchema } },
    async (req, reply) => {
      const parsed = getCachedUpload(req.body.uploadId);
      if (!parsed) {
        return reply.status(404).send({
          error: 'UPLOAD_EXPIRED',
          message: 'El archivo cargado expiró. Vuelve a seleccionarlo.',
        });
      }
      return executeImport(db, parsed, req.body.mapping, req.body.policy, backupsDir);
    },
  );

  typed.get('/api/imports/batches', async () => {
    const rows = db
      .prepare('SELECT * FROM import_batches ORDER BY created_at DESC LIMIT 50')
      .all() as BatchDbRow[];
    return rows.map(mapBatch);
  });

  typed.get(
    '/api/imports/batches/:id/report.csv',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req, reply) => {
      const row = db
        .prepare('SELECT * FROM import_batches WHERE id = ?')
        .get(req.params.id) as BatchDbRow | undefined;
      if (!row) {
        return reply.status(404).send({
          error: 'BATCH_NOT_FOUND',
          message: 'Importación no encontrada',
        });
      }
      const csv = buildImportReportCsv(mapBatch(row));
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header(
          'Content-Disposition',
          `attachment; filename="reporte-importacion-${row.id.slice(0, 8)}.csv"`,
        )
        .send(csv);
    },
  );

  typed.get(
    '/api/imports/presets',
    { schema: { querystring: z.object({ entity: ImportEntitySchema.optional() }) } },
    async (req) => {
      const rows = (
        req.query.entity
          ? db
              .prepare('SELECT * FROM import_presets WHERE entity = ? ORDER BY name ASC')
              .all(req.query.entity)
          : db.prepare('SELECT * FROM import_presets ORDER BY name ASC').all()
      ) as Array<{
        id: string;
        name: string;
        entity: ImportEntity;
        mapping_json: string;
        created_at: string;
        updated_at: string;
      }>;

      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        entity: r.entity,
        mapping: JSON.parse(r.mapping_json) as ImportMapping,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
    },
  );

  typed.post(
    '/api/imports/presets',
    { schema: { body: ImportPresetCreateSchema } },
    async (req, reply) => {
      const now = new Date().toISOString();
      const existing = db
        .prepare('SELECT id, created_at FROM import_presets WHERE LOWER(name) = LOWER(?)')
        .get(req.body.name) as { id: string; created_at: string } | undefined;

      if (existing) {
        db.prepare(
          'UPDATE import_presets SET entity = ?, mapping_json = ?, updated_at = ? WHERE id = ?',
        ).run(req.body.entity, JSON.stringify(req.body.mapping), now, existing.id);
        return {
          id: existing.id,
          name: req.body.name,
          entity: req.body.entity,
          mapping: req.body.mapping,
          createdAt: existing.created_at,
          updatedAt: now,
        };
      }

      const id = crypto.randomUUID();
      db.prepare(
        `INSERT INTO import_presets (id, name, entity, mapping_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(id, req.body.name, req.body.entity, JSON.stringify(req.body.mapping), now, now);

      return reply.status(201).send({
        id,
        name: req.body.name,
        entity: req.body.entity,
        mapping: req.body.mapping,
        createdAt: now,
        updatedAt: now,
      });
    },
  );

  typed.delete(
    '/api/imports/presets/:id',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req, reply) => {
      const res = db.prepare('DELETE FROM import_presets WHERE id = ?').run(req.params.id);
      if (res.changes === 0) {
        return reply.status(404).send({
          error: 'PRESET_NOT_FOUND',
          message: 'Perfil de mapeo no encontrado',
        });
      }
      return { ok: true };
    },
  );
}
