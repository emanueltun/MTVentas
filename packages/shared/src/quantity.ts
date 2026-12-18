/**
 * Integer-thousandths helpers for quantities (pieza, kg, litro).
 * 1000 = 1.000 unit, 250 = 0.250 unit.
 */

export type ProductUnit = 'pieza' | 'kg' | 'litro';

const UNIT_LABELS: Record<ProductUnit, string> = {
  pieza: 'pza',
  kg: 'kg',
  litro: 'lt',
};

export function formatUnitShort(unit: ProductUnit): string {
  return UNIT_LABELS[unit];
}

export function formatQuantity(milli: number, unit?: ProductUnit): string {
  if (!Number.isInteger(milli)) {
    throw new Error(`Expected integer thousandths, received: ${String(milli)}`);
  }
  const negative = milli < 0;
  const abs = Math.abs(milli);
  const whole = Math.floor(abs / 1000);
  const frac = abs % 1000;

  let formatted: string;
  if (frac === 0) {
    formatted = `${whole}`;
  } else {
    const fracStr = String(frac).padStart(3, '0').replace(/0+$/, '');
    formatted = `${whole}.${fracStr}`;
  }
  const signed = negative ? `-${formatted}` : formatted;
  return unit ? `${signed} ${UNIT_LABELS[unit]}` : signed;
}

/**
 * Parses a decimal string or number into integer thousandths.
 * Supports both dot and comma decimals.
 */
export function parseQuantityToMilli(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 1000);
  }
  let s = input.trim();
  if (!s) return null;
  const isNegative = s.startsWith('-');
  s = s.replace(/\s+/g, '').replace(/^[+-]/, '');
  if (!s) return null;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot !== -1 && lastComma !== -1) {
    s = lastComma > lastDot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma !== -1) {
    s = s.replace(',', '.');
  }

  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [wholePart = '0', fracPart = ''] = s.split('.');
  const whole = Number(wholePart);
  if (!Number.isSafeInteger(whole)) return null;

  const padded = (fracPart + '0000').slice(0, 4);
  let frac = Number(padded.slice(0, 3));
  if (Number(padded[3]) >= 5) {
    frac += 1;
  }
  const total = whole * 1000 + frac;
  return isNegative ? -total : total;
}

/**
 * Normalizes messy imported unit strings (e.g. "PZA", "Piezas", "granel", "kilo", "L")
 * into canonical ProductUnit values.
 */
export function normalizeUnit(raw: string | null | undefined): {
  unit: ProductUnit;
  recognized: boolean;
} {
  if (!raw) return { unit: 'pieza', recognized: false };
  const cleaned = raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.\s_-]/g, '');

  if (['kg', 'kilo', 'kilos', 'kilogramo', 'kilogramos', 'granel'].includes(cleaned)) {
    return { unit: 'kg', recognized: true };
  }
  if (['l', 'lt', 'lts', 'litro', 'litros'].includes(cleaned)) {
    return { unit: 'litro', recognized: true };
  }
  if (
    ['pza', 'pzas', 'pz', 'pieza', 'piezas', 'unidad', 'un', 'u', 'und', 'caj', 'paq'].includes(
      cleaned,
    )
  ) {
    return { unit: 'pieza', recognized: true };
  }
  return { unit: 'pieza', recognized: false };
}
