import type Database from 'better-sqlite3';

export interface CustomerBalanceDrift {
  customerId: string;
  cachedBalanceCents: number;
  ledgerBalanceCents: number;
}

/**
 * Recomputes customer balances from the append-only customer_movements ledger
 * and returns any rows where customers.balance_cents differs from SUM(amount_cents).
 */
export function checkCustomerBalanceConsistency(db: Database.Database): CustomerBalanceDrift[] {
  const rows = db
    .prepare(
      `
      SELECT
        c.id AS customer_id,
        c.balance_cents AS cached_balance_cents,
        COALESCE(SUM(m.amount_cents), 0) AS ledger_balance_cents
      FROM customers c
      LEFT JOIN customer_movements m ON m.customer_id = c.id
      GROUP BY c.id
      HAVING c.balance_cents != COALESCE(SUM(m.amount_cents), 0)
    `,
    )
    .all() as Array<{
    customer_id: string;
    cached_balance_cents: number;
    ledger_balance_cents: number;
  }>;

  return rows.map((r) => ({
    customerId: r.customer_id,
    cachedBalanceCents: r.cached_balance_cents,
    ledgerBalanceCents: r.ledger_balance_cents,
  }));
}
