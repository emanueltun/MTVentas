import { z } from 'zod';

export const AppModeSchema = z.enum(['monocaja', 'server', 'client']);
export type AppMode = z.infer<typeof AppModeSchema>;

export const UserRoleSchema = z.enum(['admin', 'cajero']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const ProductUnitSchema = z.enum(['pieza', 'kg', 'litro']);

export const PaymentMethodSchema = z.enum(['efectivo', 'tarjeta', 'transferencia', 'fiado']);
export type PaymentMethod = z.infer<typeof PaymentMethodSchema>;

export const AbonoMethodSchema = z.enum(['efectivo', 'tarjeta', 'transferencia']);
export type AbonoMethod = z.infer<typeof AbonoMethodSchema>;

export const CashMovementTypeSchema = z.enum(['ingreso', 'retiro']);
export type CashMovementType = z.infer<typeof CashMovementTypeSchema>;

export const InventoryMovementTypeSchema = z.enum([
  'entrada',
  'salida',
  'merma',
  'venta',
  'ajuste',
  'devolucion',
]);
export type InventoryMovementType = z.infer<typeof InventoryMovementTypeSchema>;

export const CustomerMovementTypeSchema = z.enum(['cargo', 'abono', 'ajuste']);
export type CustomerMovementType = z.infer<typeof CustomerMovementTypeSchema>;

export const SaleStatusSchema = z.enum(['completada', 'cancelada', 'devuelta']);
export type SaleStatus = z.infer<typeof SaleStatusSchema>;

export const HealthResponseSchema = z.object({
  ok: z.boolean(),
  app: z.literal('mostrador'),
  version: z.string(),
  mode: AppModeSchema,
  terminalCode: z.string().nullable(),
  setupCompleted: z.boolean(),
  timestamp: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const TerminalSchema = z.object({
  id: z.string().uuid(),
  code: z.string().min(1),
  name: z.string().min(1),
  mode: AppModeSchema,
  lastSeenAt: z.string().nullable(),
  createdAt: z.string(),
  revokedAt: z.string().nullable(),
});
export type Terminal = z.infer<typeof TerminalSchema>;

export const UserSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  role: UserRoleSchema,
  active: z.boolean(),
  createdAt: z.string(),
});
export type UserSummary = z.infer<typeof UserSummarySchema>;

export const SetupStatusSchema = z.object({
  setupCompleted: z.boolean(),
  mode: AppModeSchema,
  storeName: z.string(),
  terminalCode: z.string(),
  terminalName: z.string(),
});
export type SetupStatus = z.infer<typeof SetupStatusSchema>;

export const CompleteSetupRequestSchema = z.object({
  mode: AppModeSchema,
  storeName: z.string().trim().min(1, 'El nombre de la tienda es obligatorio').max(120),
  terminalName: z.string().trim().min(1, 'El nombre de la caja es obligatorio').max(60),
  adminName: z.string().trim().min(1, 'El nombre del administrador es obligatorio').max(80),
  adminPin: z
    .string()
    .trim()
    .regex(/^\d{4,6}$/, 'El PIN debe tener entre 4 y 6 dígitos'),
});
export type CompleteSetupRequest = z.infer<typeof CompleteSetupRequestSchema>;

// ─── Categories ───────────────────────────────────────────────────────────────

export const CategorySchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  color: z.string().nullable(),
  productCount: z.number().int().nonnegative().optional(),
  createdAt: z.string(),
});
export type Category = z.infer<typeof CategorySchema>;

export const CategoryCreateSchema = z.object({
  name: z.string().trim().min(1, 'El nombre de la categoría es obligatorio').max(60),
  color: z.string().trim().max(20).nullable().optional(),
});
export type CategoryCreate = z.infer<typeof CategoryCreateSchema>;

export const CategoryUpdateSchema = CategoryCreateSchema.partial();
export type CategoryUpdate = z.infer<typeof CategoryUpdateSchema>;

// ─── Products ─────────────────────────────────────────────────────────────────

