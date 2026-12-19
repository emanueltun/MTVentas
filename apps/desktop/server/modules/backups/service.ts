import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { BackupFile } from '@mtventas/shared';

// Binary envelope for encrypted backups: magic (8B) + salt (16B) + iv (12B) + tag (16B) + ciphertext
const MAGIC = Buffer.from('MSTRBAK1', 'ascii');
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return crypto.scryptSync(passphrase, salt, 32, { N: 16384, r: 8, p: 1 });
}

export function encryptBuffer(plain: Buffer, passphrase: string): Buffer {
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = deriveKey(passphrase, salt);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, salt, iv, tag, encrypted]);
}

export function decryptBuffer(envelope: Buffer, passphrase: string): Buffer {
  const headerLen = MAGIC.length + SALT_LEN + IV_LEN + TAG_LEN;
  if (envelope.length < headerLen || !envelope.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw Object.assign(new Error('El archivo de respaldo cifrado no es válido'), {
      statusCode: 400,
      code: 'INVALID_BACKUP_FORMAT',
    });
  }
  let offset = MAGIC.length;
  const salt = envelope.subarray(offset, offset + SALT_LEN);
  offset += SALT_LEN;
  const iv = envelope.subarray(offset, offset + IV_LEN);
  offset += IV_LEN;
  const tag = envelope.subarray(offset, offset + TAG_LEN);
  offset += TAG_LEN;
  const ciphertext = envelope.subarray(offset);

  const key = deriveKey(passphrase, salt);
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw Object.assign(new Error('Contraseña incorrecta o respaldo dañado'), {
      statusCode: 403,
      code: 'INVALID_PASSPHRASE',
    });
  }
}

export function listBackupFiles(backupsDir: string): BackupFile[] {
  if (!fs.existsSync(backupsDir)) return [];
  const entries = fs
    .readdirSync(backupsDir)
    .filter((f) => f.endsWith('.db') || f.endsWith('.db.enc'));

  const files: BackupFile[] = entries.map((filename) => {
    const stat = fs.statSync(path.join(backupsDir, filename));
    return {
      filename,
      sizeBytes: stat.size,
      encrypted: filename.endsWith('.db.enc'),
      createdAt: stat.mtime.toISOString(),
    };
  });

  return files.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function pruneBackups(backupsDir: string, keepLast: number): void {
  const files = listBackupFiles(backupsDir).filter((f) => !f.filename.startsWith('safety-'));
  for (const old of files.slice(keepLast)) {
    fs.rmSync(path.join(backupsDir, old.filename), { force: true });
  }
}

export async function runBackup(
  db: Database.Database,
  backupsDir: string,
  options?: { passphrase?: string; keepLast?: number; prefix?: string },
): Promise<BackupFile> {
  if (db.memory) {
    throw Object.assign(new Error('Los respaldos no aplican para bases en memoria'), {
      statusCode: 400,
      code: 'IN_MEMORY_DB',
    });
  }

  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const prefix = options?.prefix ?? 'mostrador-backup';
  const tempPath = path.join(backupsDir, `${prefix}-${stamp}.db`);

  await db.backup(tempPath);

  let finalFilename = path.basename(tempPath);
  if (options?.passphrase) {
    const plain = fs.readFileSync(tempPath);
    const enc = encryptBuffer(plain, options.passphrase);
    finalFilename = `${finalFilename}.enc`;
    fs.writeFileSync(path.join(backupsDir, finalFilename), enc);
    fs.rmSync(tempPath, { force: true });
  }

  if (options?.keepLast && options.keepLast > 0) {
    pruneBackups(backupsDir, options.keepLast);
  }

  const stat = fs.statSync(path.join(backupsDir, finalFilename));
  return {
    filename: finalFilename,
    sizeBytes: stat.size,
    encrypted: finalFilename.endsWith('.db.enc'),
    createdAt: stat.mtime.toISOString(),
  };
}

/**
 * Restores a backup into a target file path after verifying encryption/passphrase,
 * creating a safety backup of the current live DB first.
 */
export async function restoreBackupToPath(
  db: Database.Database,
  backupsDir: string,
  filename: string,
  targetDbPath: string,
  passphrase?: string,
): Promise<{ safetyBackup: string }> {
  const safeName = path.basename(filename);
  const srcPath = path.join(backupsDir, safeName);
  if (!fs.existsSync(srcPath)) {
    throw Object.assign(new Error('Archivo de respaldo no encontrado'), {
      statusCode: 404,
      code: 'BACKUP_NOT_FOUND',
    });
  }

  let plainBytes: Buffer;
  const raw = fs.readFileSync(srcPath);
  if (safeName.endsWith('.db.enc')) {
    if (!passphrase) {
      throw Object.assign(new Error('Este respaldo está cifrado. Ingresa la contraseña.'), {
        statusCode: 400,
        code: 'PASSPHRASE_REQUIRED',
      });
    }
    plainBytes = decryptBuffer(raw, passphrase);
  } else {
    plainBytes = raw;
  }

  // Validate backup integrity in a temp file BEFORE touching the live database
  const tmpRestore = path.join(backupsDir, `.restore-src-${crypto.randomUUID()}.db`);
  fs.writeFileSync(tmpRestore, plainBytes);
  let srcDb: Database.Database | null = null;
  let safety: BackupFile;
  try {
    try {
      srcDb = new Database(tmpRestore, { readonly: true, fileMustExist: true });
      const check = srcDb.pragma('integrity_check', { simple: true }) as string;
      if (check !== 'ok') {
        throw new Error(`integrity_check returned ${check}`);
      }
    } catch {
      throw Object.assign(new Error('El archivo de respaldo está dañado o no es una base válida'), {
        statusCode: 400,
        code: 'CORRUPT_BACKUP',
      });
    }

    // Always take a safety backup of the live database before overwriting
    safety = await runBackup(db, backupsDir, { prefix: 'safety-before-restore' });

    // Restore via SQLite's Online Backup API to avoid Windows file locks and keep WAL consistent
    db.pragma('wal_checkpoint(TRUNCATE)');
    await srcDb.backup(targetDbPath);
    db.pragma('wal_checkpoint(TRUNCATE)');
  } finally {
    srcDb?.close();
    fs.rmSync(tmpRestore, { force: true });
  }

  return { safetyBackup: safety.filename };
}
