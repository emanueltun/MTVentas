import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import os from 'node:os';
import { z } from 'zod';
import { PairingClaimRequestSchema, type AppMode, type Terminal } from '@mtventas/shared';
import { generateToken, hashToken } from '../../lib/crypto.js';

interface TerminalRow {
  id: string;
  code: string;
  name: string;
  mode: AppMode;
  last_seen_at: string | null;
  created_at: string;
  revoked_at: string | null;
}

function mapTerminal(r: TerminalRow): Terminal {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    mode: r.mode,
    lastSeenAt: r.last_seen_at,
    createdAt: r.created_at,
    revokedAt: r.revoked_at,
  };
}

export function getLanAddresses(): string[] {
  const nets = os.networkInterfaces();
  const addrs: string[] = [];
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === 'IPv4' && !net.internal) {
        addrs.push(net.address);
      }
    }
  }
  return addrs.length > 0 ? addrs : ['127.0.0.1'];
}

function nextTerminalCode(db: Database.Database): string {
  const rows = db.prepare('SELECT code FROM terminals').all() as Array<{ code: string }>;
  let maxNum = 0;
  for (const r of rows) {
    const match = /^C(\d+)$/.exec(r.code);
    if (match) {
      const n = Number(match[1]);
      if (Number.isInteger(n) && n > maxNum) maxNum = n;
    }
  }
  return `C${maxNum + 1}`;
}

export function registerTerminalRoutes(
  app: FastifyInstance,
  db: Database.Database,
  port: number,
): void {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get('/api/terminals', async () => {
    const rows = db
      .prepare('SELECT id, code, name, mode, last_seen_at, created_at, revoked_at FROM terminals ORDER BY created_at ASC')
      .all() as TerminalRow[];
    return rows.map(mapTerminal);
  });

  typed.post('/api/terminals/pairing-code', async () => {
    // 6-digit numeric pairing code valid for 10 minutes
    const code = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    db.prepare('DELETE FROM pairing_codes WHERE used_at IS NOT NULL OR expires_at < ?').run(
      new Date().toISOString(),
    );
    db.prepare('INSERT INTO pairing_codes (code, expires_at, used_at, terminal_id) VALUES (?, ?, NULL, NULL)').run(
      code,
      expiresAt,
    );

    return {
      code,
      expiresAt,
      lanAddresses: getLanAddresses(),
      port,
    };
  });

  typed.post(
    '/api/pairing/claim',
    { schema: { body: PairingClaimRequestSchema } },
    async (req, reply) => {
      const now = new Date().toISOString();
      const { code, terminalName } = req.body;

      const rawToken = generateToken();
      const tokenHash = hashToken(rawToken);
      const terminalId = crypto.randomUUID();
      let assignedCode = '';

      const tx = db.transaction(() => {
        const pairing = db
          .prepare('SELECT code, expires_at, used_at FROM pairing_codes WHERE code = ?')
          .get(code) as { code: string; expires_at: string; used_at: string | null } | undefined;

        if (!pairing || pairing.used_at !== null || pairing.expires_at < now) {
          throw Object.assign(
            new Error('Código de emparejamiento inválido o expirado'),
            { statusCode: 400, code: 'INVALID_PAIRING_CODE' },
          );
        }

        assignedCode = nextTerminalCode(db);

        db.prepare(
          `INSERT INTO terminals (id, code, name, mode, token_hash, last_seen_at, created_at)
           VALUES (?, ?, ?, 'client', ?, ?, ?)`,
        ).run(terminalId, assignedCode, terminalName, tokenHash, now, now);

        db.prepare('INSERT INTO folio_counters (terminal_id, last_number) VALUES (?, 0)').run(
          terminalId,
        );

        db.prepare('UPDATE pairing_codes SET used_at = ?, terminal_id = ? WHERE code = ?').run(
          now,
          terminalId,
          code,
        );

        db.prepare(
          `INSERT INTO audit_log (id, action, entity_type, entity_id, terminal_id, payload_json, created_at)
           VALUES (?, 'terminal.paired', 'terminal', ?, ?, ?, ?)`,
        ).run(
          crypto.randomUUID(),
          terminalId,
          terminalId,
          JSON.stringify({ code: assignedCode, terminalName }),
          now,
        );
      });

      tx.immediate();

      const row = db
        .prepare('SELECT id, code, name, mode, last_seen_at, created_at, revoked_at FROM terminals WHERE id = ?')
        .get(terminalId) as TerminalRow;

      return reply.status(201).send({
        token: rawToken,
        terminal: mapTerminal(row),
      });
    },
  );

  typed.post(
    '/api/terminals/:id/revoke',
    { schema: { params: z.object({ id: z.string().uuid() }) } },
    async (req, reply) => {
      const target = db
        .prepare('SELECT id, code, mode, revoked_at FROM terminals WHERE id = ?')
        .get(req.params.id) as
        | { id: string; code: string; mode: AppMode; revoked_at: string | null }
        | undefined;

      if (!target) {
        return reply.status(404).send({
          error: 'TERMINAL_NOT_FOUND',
          message: 'Caja no encontrada',
        });
      }
      if (target.mode !== 'client') {
        return reply.status(400).send({
          error: 'CANNOT_REVOKE_PRIMARY',
          message: 'No puedes revocar la caja principal del servidor',
        });
      }

      const now = new Date().toISOString();
      db.prepare('UPDATE terminals SET revoked_at = ? WHERE id = ?').run(now, target.id);
      db.prepare(
        `INSERT INTO audit_log (id, action, entity_type, entity_id, terminal_id, payload_json, created_at)
         VALUES (?, 'terminal.revoked', 'terminal', ?, ?, ?, ?)`,
      ).run(
        crypto.randomUUID(),
        target.id,
        target.id,
        JSON.stringify({ code: target.code }),
        now,
      );

      const updated = db
        .prepare('SELECT id, code, name, mode, last_seen_at, created_at, revoked_at FROM terminals WHERE id = ?')
        .get(target.id) as TerminalRow;
      return mapTerminal(updated);
    },
  );
}