export const ProductSchema = z.object({
  id: z.string().uuid(),
  barcode: z.string().min(1),
  name: z.string().min(1),
  categoryId: z.string().uuid().nullable(),
  categoryName: z.string().nullable().optional(),
  unit: ProductUnitSchema,
  priceCents: z.number().int().nonnegative(),
  costCents: z.number().int().nonnegative(),
  stockMilli: z.number().int(),
  minStockMilli: z.number().int().nonnegative(),
  allowNegativeStock: z.boolean().default(false),
  active: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Product = z.infer<typeof ProductSchema>;

export const ProductCreateSchema = z.object({
  barcode: z.string().trim().min(1, 'El código de barras es obligatorio').max(64),
  name: z.string().trim().min(1, 'El nombre del producto es obligatorio').max(160),
  categoryId: z.string().uuid().nullable().optional(),
  unit: ProductUnitSchema.default('pieza'),
  priceCents: z.number().int().nonnegative('El precio no puede ser negativo'),
  costCents: z.number().int().nonnegative('El costo no puede ser negativo').default(0),
  stockMilli: z.number().int().default(0),
  minStockMilli: z.number().int().nonnegative('El mínimo no puede ser negativo').default(0),
  allowNegativeStock: z.boolean().default(false),
});
export type ProductCreate = z.infer<typeof ProductCreateSchema>;

export const ProductUpdateSchema = ProductCreateSchema.partial().extend({
  active: z.boolean().optional(),
});
export type ProductUpdate = z.infer<typeof ProductUpdateSchema>;

export const ProductListQuerySchema = z.object({
  search: z.string().optional(),
  categoryId: z.string().uuid().optional(),
  status: z.enum(['all', 'ok', 'low', 'out']).optional(),
  includeInactive: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export type ProductListQuery = z.infer<typeof ProductListQuerySchema>;

export const ProductListResponseSchema = z.object({
  items: z.array(ProductSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});
export type ProductListResponse = z.infer<typeof ProductListResponseSchema>;

// ─── Customers ────────────────────────────────────────────────────────────────

export const CustomerSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  phone: z.string().nullable(),
  address: z.string().nullable(),
  creditLimitCents: z.number().int().nonnegative(),
  balanceCents: z.number().int(),
  active: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Customer = z.infer<typeof CustomerSchema>;

export const CustomerMovementSchema = z.object({
  id: z.string().uuid(),
  customerId: z.string().uuid(),
  type: CustomerMovementTypeSchema,
  amountCents: z.number().int(),
  paymentMethod: AbonoMethodSchema.nullable(),
  saleId: z.string().uuid().nullable(),
  cashSessionId: z.string().uuid().nullable(),
  overrideByUserId: z.string().uuid().nullable(),
  note: z.string().nullable(),
  userId: z.string().uuid(),
  terminalId: z.string().uuid(),
  createdAt: z.string(),
});
export type CustomerMovement = z.infer<typeof CustomerMovementSchema>;

// ─── Sales ────────────────────────────────────────────────────────────────────

export const CreateSaleItemSchema = z.object({
  productId: z.string().uuid().nullable(),
  barcode: z.string().min(1),
  name: z.string().min(1),
  unit: ProductUnitSchema,
  quantityMilli: z.number().int().positive(),
  unitPriceCents: z.number().int().nonnegative(),
  discountCents: z.number().int().nonnegative().default(0),
});

export const CreateSaleRequestSchema = z.object({
  id: z.string().uuid(), // Client-generated UUID for idempotency
  cashSessionId: z.string().uuid(),
  customerId: z.string().uuid().nullable().optional(),
  discountCents: z.number().int().nonnegative().default(0),
  items: z.array(CreateSaleItemSchema).min(1),
  payment: z.object({
    method: PaymentMethodSchema,
    amountCents: z.number().int().nonnegative(),
    receivedCents: z.number().int().nonnegative(),
    changeCents: z.number().int().nonnegative(),
    reference: z.string().max(100).nullable().optional(),
  }),
  adminOverridePin: z
    .string()
    .regex(/^\d{4,6}$/)
    .optional(),
  allowNegativeStockOverride: z.boolean().optional(),
});
export type CreateSaleRequest = z.infer<typeof CreateSaleRequestSchema>;

export const SaleItemResponseSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid().nullable(),
  barcode: z.string(),
  name: z.string(),
  unit: ProductUnitSchema,
  quantityMilli: z.number().int(),
  unitPriceCents: z.number().int(),
  unitCostCents: z.number().int(),
  discountCents: z.number().int(),
  lineTotalCents: z.number().int(),
});

export const SalePaymentResponseSchema = z.object({
  id: z.string().uuid(),
  method: PaymentMethodSchema,
  amountCents: z.number().int(),
  receivedCents: z.number().int(),
  changeCents: z.number().int(),
  reference: z.string().nullable(),
});

export const SaleResponseSchema = z.object({
  id: z.string().uuid(),
  folio: z.string(),
  terminalId: z.string().uuid(),
  terminalCode: z.string().optional(),
  cashSessionId: z.string().uuid(),
  userId: z.string().uuid(),
  cashierName: z.string().optional(),
  customerId: z.string().uuid().nullable(),
  customerName: z.string().nullable().optional(),
  status: SaleStatusSchema,
  subtotalCents: z.number().int(),
  discountCents: z.number().int(),
  taxCents: z.number().int().nonnegative().default(0),
  taxRateBps: z.number().int().min(0).max(10000).default(0),
  taxIncluded: z.boolean().default(true),
  totalCents: z.number().int(),
  createdAt: z.string(),
  cancelledAt: z.string().nullable().optional(),
  cancelReason: z.string().nullable().optional(),
  items: z.array(SaleItemResponseSchema),
  payment: SalePaymentResponseSchema,
  idempotentReplay: z.boolean().optional(),
});
export type SaleResponse = z.infer<typeof SaleResponseSchema>;

export const SaleListQuerySchema = z.object({
  search: z.string().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z.enum(['all', 'completada', 'cancelada', 'devuelta']).optional(),
  method: z.enum(['all', 'efectivo', 'tarjeta', 'transferencia', 'fiado']).optional(),
  limit: z.coerce.number().int().min(1).max(300).optional(),
});
export type SaleListQuery = z.infer<typeof SaleListQuerySchema>;

export const SaleListItemSchema = z.object({
  id: z.string().uuid(),
  folio: z.string(),
  terminalCode: z.string(),
  cashierName: z.string(),
  customerName: z.string().nullable(),
  status: SaleStatusSchema,
  paymentMethod: PaymentMethodSchema,
  itemCount: z.number().int().nonnegative(),
  subtotalCents: z.number().int(),
  discountCents: z.number().int(),
  taxCents: z.number().int().nonnegative(),
  taxRateBps: z.number().int().nonnegative(),
  totalCents: z.number().int(),
  createdAt: z.string(),
});
export type SaleListItem = z.infer<typeof SaleListItemSchema>;

export const SaleListResponseSchema = z.object({
  items: z.array(SaleListItemSchema),
  summary: z.object({
    count: z.number().int().nonnegative(),
    completedCount: z.number().int().nonnegative(),
    cancelledCount: z.number().int().nonnegative(),
    totalCents: z.number().int().nonnegative(),
    taxCents: z.number().int().nonnegative(),
  }),
});
export type SaleListResponse = z.infer<typeof SaleListResponseSchema>;

export const CancelSaleRequestSchema = z.object({
  reason: z.string().trim().min(1, 'El motivo es obligatorio').max(200),
});

// ─── Held Sales ───────────────────────────────────────────────────────────────

export const HeldSaleItemSchema = z.object({
  productId: z.string().uuid().nullable(),
  barcode: z.string(),
  name: z.string(),
  unit: ProductUnitSchema,
  quantityMilli: z.number().int().positive(),
  unitPriceCents: z.number().int().nonnegative(),
  stockMilli: z.number().int().nullable(),
  discountCents: z.number().int().nonnegative().default(0),
});
export type HeldSaleItem = z.infer<typeof HeldSaleItemSchema>;

export const HeldSaleSchema = z.object({
  id: z.string().uuid(),
  label: z.string(),
  customerId: z.string().uuid().nullable(),
  items: z.array(HeldSaleItemSchema),
  discountCents: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type HeldSale = z.infer<typeof HeldSaleSchema>;

export const HeldSaleCreateSchema = z.object({
  label: z.string().trim().min(1).max(60),
  customerId: z.string().uuid().nullable().optional(),
  items: z.array(HeldSaleItemSchema).min(1),
  discountCents: z.number().int().nonnegative().default(0),
});
export type HeldSaleCreate = z.infer<typeof HeldSaleCreateSchema>;

// ─── Cash Session & Movements ─────────────────────────────────────────────────

export const CashSessionSchema = z.object({
  id: z.string().uuid(),
  terminalId: z.string().uuid(),
  terminalCode: z.string(),
  userId: z.string().uuid(),
  userName: z.string(),
  openedAt: z.string(),
  closedAt: z.string().nullable(),
  openingFloatCents: z.number().int().nonnegative(),
  notes: z.string().nullable(),
});
export type CashSession = z.infer<typeof CashSessionSchema>;

export const OpenCashSessionRequestSchema = z.object({
  openingFloatCents: z.number().int().nonnegative(),
  notes: z.string().max(240).nullable().optional(),
});

export const CashMovementCreateSchema = z.object({
  cashSessionId: z.string().uuid(),
  type: CashMovementTypeSchema,
  amountCents: z.number().int().positive('El monto debe ser mayor a cero'),
  reason: z.string().trim().min(1, 'El motivo es obligatorio').max(200),
});

export const CashMovementSchema = z.object({
  id: z.string().uuid(),
  cashSessionId: z.string().uuid(),
  type: CashMovementTypeSchema,
  amountCents: z.number().int().positive(),
  reason: z.string(),
  createdAt: z.string(),
});
export type CashMovement = z.infer<typeof CashMovementSchema>;

export const ExpenseCreateSchema = z.object({
  cashSessionId: z.string().uuid(),
  amountCents: z.number().int().positive('El monto del gasto debe ser mayor a cero'),
  category: z.string().trim().min(1).max(60).default('General'),
  reason: z.string().trim().min(1, 'Describe el motivo del gasto').max(200),
});
export type ExpenseCreate = z.infer<typeof ExpenseCreateSchema>;

export const ExpenseSchema = z.object({
  id: z.string().uuid(),
  cashSessionId: z.string().uuid(),
  amountCents: z.number().int().positive(),
  category: z.string(),
  reason: z.string(),
  createdAt: z.string(),
});
export type Expense = z.infer<typeof ExpenseSchema>;

export const CashSessionSummarySchema = z.object({
  session: CashSessionSchema,
  salesCount: z.number().int().nonnegative(),
  openingFloatCents: z.number().int().nonnegative(),
  cashSalesCents: z.number().int().nonnegative(),
  cardSalesCents: z.number().int().nonnegative(),
  transferSalesCents: z.number().int().nonnegative(),
  fiadoSalesCents: z.number().int().nonnegative(),
  cashAbonosCents: z.number().int().nonnegative(),
  nonCashAbonosCents: z.number().int().nonnegative(),
  ingresosCents: z.number().int().nonnegative(),
  retirosCents: z.number().int().nonnegative(),
  expensesCents: z.number().int().nonnegative(),
  expectedCashCents: z.number().int(),
  movements: z.array(CashMovementSchema),
  expenses: z.array(ExpenseSchema),
});
export type CashSessionSummary = z.infer<typeof CashSessionSummarySchema>;

export const CloseCashSessionRequestSchema = z.object({
  cashSessionId: z.string().uuid(),
  countedCashCents: z.number().int().nonnegative(),
  notes: z.string().max(240).nullable().optional(),
});

export const ClosedCashSessionSchema = CashSessionSchema.extend({
  countedCashCents: z.number().int().nullable(),
  expectedCashCents: z.number().int().nullable(),
  differenceCents: z.number().int().nullable(),
});
export type ClosedCashSession = z.infer<typeof ClosedCashSessionSchema>;

// ─── Inventory ────────────────────────────────────────────────────────────────

export const InventoryMovementSchema = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  productName: z.string(),
  barcode: z.string(),
  unit: ProductUnitSchema,
  type: InventoryMovementTypeSchema,
  quantityMilli: z.number().int(),
  stockAfterMilli: z.number().int(),
  reason: z.string(),
  userName: z.string().nullable(),
  terminalCode: z.string().nullable(),
  createdAt: z.string(),
});
export type InventoryMovement = z.infer<typeof InventoryMovementSchema>;

export const CreateInventoryMovementRequestSchema = z.object({
  productId: z.string().uuid(),
  type: z.enum(['entrada', 'salida', 'merma', 'ajuste']),
  quantityMilli: z.number().int().refine((v) => v !== 0, 'La cantidad no puede ser cero'),
  reason: z.string().trim().min(1, 'Describe el motivo del movimiento').max(200),
});
export type CreateInventoryMovementRequest = z.infer<typeof CreateInventoryMovementRequestSchema>;

export const ShoppingListItemSchema = z.object({
  productId: z.string().uuid(),
  barcode: z.string(),
  name: z.string(),
  categoryName: z.string().nullable(),
  unit: ProductUnitSchema,
  stockMilli: z.number().int(),
  minStockMilli: z.number().int().nonnegative(),
  suggestedQtyMilli: z.number().int().positive(),
  unitCostCents: z.number().int().nonnegative(),
  estimatedCostCents: z.number().int().nonnegative(),
});
export type ShoppingListItem = z.infer<typeof ShoppingListItemSchema>;

export const ShoppingListResponseSchema = z.object({
  items: z.array(ShoppingListItemSchema),
  totalEstimatedCostCents: z.number().int().nonnegative(),
});
export type ShoppingListResponse = z.infer<typeof ShoppingListResponseSchema>;

// ─── Reports ──────────────────────────────────────────────────────────────────

export const ReportQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  terminalId: z.string().uuid().optional(),
  userId: z.string().uuid().optional(),
});
export type ReportQuery = z.infer<typeof ReportQuerySchema>;

export const ReportSummarySchema = z.object({
  from: z.string(),
  to: z.string(),
  salesTotalCents: z.number().int().nonnegative(),
  costTotalCents: z.number().int().nonnegative(),
  profitCents: z.number().int(),
  ticketsCount: z.number().int().nonnegative(),
  averageTicketCents: z.number().int().nonnegative(),
  byDay: z.array(
    z.object({
      date: z.string(),
      totalCents: z.number().int().nonnegative(),
      ticketsCount: z.number().int().nonnegative(),
    }),
  ),
  byPaymentMethod: z.array(
    z.object({
      method: PaymentMethodSchema,
      totalCents: z.number().int().nonnegative(),
      ticketsCount: z.number().int().nonnegative(),
    }),
  ),
  topProducts: z.array(
    z.object({
      name: z.string(),
      unit: ProductUnitSchema,
      quantityMilli: z.number().int().nonnegative(),
      revenueCents: z.number().int().nonnegative(),
      profitCents: z.number().int(),
    }),
  ),
  customersWithBalance: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      phone: z.string().nullable(),
      balanceCents: z.number().int(),
      creditLimitCents: z.number().int().nonnegative(),
    }),
  ),
  totalReceivableCents: z.number().int().nonnegative(),
});
export type ReportSummary = z.infer<typeof ReportSummarySchema>;

