import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import { StoreProfileSchema, type StoreProfile } from '@mtventas/shared';

function readSetting<T>(db: Database.Database, key: string, fallback: T): T {
  const row = db.prepare('SELECT value_json FROM settings WHERE key = ?').get(key) as
    | { value_json: string }
    | undefined;
  if (!row) return fallback;
  try {
    return JSON.parse(row.value_json) as T;
  } catch {
    return fallback;
  }
}

function writeSetting(db: Database.Database, key: string, value: unknown, now: string): void {
  db.prepare(
    `INSERT INTO settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
  ).run(key, JSON.stringify(value), now);
}

export function getStoreProfile(db: Database.Database): StoreProfile {
  const storeName = readSetting<string>(db, 'store.name', 'MTVentas');
  return {
    storeName,
    address: readSetting<string>(db, 'store.address', ''),
    phone: readSetting<string>(db, 'store.phone', ''),
    footerText: readSetting<string>(db, 'ticket.footer_text', '¡Gracias por su compra!'),
    paperWidth: readSetting<'58' | '80'>(db, 'ticket.paper_width', '80'),
    autoPrint: readSetting<boolean>(db, 'ticket.auto_print', true),
    openDrawer: readSetting<boolean>(db, 'ticket.open_drawer', true),
    taxEnabled: readSetting<boolean>(db, 'tax.enabled', false),
    taxName: readSetting<string>(db, 'tax.name', 'IVA'),
    taxRateBps: readSetting<number>(db, 'tax.rate_bps', 1600),
    taxIncluded: readSetting<boolean>(db, 'tax.included', true),
  };
}

export function registerSettingsRoutes(app: FastifyInstance, db: Database.Database): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get('/api/settings/store-profile', async () => getStoreProfile(db));

  typed.put(
    '/api/settings/store-profile',
    { schema: { body: StoreProfileSchema } },
    async (req) => {
      const now = new Date().toISOString();
      const body = req.body;
      const tx = db.transaction(() => {
        writeSetting(db, 'store.name', body.storeName, now);
        writeSetting(db, 'store.address', body.address, now);
        writeSetting(db, 'store.phone', body.phone, now);
        writeSetting(db, 'ticket.footer_text', body.footerText, now);
        writeSetting(db, 'ticket.paper_width', body.paperWidth, now);
        writeSetting(db, 'ticket.auto_print', body.autoPrint, now);
        writeSetting(db, 'ticket.open_drawer', body.openDrawer, now);
        writeSetting(db, 'tax.enabled', body.taxEnabled, now);
        writeSetting(db, 'tax.name', body.taxName, now);
        writeSetting(db, 'tax.rate_bps', body.taxRateBps, now);
        writeSetting(db, 'tax.included', body.taxIncluded, now);
      });
      tx.immediate();
      return getStoreProfile(db);
    },
  );
}
