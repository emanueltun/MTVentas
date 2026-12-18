import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import {
  BackupConfigSchema,
  RestoreBackupRequestSchema,
  RunBackupRequestSchema,
  type BackupConfig,
} from '@mtventas/shared';
import { listBackupFiles, restoreBackupToPath, runBackup } from './service.js';

function readConfig(db: Database.Database, defaultDir: string): BackupConfig {
  const row = db
    .prepare("SELECT value_json FROM settings WHERE key = 'backups.config'")
    .get() as { value_json: string } | undefined;
  if (!row) {
    return { enabled: true, keepLast: 10, directory: defaultDir };
  }
  try {
    const parsed = JSON.parse(row.value_json) as Partial<BackupConfig>;
    return {
      enabled: parsed.enabled ?? true,
      keepLast: parsed.keepLast ?? 10,
      directory: parsed.directory || defaultDir,
    };
  } catch {
    return { enabled: true, keepLast: 10, directory: defaultDir };
  }
}

export function registerBackupRoutes(
  app: FastifyInstance,
  db: Database.Database,
  defaultBackupsDir: string | null,
): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const resolvedDefault = defaultBackupsDir ?? '';

  typed.get('/api/backups/config', async () => readConfig(db, resolvedDefault));

  typed.put(
    '/api/backups/config',
    { schema: { body: BackupConfigSchema } },
    async (req) => {
      const next: BackupConfig = {
        enabled: req.body.enabled,
        keepLast: req.body.keepLast,
        directory: req.body.directory || resolvedDefault,
      };
      db.prepare(
        `INSERT INTO settings (key, value_json, updated_at)
         VALUES ('backups.config', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      ).run(JSON.stringify(next), new Date().toISOString());
      return next;
    },
  );

  typed.get('/api/backups', async () => {
    const cfg = readConfig(db, resolvedDefault);
    if (!cfg.directory) return [];
    return listBackupFiles(cfg.directory);
  });

  typed.post(
    '/api/backups/run',
    { schema: { body: RunBackupRequestSchema } },
    async (req, reply) => {
      const cfg = readConfig(db, resolvedDefault);
      if (!cfg.directory) {
        return reply.status(400).send({
          error: 'BACKUP_DIR_NOT_SET',
          message: 'Configura una carpeta de respaldos primero',
        });
      }
      const created = await runBackup(db, cfg.directory, {
        passphrase: req.body.passphrase,
        keepLast: cfg.keepLast,
      });
      return reply.status(201).send(created);
    },
  );

  typed.post(
    '/api/backups/restore',
    { schema: { body: RestoreBackupRequestSchema } },
    async (req, reply) => {
      const cfg = readConfig(db, resolvedDefault);
      if (!cfg.directory || db.memory) {
        return reply.status(400).send({
          error: 'RESTORE_UNAVAILABLE',
          message: 'Restauración no disponible en este entorno',
        });
      }
      const res = await restoreBackupToPath(
        db,
        cfg.directory,
        req.body.filename,
        db.name,
        req.body.passphrase,
      );
      return { ok: true, safetyBackup: res.safetyBackup };
    },
  );
}
