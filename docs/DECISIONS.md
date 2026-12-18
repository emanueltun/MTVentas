# Architecture Decision Records (ADRs)

Short, numbered decisions for **Mostrador (MTVentas)**.

## ADR-001: Renderer Never Touches SQLite
- **Status:** Accepted
- **Decision:** All reads and writes go through a Fastify HTTP API validated with Zod schemas shared in `@mtventas/shared`.
- **Why:** Guarantees one codebase for both `monocaja` (`127.0.0.1`) and `multicaja` (LAN server + client terminals) with zero duplicated business logic.

## ADR-002: Integer Arithmetic for Money and Quantities
- **Status:** Accepted
- **Decision:** Store money exclusively as integer cents (`*_cents`, MXN) and quantities as integer thousandths (`*_milli`, `1000 = 1.000`).
- **Why:** Eliminates floating-point rounding drift in sales totals, cash change, credit balances, and weighed products (`kg`/`litro`).

## ADR-003: Multi-Caja Ready Schema from Day 1
- **Status:** Accepted
- **Decision:** Include `terminals`, `folio_counters`, `terminal_id` on operational tables, and client-generated UUID `sales.id` (idempotent `POST /api/sales`) even in `monocaja` mode.
- **Why:** Upgrading from `monocaja` to `multicaja` server only rebinds Fastify to the LAN and enables pairing, with zero data migration or loss.

## ADR-004: Append-Only Customer Credit Ledger (`customer_movements`)
- **Status:** Accepted
- **Decision:** `customer_movements` is strictly immutable (enforced by SQLite `BEFORE UPDATE` and `BEFORE DELETE` triggers). `customers.balance_cents` is a cached sum that must always equal `SUM(amount_cents)`. Corrections use signed `ajuste` movements; cancelling a `fiado` sale inserts a reversing `ajuste` in the same transaction.
- **Why:** Provides an auditable, tamper-resistant ledger for neighborhood store credit (*fiado*) while keeping reads fast.

## ADR-005: Separate `cash_movements` and `expenses`
- **Status:** Accepted
- **Decision:** Cash drawer `ingreso` / `retiro` events live in `cash_movements`, while store cash expenses live in `expenses`; both tie to `cash_session_id` and factor into `expected_cash_cents` on `corte de caja`. Only `efectivo` customer `abonos` increase expected cash; `fiado` sales never count as cash received.
- **Why:** Gives clear accounting separation between change replenishment/withdrawals and operating expenses.

## ADR-006: 100% Offline Assets (`@fontsource/inter` + `lucide-react`)
- **Status:** Accepted
- **Decision:** Bundle `Inter` locally via `@fontsource/inter` and use `lucide-react` SVG icons instead of Google Fonts / Material Symbols CDN.
- **Why:** Zero external network requests; works completely offline out of the box in `monocaja` mode.

## ADR-007: Switching Between `monocaja` and `multicaja`
- **Status:** Accepted
- **Decision:**
  - `monocaja → server`: Update `mode` in local config, keep terminal `C1` intact, rebind Fastify to `0.0.0.0:<port>`, enable pairing codes. No data loss.
  - `server → monocaja`: Revoke active remote client terminals, rebind Fastify to `127.0.0.1:<port>`, disable pairing. Existing historical rows from revoked terminals remain intact for reporting.

## ADR-008: Password-Based Backup Encryption (Optional)
- **Status:** Accepted
- **Decision:** Because backups include customer PII (phone, address), the backup service will support optional AES-256-GCM encryption derived with `scrypt` when a user sets a backup passphrase.