// ─── Customer Create (used by Cobro-Fiado quick-create) ──────────────────────

export const CustomerCreateSchema = z.object({
  name: z.string().trim().min(1, 'El nombre del cliente es obligatorio').max(120),
  phone: z.string().trim().max(40).nullable().optional(),
  address: z.string().trim().max(200).nullable().optional(),
  creditLimitCents: z.number().int().nonnegative().default(0),
});
export type CustomerCreate = z.infer<typeof CustomerCreateSchema>;

export const CustomerUpdateSchema = CustomerCreateSchema.partial();
export type CustomerUpdate = z.infer<typeof CustomerUpdateSchema>;

export const CustomerListQuerySchema = z.object({
  search: z.string().optional(),
  filter: z.enum(['all', 'with_balance', 'ok', 'exceeded']).optional(),
});

export const CustomerDetailResponseSchema = z.object({
  customer: CustomerSchema,
  movements: z.array(CustomerMovementSchema),
});
export type CustomerDetailResponse = z.infer<typeof CustomerDetailResponseSchema>;

export const CustomerAbonoRequestSchema = z.object({
  amountCents: z.number().int().positive('El abono debe ser mayor a cero'),
  paymentMethod: AbonoMethodSchema,
  cashSessionId: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(200).nullable().optional(),
});
export type CustomerAbonoRequest = z.infer<typeof CustomerAbonoRequestSchema>;

