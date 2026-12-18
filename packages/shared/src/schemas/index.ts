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

export const CategorySchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  color: z.string().nullable(),
  createdAt: z.string(),
});
export type Category = z.infer<typeof CategorySchema>;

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
  active: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Product = z.infer<typeof ProductSchema>;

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
  adminOverridePin: z.string().regex(/^\d{4,6}$/).optional(),
});
export type CreateSaleRequest = z.infer<typeof CreateSaleRequestSchema>;

export const ApiErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  details: z.unknown().optional(),
});
export type ApiErrorBody = z.infer<typeof ApiErrorSchema>;
