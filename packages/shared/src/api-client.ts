import type {
  ApiErrorBody,
  BackupConfig,
  BackupFile,
  CashMovement,
  CashSessionSummary,
  Category,
  CategoryCreate,
  CategoryUpdate,
  CashSession,
  ClosedCashSession,
  CompleteSetupRequest,
  CreateInventoryMovementRequest,
  CreateSaleRequest,
  Customer,
  CustomerAbonoRequest,
  CustomerAjusteRequest,
  CustomerCreate,
  CustomerDetailResponse,
  CustomerUpdate,
  Expense,
  ExpenseCreate,
  HealthResponse,
  HeldSale,
  HeldSaleCreate,
  ImportBatch,
  ImportExecuteRequest,
  ImportParseRequest,
  ImportParseResponse,
  ImportPreset,
  ImportPresetCreate,
  ImportPreviewRequest,
  ImportPreviewResponse,
  InventoryMovement,
  PairingClaimRequest,
  PairingClaimResponse,
  PairingCodeResponse,
  PinLoginResponse,
  Product,
  ProductCreate,
  ProductListQuery,
  ProductListResponse,
  ProductUpdate,
  ReportQuery,
  ReportSummary,
  SaleListQuery,
  SaleListResponse,
  SaleResponse,
  SetupStatus,
  ShoppingListResponse,
  StoreProfile,
  Terminal,
  UserCreate,
  UserSummary,
  UserUpdate,
} from './schemas/index.js';
import {
  BackupConfigSchema,
  BackupFileSchema,
  CashMovementSchema,
  CashSessionSchema,
  CashSessionSummarySchema,
  CategorySchema,
  ClosedCashSessionSchema,
  CustomerDetailResponseSchema,
  CustomerSchema,
  ExpenseSchema,
  HealthResponseSchema,
  HeldSaleSchema,
  ImportBatchSchema,
  ImportParseResponseSchema,
  ImportPresetSchema,
  ImportPreviewResponseSchema,
  InventoryMovementSchema,
  PairingClaimResponseSchema,
  PairingCodeResponseSchema,
  PinLoginResponseSchema,
  ProductListResponseSchema,
  ProductSchema,
  ReportSummarySchema,
  SaleListResponseSchema,
  SaleResponseSchema,
  SetupStatusSchema,
  ShoppingListResponseSchema,
  StoreProfileSchema,
  TerminalSchema,
  UserSummarySchema,
} from './schemas/index.js';
import { z } from 'zod';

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
  getUserToken?: () => string | null;
  onNetworkError?: (error: NetworkConnectionError) => void;
  onUnauthorized?: (code?: string) => void;
  timeoutMs?: number;
}

export class MostradorApiClient {
  private readonly baseUrl: string;
  private readonly getToken?: () => string | null;
  private readonly getUserToken?: () => string | null;
  private readonly onNetworkError?: (error: NetworkConnectionError) => void;
  private readonly onUnauthorized?: (code?: string) => void;
  private readonly timeoutMs: number;