export const CustomerAjusteRequestSchema = z.object({
  amountCents: z.number().int().refine((v) => v !== 0, 'El ajuste no puede ser cero'),
  note: z.string().trim().min(1, 'Describe el motivo del ajuste').max(200),
  adminPin: z.string().regex(/^\d{4,6}$/, 'PIN de administrador inválido'),
});
export type CustomerAjusteRequest = z.infer<typeof CustomerAjusteRequestSchema>;

export const StoreProfileSchema = z.object({
  storeName: z.string().trim().min(1, 'El nombre es obligatorio').max(120),
  address: z.string().trim().max(200).default(''),
  phone: z.string().trim().max(40).default(''),
  footerText: z.string().trim().max(200).default('¡Gracias por su compra!'),
  paperWidth: z.enum(['58', '80']).default('80'),
  autoPrint: z.boolean().default(true),
  openDrawer: z.boolean().default(true),
  taxEnabled: z.boolean().default(false),
  taxName: z.string().trim().min(1).max(20).default('IVA'),
  taxRateBps: z.number().int().min(0).max(10000).default(1600),
  taxIncluded: z.boolean().default(true),
});
export type StoreProfile = z.infer<typeof StoreProfileSchema>;

// ─── Multi-caja Pairing & Terminals ───────────────────────────────────────────

