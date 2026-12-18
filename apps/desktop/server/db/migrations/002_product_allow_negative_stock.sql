-- Migration 002: Allow per-product selling without stock (negative stock)
ALTER TABLE products
  ADD COLUMN allow_negative_stock INTEGER NOT NULL DEFAULT 0 CHECK (allow_negative_stock IN (0, 1));
