/**
 * Integer-cents helpers for MXN currency.
 * Money is NEVER stored or accumulated as floating-point values.
 */

export function assertSafeCents(cents: number): number {
  if (!Number.isInteger(cents) || !Number.isSafeInteger(cents)) {
    throw new Error(`Expected integer cents, received: ${String(cents)}`);
  }
  return cents;
}

/**
 * Formats integer cents as Mexican Peso string matching Stitch tokens: "$ 187.50"
 * Negative values render as "- $ 350.00".
 */
export function formatMoney(cents: number): string {
  assertSafeCents(cents);
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const grouped = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return negative ? `- $ ${grouped}.${frac}` : `$ ${grouped}.${frac}`;
}

/**
 * Parses a user-supplied or imported currency string into integer cents.
 * Accepts "$ 1,234.50", "1.234,50", "187,5", "187.50", "100", negative values, etc.
 * Returns null if the string cannot be parsed into a valid finite amount.
 */
export function parseMoneyToCents(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 100);
  }

  let s = input.trim();
  if (!s) return null;

  const isNegative = s.startsWith('-') || (s.startsWith('(') && s.endsWith(')'));
  s = s.replace(/[\s$MXNmxn()]/g, '').replace(/^[+-]/, '');
  if (!s) return null;

  // Determine decimal separator when both '.' and ',' exist
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot !== -1 && lastComma !== -1) {
    if (lastComma > lastDot) {
      // European / MX comma decimal: 1.234,56
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // US/MX dot decimal: 1,234.56
      s = s.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    const decimals = s.length - lastComma - 1;
    // Treat single comma with 1-2 trailing digits as decimal; 3 digits as thousands separator
    if (decimals === 1 || decimals === 2) {
      s = s.replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  }

  if (!/^\d+(\.\d+)?$/.test(s)) return null;

  const [wholePart = '0', fracPart = ''] = s.split('.');
  const whole = Number(wholePart);
  if (!Number.isSafeInteger(whole)) return null;

  // Round half-up using string digits to avoid float drift
  const padded = (fracPart + '000').slice(0, 3);
  let frac = Number(padded.slice(0, 2));
  if (Number(padded[2]) >= 5) {
    frac += 1;
  }
  const total = whole * 100 + frac;
  return isNegative ? -total : total;
}

/**
 * Computes line total in integer cents from integer thousandths quantity and unit price in cents.
 * Uses half-up rounding to the nearest cent.
 */
export function computeLineTotalCents(quantityMilli: number, unitPriceCents: number): number {
  if (!Number.isInteger(quantityMilli) || !Number.isInteger(unitPriceCents)) {
    throw new Error('quantityMilli and unitPriceCents must be integers');
  }
  const numerator = quantityMilli * unitPriceCents;
  const sign = numerator < 0 ? -1 : 1;
  const abs = Math.abs(numerator);
  return sign * Math.floor((abs + 500) / 1000);
}

/**
 * Calculates weight/volume in thousandths from a peso amount and unit price in cents.
 */
export function computeQuantityMilliFromAmount(amountCents: number, unitPriceCents: number): number {
  assertSafeCents(amountCents);
  assertSafeCents(unitPriceCents);
  if (unitPriceCents <= 0) {
    throw new Error('unitPriceCents must be greater than zero');
  }
  if (amountCents < 0) return 0;
  return Math.floor((amountCents * 1000 + Math.floor(unitPriceCents / 2)) / unitPriceCents);
}

export interface TaxBreakdown {
  baseSubtotalCents: number;
  taxCents: number;
  totalCents: number;
}

/**
 * Computes tax breakdown strictly with integer math using basis points (1600 = 16.00%).
 * Guarantees baseSubtotalCents + taxCents === totalCents with zero rounding drift.
 */
export function computeTaxBreakdownCents(
  netSubtotalCents: number,
  config: { taxEnabled: boolean; taxRateBps: number; taxIncluded: boolean },
): TaxBreakdown {
  assertSafeCents(netSubtotalCents);
  const safeNet = Math.max(0, netSubtotalCents);
  if (!config.taxEnabled || config.taxRateBps <= 0) {
    return { baseSubtotalCents: safeNet, taxCents: 0, totalCents: safeNet };
  }
  const bps = Math.min(10000, Math.max(0, Math.round(config.taxRateBps)));
  if (config.taxIncluded) {
    const baseSubtotalCents = Math.round((safeNet * 10000) / (10000 + bps));
    return {
      baseSubtotalCents,
      taxCents: safeNet - baseSubtotalCents,
      totalCents: safeNet,
    };
  }
  const taxCents = Math.round((safeNet * bps) / 10000);
  return {
    baseSubtotalCents: safeNet,
    taxCents,
    totalCents: safeNet + taxCents,
  };
}

/**
 * Formats integer basis points (e.g. 1600 -> "16%", 850 -> "8.5%").
 */
export function formatTaxRateBps(bps: number): string {
  const pct = bps / 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(2).replace(/0+$/, '')}%`;
}