export const PairingCodeResponseSchema = z.object({
  code: z.string(),
  expiresAt: z.string(),
  lanAddresses: z.array(z.string()),
  port: z.number().int().positive(),
});
export type PairingCodeResponse = z.infer<typeof PairingCodeResponseSchema>;

export const PairingClaimRequestSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'El código debe tener 6 dígitos'),
  terminalName: z.string().trim().min(1, 'El nombre de la caja es obligatorio').max(60),
});
export type PairingClaimRequest = z.infer<typeof PairingClaimRequestSchema>;

export const PairingClaimResponseSchema = z.object({
  token: z.string().min(1),
  terminal: TerminalSchema,
});
export type PairingClaimResponse = z.infer<typeof PairingClaimResponseSchema>;

// ─── Users & PIN Auth ─────────────────────────────────────────────────────────

export const UserCreateSchema = z.object({
  name: z.string().trim().min(1, 'El nombre es obligatorio').max(80),
  pin: z.string().trim().regex(/^\d{4,6}$/, 'El PIN debe tener entre 4 y 6 dígitos'),
  role: UserRoleSchema,
});
export type UserCreate = z.infer<typeof UserCreateSchema>;

export const UserUpdateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  pin: z.string().trim().regex(/^\d{4,6}$/).optional(),
  role: UserRoleSchema.optional(),
  active: z.boolean().optional(),
});
export type UserUpdate = z.infer<typeof UserUpdateSchema>;

