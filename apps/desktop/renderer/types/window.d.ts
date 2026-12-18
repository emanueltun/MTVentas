import type { AppMode } from '@mtventas/shared';

export interface RuntimeInfo {
  apiBaseUrl: string;
  mode: AppMode;
  localToken: string | null;
  version: string;
  autoStart: boolean;
}

declare global {
  interface Window {
    mostrador?: {
      getRuntime: () => Promise<RuntimeInfo>;
      setAutoStart: (enabled: boolean) => Promise<{ autoStart: boolean }>;
      saveClientConfig: (serverUrl: string) => Promise<{ apiBaseUrl: string; mode: AppMode }>;
    };
  }
}

export {};
