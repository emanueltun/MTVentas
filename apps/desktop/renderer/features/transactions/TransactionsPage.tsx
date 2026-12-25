import { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Percent,
  Printer,
  ReceiptText,
  RefreshCw,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatMoney,
  formatQuantity,
  formatTaxRateBps,
  type PaymentMethod,
  type SaleStatus,
} from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { buildSaleTicketHtml, printReceiptHtmlNonBlocking } from '../../lib/ticket-print';
import { useAppStore } from '../../stores/app-store';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';

type DatePreset = 'today' | '7d' | 'all' | 'custom';

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getPresetDates(preset: DatePreset): { from: string; to: string } {
  const now = new Date();
  const today = toIsoDate(now);
  if (preset === 'today') return { from: today, to: today };
  if (preset === '7d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { from: toIsoDate(start), to: today };
  }
  return { from: '', to: '' };
}

function paymentLabel(method: PaymentMethod): string {
  if (method === 'fiado') return 'Crédito';
  if (method === 'transferencia') return 'Transfer.';
  if (method === 'tarjeta') return 'Tarjeta';
  return 'Efectivo';
}

function paymentVariant(method: PaymentMethod): 'success' | 'primary' | 'warning' | 'neutral' {
  if (method === 'efectivo') return 'success';
  if (method === 'tarjeta') return 'primary';
  if (method === 'fiado') return 'warning';
  return 'neutral';
}