export const PinLoginRequestSchema = z.object({
  pin: z.string().trim().regex(/^\d{4,6}$/, 'PIN inválido'),
});
export type PinLoginRequest = z.infer<typeof PinLoginRequestSchema>;

export const PinLoginResponseSchema = UserSummarySchema.extend({
  sessionToken: z.string().min(1),
});
export type PinLoginResponse = z.infer<typeof PinLoginResponseSchema>;

// ─── Backups ──────────────────────────────────────────────────────────────────

export const BackupConfigSchema = z.object({
  enabled: z.boolean().default(true),
  keepLast: z.number().int().min(1).max(100).default(10),
  directory: z.string().trim().max(400).default(''),
});
export type BackupConfig = z.infer<typeof BackupConfigSchema>;

export const BackupFileSchema = z.object({
  filename: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  encrypted: z.boolean(),
  createdAt: z.string(),
});
export type BackupFile = z.infer<typeof BackupFileSchema>;

export const RunBackupRequestSchema = z.object({
  passphrase: z.string().min(4, 'La contraseña debe tener al menos 4 caracteres').optional(),
});

export const RestoreBackupRequestSchema = z.object({
  filename: z.string().min(1),
  passphrase: z.string().optional(),
});

// ─── Data Import Wizard ───────────────────────────────────────────────────────

