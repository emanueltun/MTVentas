import { useState } from 'react';
import { Download, Search, ShoppingCart, X } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatMoney,
  formatQuantity,
  parseQuantityToMilli,
  type Product,
} from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';

type InvTab = 'existencias' | 'bajo' | 'movimientos';
type MovType = 'entrada' | 'salida' | 'merma' | 'ajuste';

const MOV_LABELS: Record<string, { label: string; variant: 'success' | 'warning' | 'error' | 'neutral' | 'primary' }> = {
  entrada: { label: 'Entrada', variant: 'success' },
  salida: { label: 'Salida', variant: 'warning' },
  merma: { label: 'Merma', variant: 'error' },
  venta: { label: 'Venta', variant: 'primary' },
  ajuste: { label: 'Ajuste', variant: 'neutral' },
  devolucion: { label: 'Devolución', variant: 'primary' },
};

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function InventoryPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<InvTab>('existencias');
  const [search, setSearch] = useState('');
  const [movType, setMovType] = useState<MovType>('entrada');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [qtyInput, setQtyInput] = useState('1');
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [shoppingOpen, setShoppingOpen] = useState(false);

  const productsQuery = useQuery({
    queryKey: ['products-inv', search],
    queryFn: () => getApiClient().listProducts({ search: search || undefined, limit: 300 }),
  });

  const lowQuery = useQuery({
    queryKey: ['products-low'],
    queryFn: () => getApiClient().listProducts({ status: 'low', limit: 300 }),
  });

  const outQuery = useQuery({
    queryKey: ['products-out'],
    queryFn: () => getApiClient().listProducts({ status: 'out', limit: 300 }),
  });

  const movementsQuery = useQuery({
    queryKey: ['inventory-movements'],
    queryFn: () => getApiClient().listInventoryMovements({ limit: 150 }),
    enabled: tab === 'movimientos',
  });

  const shoppingQuery = useQuery({
    queryKey: ['shopping-list'],
    queryFn: () => getApiClient().getShoppingList(),
    enabled: shoppingOpen,
  });

  const allProducts = productsQuery.data?.items ?? [];
  const lowAndOutProducts = [
    ...(outQuery.data?.items ?? []),
    ...(lowQuery.data?.items ?? []),
  ];
  const lowCount = lowAndOutProducts.length;
  const activeProduct: Product | undefined =
    allProducts.find((p) => p.id === selectedProductId) ?? allProducts[0];

  const moveMut = useMutation({
    mutationFn: async () => {
      if (!activeProduct) throw new Error('Selecciona un producto');
      const qtyMilli = parseQuantityToMilli(qtyInput);
      if (qtyMilli === null || qtyMilli === 0) {
        throw new Error('Ingresa una cantidad válida distinta de cero');
      }
      if (!reason.trim()) throw new Error('Escribe un motivo o nota');
      return getApiClient().createInventoryMovement({
        productId: activeProduct.id,
        type: movType,
        quantityMilli: qtyMilli,
        reason: reason.trim(),
      });
    },
    onSuccess: () => {
      setQtyInput('1');
      setReason('');
      setFeedback({ kind: 'ok', text: 'Movimiento registrado correctamente' });
      void qc.invalidateQueries({ queryKey: ['products-inv'] });
      void qc.invalidateQueries({ queryKey: ['products-low'] });
      void qc.invalidateQueries({ queryKey: ['products-out'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['inventory-movements'] });
      void qc.invalidateQueries({ queryKey: ['shopping-list'] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Error' }),
  });

  const visibleProducts = tab === 'bajo' ? lowAndOutProducts : allProducts;

  return (
    <div className="flex flex-col gap-gutter-md h-full">
      {/* Top Tabs + Shopping List Button */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm shrink-0">
        <div
          role="tablist"
          aria-label="Vistas de inventario"
          className="inline-flex p-1 rounded bg-surface-container-lowest border border-outline-variant gap-gutter-xs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'existencias'}
            onClick={() => setTab('existencias')}
            className={`min-h-[40px] px-gutter-md rounded-sm font-label text-label-md ${
              tab === 'existencias'
                ? 'bg-primary text-on-primary'
                : 'text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            Existencias
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'bajo'}
            onClick={() => setTab('bajo')}
            className={`min-h-[40px] px-gutter-md rounded-sm font-label text-label-md tabular-nums ${
              tab === 'bajo'
                ? 'bg-primary text-on-primary'
                : 'text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            Bajo stock ({lowCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'movimientos'}
            onClick={() => setTab('movimientos')}
            className={`min-h-[40px] px-gutter-md rounded-sm font-label text-label-md ${
              tab === 'movimientos'
                ? 'bg-primary text-on-primary'
                : 'text-on-surface-variant hover:bg-surface-container-low'
            }`}
          >
            Movimientos
          </button>
        </div>

        <div className="flex items-center gap-gutter-sm">
          {tab === 'existencias' && (
            <label className="relative flex items-center">
              <Search className="w-4 h-4 absolute left-3 text-on-surface-variant" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar producto..."
                className="min-h-[42px] pl-9 pr-3 rounded border border-outline-variant bg-surface-container-lowest text-body-md focus:border-primary focus:outline-none"
              />
            </label>
          )}
          <Button variant="secondary" onClick={() => setShoppingOpen(true)}>
            <ShoppingCart className="w-4 h-4 text-primary" aria-hidden="true" />
            Lista de compras ({lowCount})
          </Button>
        </div>
      </div>

      {/* Main Grid: Table (8 cols) + Registrar Movimiento (4 cols) */}
      <div className="flex-1 grid grid-cols-12 gap-gutter-md min-h-0 items-start">
        <section className="col-span-12 lg:col-span-8 bg-surface-container-lowest border border-outline-variant rounded overflow-auto max-h-full">
          {tab === 'movimientos' ? (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-gutter-sm py-3 font-label text-label-sm text-on-surface-variant">
                    Fecha
                  </th>
                  <th className="px-gutter-sm py-3 font-label text-label-sm text-on-surface-variant">
                    Tipo
                  </th>
                  <th className="px-gutter-sm py-3 font-label text-label-sm text-on-surface-variant">
                    Producto
                  </th>
                  <th className="px-gutter-sm py-3 text-right font-label text-label-sm text-on-surface-variant">
                    Cambio
                  </th>
                  <th className="px-gutter-sm py-3 text-right font-label text-label-sm text-on-surface-variant">
                    Final
                  </th>
                  <th className="px-gutter-sm py-3 font-label text-label-sm text-on-surface-variant">
                    Motivo
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant text-label-sm">
                {(movementsQuery.data ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-gutter-lg text-center text-on-surface-variant">
                      Aún no hay movimientos registrados.
                    </td>
                  </tr>
                ) : (
                  (movementsQuery.data ?? []).map((m) => {
                    const meta = MOV_LABELS[m.type] ?? { label: m.type, variant: 'neutral' as const };
                    return (
                      <tr key={m.id}>
                        <td className="px-gutter-sm py-2.5 tabular-nums whitespace-nowrap text-on-surface-variant">
                          {new Intl.DateTimeFormat('es-MX', {
                            day: '2-digit',
                            month: '2-digit',
                            hour: '2-digit',
                            minute: '2-digit',
                          }).format(new Date(m.createdAt))}
                        </td>
                        <td className="px-gutter-sm py-2.5">
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                        </td>
                        <td className="px-gutter-sm py-2.5 font-medium text-on-surface">
                          {m.productName}
                        </td>
                        <td
                          className={`px-gutter-sm py-2.5 text-right tabular-nums whitespace-nowrap font-semibold ${
                            m.quantityMilli > 0 ? 'text-on-success-container' : 'text-error'
                          }`}
                        >
                          {m.quantityMilli > 0 ? '+' : ''}
                          {formatQuantity(m.quantityMilli, m.unit)}
                        </td>
                        <td className="px-gutter-sm py-2.5 text-right tabular-nums whitespace-nowrap">
                          {formatQuantity(m.stockAfterMilli, m.unit)}
                        </td>
                        <td className="px-gutter-sm py-2.5 text-on-surface-variant">{m.reason}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-gutter-md py-3 font-label text-label-md text-on-surface-variant">
                    Producto
                  </th>
                  <th className="px-gutter-md py-3 text-right font-label text-label-md text-on-surface-variant">
                    Actual
                  </th>
                  <th className="px-gutter-md py-3 text-right font-label text-label-md text-on-surface-variant">
                    Mínimo
                  </th>
                  <th className="px-gutter-md py-3 font-label text-label-md text-on-surface-variant">
                    Estado
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {visibleProducts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-gutter-lg text-center text-on-surface-variant">
                      {tab === 'bajo'
                        ? 'No hay productos con bajo stock.'
                        : 'No hay productos registrados.'}
                    </td>
                  </tr>
                ) : (
                  visibleProducts.map((p) => {
                    const isOut = p.stockMilli <= 0;
                    const isLow = !isOut && p.stockMilli <= p.minStockMilli;
                    return (
                      <tr
                        key={p.id}
                        onClick={() => setSelectedProductId(p.id)}
                        className={`cursor-pointer transition-colors ${
                          isOut
                            ? 'bg-error-container/25'
                            : isLow
                              ? 'bg-warning-container/25'
                              : 'hover:bg-surface-container-low'
                        }`}
                      >
                        <td className="px-gutter-md py-3 font-body text-body-md font-medium text-on-surface">
                          {p.name}
                        </td>
                        <td className="px-gutter-md py-3 text-right tabular-nums">
                          {formatQuantity(p.stockMilli, p.unit)}
                        </td>
                        <td className="px-gutter-md py-3 text-right tabular-nums text-on-surface-variant">
                          {formatQuantity(p.minStockMilli, p.unit)}
                        </td>
                        <td className="px-gutter-md py-3">
                          <Badge variant={isOut ? 'error' : isLow ? 'warning' : 'success'}>
                            {isOut ? 'Agotado' : isLow ? 'Bajo stock' : 'Suficiente'}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          )}
        </section>

        {/* Right Panel: Registrar Movimiento */}
        <aside className="col-span-12 lg:col-span-4 bg-surface-container-lowest border border-outline-variant rounded p-gutter-lg flex flex-col gap-gutter-md">
          <h2 className="font-headline text-headline-md text-on-surface">Registrar movimiento</h2>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setFeedback(null);
              moveMut.mutate();
            }}
            className="flex flex-col gap-gutter-sm"
          >
            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Tipo de movimiento</span>
              <div className="grid grid-cols-2 gap-gutter-xs">
                {(
                  [
                    { id: 'entrada', label: 'Entrada' },
                    { id: 'salida', label: 'Salida' },
                    { id: 'merma', label: 'Merma' },
                    { id: 'ajuste', label: 'Ajuste (+/-)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setMovType(opt.id)}
                    className={`min-h-[42px] rounded font-label text-label-sm ${
                      movType === opt.id
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface-container-low border border-outline-variant text-on-surface hover:bg-surface-container'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Producto</span>
              <select
                value={activeProduct?.id ?? ''}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
              >
                {allProducts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatQuantity(p.stockMilli, p.unit)})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">
                Cantidad ({activeProduct?.unit ?? 'unidad'})
              </span>
              <input
                type="number"
                step={activeProduct?.unit === 'pieza' ? '1' : '0.001'}
                value={qtyInput}
                onChange={(e) => setQtyInput(e.target.value)}
                className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Motivo / Nota</span>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Ej. Surtido proveedor semanal"
                className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
              />
            </label>

            {feedback && (
              <p
                className={`rounded px-3 py-2 font-label text-label-sm ${
                  feedback.kind === 'ok'
                    ? 'bg-success-container text-on-success-container'
                    : 'bg-error-container text-on-error-container'
                }`}
              >
                {feedback.text}
              </p>
            )}

            <Button
              variant="primary"
              type="submit"
              disabled={!activeProduct || moveMut.isPending}
              className="mt-1"
            >
              {moveMut.isPending ? 'Guardando...' : 'Registrar movimiento'}
            </Button>
          </form>
        </aside>
      </div>

      {/* Lista de compras modal */}
      {shoppingOpen && (
        <div
          className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md max-h-[85vh]">
            <div className="flex items-center justify-between border-b border-outline-variant pb-gutter-sm">
              <div>
                <h2 className="font-headline text-headline-md text-on-surface">
                  Lista de compras sugerida
                </h2>
                <p className="font-label text-label-sm text-on-surface-variant tabular-nums">
                  {shoppingQuery.data?.items.length ?? 0} productos por resurtir · Costo estimado:{' '}
                  <strong>{formatMoney(shoppingQuery.data?.totalEstimatedCostCents ?? 0)}</strong>
                </p>
              </div>
              <Button variant="icon" onClick={() => setShoppingOpen(false)} aria-label="Cerrar">
                <X className="w-5 h-5" aria-hidden="true" />
              </Button>
            </div>

            <div className="flex-1 overflow-auto border border-outline-variant rounded">
              <table className="w-full text-left border-collapse text-label-sm">
                <thead className="sticky top-0 bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th className="px-3 py-2">Producto</th>
                    <th className="px-3 py-2 text-right">Actual</th>
                    <th className="px-3 py-2 text-right">Mínimo</th>
                    <th className="px-3 py-2 text-right">Sugerido</th>
                    <th className="px-3 py-2 text-right">Costo est.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant tabular-nums">
                  {(shoppingQuery.data?.items ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-gutter-lg text-center text-on-surface-variant">
                        Todo el inventario está arriba del mínimo.
                      </td>
                    </tr>
                  ) : (
                    (shoppingQuery.data?.items ?? []).map((item) => (
                      <tr key={item.productId}>
                        <td className="px-3 py-2 font-medium">{item.name}</td>
                        <td className="px-3 py-2 text-right">
                          {formatQuantity(item.stockMilli, item.unit)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {formatQuantity(item.minStockMilli, item.unit)}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-primary">
                          {formatQuantity(item.suggestedQtyMilli, item.unit)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {formatMoney(item.estimatedCostCents)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-gutter-sm pt-2 border-t border-outline-variant">
              <Button
                variant="secondary"
                onClick={async () => {
                  const blob = await getApiClient().exportShoppingList('csv');
                  downloadBlob(blob, 'lista-de-compras.csv');
                }}
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                Exportar CSV
              </Button>
              <Button
                variant="primary"
                onClick={async () => {
                  const blob = await getApiClient().exportShoppingList('xlsx');
                  downloadBlob(blob, 'lista-de-compras.xlsx');
                }}
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                Exportar Excel
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
