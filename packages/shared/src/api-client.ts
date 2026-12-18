import type {
  ApiErrorBody,
  CompleteSetupRequest,
  HealthResponse,
  SetupStatus,
} from './schemas/index.js';
import { HealthResponseSchema, SetupStatusSchema } from './schemas/index.js';

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export class NetworkConnectionError extends Error {
  constructor(message = 'Sin conexión con el servidor') {
    super(message);
    this.name = 'NetworkConnectionError';
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  getToken?: () => string | null;
  onNetworkError?: (error: NetworkConnectionError) => void;
  onUnauthorized?: () => void;
  timeoutMs?: number;
}

export class MostradorApiClient {
  private readonly baseUrl: string;
  private readonly getToken?: () => string | null;
  private readonly onNetworkError?: (error: NetworkConnectionError) => void;
  private readonly onUnauthorized?: () => void;
  private readonly timeoutMs: number;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.getToken = options.getToken;
    this.onNetworkError = options.onNetworkError;
    this.onUnauthorized = options.onUnauthorized;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  async request<T>(
    path: string,
    init: RequestInit = {},
    parse?: (data: unknown) => T,
  ): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    const headers = new Headers(init.headers);
    if (init.body !== undefined && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const token = this.getToken?.();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });
    } catch {
      const err = new NetworkConnectionError();
      this.onNetworkError?.(err);
      throw err;
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 401) {
      this.onUnauthorized?.();
    }

    const contentType = response.headers.get('content-type') ?? '';
    const isJson = contentType.includes('application/json');
    const body = isJson ? await response.json() : await response.text();

    if (!response.ok) {
      const errBody = (isJson ? body : {}) as Partial<ApiErrorBody>;
      throw new ApiClientError(
        response.status,
        errBody.error ?? 'HTTP_ERROR',
        errBody.message ?? `Error ${response.status}`,
        errBody.details,
      );
    }

    return parse ? parse(body) : (body as T);
  }

  health(): Promise<HealthResponse> {
    return this.request('/api/health', { method: 'GET' }, (data) =>
      HealthResponseSchema.parse(data),
    );
  }

  getSetupStatus(): Promise<SetupStatus> {
    return this.request('/api/setup/status', { method: 'GET' }, (data) =>
      SetupStatusSchema.parse(data),
    );
  }

  completeSetup(payload: CompleteSetupRequest): Promise<SetupStatus> {
    return this.request(
      '/api/setup/complete',
      { method: 'POST', body: JSON.stringify(payload) },
      (data) => SetupStatusSchema.parse(data),
    );
  }
}
