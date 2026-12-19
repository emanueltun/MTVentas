import { MostradorApiClient } from '@mtventas/shared';
import { useAppStore } from '../stores/app-store';

const USER_TOKEN_STORAGE_KEY = 'mostrador.userToken';

let clientInstance: MostradorApiClient | null = null;
let currentToken: string | null = null;
let currentUserToken: string | null = readStoredUserToken();

function readStoredUserToken(): string | null {
  try {
    return window.sessionStorage.getItem(USER_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getUserSessionToken(): string | null {
  return currentUserToken;
}

export function setUserSessionToken(token: string | null): void {
  currentUserToken = token;
  try {
    if (token) {
      window.sessionStorage.setItem(USER_TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(USER_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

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
    getUserToken: () => currentUserToken,
    onNetworkError: () => {
      useAppStore.getState().setConnectionLost(true);
    },
    onUnauthorized: (code) => {
      if (code === 'USER_SESSION_INVALID') {
        setUserSessionToken(null);
        useAppStore.getState().logout();
      }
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
