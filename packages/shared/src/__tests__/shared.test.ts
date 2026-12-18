import { describe, expect, it } from 'vitest';
import {
  computeLineTotalCents,
  computeQuantityMilliFromAmount,
  formatMoney,
  parseMoneyToCents,
} from '../money.js';
import { formatQuantity, normalizeUnit, parseQuantityToMilli } from '../quantity.js';
import { suggestColumnMapping } from '../import-synonyms.js';

describe('money helpers', () => {
  it('formats MXN integer cents accurately', () => {
    expect(formatMoney(0)).toBe('$ 0.00');
    expect(formatMoney(18750)).toBe('$ 187.50');
    expect(formatMoney(485000)).toBe('$ 4,850.00');
    expect(formatMoney(-35000)).toBe('- $ 350.00');
  });

  it('parses messy currency strings into integer cents', () => {
    expect(parseMoneyToCents('$ 1,234.50')).toBe(123450);
    expect(parseMoneyToCents('1.234,56')).toBe(123456);
    expect(parseMoneyToCents('187,5')).toBe(18750);
    expect(parseMoneyToCents('MXN 42')).toBe(4200);
    expect(parseMoneyToCents('  -19.50 ')).toBe(-1950);
    expect(parseMoneyToCents('')).toBeNull();
    expect(parseMoneyToCents('abc')).toBeNull();
  });

  it('computes line totals using integer math without float drift', () => {
    // 0.333 kg * $ 30.00 = $ 9.99
    expect(computeLineTotalCents(333, 3000)).toBe(999);
    // 0.500 kg * $ 42.00 = $ 21.00
    expect(computeLineTotalCents(500, 4200)).toBe(2100);
    // 2.000 pza * $ 18.00 = $ 36.00
    expect(computeLineTotalCents(2000, 1800)).toBe(3600);
  });

  it('computes weight from MXN amount', () => {
    // $ 21.00 / ($ 42.00/kg) = 0.500 kg
    expect(computeQuantityMilliFromAmount(2100, 4200)).toBe(500);
    // $ 20.00 / ($ 42.00/kg) = 0.476 kg
    expect(computeQuantityMilliFromAmount(2000, 4200)).toBe(476);
  });
});

describe('quantity helpers', () => {
  it('formats integer thousandths with unit short labels', () => {
    expect(formatQuantity(2000, 'pieza')).toBe('2 pza');
    expect(formatQuantity(500, 'kg')).toBe('0.5 kg');
    expect(formatQuantity(1250, 'litro')).toBe('1.25 lt');
  });

  it('parses decimal and comma quantities', () => {
    expect(parseQuantityToMilli('1.5')).toBe(1500);
    expect(parseQuantityToMilli('0,375')).toBe(375);
    expect(parseQuantityToMilli('')).toBeNull();
  });

  it('normalizes unit synonyms', () => {
    expect(normalizeUnit('PZA')).toEqual({ unit: 'pieza', recognized: true });
    expect(normalizeUnit('Kilogramos')).toEqual({ unit: 'kg', recognized: true });
    expect(normalizeUnit('LTS.')).toEqual({ unit: 'litro', recognized: true });
    expect(normalizeUnit('botella')).toEqual({ unit: 'pieza', recognized: false });
  });
});

describe('import column auto-mapping', () => {
  it('matches Spanish headers case/accent-insensitively', () => {
    const headers = ['Código', 'Descripción', 'Precio Venta', 'Costo', 'Existencia', 'Departamento', 'Unidad'];
    const map = suggestColumnMapping('productos', headers);
    expect(map.barcode).toBe('Código');
    expect(map.name).toBe('Descripción');
    expect(map.price).toBe('Precio Venta');
    expect(map.cost).toBe('Costo');
    expect(map.stock).toBe('Existencia');
    expect(map.category).toBe('Departamento');
    expect(map.unit).toBe('Unidad');
  });
});
