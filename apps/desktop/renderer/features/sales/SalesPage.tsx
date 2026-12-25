import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Banknote,
  Barcode,
  CheckCircle2,
  Clock,
  FilePlus2,
  Layers,
  Minus,
  Percent,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  computeLineTotalCents,
  computeTaxBreakdownCents,
  formatMoney,
  formatQuantity,
  formatTaxRateBps,
  type CashSession,
  type HeldSale,
  type Product,
  type SaleResponse,
} from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { buildSaleTicketHtml, printReceiptHtmlNonBlocking } from '../../lib/ticket-print';
import { useAppStore } from '../../stores/app-store';
import { getCartTotals, useCartStore } from '../../stores/cart-store';
import { Button } from '../../components/ui/Button';
import { AperturaTurnoView } from './AperturaTurnoView';
import { WeighedProductModal } from './WeighedProductModal';
import { CobroModal } from './CobroModal';
import {
  AdHocItemModal,
  CashMovementModal,
  DiscountModal,
  HeldSalesModal,
  MultiplierModal,
  ProductSearchModal,
} from './SalesModals';

type ActiveModal =
  | null
  | 'cobro'
  | 'search'
  | 'discount'
  | 'multiplier'
  | 'adhoc'
  | 'ingreso'
  | 'retiro'
  | 'held'
  | 'cancel';

