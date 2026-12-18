import { useState } from 'react';
import { X } from 'lucide-react';
import {
  computeLineTotalCents,
  computeQuantityMilliFromAmount,
  formatMoney,
  formatQuantity,
  formatUnitShort,
  parseMoneyToCents,
  parseQuantityToMilli,
  type Product,
} from '@mtventas/shared';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';

interface WeighedProductModalProps {
  product: Product;
  onConfirm: (quantityMilli: number) => void;
  onClose: () => void;
}

export function WeighedProductModal({ product, onConfirm, onClose }: WeighedProductModalProps) {
  const [mode, setMode] = useState<'weight' | 'amount'>('weight');
  const [rawValue, setRawValue] = useState(mode === 'weight' ? '0.500' : '20.00');
  const unitShort = formatUnitShort(product.unit);

  const quantityMilli = (() => {
    if (mode === 'weight') {
      return parseQuantityToMilli(rawValue) ?? 0;
    }
    const cents = parseMoneyToCents(rawValue) ?? 0;
    if (product.priceCents <= 0) return 0;
    return computeQuantityMilliFromAmount(cents, product.priceCents);
  })();

  const computedTotalCents =
    mode === 'amount'
      ? (parseMoneyToCents(rawValue) ?? 0)
      : computeLineTotalCents(quantityMilli, product.priceCents);

  function handleSwitchMode(next: 'weight' | 'amount') {
    setMode(next);
    setRawValue(next === 'weight' ? '0.500' : '20.00');
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg"
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (quantityMilli > 0) onConfirm(quantityMilli);
        }}
        className="w-full max-w-lg bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div className="flex items-start justify-between border-b border-outline-variant pb-gutter-sm">
          <div className="flex flex-col gap-1">
            <Badge variant="primary" className="self-start">
              Producto a granel · {unitShort}
            </Badge>
            <h2 className="font-headline text-headline-lg text-on-surface">{product.name}</h2>
            <p className="font-body text-body-md text-on-surface-variant tabular-nums">
              Precio: <strong className="text-on-surface">{formatMoney(product.priceCents)}</strong>{' '}
              / {unitShort} · Existencia: {formatQuantity(product.stockMilli, product.unit)}
            </p>
          </div>
          <Button variant="icon" onClick={onClose} aria-label="Cerrar">
            <X className="w-5 h-5" aria-hidden="true" />
          </Button>
        </div>

        <div
          role="tablist"
          className="grid grid-cols-2 p-1 rounded bg-surface-container-low border border-outline-variant gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'weight'}
            onClick={() => handleSwitchMode('weight')}
            className={`min-h-[42px] rounded-sm font-label text-label-md ${
              mode === 'weight' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
            }`}
          >
            Por peso ({unitShort})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'amount'}
            onClick={() => handleSwitchMode('amount')}
            className={`min-h-[42px] rounded-sm font-label text-label-md ${
              mode === 'amount' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
            }`}
          >
            Por importe ($)
          </button>
        </div>

        <div className="flex flex-col gap-gutter-sm">
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-on-surface">
              {mode === 'weight'
                ? `Cantidad en ${product.unit === 'kg' ? 'kilogramos' : 'litros'}`
                : 'Importe en pesos ($ MXN)'}
            </span>
            <div className="relative">
              <input
                autoFocus
                type="number"
                step={mode === 'weight' ? '0.001' : '0.50'}
                min="0"
                value={rawValue}
                onChange={(e) => setRawValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    onClose();
                  }
                }}
                className="w-full min-h-[56px] pl-4 pr-16 rounded border-2 border-primary font-display text-display-md text-on-surface tabular-nums focus:ring-4 focus:ring-primary/15 focus:outline-none"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 font-title text-title-md text-on-surface-variant">
                {mode === 'weight' ? unitShort : 'MXN'}
              </span>
            </div>
          </label>

          {mode === 'weight' && (
            <div className="grid grid-cols-4 gap-gutter-xs">
              {[
                { label: `¼ ${unitShort}`, val: '0.250' },
                { label: `½ ${unitShort}`, val: '0.500' },
                { label: `¾ ${unitShort}`, val: '0.750' },
                { label: `1 ${unitShort}`, val: '1.000' },
              ].map((preset) => (
                <button
                  key={preset.val}
                  type="button"
                  onClick={() => setRawValue(preset.val)}
                  className={`min-h-[44px] rounded font-label text-label-sm tabular-nums ${
                    rawValue === preset.val
                      ? 'bg-primary-container border border-primary text-on-primary-container'
                      : 'bg-surface-container-low border border-outline-variant hover:bg-primary-container/60'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="rounded bg-surface-container-low border border-outline-variant px-gutter-md py-gutter-sm flex items-center justify-between">
          <div>
            <p className="font-label text-label-sm text-on-surface-variant">
              Se agregará al ticket
            </p>
            <p className="font-title text-title-md text-on-surface tabular-nums">
              {formatQuantity(quantityMilli, product.unit)} × {formatMoney(product.priceCents)}
            </p>
          </div>
          <p className="font-display text-display-md text-on-surface tabular-nums">
            {formatMoney(computedTotalCents)}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-gutter-sm pt-gutter-sm border-t border-outline-variant">
          <Button variant="secondary" onClick={onClose}>
            Cancelar (Esc)
          </Button>
          <Button variant="primary" type="submit" disabled={quantityMilli <= 0}>
            Agregar (Enter)
          </Button>
        </div>
      </form>
    </div>
  );
}
