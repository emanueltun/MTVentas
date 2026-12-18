import fs from 'node:fs';
import path from 'node:path';
import type { AppMode } from '@mtventas/shared';
import { generateToken } from '../server/lib/crypto.js';

export interface LocalConfig {
  mode: AppMode;
  apiPort: number;
  serverUrl: string | null;
  localToken: string;
  clientToken: string | null;
  terminalCode: string | null;
  autoStart: boolean;
}

const DEFAULT_PORT = 47831;

export function getConfigPath(userDataDir: string): string {
  return path.join(userDataDir, 'mostrador-config.json');
}

export function loadLocalConfig(userDataDir: string): LocalConfig {
  const filePath = getConfigPath(userDataDir);
  if (fs.existsSync(filePath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<LocalConfig>;
      return {
        mode: raw.mode ?? 'monocaja',
        apiPort: raw.apiPort ?? DEFAULT_PORT,
        serverUrl: raw.serverUrl ?? null,
        localToken: raw.localToken ?? generateToken(),
        clientToken: raw.clientToken ?? null,
        terminalCode: raw.terminalCode ?? null,
        autoStart: raw.autoStart ?? false,
      };
    } catch {
      // Fall through and recreate default config safely
    }
  }
  const config: LocalConfig = {
    mode: 'monocaja',
    apiPort: DEFAULT_PORT,
    serverUrl: null,
    localToken: generateToken(),
    clientToken: null,
    terminalCode: 'C1',
    autoStart: false,
  };
  saveLocalConfig(userDataDir, config);
  return config;
}

export function saveLocalConfig(userDataDir: string, config: LocalConfig): void {
  fs.mkdirSync(userDataDir, { recursive: true });
  const filePath = getConfigPath(userDataDir);
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(config, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}