export function TransactionsPage() {
  const qc = useQueryClient();
  const isAdmin = useAppStore((s) => s.activeUserRole === 'admin');
  const today = toIsoDate(new Date());

  const [preset, setPreset] = useState<DatePreset>('today');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | SaleStatus>('all');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cancelMode, setCancelMode] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), 3500);
  };

  const profileQuery = useQuery({
    queryKey: ['store-profile'],
    queryFn: () => getApiClient().getStoreProfile(),
  });

  const listQuery = useQuery({
    queryKey: ['sales-list', search, from, to, statusFilter, methodFilter],
    queryFn: () =>
      getApiClient().listSales({
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
        status: statusFilter,
        method: methodFilter,
        limit: 200,
      }),
  });

  const detailQuery = useQuery({
    queryKey: ['sale-detail', selectedId],
    queryFn: () => getApiClient().getSale(selectedId!),
    enabled: Boolean(selectedId),
  });

  const cancelMut = useMutation({
    mutationFn: () => {
      if (!selectedId) throw new Error('Selecciona un ticket');
      if (!cancelReason.trim()) throw new Error('Escribe el motivo de cancelación');
      return getApiClient().cancelSale(selectedId, cancelReason.trim());
    },
    onSuccess: (updated) => {
      setCancelMode(false);
      setCancelReason('');
      showToast('ok', `Ticket ${updated.folio} cancelado. Stock y saldo revertidos.`);
      void qc.invalidateQueries({ queryKey: ['sales-list'] });
      void qc.invalidateQueries({ queryKey: ['sale-detail', selectedId] });
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['customers'] });
      void qc.invalidateQueries({ queryKey: ['cash-session-summary'] });
    },
    onError: (err) =>
      showToast('err', err instanceof Error ? err.message : 'No se pudo cancelar la venta'),
  });

  function applyPreset(next: DatePreset) {
    setPreset(next);
    if (next !== 'custom') {
      const range = getPresetDates(next);
      setFrom(range.from);
      setTo(range.to);
    }
  }

  async function handleReprint() {
    const sale = detailQuery.data;
    if (!sale) return;
    const profile = profileQuery.data ?? (await getApiClient().getStoreProfile());
    await printReceiptHtmlNonBlocking(buildSaleTicketHtml(sale, profile));
    showToast('ok', `Ticket ${sale.folio} enviado a impresión`);
  }

  const rows = listQuery.data?.items ?? [];
  const summary = listQuery.data?.summary ?? {
    count: 0,
    completedCount: 0,
    cancelledCount: 0,
    totalCents: 0,
    taxCents: 0,
  };
  const taxName = profileQuery.data?.taxName ?? 'IVA';
  const activeSale = detailQuery.data;

  return (
    <div className="h-full flex gap-gutter-md overflow-hidden">
      {/* Main Column */}
      <div className="flex-1 flex flex-col gap-gutter-sm min-w-0 overflow-hidden">
        {/* Header & Quick Date Filters */}
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm shrink-0">
          <div>
            <h1 className="font-headline text-headline-lg text-on-surface">Transacciones</h1>
            <p className="font-label text-label-sm text-on-surface-variant">
              {isAdmin
                ? 'Historial completo de tickets generados y reimpresión'
                : 'Tickets emitidos con tu usuario y reimpresión'}
            </p>
          </div>
          <div className="flex items-center gap-gutter-xs">
            {(
              [
                ['today', 'Hoy'],
                ['7d', '7 días'],
                ['all', 'Todo'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => applyPreset(id)}
                className={`min-h-[38px] px-3 rounded-sm font-label text-label-sm border transition-colors ${
                  preset === id
                    ? 'bg-primary text-on-primary border-primary'
                    : 'bg-surface-container-lowest text-on-surface-variant border-outline-variant hover:bg-surface-container-low'
                }`}
              >
                {label}
              </button>
            ))}
            <Button
              variant="icon"
              aria-label="Actualizar transacciones"
              onClick={() => void listQuery.refetch()}
            >
              <RefreshCw
                className={`w-4 h-4 ${listQuery.isFetching ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </Button>
          </div>
        </div>

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-gutter-sm shrink-0">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-md flex items-center justify-between shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
            <div>
              <p className="font-label text-label-sm text-on-surface-variant">Tickets emitidos</p>
              <p className="font-headline text-headline-lg text-on-surface tabular-nums">
                {summary.count}
              </p>
            </div>
            <div className="w-10 h-10 rounded-md bg-primary-container text-on-primary-container flex items-center justify-center">
              <ReceiptText className="w-5 h-5" aria-hidden="true" />
            </div>
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-md flex items-center justify-between shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
            <div>
              <p className="font-label text-label-sm text-on-surface-variant">Total cobrado</p>
              <p className="font-headline text-headline-lg text-on-surface tabular-nums">
                {formatMoney(summary.totalCents)}
              </p>
            </div>
            <div className="w-10 h-10 rounded-md bg-success-container text-on-success-container flex items-center justify-center">
              <ShoppingBag className="w-5 h-5" aria-hidden="true" />
            </div>
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-md flex items-center justify-between shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
            <div>
              <p className="font-label text-label-sm text-on-surface-variant">{taxName} registrado</p>
              <p className="font-headline text-headline-lg text-on-surface tabular-nums">
                {formatMoney(summary.taxCents)}
              </p>
            </div>
            <div className="w-10 h-10 rounded-md bg-surface-container-low text-on-surface-variant flex items-center justify-center">
              <Percent className="w-5 h-5" aria-hidden="true" />
            </div>
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-md flex items-center justify-between shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
            <div>
              <p className="font-label text-label-sm text-on-surface-variant">Cancelados</p>
              <p className="font-headline text-headline-lg text-on-surface tabular-nums">
                {summary.cancelledCount}
              </p>
            </div>
            <div className="w-10 h-10 rounded-md bg-error-container text-on-error-container flex items-center justify-center">
              <Ban className="w-5 h-5" aria-hidden="true" />
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-gutter-xs shrink-0">
          <label className="relative flex items-center flex-1 min-w-[200px]">
            <Search
              className="w-4 h-4 text-on-surface-variant absolute left-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por folio, cliente o cajero..."
              className="w-full min-h-[42px] pl-9 pr-3 rounded border border-outline-variant bg-surface-container-lowest text-body-md focus:border-primary focus:outline-none"
            />
          </label>
          <input
            type="date"
            aria-label="Fecha inicial"
            value={from}
            onChange={(e) => {
              setPreset('custom');
              setFrom(e.target.value);
            }}
            className="min-h-[42px] px-2.5 rounded border border-outline-variant bg-surface-container-lowest text-label-sm tabular-nums focus:border-primary focus:outline-none"
          />
          <input
            type="date"
            aria-label="Fecha final"
            value={to}
            onChange={(e) => {
              setPreset('custom');
              setTo(e.target.value);
            }}
            className="min-h-[42px] px-2.5 rounded border border-outline-variant bg-surface-container-lowest text-label-sm tabular-nums focus:border-primary focus:outline-none"
          />
          <select
            aria-label="Filtrar por método de pago"
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value as 'all' | PaymentMethod)}
            className="min-h-[42px] px-3 rounded border border-outline-variant bg-surface-container-lowest text-label-sm focus:border-primary focus:outline-none"
          >
            <option value="all">Todos los pagos</option>
            <option value="efectivo">Efectivo</option>
            <option value="tarjeta">Tarjeta</option>
            <option value="transferencia">Transferencia</option>
            <option value="fiado">Crédito</option>
          </select>
          <select
            aria-label="Filtrar por estado"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | SaleStatus)}
            className="min-h-[42px] px-3 rounded border border-outline-variant bg-surface-container-lowest text-label-sm focus:border-primary focus:outline-none"
          >
            <option value="all">Todos los estados</option>
            <option value="completada">Completadas</option>
            <option value="cancelada">Canceladas</option>
          </select>
        </div>

        {toast && (
          <p
            role="status"
            className={`shrink-0 rounded px-3 py-2 font-label text-label-sm flex items-center gap-2 ${
              toast.kind === 'ok'
                ? 'bg-success-container text-on-success-container'
                : 'bg-error-container text-on-error-container'
            }`}
          >
            {toast.kind === 'ok' && <CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
            {toast.text}
          </p>
        )}

        {/* Tickets Table */}
        <div className="flex-1 bg-surface-container-lowest border border-outline-variant rounded-lg overflow-auto shadow-[0_1px_2px_rgba(15,41,66,0.04)]">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-surface-container-low border-b border-outline-variant">
              <tr className="text-label-sm text-on-surface-variant">
                <th className="px-gutter-sm py-3 font-label">Folio</th>
                <th className="px-gutter-sm py-3 font-label">Fecha</th>
                <th className="px-gutter-sm py-3 font-label">Cajero</th>
                <th className="px-gutter-sm py-3 font-label">Cliente</th>
                <th className="px-gutter-sm py-3 font-label">Pago</th>
                <th className="px-gutter-sm py-3 text-center font-label">Art.</th>
                <th className="px-gutter-sm py-3 text-right font-label">Total</th>
                <th className="px-gutter-sm py-3 text-center font-label">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant text-body-md tabular-nums">
              {listQuery.isLoading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-on-surface-variant">
                    Cargando transacciones...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-10 text-center text-on-surface-variant">
                    No se encontraron tickets con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                rows.map((row) => {
                  const active = selectedId === row.id;
                  const dt = new Date(row.createdAt).toLocaleString('es-MX', {
                    day: '2-digit',
                    month: '2-digit',
                    year: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  return (
                    <tr
                      key={row.id}
                      onClick={() => {
                        setSelectedId(row.id);
                        setCancelMode(false);
                        setCancelReason('');
                      }}
                      className={`cursor-pointer transition-colors ${
                        active ? 'bg-primary-container/60' : 'hover:bg-surface-container-low/70'
                      }`}
                    >
                      <td className="px-gutter-sm py-3 font-semibold text-primary whitespace-nowrap">
                        {row.folio}
                      </td>
                      <td className="px-gutter-sm py-3 text-label-sm text-on-surface-variant whitespace-nowrap">
                        {dt}
                      </td>
                      <td className="px-gutter-sm py-3 text-label-sm">{row.cashierName}</td>
                      <td className="px-gutter-sm py-3 text-label-sm text-on-surface-variant truncate max-w-[160px]">
                        {row.customerName ?? 'Público general'}
                      </td>
                      <td className="px-gutter-sm py-3">
                        <Badge variant={paymentVariant(row.paymentMethod)}>
                          {paymentLabel(row.paymentMethod)}
                        </Badge>
                      </td>
                      <td className="px-gutter-sm py-3 text-center text-label-sm">
                        {row.itemCount}
                      </td>
                      <td
                        className={`px-gutter-sm py-3 text-right font-semibold whitespace-nowrap ${
                          row.status === 'cancelada'
                            ? 'line-through text-on-surface-variant'
                            : 'text-on-surface'
                        }`}
                      >
                        {formatMoney(row.totalCents)}
                      </td>
                      <td className="px-gutter-sm py-3 text-center">
                        <Badge variant={row.status === 'completada' ? 'success' : 'error'}>
                          {row.status === 'completada' ? 'Completada' : 'Cancelada'}
                        </Badge>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right Slide-Over Ticket Detail Drawer */}
      {selectedId && (
        <aside className="w-[390px] shrink-0 bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md overflow-auto shadow-[0_2px_8px_rgba(15,41,66,0.06)]">
          <div className="flex items-center justify-between border-b border-outline-variant pb-gutter-sm">
            <div>
              <h2 className="font-headline text-headline-md text-on-surface">
                {activeSale?.folio ?? 'Ticket'}
              </h2>
              {activeSale && (
                <p className="font-label text-label-sm text-on-surface-variant">
                  Caja {activeSale.terminalCode ?? 'C1'} · {activeSale.cashierName ?? 'Usuario'}
                </p>
              )}
            </div>
            <button
              type="button"
              aria-label="Cerrar detalle"
              onClick={() => {
                setSelectedId(null);
                setCancelMode(false);
              }}
              className="w-9 h-9 rounded-sm border border-outline-variant text-on-surface-variant hover:bg-surface-container-low flex items-center justify-center"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {detailQuery.isLoading || !activeSale ? (
            <p className="text-on-surface-variant font-body text-body-md text-center py-8">
              Cargando detalle del ticket...
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <span className="font-label text-label-sm text-on-surface-variant tabular-nums">
                  {new Date(activeSale.createdAt).toLocaleString('es-MX')}
                </span>
                <Badge variant={activeSale.status === 'completada' ? 'success' : 'error'}>
                  {activeSale.status === 'completada' ? 'Completada' : 'Cancelada'}
                </Badge>
              </div>

              {activeSale.customerName && (
                <p className="text-label-sm text-on-surface-variant">
                  Cliente: <strong className="text-on-surface">{activeSale.customerName}</strong>
                </p>
              )}

              {activeSale.status === 'cancelada' && activeSale.cancelReason && (
                <div className="rounded bg-error-container text-on-error-container px-3 py-2 text-label-sm">
                  <strong>Cancelado:</strong> {activeSale.cancelReason}
                </div>
              )}

              {/* Line Items */}
              <div className="border border-outline-variant rounded divide-y divide-outline-variant max-h-[260px] overflow-auto">
                {activeSale.items.map((it) => (
                  <div
                    key={it.id}
                    className="px-3 py-2.5 flex items-start justify-between gap-2 text-label-sm tabular-nums"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-on-surface truncate">{it.name}</p>
                      <p className="text-[12px] text-on-surface-variant">
                        {formatQuantity(it.quantityMilli, it.unit)} × {formatMoney(it.unitPriceCents)}
                        {it.discountCents > 0 ? ` (−${formatMoney(it.discountCents)})` : ''}
                      </p>
                    </div>
                    <span className="font-semibold text-on-surface whitespace-nowrap">
                      {formatMoney(it.lineTotalCents)}
                    </span>
                  </div>
                ))}
              </div>

              {/* Totals Breakdown */}
              <div className="bg-surface-container-low border border-outline-variant rounded p-gutter-md flex flex-col gap-1.5 text-label-sm tabular-nums">
                <div className="flex justify-between">
                  <span className="text-on-surface-variant">Subtotal</span>
                  <span>{formatMoney(activeSale.subtotalCents)}</span>
                </div>
                {activeSale.discountCents > 0 && (
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">Descuento</span>
                    <span>- {formatMoney(activeSale.discountCents)}</span>
                  </div>
                )}
                {activeSale.taxCents > 0 && (
                  <div className="flex justify-between">
                    <span className="text-on-surface-variant">
                      {taxName} {formatTaxRateBps(activeSale.taxRateBps)}
                      {activeSale.taxIncluded ? ' (incl.)' : ''}
                    </span>
                    <span>{formatMoney(activeSale.taxCents)}</span>
                  </div>
                )}
                <div className="border-t border-outline-variant pt-2 mt-1 flex justify-between font-headline text-headline-md text-on-surface">
                  <span>TOTAL</span>
                  <span>{formatMoney(activeSale.totalCents)}</span>
                </div>
                <div className="flex justify-between pt-1 text-on-surface-variant">
                  <span>Pago ({paymentLabel(activeSale.payment.method)})</span>
                  <span>{formatMoney(activeSale.payment.receivedCents)}</span>
                </div>
                {activeSale.payment.changeCents > 0 && (
                  <div className="flex justify-between text-on-surface-variant">
                    <span>Cambio</span>
                    <span>{formatMoney(activeSale.payment.changeCents)}</span>
                  </div>
                )}
                {activeSale.payment.reference && (
                  <div className="flex justify-between text-on-surface-variant">
                    <span>Referencia</span>
                    <span className="truncate max-w-[180px]">{activeSale.payment.reference}</span>
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="flex flex-col gap-gutter-xs mt-auto">
                <Button variant="primary" onClick={() => void handleReprint()} className="w-full">
                  <Printer className="w-4 h-4" aria-hidden="true" />
                  Reimprimir ticket
                </Button>

                {isAdmin && activeSale.status === 'completada' && !cancelMode && (
                  <Button
                    variant="destructive"
                    onClick={() => setCancelMode(true)}
                    className="w-full"
                  >
                    <Ban className="w-4 h-4" aria-hidden="true" />
                    Cancelar venta
                  </Button>
                )}

                {isAdmin && activeSale.status === 'completada' && cancelMode && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      cancelMut.mutate();
                    }}
                    className="border border-error/30 bg-error-container/30 rounded p-3 flex flex-col gap-2"
                  >
                    <label className="flex flex-col gap-1">
                      <span className="font-label text-label-sm text-on-error-container">
                        Motivo de cancelación
                      </span>
                      <input
                        autoFocus
                        type="text"
                        required
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="Ej. Error de cobro / devolución"
                        className="min-h-[40px] px-3 rounded border border-error/40 bg-surface-container-lowest text-body-md focus:outline-none focus:border-error"
                      />
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="secondary"
                        className="min-h-[38px] py-1"
                        onClick={() => {
                          setCancelMode(false);
                          setCancelReason('');
                        }}
                      >
                        Volver
                      </Button>
                      <Button
                        variant="destructive"
                        type="submit"
                        disabled={cancelMut.isPending || !cancelReason.trim()}
                        className="min-h-[38px] py-1"
                      >
                        {cancelMut.isPending ? 'Cancelando...' : 'Confirmar'}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </>
          )}
        </aside>
      )}
    </div>
  );
}