  constructor(options: ApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.getToken = options.getToken;
    this.getUserToken = options.getUserToken;
    this.onNetworkError = options.onNetworkError;
    this.onUnauthorized = options.onUnauthorized;
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  getBaseUrl(): string {
    return this.baseUrl;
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
    const userToken = this.getUserToken?.();
    if (userToken) {
      headers.set('X-User-Token', userToken);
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

    const contentType = response.headers.get('content-type') ?? '';
    const isJson = contentType.includes('application/json');
    const body = isJson ? await response.json() : await response.text();

    if (!response.ok) {
      const errBody = (isJson ? body : {}) as Partial<ApiErrorBody>;
      if (response.status === 401 && path !== '/api/auth/pin-login') {
        this.onUnauthorized?.(errBody.error);
      }
      throw new ApiClientError(
        response.status,
        errBody.error ?? 'HTTP_ERROR',
        errBody.message ?? `Error ${response.status}`,
        errBody.details,
      );
    }

    return parse ? parse(body) : (body as T);
  }

  async downloadBlob(path: string): Promise<Blob> {
    const headers = new Headers();
    const token = this.getToken?.();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    const userToken = this.getUserToken?.();
    if (userToken) {
      headers.set('X-User-Token', userToken);
    }
    const response = await fetch(`${this.baseUrl}${path}`, { headers });
    if (!response.ok) {
      throw new ApiClientError(
        response.status,
        'DOWNLOAD_ERROR',
        'No se pudo descargar el archivo',
      );
    }
    return response.blob();
  }

  // ── System & Setup ──────────────────────────────────────────────────────────
  health(): Promise<HealthResponse> {
    return this.request('/api/health', { method: 'GET' }, (d) => HealthResponseSchema.parse(d));
  }

  getSetupStatus(): Promise<SetupStatus> {
    return this.request('/api/setup/status', { method: 'GET' }, (d) => SetupStatusSchema.parse(d));
  }

  completeSetup(payload: CompleteSetupRequest): Promise<SetupStatus> {
    return this.request(
      '/api/setup/complete',
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => SetupStatusSchema.parse(d),
    );
  }

  // ── Categories ──────────────────────────────────────────────────────────────
  listCategories(): Promise<Category[]> {
    return this.request('/api/categories', { method: 'GET' }, (d) =>
      z.array(CategorySchema).parse(d),
    );
  }

  createCategory(payload: CategoryCreate): Promise<Category> {
    return this.request(
      '/api/categories',
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => CategorySchema.parse(d),
    );
  }

  updateCategory(id: string, payload: CategoryUpdate): Promise<Category> {
    return this.request(
      `/api/categories/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      (d) => CategorySchema.parse(d),
    );
  }

  deleteCategory(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/categories/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ── Products ────────────────────────────────────────────────────────────────
  listProducts(query: ProductListQuery = {}): Promise<ProductListResponse> {
    const params = new URLSearchParams();
    if (query.search) params.set('search', query.search);
    if (query.categoryId) params.set('categoryId', query.categoryId);
    if (query.status) params.set('status', query.status);
    if (query.includeInactive !== undefined) {
      params.set('includeInactive', String(query.includeInactive));
    }
    if (query.limit !== undefined) params.set('limit', String(query.limit));
    if (query.offset !== undefined) params.set('offset', String(query.offset));
    const qs = params.toString();
    return this.request(`/api/products${qs ? `?${qs}` : ''}`, { method: 'GET' }, (d) =>
      ProductListResponseSchema.parse(d),
    );
  }

  getProductByBarcode(barcode: string): Promise<Product> {
    return this.request(
      `/api/products/by-barcode/${encodeURIComponent(barcode)}`,
      { method: 'GET' },
      (d) => ProductSchema.parse(d),
    );
  }

  createProduct(payload: ProductCreate): Promise<Product> {
    return this.request('/api/products', { method: 'POST', body: JSON.stringify(payload) }, (d) =>
      ProductSchema.parse(d),
    );
  }

  updateProduct(id: string, payload: ProductUpdate): Promise<Product> {
    return this.request(
      `/api/products/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      (d) => ProductSchema.parse(d),
    );
  }

  deleteProduct(id: string): Promise<Product> {
    return this.request(`/api/products/${encodeURIComponent(id)}`, { method: 'DELETE' }, (d) =>
      ProductSchema.parse(d),
    );
  }

  exportProducts(format: 'xlsx' | 'csv'): Promise<Blob> {
    return this.downloadBlob(`/api/products/export?format=${format}`);
  }

  // ── Imports ─────────────────────────────────────────────────────────────────
  parseImportFile(payload: ImportParseRequest): Promise<ImportParseResponse> {
    return this.request(
      '/api/imports/parse',
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => ImportParseResponseSchema.parse(d),
    );
  }

  previewImport(payload: ImportPreviewRequest): Promise<ImportPreviewResponse> {
    return this.request(
      '/api/imports/preview',
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => ImportPreviewResponseSchema.parse(d),
    );
  }

  executeImport(payload: ImportExecuteRequest): Promise<ImportBatch> {
    return this.request(
      '/api/imports/execute',
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => ImportBatchSchema.parse(d),
    );
  }

  listImportBatches(): Promise<ImportBatch[]> {
    return this.request('/api/imports/batches', { method: 'GET' }, (d) =>
      z.array(ImportBatchSchema).parse(d),
    );
  }

  downloadImportReportCsv(batchId: string): Promise<Blob> {
    return this.downloadBlob(`/api/imports/batches/${encodeURIComponent(batchId)}/report.csv`);
  }

  listImportPresets(entity?: string): Promise<ImportPreset[]> {
    const qs = entity ? `?entity=${encodeURIComponent(entity)}` : '';
    return this.request(`/api/imports/presets${qs}`, { method: 'GET' }, (d) =>
      z.array(ImportPresetSchema).parse(d),
    );
  }

  createImportPreset(payload: ImportPresetCreate): Promise<ImportPreset> {
    return this.request(
      '/api/imports/presets',
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => ImportPresetSchema.parse(d),
    );
  }

  deleteImportPreset(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/imports/presets/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ── Cash Sessions & Movements ───────────────────────────────────────────────
  getCurrentCashSession(): Promise<CashSession | null> {
    return this.request('/api/cash-sessions/current', { method: 'GET' }, (d) =>
      d === null ? null : CashSessionSchema.parse(d),
    );
  }

  openCashSession(payload: {
    openingFloatCents: number;
    notes?: string | null;
  }): Promise<CashSession> {
    return this.request(
      '/api/cash-sessions/open',
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => CashSessionSchema.parse(d),
    );
  }

  createCashMovement(payload: {
    cashSessionId: string;
    type: 'ingreso' | 'retiro';
    amountCents: number;
    reason: string;
  }): Promise<CashMovement> {
    return this.request(
      '/api/cash-movements',
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => CashMovementSchema.parse(d),
    );
  }

  getCashSessionSummary(): Promise<CashSessionSummary | null> {
    return this.request('/api/cash-sessions/current/summary', { method: 'GET' }, (d) =>
      d === null ? null : CashSessionSummarySchema.parse(d),
    );
  }

  closeCashSession(payload: {
    cashSessionId: string;
    countedCashCents: number;
    notes?: string | null;
  }): Promise<ClosedCashSession> {
    return this.request(
      '/api/cash-sessions/close',
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => ClosedCashSessionSchema.parse(d),
    );
  }

  listCashSessionHistory(): Promise<ClosedCashSession[]> {
    return this.request('/api/cash-sessions/history', { method: 'GET' }, (d) =>
      z.array(ClosedCashSessionSchema).parse(d),
    );
  }

  createExpense(payload: ExpenseCreate): Promise<Expense> {
    return this.request('/api/expenses', { method: 'POST', body: JSON.stringify(payload) }, (d) =>
      ExpenseSchema.parse(d),
    );
  }

  // ── Customers (Crédito) ─────────────────────────────────────────────────────
  listCustomers(
    search?: string,
    filter?: 'all' | 'with_balance' | 'ok' | 'exceeded',
  ): Promise<Customer[]> {
    const qs = new URLSearchParams();
    if (search) qs.set('search', search);
    if (filter) qs.set('filter', filter);
    const q = qs.toString();
    return this.request(`/api/customers${q ? `?${q}` : ''}`, { method: 'GET' }, (d) =>
      z.array(CustomerSchema).parse(d),
    );
  }

  getCustomerDetail(id: string): Promise<CustomerDetailResponse> {
    return this.request(`/api/customers/${encodeURIComponent(id)}`, { method: 'GET' }, (d) =>
      CustomerDetailResponseSchema.parse(d),
    );
  }

  createCustomer(payload: CustomerCreate): Promise<Customer> {
    return this.request('/api/customers', { method: 'POST', body: JSON.stringify(payload) }, (d) =>
      CustomerSchema.parse(d),
    );
  }

  updateCustomer(id: string, payload: CustomerUpdate): Promise<Customer> {
    return this.request(
      `/api/customers/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      (d) => CustomerSchema.parse(d),
    );
  }

  deactivateCustomer(id: string): Promise<Customer> {
    return this.request(
      `/api/customers/${encodeURIComponent(id)}/deactivate`,
      { method: 'POST' },
      (d) => CustomerSchema.parse(d),
    );
  }

  recordCustomerAbono(id: string, payload: CustomerAbonoRequest): Promise<CustomerDetailResponse> {
    return this.request(
      `/api/customers/${encodeURIComponent(id)}/abonos`,
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => CustomerDetailResponseSchema.parse(d),
    );
  }

  recordCustomerAjuste(
    id: string,
    payload: CustomerAjusteRequest,
  ): Promise<CustomerDetailResponse> {
    return this.request(
      `/api/customers/${encodeURIComponent(id)}/ajustes`,
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => CustomerDetailResponseSchema.parse(d),
    );
  }

  // ── Settings (Store profile & Ticket template) ──────────────────────────────
  getStoreProfile(): Promise<StoreProfile> {
    return this.request('/api/settings/store-profile', { method: 'GET' }, (d) =>
      StoreProfileSchema.parse(d),
    );
  }

  updateStoreProfile(payload: StoreProfile): Promise<StoreProfile> {
    return this.request(
      '/api/settings/store-profile',
      { method: 'PUT', body: JSON.stringify(payload) },
      (d) => StoreProfileSchema.parse(d),
    );
  }

  // ── Multi-caja Terminals & Pairing ──────────────────────────────────────────
  listTerminals(): Promise<Terminal[]> {
    return this.request('/api/terminals', { method: 'GET' }, (d) =>
      z.array(TerminalSchema).parse(d),
    );
  }

  generatePairingCode(): Promise<PairingCodeResponse> {
    return this.request('/api/terminals/pairing-code', { method: 'POST' }, (d) =>
      PairingCodeResponseSchema.parse(d),
    );
  }

  claimPairingCode(payload: PairingClaimRequest): Promise<PairingClaimResponse> {
    return this.request(
      '/api/pairing/claim',
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => PairingClaimResponseSchema.parse(d),
    );
  }

  revokeTerminal(id: string): Promise<Terminal> {
    return this.request(`/api/terminals/${encodeURIComponent(id)}/revoke`, { method: 'POST' }, (d) =>
      TerminalSchema.parse(d),
    );
  }

  // ── Sales & Held Sales ──────────────────────────────────────────────────────
  listSales(query?: SaleListQuery): Promise<SaleListResponse> {
    const qs = new URLSearchParams();
    if (query?.search) qs.set('search', query.search);
    if (query?.from) qs.set('from', query.from);
    if (query?.to) qs.set('to', query.to);
    if (query?.status && query.status !== 'all') qs.set('status', query.status);
    if (query?.method && query.method !== 'all') qs.set('method', query.method);
    if (query?.limit) qs.set('limit', String(query.limit));
    const q = qs.toString();
    return this.request(`/api/sales${q ? `?${q}` : ''}`, { method: 'GET' }, (d) =>
      SaleListResponseSchema.parse(d),
    );
  }

  getSale(id: string): Promise<SaleResponse> {
    return this.request(`/api/sales/${encodeURIComponent(id)}`, { method: 'GET' }, (d) =>
      SaleResponseSchema.parse(d),
    );
  }

  createSale(payload: CreateSaleRequest): Promise<SaleResponse> {
    return this.request('/api/sales', { method: 'POST', body: JSON.stringify(payload) }, (d) =>
      SaleResponseSchema.parse(d),
    );
  }

  cancelSale(id: string, reason: string): Promise<SaleResponse> {
    return this.request(
      `/api/sales/${encodeURIComponent(id)}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      (d) => SaleResponseSchema.parse(d),
    );
  }

  listHeldSales(): Promise<HeldSale[]> {
    return this.request('/api/held-sales', { method: 'GET' }, (d) =>
      z.array(HeldSaleSchema).parse(d),
    );
  }

  createHeldSale(payload: HeldSaleCreate): Promise<HeldSale> {
    return this.request('/api/held-sales', { method: 'POST', body: JSON.stringify(payload) }, (d) =>
      HeldSaleSchema.parse(d),
    );
  }

  deleteHeldSale(id: string): Promise<{ ok: boolean }> {
    return this.request(`/api/held-sales/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  // ── Inventory ───────────────────────────────────────────────────────────────
  listInventoryMovements(params?: {
    productId?: string;
    type?: string;
    limit?: number;
  }): Promise<InventoryMovement[]> {
    const qs = new URLSearchParams();
    if (params?.productId) qs.set('productId', params.productId);
    if (params?.type) qs.set('type', params.type);
    if (params?.limit) qs.set('limit', String(params.limit));
    const q = qs.toString();
    return this.request(`/api/inventory/movements${q ? `?${q}` : ''}`, { method: 'GET' }, (d) =>
      z.array(InventoryMovementSchema).parse(d),
    );
  }

  createInventoryMovement(payload: CreateInventoryMovementRequest): Promise<InventoryMovement> {
    return this.request(
      '/api/inventory/movements',
      { method: 'POST', body: JSON.stringify(payload) },
      (d) => InventoryMovementSchema.parse(d),
    );
  }

  getShoppingList(): Promise<ShoppingListResponse> {
    return this.request('/api/inventory/shopping-list', { method: 'GET' }, (d) =>
      ShoppingListResponseSchema.parse(d),
    );
  }

  exportShoppingList(format: 'xlsx' | 'csv'): Promise<Blob> {
    return this.downloadBlob(`/api/inventory/shopping-list/export?format=${format}`);
  }

  // ── Reports ─────────────────────────────────────────────────────────────────
  getReportSummary(query: ReportQuery): Promise<ReportSummary> {
    const qs = new URLSearchParams({ from: query.from, to: query.to });
    if (query.terminalId) qs.set('terminalId', query.terminalId);
    if (query.userId) qs.set('userId', query.userId);
    return this.request(`/api/reports/summary?${qs.toString()}`, { method: 'GET' }, (d) =>
      ReportSummarySchema.parse(d),
    );
  }

  exportReportExcel(query: ReportQuery): Promise<Blob> {
    const qs = new URLSearchParams({ from: query.from, to: query.to });
    if (query.terminalId) qs.set('terminalId', query.terminalId);
    if (query.userId) qs.set('userId', query.userId);
    return this.downloadBlob(`/api/reports/export?${qs.toString()}`);
  }

  // ── Users & PIN Auth ────────────────────────────────────────────────────────
  listUsers(): Promise<UserSummary[]> {
    return this.request('/api/users', { method: 'GET' }, (d) =>
      z.array(UserSummarySchema).parse(d),
    );
  }

  createUser(payload: UserCreate): Promise<UserSummary> {
    return this.request('/api/users', { method: 'POST', body: JSON.stringify(payload) }, (d) =>
      UserSummarySchema.parse(d),
    );
  }

  updateUser(id: string, payload: UserUpdate): Promise<UserSummary> {
    return this.request(
      `/api/users/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      (d) => UserSummarySchema.parse(d),
    );
  }

  pinLogin(pin: string): Promise<PinLoginResponse> {
    return this.request(
      '/api/auth/pin-login',
      { method: 'POST', body: JSON.stringify({ pin }) },
      (d) => PinLoginResponseSchema.parse(d),
    );
  }

  getCurrentUser(): Promise<UserSummary> {
    return this.request('/api/auth/me', { method: 'GET' }, (d) => UserSummarySchema.parse(d));
  }

  logoutUser(): Promise<{ ok: boolean }> {
    return this.request('/api/auth/logout', { method: 'POST' });
  }

  // ── Backups ─────────────────────────────────────────────────────────────────
  getBackupConfig(): Promise<BackupConfig> {
    return this.request('/api/backups/config', { method: 'GET' }, (d) =>
      BackupConfigSchema.parse(d),
    );
  }

  updateBackupConfig(payload: BackupConfig): Promise<BackupConfig> {
    return this.request(
      '/api/backups/config',
      { method: 'PUT', body: JSON.stringify(payload) },
      (d) => BackupConfigSchema.parse(d),
    );
  }

  listBackups(): Promise<BackupFile[]> {
    return this.request('/api/backups', { method: 'GET' }, (d) =>
      z.array(BackupFileSchema).parse(d),
    );
  }

  runBackup(passphrase?: string): Promise<BackupFile> {
    return this.request(
      '/api/backups/run',
      { method: 'POST', body: JSON.stringify(passphrase ? { passphrase } : {}) },
      (d) => BackupFileSchema.parse(d),
    );
  }

  restoreBackup(
    filename: string,
    passphrase?: string,
  ): Promise<{ ok: boolean; safetyBackup: string }> {
    return this.request('/api/backups/restore', {
      method: 'POST',
      body: JSON.stringify({ filename, ...(passphrase ? { passphrase } : {}) }),
    });
  }
}
