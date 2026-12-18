-- Migration 001: Initial Mostrador (MTVentas) schema
-- All money stored as INTEGER cents (*_cents, MXN).
-- All quantities stored as INTEGER thousandths (*_milli, 1000 = 1.000).
-- All timestamps stored as ISO-8601 UTC strings.

CREATE TABLE IF NOT EXISTS terminals (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('monocaja', 'server', 'client')),
  token_hash TEXT,
  last_seen_at TEXT,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS pairing_codes (
  code TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  terminal_id TEXT REFERENCES terminals(id)
);

CREATE TABLE IF NOT EXISTS folio_counters (
  terminal_id TEXT PRIMARY KEY REFERENCES terminals(id),
  last_number INTEGER NOT NULL DEFAULT 0 CHECK (last_number >= 0)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'cajero')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  color TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  barcode TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  unit TEXT NOT NULL CHECK (unit IN ('pieza', 'kg', 'litro')),
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
  stock_milli INTEGER NOT NULL DEFAULT 0,
  min_stock_milli INTEGER NOT NULL DEFAULT 0 CHECK (min_stock_milli >= 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_active ON products(active);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  credit_limit_cents INTEGER NOT NULL DEFAULT 0 CHECK (credit_limit_cents >= 0),
  balance_cents INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_balance ON customers(balance_cents);

CREATE TABLE IF NOT EXISTS cash_sessions (
  id TEXT PRIMARY KEY,
  terminal_id TEXT NOT NULL REFERENCES terminals(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  opened_at TEXT NOT NULL,
  closed_at TEXT,
  opening_float_cents INTEGER NOT NULL CHECK (opening_float_cents >= 0),
  counted_cash_cents INTEGER,
  expected_cash_cents INTEGER,
  difference_cents INTEGER,
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_cash_sessions_terminal ON cash_sessions(terminal_id, closed_at);

CREATE TABLE IF NOT EXISTS cash_movements (
  id TEXT PRIMARY KEY,
  cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id),
  terminal_id TEXT NOT NULL REFERENCES terminals(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK (type IN ('ingreso', 'retiro')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cash_movements_session ON cash_movements(cash_session_id);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id),
  terminal_id TEXT NOT NULL REFERENCES terminals(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  category TEXT NOT NULL DEFAULT 'General',
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_expenses_session ON expenses(cash_session_id);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY, -- Client-generated UUID for idempotent sale creation
  folio TEXT NOT NULL UNIQUE,
  terminal_id TEXT NOT NULL REFERENCES terminals(id),
  cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  customer_id TEXT REFERENCES customers(id),
  status TEXT NOT NULL CHECK (status IN ('completada', 'cancelada', 'devuelta')),
  subtotal_cents INTEGER NOT NULL CHECK (subtotal_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  created_at TEXT NOT NULL,
  cancelled_at TEXT,
  cancel_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_sales_created_at ON sales(created_at);
CREATE INDEX IF NOT EXISTS idx_sales_terminal ON sales(terminal_id);
CREATE INDEX IF NOT EXISTS idx_sales_session ON sales(cash_session_id);
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);

CREATE TABLE IF NOT EXISTS sale_items (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id),
  barcode TEXT NOT NULL,
  name TEXT NOT NULL,
  unit TEXT NOT NULL CHECK (unit IN ('pieza', 'kg', 'litro')),
  quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  unit_cost_cents INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_cents >= 0),
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  line_total_cents INTEGER NOT NULL CHECK (line_total_cents >= 0)
);

CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('efectivo', 'tarjeta', 'transferencia', 'fiado')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  received_cents INTEGER NOT NULL CHECK (received_cents >= 0),
  change_cents INTEGER NOT NULL CHECK (change_cents >= 0),
  reference TEXT
);

CREATE INDEX IF NOT EXISTS idx_payments_sale ON payments(sale_id);

CREATE TABLE IF NOT EXISTS import_presets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  entity TEXT NOT NULL CHECK (entity IN ('productos', 'clientes', 'ventas')),
  mapping_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS import_batches (
  id TEXT PRIMARY KEY,
  entity TEXT NOT NULL CHECK (entity IN ('productos', 'clientes', 'ventas')),
  filename TEXT NOT NULL,
  policy TEXT NOT NULL CHECK (policy IN ('skip', 'update', 'create_new')),
  backup_path TEXT,
  created_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  error_count INTEGER NOT NULL DEFAULT 0,
  errors_json TEXT,
  undone_at TEXT,
  user_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS import_batch_items (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('created', 'updated')),
  previous_snapshot_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_import_batch_items_batch ON import_batch_items(batch_id);

-- Append-only customer credit (fiado) ledger
-- amount_cents is a signed delta: cargo > 0, abono < 0, ajuste signed
CREATE TABLE IF NOT EXISTS customer_movements (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customers(id),
  type TEXT NOT NULL CHECK (type IN ('cargo', 'abono', 'ajuste')),
  amount_cents INTEGER NOT NULL CHECK (
    (type = 'cargo' AND amount_cents > 0) OR
    (type = 'abono' AND amount_cents < 0) OR
    (type = 'ajuste' AND amount_cents != 0)
  ),
  payment_method TEXT CHECK (
    payment_method IS NULL OR payment_method IN ('efectivo', 'tarjeta', 'transferencia')
  ),
  sale_id TEXT REFERENCES sales(id),
  cash_session_id TEXT REFERENCES cash_sessions(id),
  override_by_user_id TEXT REFERENCES users(id),
  note TEXT,
  user_id TEXT NOT NULL REFERENCES users(id),
  terminal_id TEXT NOT NULL REFERENCES terminals(id),
  import_batch_id TEXT REFERENCES import_batches(id),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_customer_movements_customer ON customer_movements(customer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_customer_movements_session ON customer_movements(cash_session_id);

CREATE TRIGGER IF NOT EXISTS trg_customer_movements_no_update
BEFORE UPDATE ON customer_movements
BEGIN
  SELECT RAISE(ABORT, 'customer_movements is append-only: updates are forbidden');
END;

CREATE TRIGGER IF NOT EXISTS trg_customer_movements_no_delete
BEFORE DELETE ON customer_movements
BEGIN
  SELECT RAISE(ABORT, 'customer_movements is append-only: deletes are forbidden');
END;

CREATE TABLE IF NOT EXISTS inventory_movements (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  type TEXT NOT NULL CHECK (type IN ('entrada', 'salida', 'merma', 'venta', 'ajuste', 'devolucion')),
  quantity_milli INTEGER NOT NULL,
  stock_after_milli INTEGER NOT NULL,
  reason TEXT NOT NULL,
  reference_id TEXT,
  user_id TEXT REFERENCES users(id),
  terminal_id TEXT REFERENCES terminals(id),
  import_batch_id TEXT REFERENCES import_batches(id),
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_product ON inventory_movements(product_id, created_at);

CREATE TABLE IF NOT EXISTS held_sales (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  terminal_id TEXT NOT NULL REFERENCES terminals(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  customer_id TEXT REFERENCES customers(id),
  items_json TEXT NOT NULL,
  discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  user_id TEXT REFERENCES users(id),
  terminal_id TEXT REFERENCES terminals(id),
  payload_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);
