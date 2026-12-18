import type Database from 'better-sqlite3';

export interface ActiveActor {
  terminalId: string;
  userId: string;
}

/**
 * Resolves the active terminal and default actor for requests before full
 * per-user PIN sessions are wired (Phase 8). Throws if setup is incomplete.
 */
export function resolveActiveActor(db: Database.Database): ActiveActor {
  const terminal = db
    .prepare('SELECT id FROM terminals WHERE revoked_at IS NULL ORDER BY created_at ASC LIMIT 1')
    .get() as { id: string } | undefined;
  const user = db
    .prepare("SELECT id FROM users WHERE active = 1 ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, created_at ASC LIMIT 1")
    .get() as { id: string } | undefined;

  if (!terminal || !user) {
    throw Object.assign(new Error('Completa la configuración inicial primero'), {
      statusCode: 409,
      code: 'SETUP_REQUIRED',
    });
  }

  return { terminalId: terminal.id, userId: user.id };
}
