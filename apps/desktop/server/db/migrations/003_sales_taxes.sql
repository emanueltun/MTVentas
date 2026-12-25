-- Migration 003: Add tax snapshot columns to sales for configurable taxes (e.g. IVA)
ALTER TABLE sales
  ADD COLUMN tax_cents INTEGER NOT NULL DEFAULT 0 CHECK (tax_cents >= 0);

ALTER TABLE sales
  ADD COLUMN tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps >= 0 AND tax_rate_bps <= 10000);

ALTER TABLE sales
  ADD COLUMN tax_included INTEGER NOT NULL DEFAULT 1 CHECK (tax_included IN (0, 1));
