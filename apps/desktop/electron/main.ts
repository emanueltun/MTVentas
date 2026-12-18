import { app, BrowserWindow, ipcMain } from 'electron';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type Database from 'better-sqlite3';
import { openDatabase } from '../server/db/connection.js';
import { runMigrations } from '../server/db/migrator.js';
import { createServer } from '../server/app.js';
import { loadLocalConfig, saveLocalConfig, type LocalConfig } from './config-store.js';

let mainWindow: BrowserWindow | null = null;
let apiServer: FastifyInstance | null = null;
let dbInstance: Database.Database | null = null;
let localConfig: LocalConfig;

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
    localToken: localConfig.localToken,
    backupsDir: path.join(userDataDir, 'backups'),
  });

  // In monocaja mode, strictly bind to loopback only (never expose on LAN).
  const host = localConfig.mode === 'server' ? '0.0.0.0' : '127.0.0.1';
  await apiServer.listen({ host, port: localConfig.apiPort });
}

function registerIpcHandlers(): void {
  ipcMain.handle('mostrador:get-runtime', () => ({
    apiBaseUrl: getApiBaseUrl(),
    mode: localConfig.mode,
    localToken: localConfig.mode === 'monocaja' ? localConfig.localToken : null,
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

  ipcMain.handle('mostrador:save-client-config', (_evt, serverUrl: string) => {
    localConfig = {
      ...localConfig,
      mode: 'client',
      serverUrl: serverUrl.replace(/\/+$/, ''),
    };
    saveLocalConfig(app.getPath('userData'), localConfig);
    return { apiBaseUrl: getApiBaseUrl(), mode: localConfig.mode };
  });
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 1024,
    minHeight: 680,
    title: 'Mostrador — Punto de Venta',
    backgroundColor: '#FAF8F5',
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

app.whenReady().then(async () => {
  localConfig = loadLocalConfig(app.getPath('userData'));
  await startEmbeddedServer();
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', async () => {
  await apiServer?.close().catch(() => undefined);
  dbInstance?.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
