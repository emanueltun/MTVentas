import { useState } from 'react';
import { Search, Trash2, X } from 'lucide-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  formatMoney,
  formatQuantity,
  parseMoneyToCents,
  parseQuantityToMilli,
  type HeldSale,
  type Product,
} from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';

// ── F10: Product Search Modal ─────────────────────────────────────────────────
export function ProductSearchModal({
  onSelect,
  onClose,
}: {
  onSelect: (p: Product) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState('');
  const query = useQuery({
    queryKey: ['products-search', search],
    queryFn: () => getApiClient().listProducts({ search: search || undefined, limit: 50 }),
  });

  const items = query.data?.items ?? [];

  return (
    <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg" role="dialog" aria-modal="true">
      <div className="w-full max-w-2xl bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md max-h-[85vh]">
        <div className="flex items-center justify-between border-b border-outline-variant pb-gutter-sm">
          <h2 className="font-headline text-headline-md text-on-surface">Buscar producto (F10)</h2>
          <Button variant="icon" onClick={onClose} aria-label="Cerrar">
            <X className="w-5 h-5" aria-hidden="true" />
          </Button>
        </div>
        <label className="relative flex items-center">
          <Search className="w-5 h-5 absolute left-3 text-primary" aria-hidden="true" />
          <input
            autoFocus
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Escribe nombre o código..."
            className="w-full min-h-[48px] pl-10 pr-3 rounded border-2 border-primary text-body-md focus:outline-none"
          />
        </label>
        <div className="flex-1 overflow-auto border border-outline-variant rounded divide-y divide-outline-variant">
          {items.length === 0 ? (
            <p className="p-gutter-md text-center text-on-surface-variant">Sin resultados.</p>
          ) : (
            items.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onSelect(p)}
                className="w-full px-gutter-md py-3 text-left hover:bg-primary-container/40 flex items-center justify-between gap-gutter-md"
              >
                <div>
                  <p className="font-body text-body-md font-medium text-on-surface">{p.name}</p>
                  <p className="font-label text-label-sm text-on-surface-variant tabular-nums">
                    {p.barcode} · {formatQuantity(p.stockMilli, p.unit)}
                  </p>
                </div>
                <span className="font-label text-label-lg text-primary tabular-nums">
                  {formatMoney(p.priceCents)}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

// ── F4: Discount Modal ────────────────────────────────────────────────────────
export function DiscountModal({
  subtotalCents,
  currentDiscountCents,
  onApply,
  onClose,
}: {
  subtotalCents: number;
  currentDiscountCents: number;
  onApply: (discountCents: number) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<'amount' | 'percent'>('percent');
  const [value, setValue] = useState(
    mode === 'amount' ? (currentDiscountCents / 100).toFixed(2) : '',
  );

  const computedCents = (() => {
    if (mode === 'amount') return Math.min(subtotalCents, Math.max(0, parseMoneyToCents(value) ?? 0));
    const pct = Number(value);
    if (!Number.isFinite(pct) || pct < 0) return 0;
    return Math.min(subtotalCents, Math.round((subtotalCents * Math.min(pct, 100)) / 100));
  })();

  return (
    <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg" role="dialog" aria-modal="true">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onApply(computedCents);
        }}
        className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div className="flex items-center justify-between border-b border-outline-variant pb-gutter-sm">
          <h2 className="font-headline text-headline-md text-on-surface">Descuento (F4)</h2>
          <Button variant="icon" onClick={onClose} aria-label="Cerrar">
            <X className="w-5 h-5" aria-hidden="true" />
          </Button>
        </div>
        <div className="grid grid-cols-2 p-1 rounded bg-surface-container-low border border-outline-variant gap-1">
          <button
            type="button"
            onClick={() => {
              setMode('percent');
              setValue('');
            }}
            className={`min-h-[40px] rounded-sm font-label text-label-md ${mode === 'percent' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'}`}
          >
            Porcentaje (%)
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('amount');
              setValue((currentDiscountCents / 100).toFixed(2));
            }}
            className={`min-h-[40px] rounded-sm font-label text-label-md ${mode === 'amount' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'}`}
          >
            Monto ($ MXN)
          </button>
        </div>
        <input
          autoFocus
          type="number"
          step={mode === 'percent' ? '1' : '0.50'}
          min="0"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={mode === 'percent' ? 'Ej. 10' : 'Ej. 15.00'}
          className="min-h-[52px] px-4 rounded border-2 border-primary font-display text-display-md tabular-nums focus:outline-none"
        />
        <p className="font-body text-body-md text-on-surface-variant tabular-nums">
          Descuento aplicado: <strong className="text-on-surface">{formatMoney(computedCents)}</strong>
        </p>
        <div className="grid grid-cols-2 gap-gutter-sm pt-2 border-t border-outline-variant">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit">
            Aplicar
          </Button>
        </div>
      </form>
    </div>
  );
}

// ── INS: Quantity Multiplier Modal ────────────────────────────────────────────
export function MultiplierModal({
  onConfirm,
  onClose,
}: {
  onConfirm: (multiplierMilli: number) => void;
  onClose: () => void;
}) {
  const [val, setVal] = useState('2');
  return (
    <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg" role="dialog" aria-modal="true">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const milli = parseQuantityToMilli(val);
          if (milli && milli > 0) onConfirm(milli);
        }}
        className="w-full max-w-sm bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md"
      >
        <h2 className="font-headline text-headline-md text-on-surface">Cantidad / Varios (INS)</h2>
        <input
          autoFocus
          type="number"
          step="1"
          min="1"
          value={val}
          onChange={(e) => setVal(e.target.value)}
          className="min-h-[52px] px-4 rounded border-2 border-primary font-display text-display-md tabular-nums focus:outline-none"
        />
        <div className="grid grid-cols-2 gap-gutter-sm">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit">
            Aplicar
          </Button>
        </div>
      </form>
    </div>
  );
}

