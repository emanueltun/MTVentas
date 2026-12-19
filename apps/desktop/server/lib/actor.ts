import type Database from 'better-sqlite3';

export interface ActiveActor {
  terminalId: string;
  userId: string;
}

/**
 * Resolves the active terminal (preferring the authenticated request terminalId
 * in multicaja mode) and active user (preferring the authenticated X-User-Token
 * userId when present, falling back to the default active admin for legacy callers).
 */
export function resolveActiveActor(
  db: Database.Database,
  preferredTerminalId?: string | null,
  preferredUserId?: string | null,
): ActiveActor {
  const terminal = (
    preferredTerminalId
      ? db
          .prepare('SELECT id FROM terminals WHERE id = ? AND revoked_at IS NULL LIMIT 1')
          .get(preferredTerminalId)
      : db
          .prepare('SELECT id FROM terminals WHERE revoked_at IS NULL ORDER BY created_at ASC LIMIT 1')
          .get()
  ) as { id: string } | undefined;

  const user = (
    preferredUserId
      ? db.prepare('SELECT id FROM users WHERE id = ? AND active = 1 LIMIT 1').get(preferredUserId)
      : db
          .prepare(
            "SELECT id FROM users WHERE active = 1 ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, created_at ASC LIMIT 1",
          )
          .get()
  ) as { id: string } | undefined;

  if (!terminal || !user) {
    throw Object.assign(new Error('Completa la configuración inicial primero'), {
      statusCode: 409,
      code: 'SETUP_REQUIRED',
    });
  }

  return { terminalId: terminal.id, userId: user.id };
}