export function SalesPage() {
  const qc = useQueryClient();
  const isAdmin = useAppStore((s) => s.activeUserRole === 'admin');
  const barcodeRef = useRef<HTMLInputElement>(null);
  const [barcodeInput, setBarcodeInput] = useState('');
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [weighedProduct, setWeighedProduct] = useState<Product | null>(null);
  const [noStockPrompt, setNoStockPrompt] = useState<{
    product: Product;
    quantityMilli: number;
  } | null>(null);
  const [enablingNoStock, setEnablingNoStock] = useState(false);
  const [lastSaleFull, setLastSaleFull] = useState<SaleResponse | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);

  const {
    items,
    discountCents,
    selectedKey,
    lastSale,
    addProduct,
    addAdHocItem,
    setQuantity,
    stepQuantity,
    removeItem,
    setDiscountCents,
    setSelectedKey,
    loadHeldSale,
    clearCart,
    ensurePendingSaleId,
    recordCompletedSale,
  } = useCartStore();

  const sessionQuery = useQuery({
    queryKey: ['cash-session-current'],
    queryFn: () => getApiClient().getCurrentCashSession(),
  });

  const heldQuery = useQuery({
    queryKey: ['held-sales'],
    queryFn: () => getApiClient().listHeldSales(),
  });

  const profileQuery = useQuery({
    queryKey: ['store-profile'],
    queryFn: () => getApiClient().getStoreProfile(),
  });

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), 3000);
  }, []);

  const focusBarcode = useCallback(() => {
    window.requestAnimationFrame(() => barcodeRef.current?.focus());
  }, []);

  const tryAddProductWithStockCheck = useCallback(
    (product: Product, quantityMilli: number) => {
      const existingQty =
        product.unit === 'pieza'
          ? items
              .filter((i) => i.productId === product.id && i.unit === product.unit)
              .reduce((sum, i) => sum + i.quantityMilli, 0)
          : 0;
      const nextTotalQty = existingQty + quantityMilli;
      const exceedsStock = nextTotalQty > product.stockMilli;

      if (!exceedsStock) {
        addProduct(product, quantityMilli);
        showToast('ok', `Agregado: ${product.name}`);
        focusBarcode();
        return;
      }

      if (product.allowNegativeStock) {
        addProduct(product, quantityMilli, { allowNegativeStock: true });
        showToast('ok', `Agregado sin existencia: ${product.name}`);
        focusBarcode();
        return;
      }

      setNoStockPrompt({ product, quantityMilli });
    },
    [addProduct, focusBarcode, items, showToast],
  );

  const handleProductPicked = useCallback(
    (product: Product) => {
      setActiveModal(null);
      if (product.unit === 'kg' || product.unit === 'litro') {
        setWeighedProduct(product);
        return;
      }
      tryAddProductWithStockCheck(product, 1000);
    },
    [tryAddProductWithStockCheck],
  );

  async function handleEnableAlwaysAndAdd() {
    if (!noStockPrompt) return;
    setEnablingNoStock(true);
    try {
      const updated = await getApiClient().updateProduct(noStockPrompt.product.id, {
        allowNegativeStock: true,
      });
      addProduct(updated, noStockPrompt.quantityMilli, {
        allowNegativeStock: true,
        overrideNegativeStock: true,
      });
      void qc.invalidateQueries({ queryKey: ['products'] });
      showToast('ok', `Habilitado y agregado sin existencia: ${updated.name}`);
      setNoStockPrompt(null);
      focusBarcode();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'No se pudo actualizar el artículo');
    } finally {
      setEnablingNoStock(false);
    }
  }

  const holdMut = useMutation({
    mutationFn: async () => {
      const count = (heldQuery.data?.length ?? 0) + 1;
      return getApiClient().createHeldSale({
        label: `Cuenta pendiente #${count}`,
        items: items.map(({ key: _k, ...rest }) => rest),
        discountCents,
      });
    },
    onSuccess: (held) => {
      clearCart();
      void qc.invalidateQueries({ queryKey: ['held-sales'] });
      showToast('ok', `Guardada: ${held.label}`);
      focusBarcode();
    },
    onError: (err) => showToast('err', err instanceof Error ? err.message : 'No se pudo poner en espera'),
  });

  const deleteHeldMut = useMutation({
    mutationFn: (id: string) => getApiClient().deleteHeldSale(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['held-sales'] }),
  });

  const totals = getCartTotals(items, discountCents);
  const currentSession = sessionQuery.data ?? null;
  const heldSales = heldQuery.data ?? [];

  async function handleBarcodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    const raw = barcodeInput.trim();
    if (!raw) return;
    setBarcodeInput('');

    try {
      const product = await getApiClient().getProductByBarcode(raw);
      handleProductPicked(product);
    } catch {
      // Fallback: search by name if barcode doesn't match exactly
      const res = await getApiClient().listProducts({ search: raw, limit: 10 });
      if (res.items.length === 1 && res.items[0]) {
        handleProductPicked(res.items[0]);
      } else if (res.items.length > 1) {
        setActiveModal('search');
      } else {
        showToast('err', `No se encontró "${raw}"`);
      }
      focusBarcode();
    }
  }

  // Global keyboard shortcuts (disabled while a modal is open except Escape)
  useEffect(() => {
    if (!currentSession) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (noStockPrompt) {
          e.preventDefault();
          setNoStockPrompt(null);
          focusBarcode();
          return;
        }
        if (weighedProduct) {
          e.preventDefault();
          setWeighedProduct(null);
          focusBarcode();
          return;
        }
        if (activeModal) {
          e.preventDefault();
          setActiveModal(null);
          focusBarcode();
          return;
        }
        if (items.length > 0) {
          e.preventDefault();
          setActiveModal('cancel');
        }
        return;
      }

      // Intercept Ctrl+P even when focused in input so OS print dialog does not open
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (!activeModal && !weighedProduct && !noStockPrompt) setActiveModal('adhoc');
        return;
      }

      if (activeModal || weighedProduct || noStockPrompt) return;

      if (e.key === 'F12') {
        e.preventDefault();
        if (items.length > 0) {
          ensurePendingSaleId();
          setActiveModal('cobro');
        }
      } else if (e.key === 'F10') {
        e.preventDefault();
        setActiveModal('search');
      } else if (e.key === 'F4') {
        e.preventDefault();
        if (items.length > 0) setActiveModal('discount');
      } else if (e.key === 'F5') {
        e.preventDefault();
        setActiveModal('held');
      } else if (e.key === 'F6') {
        e.preventDefault();
        if (items.length > 0) holdMut.mutate();
      } else if (e.key === 'F7') {
        e.preventDefault();
        setActiveModal('ingreso');
      } else if (e.key === 'F8') {
        e.preventDefault();
        setActiveModal('retiro');
      } else if (e.key === 'Insert') {
        e.preventDefault();
        if (selectedKey) setActiveModal('multiplier');
      } else if (e.key === 'Delete' && document.activeElement !== barcodeRef.current) {
        e.preventDefault();
        if (selectedKey) removeItem(selectedKey);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeModal,
    currentSession,
    ensurePendingSaleId,
    focusBarcode,
    holdMut,
    items.length,
    noStockPrompt,
    removeItem,
    selectedKey,
    weighedProduct,
  ]);

  if (sessionQuery.isLoading) {
    return (
      <div className="h-full flex items-center justify-center text-on-surface-variant font-title text-title-md">
        Verificando turno de caja...
      </div>
    );
  }

  if (!currentSession) {
    return (
      <AperturaTurnoView
        onOpened={(session: CashSession) => {
          qc.setQueryData(['cash-session-current'], session);
          focusBarcode();
        }}
      />
    );
  }

  function handleResumeHeld(sale: HeldSale) {
    loadHeldSale(sale.items, sale.discountCents);
    deleteHeldMut.mutate(sale.id);
    setActiveModal(null);
    showToast('ok', `Retomada: ${sale.label}`);
    focusBarcode();
  }

  function handleSaleCompleted(sale: SaleResponse, shouldPrint: boolean) {
    setLastSaleFull(sale);
    recordCompletedSale({
      folio: sale.folio,
      totalCents: sale.totalCents,
      receivedCents: sale.payment.receivedCents,
      changeCents: sale.payment.changeCents,
    });
    setActiveModal(null);
    if (shouldPrint) {
      void getApiClient()
        .getStoreProfile()
        .then((profile) => printReceiptHtmlNonBlocking(buildSaleTicketHtml(sale, profile)))
        .catch(() => undefined);
    }
    showToast(
      'ok',
      `Venta ${sale.folio} registrada${shouldPrint ? ' (ticket enviado a impresión)' : ''}`,
    );
    focusBarcode();
  }

  const taxProfile = profileQuery.data;
  const taxBreakdown = computeTaxBreakdownCents(totals.totalCents, {
    taxEnabled: Boolean(taxProfile?.taxEnabled),
    taxRateBps: taxProfile?.taxRateBps ?? 0,
    taxIncluded: taxProfile?.taxIncluded ?? true,
  });
  const finalTotalCents = taxBreakdown.totalCents;
  const taxLabel = taxProfile?.taxEnabled
    ? `${taxProfile.taxName} ${formatTaxRateBps(taxProfile.taxRateBps)}${taxProfile.taxIncluded ? ' (incl.)' : ''}`
    : null;

  return (
    <div className="h-full flex flex-col gap-gutter-sm overflow-hidden">
      {/* Barcode / Search Row */}
      <form onSubmit={(e) => void handleBarcodeSubmit(e)} className="flex items-center gap-gutter-sm shrink-0">
        <label className="relative flex items-center flex-1">
          <span className="sr-only">Escanea o escribe el código o nombre del producto</span>
          <Barcode className="w-6 h-6 absolute left-4 text-primary" aria-hidden="true" />
          <input
            ref={barcodeRef}
            autoFocus
            type="search"
            value={barcodeInput}
            onChange={(e) => setBarcodeInput(e.target.value)}
            placeholder="Escanea o escribe el código / nombre del producto"
            className="w-full min-h-[50px] pl-12 pr-4 rounded bg-surface-container-lowest border-2 border-primary text-body-lg text-on-surface placeholder:text-outline focus:ring-4 focus:ring-primary/15 focus:outline-none"
          />
        </label>
        <Button variant="secondary" type="submit" className="min-h-[50px] shrink-0 whitespace-nowrap">
          <CheckCircle2 className="w-5 h-5 text-on-success-container" aria-hidden="true" />
          ENTER - Agregar
        </Button>
      </form>

      {/* Quick Action Bar */}
      <div className="flex flex-wrap items-center gap-gutter-xs shrink-0">
        <button
          type="button"
          onClick={() => selectedKey && setActiveModal('multiplier')}
          disabled={!selectedKey}
          className="min-h-[38px] px-3 rounded bg-surface-container-lowest border border-outline-variant hover:bg-surface-container-low disabled:opacity-50 font-label text-label-sm flex items-center gap-1.5"
        >
          <Layers className="w-4 h-4 text-primary" aria-hidden="true" />
          INS Varios
        </button>
        <button
          type="button"
          onClick={() => setActiveModal('adhoc')}
          className="min-h-[38px] px-3 rounded bg-surface-container-lowest border border-outline-variant hover:bg-surface-container-low font-label text-label-sm flex items-center gap-1.5"
        >
          <FilePlus2 className="w-4 h-4 text-primary" aria-hidden="true" />
          CTRL+P Art. Común
        </button>
        <button
          type="button"
          onClick={() => setActiveModal('search')}
          className="min-h-[38px] px-3 rounded bg-surface-container-lowest border border-outline-variant hover:bg-surface-container-low font-label text-label-sm flex items-center gap-1.5"
        >
          <Search className="w-4 h-4 text-primary" aria-hidden="true" />
          F10 Buscar
        </button>
        <button
          type="button"
          onClick={() => setActiveModal('ingreso')}
          className="min-h-[38px] px-3 rounded bg-surface-container-lowest border border-outline-variant hover:bg-surface-container-low font-label text-label-sm flex items-center gap-1.5"
        >
          <ArrowDownCircle className="w-4 h-4 text-on-success-container" aria-hidden="true" />
          F7 Ingresos
        </button>
        <button
          type="button"
          onClick={() => setActiveModal('retiro')}
          className="min-h-[38px] px-3 rounded bg-surface-container-lowest border border-outline-variant hover:bg-surface-container-low font-label text-label-sm flex items-center gap-1.5"
        >
          <ArrowUpCircle className="w-4 h-4 text-error" aria-hidden="true" />
          F8 Retiros
        </button>
        <button
          type="button"
          disabled={!selectedKey}
          onClick={() => selectedKey && removeItem(selectedKey)}
          className="min-h-[38px] px-3 rounded bg-surface-container-lowest border border-outline-variant hover:bg-error-container hover:text-on-error-container disabled:opacity-50 font-label text-label-sm flex items-center gap-1.5"
        >
          <Trash2 className="w-4 h-4 text-error" aria-hidden="true" />
          DEL Borrar Art.
        </button>

        {toast && (
          <div
            role="status"
            className={`ml-auto px-3 py-1.5 rounded font-label text-label-sm ${
              toast.kind === 'ok'
                ? 'bg-success-container text-on-success-container'
                : 'bg-error-container text-on-error-container'
            }`}
          >
            {toast.text}
          </div>
        )}
      </div>

      {/* 65 / 35 Split */}
      <div className="flex-1 grid grid-cols-12 gap-gutter-md min-h-0 overflow-hidden">
        {/* Left: Ticket Tabs + Items Table */}
        <section className="col-span-8 flex flex-col min-h-0">
          <div className="flex items-center gap-gutter-xs shrink-0">
            <div className="min-h-[38px] px-gutter-md rounded-t bg-surface-container-lowest border border-b-0 border-outline-variant text-primary font-label text-label-md flex items-center gap-1.5">
              <Clock className="w-4 h-4" aria-hidden="true" />
              Ticket actual
            </div>
            <button
              type="button"
              onClick={() => setActiveModal('held')}
              className="min-h-[38px] px-gutter-md rounded-t bg-surface-container-low border border-outline-variant text-on-surface-variant hover:bg-surface-container font-label text-label-md flex items-center gap-1.5"
            >
              Cuentas pendientes ({heldSales.length})
            </button>
          </div>

          <div className="flex-1 bg-surface-container-lowest border border-outline-variant rounded-b rounded-tr overflow-auto">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-gutter-sm py-2.5 font-label text-label-md text-on-surface-variant">
                    Código
                  </th>
                  <th className="px-gutter-sm py-2.5 font-label text-label-md text-on-surface-variant">
                    Descripción
                  </th>
                  <th className="px-gutter-sm py-2.5 text-center font-label text-label-md text-on-surface-variant">
                    Cantidad
                  </th>
                  <th className="px-gutter-sm py-2.5 text-right font-label text-label-md text-on-surface-variant">
                    Precio
                  </th>
                  <th className="px-gutter-sm py-2.5 text-right font-label text-label-md text-on-surface-variant">
                    Importe
                  </th>
                  <th className="px-gutter-sm py-2.5 text-right font-label text-label-md text-on-surface-variant">
                    Existencia
                  </th>
                  <th className="px-gutter-xs py-2.5 w-12" />
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-gutter-xl text-center text-on-surface-variant">
                      Escanea un código de barras o presiona <strong>F10</strong> para buscar un
                      producto.
                    </td>
                  </tr>
                ) : (
                  items.map((item) => {
                    const selected = item.key === selectedKey;
                    const lineTotal = computeLineTotalCents(item.quantityMilli, item.unitPriceCents);
                    const stepDelta = item.unit === 'pieza' ? 1000 : 250;
                    return (
                      <tr
                        key={item.key}
                        onClick={() => setSelectedKey(item.key)}
                        className={selected ? 'bg-primary-container/25' : 'hover:bg-surface-container-low'}
                      >
                        <td className="px-gutter-sm py-2.5 tabular-nums font-body text-body-md text-on-surface-variant whitespace-nowrap">
                          {item.barcode}
                        </td>
                        <td className="px-gutter-sm py-2.5 font-body text-body-md font-medium text-on-surface">
                          {item.name}
                        </td>
                        <td className="px-gutter-sm py-2.5">
                          <div className="inline-flex items-center justify-center gap-1 w-full">
                            <button
                              type="button"
                              aria-label="Restar cantidad"
                              onClick={(e) => {
                                e.stopPropagation();
                                stepQuantity(item.key, -stepDelta);
                              }}
                              className="w-8 h-8 rounded-sm bg-surface-container-low border border-outline-variant hover:bg-surface-container flex items-center justify-center"
                            >
                              <Minus className="w-4 h-4" aria-hidden="true" />
                            </button>
                            <span className="min-w-[54px] text-center font-label text-label-md tabular-nums">
                              {formatQuantity(item.quantityMilli, item.unit)}
                            </span>
                            <button
                              type="button"
                              aria-label="Sumar cantidad"
                              onClick={(e) => {
                                e.stopPropagation();
                                stepQuantity(item.key, stepDelta);
                              }}
                              className="w-8 h-8 rounded-sm bg-surface-container-low border border-outline-variant hover:bg-surface-container flex items-center justify-center"
                            >
                              <Plus className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                        <td className="px-gutter-sm py-2.5 text-right tabular-nums whitespace-nowrap">
                          {formatMoney(item.unitPriceCents)}
                        </td>
                        <td className="px-gutter-sm py-2.5 text-right tabular-nums font-label text-label-lg whitespace-nowrap">
                          {formatMoney(lineTotal)}
                        </td>
                        <td className="px-gutter-sm py-2.5 text-right tabular-nums whitespace-nowrap">
                          {item.stockMilli !== null ? (
                            item.quantityMilli > item.stockMilli ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-warning-container text-on-warning-container font-label text-[12px]">
                                {formatQuantity(item.stockMilli, item.unit)} · Sin stock
                              </span>
                            ) : (
                              <span className="text-on-surface-variant">
                                {formatQuantity(item.stockMilli, item.unit)}
                              </span>
                            )
                          ) : (
                            <span className="text-on-surface-variant">—</span>
                          )}
                        </td>
                        <td className="px-gutter-xs py-2.5 text-center">
                          <button
                            type="button"
                            aria-label={`Eliminar ${item.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              removeItem(item.key);
                            }}
                            className="w-9 h-9 rounded-sm border border-outline-variant text-on-surface-variant hover:bg-error-container hover:text-on-error-container inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right: Checkout Summary Panel */}
        <aside className="col-span-4 bg-surface-container-lowest border border-outline-variant rounded-lg shadow-[0_1px_2px_rgba(15,41,66,0.05)] p-3 flex flex-col justify-between gap-2 min-h-0 overflow-y-auto">
          <div className="flex flex-col gap-2 shrink-0">
            <div className="flex items-center justify-between border-b border-outline-variant pb-1.5">
              <span className="font-title text-title-md text-on-surface">Resumen</span>
              <span className="font-label text-label-sm text-on-surface-variant tabular-nums">
                {totals.itemCount} {totals.itemCount === 1 ? 'artículo' : 'artículos'}
              </span>
            </div>

            <div className="flex flex-col gap-0.5 tabular-nums text-label-md">
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Subtotal</span>
                <span className="font-medium text-on-surface">
                  {formatMoney(totals.subtotalCents)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">Descuento</span>
                <span className="text-on-surface-variant">
                  {formatMoney(totals.discountCents)}
                </span>
              </div>
              {taxLabel && taxBreakdown.taxCents > 0 && (
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">{taxLabel}</span>
                  <span className="text-on-surface-variant">
                    {formatMoney(taxBreakdown.taxCents)}
                  </span>
                </div>
              )}
            </div>

            <div className="bg-surface-container-low border border-outline-variant rounded px-3 py-2 flex flex-col">
              <span className="font-label text-[12px] text-on-surface-variant">
                TOTAL A PAGAR
              </span>
              <span className="font-display text-[34px] xl:text-display-lg text-on-surface tabular-nums leading-tight">
                {formatMoney(finalTotalCents)}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5 shrink-0">
            <Button
              variant="primary"
              disabled={items.length === 0}
              onClick={() => {
                ensurePendingSaleId();
                setActiveModal('cobro');
              }}
              className="w-full min-h-[48px] py-2 text-title-md xl:text-headline-md"
            >
              <Banknote className="w-5 h-5" aria-hidden="true" />
              COBRAR (F12)
            </Button>

            <div className="grid grid-cols-2 gap-1.5">
              <Button
                variant="secondary"
                className="min-h-[36px] py-1 px-2 text-label-sm whitespace-nowrap"
                onClick={() => setActiveModal('held')}
              >
                <RefreshCw className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                F5 Pendientes
              </Button>
              <Button
                variant="secondary"
                disabled={items.length === 0 || holdMut.isPending}
                className="min-h-[36px] py-1 px-2 text-label-sm whitespace-nowrap"
                onClick={() => holdMut.mutate()}
              >
                <Clock className="w-3.5 h-3.5 text-warning shrink-0" aria-hidden="true" />
                F6 Esperar
              </Button>
              <Button
                variant="secondary"
                disabled={items.length === 0}
                className="min-h-[36px] py-1 px-2 text-label-sm whitespace-nowrap"
                onClick={() => setActiveModal('discount')}
              >
                <Percent className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                F4 Descuento
              </Button>
              <Button
                variant="destructive"
                disabled={items.length === 0}
                onClick={() => setActiveModal('cancel')}
                className="min-h-[36px] py-1 px-2 text-label-sm whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Esc Cancelar
              </Button>
            </div>

            <div className="border-t border-outline-variant pt-1.5 flex flex-col gap-1.5">
              <Button
                variant="secondary"
                disabled={!lastSale}
                onClick={() => {
                  if (!lastSale) return;
                  if (lastSaleFull) {
                    const prof = profileQuery.data;
                    if (prof) {
                      void printReceiptHtmlNonBlocking(buildSaleTicketHtml(lastSaleFull, prof));
                    } else {
                      void getApiClient()
                        .getStoreProfile()
                        .then((p) => printReceiptHtmlNonBlocking(buildSaleTicketHtml(lastSaleFull, p)))
                        .catch(() => undefined);
                    }
                  }
                  showToast('ok', `Ticket ${lastSale.folio} enviado a impresora`);
                }}
                className="min-h-[34px] py-1 text-label-sm bg-surface-container-low"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                Reimprimir último ticket
              </Button>
              <div className="bg-surface-container-low border border-outline-variant rounded-sm px-2 py-1 grid grid-cols-3 text-center tabular-nums">
                <div className="flex flex-col">
                  <span className="font-label text-[12px] text-on-surface-variant">Total</span>
                  <span className="font-label text-label-sm text-on-surface">
                    {formatMoney(lastSale?.totalCents ?? 0)}
                  </span>
                </div>
                <div className="flex flex-col border-x border-outline-variant">
                  <span className="font-label text-[12px] text-on-surface-variant">Pagó Con</span>
                  <span className="font-label text-label-sm text-on-surface">
                    {formatMoney(lastSale?.receivedCents ?? 0)}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="font-label text-[12px] text-on-surface-variant">Cambio</span>
                  <span className="font-label text-label-sm text-primary">
                    {formatMoney(lastSale?.changeCents ?? 0)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* Modals */}
      {weighedProduct && (
        <WeighedProductModal
          product={weighedProduct}
          onConfirm={(qtyMilli) => {
            const picked = weighedProduct;
            setWeighedProduct(null);
            tryAddProductWithStockCheck(picked, qtyMilli);
          }}
          onClose={() => {
            setWeighedProduct(null);
            focusBarcode();
          }}
        />
      )}

      {noStockPrompt && (
        <div
          className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg"
          role="dialog"
          aria-modal="true"
          aria-labelledby="no-stock-title"
        >
          <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
            <div className="flex flex-col gap-1">
              <h2 id="no-stock-title" className="font-headline text-headline-md text-on-surface">
                Sin existencia suficiente
              </h2>
              <p className="font-body text-body-md text-on-surface-variant tabular-nums">
                <strong>{noStockPrompt.product.name}</strong> tiene{' '}
                <strong>
                  {formatQuantity(noStockPrompt.product.stockMilli, noStockPrompt.product.unit)}
                </strong>{' '}
                en inventario. ¿Deseas venderlo sin salir de la pantalla de ventas?
              </p>
            </div>
            <div className="flex flex-col gap-gutter-xs pt-2 border-t border-outline-variant">
              <Button
                variant="primary"
                disabled={enablingNoStock}
                onClick={() => {
                  addProduct(noStockPrompt.product, noStockPrompt.quantityMilli, {
                    overrideNegativeStock: true,
                  });
                  showToast('ok', `Agregado sin existencia: ${noStockPrompt.product.name}`);
                  setNoStockPrompt(null);
                  focusBarcode();
                }}
              >
                Vender esta vez
              </Button>
              {isAdmin && (
                <Button
                  variant="secondary"
                  disabled={enablingNoStock}
                  onClick={() => void handleEnableAlwaysAndAdd()}
                >
                  {enablingNoStock
                    ? 'Guardando...'
                    : 'Permitir siempre en este artículo y vender'}
                </Button>
              )}
              <Button
                variant="secondary"
                className="border-transparent text-on-surface-variant"
                disabled={enablingNoStock}
                onClick={() => {
                  setNoStockPrompt(null);
                  focusBarcode();
                }}
              >
                Cancelar (Esc)
              </Button>
            </div>
          </div>
        </div>
      )}

      {activeModal === 'cobro' && (
        <CobroModal
          saleId={ensurePendingSaleId()}
          cashSessionId={currentSession.id}
          items={items}
          discountCents={totals.discountCents}
          totalCents={finalTotalCents}
          taxCents={taxBreakdown.taxCents}
          taxLabel={taxLabel}
          onSuccess={handleSaleCompleted}
          onClose={() => {
            setActiveModal(null);
            focusBarcode();
          }}
        />
      )}

      {activeModal === 'search' && (
        <ProductSearchModal
          onSelect={handleProductPicked}
          onClose={() => {
            setActiveModal(null);
            focusBarcode();
          }}
        />
      )}

      {activeModal === 'discount' && (
        <DiscountModal
          subtotalCents={totals.subtotalCents}
          currentDiscountCents={discountCents}
          onApply={(cents) => {
            setDiscountCents(cents);
            setActiveModal(null);
            focusBarcode();
          }}
          onClose={() => {
            setActiveModal(null);
            focusBarcode();
          }}
        />
      )}

      {activeModal === 'multiplier' && selectedKey && (
        <MultiplierModal
          onConfirm={(milli) => {
            setQuantity(selectedKey, milli);
            setActiveModal(null);
            focusBarcode();
          }}
          onClose={() => {
            setActiveModal(null);
            focusBarcode();
          }}
        />
      )}

      {activeModal === 'adhoc' && (
        <AdHocItemModal
          onConfirm={(name, priceCents, qtyMilli) => {
            addAdHocItem(name, priceCents, qtyMilli);
            setActiveModal(null);
            focusBarcode();
          }}
          onClose={() => {
            setActiveModal(null);
            focusBarcode();
          }}
        />
      )}

      {(activeModal === 'ingreso' || activeModal === 'retiro') && (
        <CashMovementModal
          type={activeModal}
          cashSessionId={currentSession.id}
          onDone={() => {
            setActiveModal(null);
            showToast(
              'ok',
              activeModal === 'ingreso' ? 'Ingreso registrado en caja' : 'Retiro registrado en caja',
            );
            focusBarcode();
          }}
          onClose={() => {
            setActiveModal(null);
            focusBarcode();
          }}
        />
      )}

      {activeModal === 'held' && (
        <HeldSalesModal
          heldSales={heldSales}
          onResume={handleResumeHeld}
          onDelete={(id) => deleteHeldMut.mutate(id)}
          onClose={() => {
            setActiveModal(null);
            focusBarcode();
          }}
        />
      )}

      {activeModal === 'cancel' && (
        <div
          className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-headline text-headline-md text-on-surface">
              ¿Cancelar venta actual?
            </h2>
            <p className="font-body text-body-md text-on-surface-variant">
              Se eliminarán los {items.length} artículos del ticket actual.
            </p>
            <div className="flex justify-end gap-gutter-sm pt-2 border-t border-outline-variant">
              <Button variant="secondary" onClick={() => setActiveModal(null)}>
                No, continuar
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  clearCart();
                  setActiveModal(null);
                  focusBarcode();
                }}
              >
                Sí, cancelar
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
