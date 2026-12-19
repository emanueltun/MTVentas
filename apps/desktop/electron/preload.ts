import { contextBridge, ipcRenderer } from 'electron';
import type { AppMode } from '@mtventas/shared';

export interface RuntimeInfo {
  apiBaseUrl: string;
  mode: AppMode;
  localToken: string | null;
  terminalCode: string | null;
  version: string;
  autoStart: boolean;
}

const bridge = {
  getRuntime: (): Promise<RuntimeInfo> => ipcRenderer.invoke('mostrador:get-runtime'),
  setAutoStart: (enabled: boolean): Promise<{ autoStart: boolean }> =>
    ipcRenderer.invoke('mostrador:set-auto-start', enabled),
  saveClientConfig: (payload: {
    serverUrl: string;
    clientToken?: string | null;
    terminalCode?: string | null;
  }): Promise<{ apiBaseUrl: string; mode: AppMode }> =>
    ipcRenderer.invoke('mostrador:save-client-config', payload),
  switchMode: (mode: 'monocaja' | 'server'): Promise<{ mode: AppMode; apiBaseUrl: string }> =>
    ipcRenderer.invoke('mostrador:switch-mode', mode),
  relaunchApp: (): Promise<void> => ipcRenderer.invoke('mostrador:relaunch'),
  printHtml: (html: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('mostrador:print-html', html),
};

contextBridge.exposeInMainWorld('mostrador', bridge);

export type MostradorBridge = typeof bridge;
