import type { AppMode } from '@mtventas/shared';

export interface RuntimeInfo {
  apiBaseUrl: string;
  mode: AppMode;
  localToken: string | null;
  terminalCode: string | null;
  version: string;
  autoStart: boolean;
}

declare global {
  interface Window {
    mostrador?: {
      getRuntime: () => Promise<RuntimeInfo>;
      setAutoStart: (enabled: boolean) => Promise<{ autoStart: boolean }>;
      saveClientConfig: (payload: {
        serverUrl: string;
        clientToken?: string | null;
        terminalCode?: string | null;
      }) => Promise<{ apiBaseUrl: string; mode: AppMode }>;
      switchMode: (mode: 'monocaja' | 'server') => Promise<{ mode: AppMode; apiBaseUrl: string }>;
      relaunchApp: () => Promise<void>;
      printHtml: (html: string) => Promise<{ ok: boolean }>;
    };
  }
}

export {};