// ── Ctrl+P: Ad-hoc Item Modal ─────────────────────────────────────────────────
export function AdHocItemModal({
  onConfirm,
  onClose,
}: {
  onConfirm: (name: string, priceCents: number, qtyMilli: number) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('1');

  return (
    <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg" role="dialog" aria-modal="true">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const priceCents = parseMoneyToCents(price);
          const qtyMilli = parseQuantityToMilli(qty) ?? 1000;
          if (name.trim() && priceCents !== null && priceCents >= 0 && qtyMilli > 0) {
            onConfirm(name.trim(), priceCents, qtyMilli);
          }
        }}
        className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div className="flex items-center justify-between border-b border-outline-variant pb-gutter-sm">
          <h2 className="font-headline text-headline-md text-on-surface">
            Artículo común (Ctrl+P)
          </h2>
          <Button variant="icon" onClick={onClose} aria-label="Cerrar">
            <X className="w-5 h-5" aria-hidden="true" />
          </Button>
        </div>
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-md">Descripción</span>
          <input
            autoFocus
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ej. Bolsa de hielo"
            className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
          />
        </label>
        <div className="grid grid-cols-2 gap-gutter-sm">
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">Precio ($)</span>
            <input
              type="number"
              step="0.50"
              min="0"
              required
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-label text-label-md">Cantidad</span>
            <input
              type="number"
              step="1"
              min="1"
              required
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
            />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-gutter-sm pt-2 border-t border-outline-variant">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit">
            Agregar
          </Button>
        </div>
      </form>
    </div>
  );
}

// ── F7 / F8: Cash Drawer In/Out Modal ─────────────────────────────────────────
export function CashMovementModal({
  type,
  cashSessionId,
  onDone,
  onClose,
}: {
  type: 'ingreso' | 'retiro';
  cashSessionId: string;
  onDone: () => void;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const mut = useMutation({
    mutationFn: async () => {
      const amountCents = parseMoneyToCents(amount);
      if (!amountCents || amountCents <= 0) throw new Error('Ingresa un monto mayor a cero');
      if (!reason.trim()) throw new Error('Escribe un motivo');
      return getApiClient().createCashMovement({
        cashSessionId,
        type,
        amountCents,
        reason: reason.trim(),
      });
    },
    onSuccess: () => onDone(),
    onError: (err) => setError(err instanceof Error ? err.message : 'Error al registrar'),
  });

  return (
    <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg" role="dialog" aria-modal="true">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          mut.mutate();
        }}
        className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md"
      >
        <div className="flex items-center justify-between border-b border-outline-variant pb-gutter-sm">
          <h2 className="font-headline text-headline-md text-on-surface">
            {type === 'ingreso' ? 'Ingreso de efectivo (F7)' : 'Retiro de efectivo (F8)'}
          </h2>
          <Button variant="icon" onClick={onClose} aria-label="Cerrar">
            <X className="w-5 h-5" aria-hidden="true" />
          </Button>
        </div>
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-md">Monto ($ MXN)</span>
          <input
            autoFocus
            type="number"
            step="0.50"
            min="0.50"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="min-h-[48px] px-3 rounded border-2 border-primary font-headline text-headline-lg tabular-nums focus:outline-none"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-label text-label-md">Motivo</span>
          <input
            type="text"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              type === 'ingreso' ? 'Ej. Cambio en monedas' : 'Ej. Retiro parcial a caja fuerte'
            }
            className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
          />
        </label>
        {error && (
          <p className="rounded bg-error-container text-on-error-container px-3 py-2 font-label text-label-sm">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-gutter-sm pt-2 border-t border-outline-variant">
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" disabled={mut.isPending}>
            Guardar
          </Button>
        </div>
      </form>
    </div>
  );
}

// ── F5: Held Sales Switcher Modal ─────────────────────────────────────────────
export function HeldSalesModal({
  heldSales,
  onResume,
  onDelete,
  onClose,
}: {
  heldSales: HeldSale[];
  onResume: (sale: HeldSale) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md max-h-[80vh]">
        <div className="flex items-center justify-between border-b border-outline-variant pb-gutter-sm">
          <h2 className="font-headline text-headline-md text-on-surface">
            Cuentas pendientes (F5)
          </h2>
          <Button variant="icon" onClick={onClose} aria-label="Cerrar">
            <X className="w-5 h-5" aria-hidden="true" />
          </Button>
        </div>
        <div className="flex-1 overflow-auto divide-y divide-outline-variant border border-outline-variant rounded">
          {heldSales.length === 0 ? (
            <p className="p-gutter-md text-center text-on-surface-variant">
              No hay cuentas en espera. Usa F6 para guardar la venta actual.
            </p>
          ) : (
            heldSales.map((h) => (
              <div key={h.id} className="p-3 flex items-center justify-between gap-2">
                <div>
                  <p className="font-label text-label-md text-on-surface">{h.label}</p>
                  <Badge variant="warning">{h.items.length} artículos</Badge>
                </div>
                <div className="flex items-center gap-gutter-xs">
                  <Button
                    variant="primary"
                    className="min-h-[38px] px-3 py-1"
                    onClick={() => onResume(h)}
                  >
                    Retomar
                  </Button>
                  <button
                    type="button"
                    aria-label={`Eliminar ${h.label}`}
                    onClick={() => onDelete(h.id)}
                    className="w-9 h-9 rounded-sm border border-outline-variant text-on-surface-variant hover:bg-error-container hover:text-on-error-container flex items-center justify-center"
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
