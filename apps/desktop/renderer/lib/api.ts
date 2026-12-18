import { MostradorApiClient } from '@mtventas/shared';
import { useAppStore } from '../stores/app-store';

let clientInstance: MostradorApiClient | null = null;
let currentToken: string | null = null;

export async function initApiClient(): Promise<MostradorApiClient> {
  if (clientInstance) return clientInstance;

  let baseUrl = 'http://127.0.0.1:47831';
  if (window.mostrador) {
    const runtime = await window.mostrador.getRuntime();
    baseUrl = runtime.apiBaseUrl;
    currentToken = runtime.localToken;
    useAppStore.getState().setMeta({ mode: runtime.mode });
  }

  clientInstance = new MostradorApiClient({
    baseUrl,
    getToken: () => currentToken,
    onNetworkError: () => {
      useAppStore.getState().setConnectionLost(true);
    },
  });

  return clientInstance;
}

export function getApiClient(): MostradorApiClient {
  if (!clientInstance) {
    throw new Error('API client not initialized yet');
  }
  return clientInstance;
}