export const ImportEntitySchema = z.enum(['productos', 'clientes', 'ventas']);
export const ImportPolicySchema = z.enum(['skip', 'update', 'create_new']);
export type ImportPolicy = z.infer<typeof ImportPolicySchema>;

export const ImportMappingSchema = z.record(z.string(), z.string().nullable());
export type ImportMapping = z.infer<typeof ImportMappingSchema>;

export const ImportParseRequestSchema = z.object({
  entity: ImportEntitySchema,
  filename: z.string().min(1),
  contentBase64: z.string().min(1),
});
export type ImportParseRequest = z.infer<typeof ImportParseRequestSchema>;

export const ImportParseResponseSchema = z.object({
  uploadId: z.string().uuid(),
  filename: z.string(),
  entity: ImportEntitySchema,
  headers: z.array(z.string()),
  totalRows: z.number().int().nonnegative(),
  suggestedMapping: ImportMappingSchema,
  sampleRows: z.array(z.record(z.string(), z.string())),
});
export type ImportParseResponse = z.infer<typeof ImportParseResponseSchema>;

export const ImportPreviewRequestSchema = z.object({
  uploadId: z.string().uuid(),
  entity: ImportEntitySchema,
  mapping: ImportMappingSchema,
});
export type ImportPreviewRequest = z.infer<typeof ImportPreviewRequestSchema>;

export const ImportPreviewRowSchema = z.object({
  rowNumber: z.number().int().positive(),
  raw: z.record(z.string(), z.string()),
  normalized: z.record(z.string(), z.unknown()),
  errors: z.array(z.string()),
  warnings: z.array(z.string()),
  isDuplicate: z.boolean(),
});
export type ImportPreviewRow = z.infer<typeof ImportPreviewRowSchema>;

export const ImportPreviewResponseSchema = z.object({
  totalRows: z.number().int().nonnegative(),
  validCount: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  warningCount: z.number().int().nonnegative(),
  duplicateCount: z.number().int().nonnegative(),
  rows: z.array(ImportPreviewRowSchema),
});
export type ImportPreviewResponse = z.infer<typeof ImportPreviewResponseSchema>;

export const ImportExecuteRequestSchema = z.object({
  uploadId: z.string().uuid(),
  entity: ImportEntitySchema,
  mapping: ImportMappingSchema,
  policy: ImportPolicySchema,
});
export type ImportExecuteRequest = z.infer<typeof ImportExecuteRequestSchema>;

export const ImportRowIssueSchema = z.object({
  rowNumber: z.number().int().positive(),
  message: z.string(),
  identifier: z.string().optional(),
});
export type ImportRowIssue = z.infer<typeof ImportRowIssueSchema>;

export const ImportBatchSchema = z.object({
  id: z.string().uuid(),
  entity: ImportEntitySchema,
  filename: z.string(),
  policy: ImportPolicySchema,
  backupPath: z.string().nullable(),
  createdCount: z.number().int().nonnegative(),
  updatedCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  errors: z.array(ImportRowIssueSchema),
  createdAt: z.string(),
});
export type ImportBatch = z.infer<typeof ImportBatchSchema>;

export const ImportPresetSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  entity: ImportEntitySchema,
  mapping: ImportMappingSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ImportPreset = z.infer<typeof ImportPresetSchema>;

export const ImportPresetCreateSchema = z.object({
  name: z.string().trim().min(1, 'El nombre del perfil es obligatorio').max(60),
  entity: ImportEntitySchema,
  mapping: ImportMappingSchema,
});
export type ImportPresetCreate = z.infer<typeof ImportPresetCreateSchema>;

// ─── Errors ───────────────────────────────────────────────────────────────────

export const ApiErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
});
export type ApiErrorBody = z.infer<typeof ApiErrorSchema>;
