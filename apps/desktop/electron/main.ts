import { app, BrowserWindow, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type Database from 'better-sqlite3';
import { openDatabase } from '../server/db/connection.js';
import { runMigrations } from '../server/db/migrator.js';
import { createServer } from '../server/app.js';
import { loadLocalConfig, saveLocalConfig, type LocalConfig } from './config-store.js';
import { listBackupFiles, runBackup } from '../server/modules/backups/service.js';

let mainWindow: BrowserWindow | null = null;
let apiServer: FastifyInstance | null = null;
let dbInstance: Database.Database | null = null;
let localConfig: LocalConfig;
let backupTimer: NodeJS.Timeout | null = null;

const AUTO_BACKUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // check every 6h
const AUTO_BACKUP_MAX_AGE_MS = 24 * 60 * 60 * 1000; // run if latest backup > 24h old

const isDev = !app.isPackaged && Boolean(process.env.VITE_DEV_SERVER_URL || process.argv.includes('--dev'));

function getApiBaseUrl(): string {
  if (localConfig.mode === 'client' && localConfig.serverUrl) {
    return localConfig.serverUrl;
  }
  return `http://127.0.0.1:${localConfig.apiPort}`;
}

async function startEmbeddedServer(): Promise<void> {
  if (localConfig.mode === 'client') return;

  const userDataDir = app.getPath('userData');
  const dbPath = path.join(userDataDir, 'data', 'mostrador.db');
  const migrationsDir = path.join(__dirname, 'migrations');

  dbInstance = openDatabase({ filePath: dbPath });
  runMigrations(dbInstance, migrationsDir);

  apiServer = await createServer({
    db: dbInstance,
    mode: localConfig.mode,
    version: app.getVersion(),
    port: localConfig.apiPort,
    localToken: localConfig.localToken,
    backupsDir: path.join(userDataDir, 'backups'),
  });

  // In monocaja mode, strictly bind to loopback only (never expose on LAN).
  const host = localConfig.mode === 'server' ? '0.0.0.0' : '127.0.0.1';
  await apiServer.listen({ host, port: localConfig.apiPort });
}

async function restartEmbeddedServer(): Promise<void> {
  if (apiServer) {
    await apiServer.close().catch(() => undefined);
    apiServer = null;
  }
  if (dbInstance && localConfig.mode === 'client') {
    dbInstance.close();
    dbInstance = null;
  }
  if (localConfig.mode !== 'client') {
    if (!dbInstance) {
      await startEmbeddedServer();
      return;
    }
    apiServer = await createServer({
      db: dbInstance,
      mode: localConfig.mode,
      version: app.getVersion(),
      port: localConfig.apiPort,
      localToken: localConfig.localToken,
      backupsDir: path.join(app.getPath('userData'), 'backups'),
    });
    const host = localConfig.mode === 'server' ? '0.0.0.0' : '127.0.0.1';
    await apiServer.listen({ host, port: localConfig.apiPort });
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('mostrador:get-runtime', () => ({
    apiBaseUrl: getApiBaseUrl(),
    mode: localConfig.mode,
    localToken:
      localConfig.mode === 'client' ? localConfig.clientToken : localConfig.localToken,
    terminalCode: localConfig.terminalCode,
    version: app.getVersion(),
    autoStart: localConfig.autoStart,
  }));

  ipcMain.handle('mostrador:set-auto-start', (_evt, enabled: boolean) => {
    localConfig = { ...localConfig, autoStart: Boolean(enabled) };
    saveLocalConfig(app.getPath('userData'), localConfig);
    if (process.platform === 'win32' || process.platform === 'darwin') {
      app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    }
    return { autoStart: localConfig.autoStart };
  });

  ipcMain.handle(
    'mostrador:save-client-config',
    (_evt, payload: { serverUrl: string; clientToken?: string | null; terminalCode?: string | null }) => {
      localConfig = {
        ...localConfig,
        mode: 'client',
        serverUrl: payload.serverUrl.replace(/\/+$/, ''),
        clientToken: payload.clientToken ?? localConfig.clientToken,
        terminalCode: payload.terminalCode ?? localConfig.terminalCode,
      };
      saveLocalConfig(app.getPath('userData'), localConfig);
      return { apiBaseUrl: getApiBaseUrl(), mode: localConfig.mode };
    },
  );

  ipcMain.handle('mostrador:switch-mode', async (_evt, nextMode: 'monocaja' | 'server') => {
    if (localConfig.mode === 'client') {
      throw new Error('Una caja cliente no puede convertirse en servidor');
    }
    if (nextMode === 'monocaja' && dbInstance) {
      const now = new Date().toISOString();
      dbInstance
        .prepare("UPDATE terminals SET revoked_at = ? WHERE mode = 'client' AND revoked_at IS NULL")
        .run(now);
    }
    localConfig = { ...localConfig, mode: nextMode };
    saveLocalConfig(app.getPath('userData'), localConfig);
    await restartEmbeddedServer();
    return { mode: localConfig.mode, apiBaseUrl: getApiBaseUrl() };
  });

  ipcMain.handle('mostrador:relaunch', () => {
    app.relaunch();
    app.exit(0);
  });

  ipcMain.handle('mostrador:print-html', async (_evt, html: string) => {
    const printWin = new BrowserWindow({
      show: false,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    try {
      await printWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      await new Promise<void>((resolve, reject) => {
        printWin.webContents.print({ silent: false, printBackground: false }, (success, reason) => {
          if (success) resolve();
          else reject(new Error(reason || 'No se pudo imprimir el documento'));
        });
      });
      return { ok: true };
    } finally {
      printWin.close();
    }
  });
}

async function maybeRunScheduledBackup(): Promise<void> {
  if (!dbInstance || dbInstance.memory || localConfig.mode === 'client') return;
  try {
    const row = dbInstance
      .prepare("SELECT value_json FROM settings WHERE key = 'backups.config'")
      .get() as { value_json: string } | undefined;
    const defaultDir = path.join(app.getPath('userData'), 'backups');
    let enabled = true;
    let keepLast = 10;
    let directory = defaultDir;
    if (row) {
      const parsed = JSON.parse(row.value_json) as {
        enabled?: boolean;
        keepLast?: number;
        directory?: string;
      };
      enabled = parsed.enabled ?? true;
      keepLast = parsed.keepLast ?? 10;
      directory = parsed.directory || defaultDir;
    }
    if (!enabled || !directory) return;

    const existing = listBackupFiles(directory).filter((f) => !f.filename.startsWith('safety-'));
    const latestTs = existing[0] ? Date.parse(existing[0].createdAt) : 0;
    if (Date.now() - latestTs < AUTO_BACKUP_MAX_AGE_MS) return;

    await runBackup(dbInstance, directory, { keepLast, prefix: 'mtventas-auto' });
  } catch {
    // Non-fatal: never block or crash the POS on background backup errors
  }
}

function startBackupScheduler(): void {
  if (backupTimer) clearInterval(backupTimer);
  setTimeout(() => {
    void maybeRunScheduledBackup();
  }, 30_000);
  backupTimer = setInterval(() => {
    void maybeRunScheduledBackup();
  }, AUTO_BACKUP_INTERVAL_MS);
}

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '../dist/logo-mark.png'),
    path.join(__dirname, '../public/logo-mark.png'),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

function createWindow(): void {
  const iconPath = resolveAppIconPath();
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 680,
    title: 'MTVentas — Punto de Venta',
    backgroundColor: '#F4F7FA',
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (isDev) {
    void mainWindow.loadURL('http://localhost:5173');
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    const iconPath = resolveAppIconPath();
    if (process.platform === 'darwin' && iconPath) {
      app.dock?.setIcon(iconPath);
    }
    localConfig = loadLocalConfig(app.getPath('userData'));
    await startEmbeddedServer();
    startBackupScheduler();
    registerIpcHandlers();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
}

app.on('before-quit', async () => {
  if (backupTimer) {
    clearInterval(backupTimer);
    backupTimer = null;
  }
  await apiServer?.close().catch(() => undefined);
  dbInstance?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
