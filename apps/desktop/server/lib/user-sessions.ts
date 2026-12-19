import crypto from 'node:crypto';
import type { UserRole } from '@mtventas/shared';

export interface UserSession {
  userId: string;
  role: UserRole;
  name: string;
  createdAt: string;
}

const sessions = new Map<string, UserSession>();

export function createUserSession(user: {
  id: string;
  role: UserRole;
  name: string;
}): string {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, {
    userId: user.id,
    role: user.role,
    name: user.name,
    createdAt: new Date().toISOString(),
  });
  return token;
}

export function getUserSession(token: string): UserSession | null {
  return sessions.get(token) ?? null;
}

export function deleteUserSession(token: string): void {
  sessions.delete(token);
}
