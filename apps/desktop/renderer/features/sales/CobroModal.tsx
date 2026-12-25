import { useState } from 'react';
import { Banknote, CreditCard, Landmark, Plus, Printer, Users, X } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ApiClientError,
  formatMoney,
  parseMoneyToCents,
  type Customer,
  type PaymentMethod,
  type SaleResponse,
} from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import type { CartItem } from '../../stores/cart-store';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';

const QUICK_CASH = [50, 100, 200, 500];

interface CobroModalProps {
  saleId: string;
  cashSessionId: string;
  items: CartItem[];
  discountCents: number;
  totalCents: number;
  taxCents?: number;
  taxLabel?: string | null;
  onSuccess: (sale: SaleResponse, shouldPrint: boolean) => void;
  onClose: () => void;
}

export function CobroModal({
  saleId,
  cashSessionId,
  items,
  discountCents,
  totalCents,
  taxCents = 0,
  taxLabel = null,
  onSuccess,
  onClose,
}: CobroModalProps) {
  const qc = useQueryClient();
  const [method, setMethod] = useState<PaymentMethod>('efectivo');
  const [cashReceived, setCashReceived] = useState((totalCents / 100).toFixed(2));
  const [reference, setReference] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [adminPin, setAdminPin] = useState('');
  const [showQuickCreate, setShowQuickCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newLimit, setNewLimit] = useState('1000');
  const [error, setError] = useState<string | null>(null);
  const [stockBlocked, setStockBlocked] = useState<{
    message: string;
    shouldPrint: boolean;
  } | null>(null);

  const hasCartNegativeOverride = items.some((i) => i.overrideNegativeStock);

  const customersQuery = useQuery({
    queryKey: ['customers', customerSearch],
    queryFn: () => getApiClient().listCustomers(customerSearch || undefined),
    enabled: method === 'fiado',
  });

  const createCustomerMut = useMutation({
    mutationFn: () =>
      getApiClient().createCustomer({
        name: newName.trim(),
        phone: newPhone.trim() || null,
        creditLimitCents: parseMoneyToCents(newLimit) ?? 0,
      }),
    onSuccess: (cust) => {
      setSelectedCustomer(cust);
      setShowQuickCreate(false);
      setNewName('');
      setNewPhone('');
      void qc.invalidateQueries({ queryKey: ['customers'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'No se pudo crear cliente'),
  });

  const receivedCents = parseMoneyToCents(cashReceived) ?? 0;
  const changeCents = Math.max(0, receivedCents - totalCents);

  const fiadoNextBalance = selectedCustomer ? selectedCustomer.balanceCents + totalCents : 0;
  const fiadoExceeds =
    selectedCustomer !== null &&
    (selectedCustomer.creditLimitCents === 0 ||
      fiadoNextBalance > selectedCustomer.creditLimitCents);

  const submitMut = useMutation({
    mutationFn: async (args: { shouldPrint: boolean; allowNegativeOverride?: boolean }) => {
      const { shouldPrint, allowNegativeOverride } = args;
      if (method === 'efectivo' && receivedCents < totalCents) {
        throw new Error('El efectivo recibido es menor al total a pagar');
      }
      if (method === 'fiado' && !selectedCustomer) {
        throw new Error('Selecciona un cliente para registrar el crédito');
      }
      if (method === 'fiado' && fiadoExceeds && adminPin.length < 4) {
        throw new Error('Ingresa el PIN de administrador para autorizar el límite excedido');
      }

      const sale = await getApiClient().createSale({
        id: saleId,
        cashSessionId,
        customerId: method === 'fiado' ? selectedCustomer?.id : null,
        discountCents,
        items: items.map((i) => ({
          productId: i.productId,
          barcode: i.barcode,
          name: i.name,
          unit: i.unit,
          quantityMilli: i.quantityMilli,
          unitPriceCents: i.unitPriceCents,
          discountCents: i.discountCents,
        })),
        payment: {
          method,
          amountCents: totalCents,
          receivedCents: method === 'efectivo' ? receivedCents : totalCents,
          changeCents: method === 'efectivo' ? changeCents : 0,
          reference: reference.trim() || null,
        },
        ...(method === 'fiado' && fiadoExceeds ? { adminOverridePin: adminPin } : {}),
        ...(allowNegativeOverride || hasCartNegativeOverride
          ? { allowNegativeStockOverride: true }
          : {}),
      });
      return { sale, shouldPrint };
    },
    onSuccess: ({ sale, shouldPrint }) => {
      setStockBlocked(null);
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['customers'] });
      onSuccess(sale, shouldPrint);
    },
    onError: (err, vars) => {
      if (err instanceof ApiClientError && err.code === 'INSUFFICIENT_STOCK') {
        setError(null);
        setStockBlocked({ message: err.message, shouldPrint: vars.shouldPrint });
        return;
      }
      setStockBlocked(null);
      setError(err instanceof Error ? err.message : 'No se pudo completar el cobro');
    },
  });

  const tabs: Array<{ id: PaymentMethod; label: string; icon: typeof Banknote }> = [
    { id: 'efectivo', label: 'Efectivo', icon: Banknote },
    { id: 'tarjeta', label: 'Tarjeta', icon: CreditCard },
    { id: 'transferencia', label: 'Transfer.', icon: Landmark },
    { id: 'fiado', label: 'Crédito', icon: Users },
  ];

  const customers = customersQuery.data ?? [];

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cobro-title"
    >
      <div className="w-full max-w-2xl bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md max-h-[92vh] overflow-auto">
        <div className="flex items-start justify-between border-b border-outline-variant pb-gutter-sm">
          <div>
            <h1 id="cobro-title" className="font-headline text-headline-md text-on-surface-variant">
              Cobrar Ticket
            </h1>
            <p className="font-display text-display-lg text-on-surface tabular-nums">
              {formatMoney(totalCents)}
            </p>
            {taxLabel && taxCents > 0 && (
              <p className="font-label text-label-sm text-on-surface-variant tabular-nums">
                {taxLabel}: {formatMoney(taxCents)}
              </p>
            )}
          </div>
          <Button variant="icon" onClick={onClose} aria-label="Cerrar cobro">
            <X className="w-5 h-5" aria-hidden="true" />
          </Button>
        </div>

        {/* Payment Method Tabs */}
        <div
          role="tablist"
          aria-label="Métodos de pago"
          className="grid grid-cols-4 p-1 rounded bg-surface-container-low border border-outline-variant gap-gutter-xs"
        >
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = method === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setMethod(t.id);
                  setError(null);
                }}
                className={`min-h-[44px] px-2 rounded-sm flex items-center justify-center gap-gutter-xs font-label text-label-md transition-colors ${
                  active
                    ? 'bg-primary text-on-primary'
                    : 'text-on-surface-variant hover:bg-surface-container'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* EFECTIVO */}
        {method === 'efectivo' && (
          <div className="flex flex-col gap-gutter-md">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-lg text-on-surface">Recibido ($)</span>
              <input
                autoFocus
                type="number"
                step="0.50"
                min="0"
                value={cashReceived}
                onChange={(e) => setCashReceived(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submitMut.mutate({ shouldPrint: true });
                  }
                }}
                className="w-full min-h-[56px] px-gutter-md rounded border-2 border-primary font-display text-display-md text-on-surface tabular-nums focus:ring-4 focus:ring-primary/15 focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-4 gap-gutter-sm">
              {QUICK_CASH.map((val) => {
                const selected = Math.round(Number(cashReceived) * 100) === val * 100;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setCashReceived(val.toFixed(2))}
                    className={`min-h-[48px] rounded font-label text-label-lg tabular-nums ${
                      selected
                        ? 'bg-primary-container border border-primary text-on-primary-container'
                        : 'bg-surface-container-low border border-outline-variant text-on-surface hover:bg-primary-container/60'
                    }`}
                  >
                    $ {val}
                  </button>
                );
              })}
            </div>

            <div className="rounded bg-success-container border border-success/30 px-gutter-lg py-gutter-md flex items-center justify-between">
              <span className="font-headline text-headline-md text-on-success-container">
                Cambio:
              </span>
              <span className="font-display text-display-md text-on-success-container tabular-nums">
                {formatMoney(changeCents)}
              </span>
            </div>
          </div>
        )}

        {/* TARJETA / TRANSFERENCIA */}
        {(method === 'tarjeta' || method === 'transferencia') && (
          <div className="flex flex-col gap-gutter-md">
            <div className="rounded bg-surface-container-low border border-outline-variant p-gutter-md flex items-center gap-gutter-md">
              {method === 'tarjeta' ? (
                <CreditCard className="w-7 h-7 text-primary shrink-0" aria-hidden="true" />
              ) : (
                <Landmark className="w-7 h-7 text-primary shrink-0" aria-hidden="true" />
              )}
              <div>
                <p className="font-title text-title-md text-on-surface">
                  {method === 'tarjeta'
                    ? 'Cobro con terminal bancaria'
                    : 'Transferencia SPEI / CoDi'}
                </p>
                <p className="font-body text-body-md text-on-surface-variant tabular-nums">
                  Confirma el cobro de {formatMoney(totalCents)} antes de cerrar el ticket.
                </p>
              </div>
            </div>
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">
                Referencia / Folio (opcional)
              </span>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="Ej. Autorización 482910"
                className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
              />
            </label>
          </div>
        )}

        {/* CRÉDITO */}
        {method === 'fiado' && (
          <div className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-on-surface">Cliente con crédito</span>
              <button
                type="button"
                onClick={() => setShowQuickCreate((v) => !v)}
                className="min-h-[36px] px-3 rounded-sm bg-surface-container-low border border-outline-variant hover:bg-primary-container hover:text-on-primary-container font-label text-label-sm text-primary inline-flex items-center gap-1"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                Nuevo cliente
              </button>
            </div>

            {showQuickCreate && (
              <div className="rounded bg-surface-container-low border border-outline-variant p-3 grid grid-cols-3 gap-gutter-xs">
                <input
                  type="text"
                  placeholder="Nombre completo *"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="min-h-[40px] px-2.5 rounded border border-outline-variant bg-surface-container-lowest text-body-md"
                />
                <input
                  type="tel"
                  placeholder="Teléfono"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  className="min-h-[40px] px-2.5 rounded border border-outline-variant bg-surface-container-lowest text-body-md tabular-nums"
                />
                <div className="flex gap-1">
                  <input
                    type="number"
                    min="0"
                    placeholder="Límite $"
                    value={newLimit}
                    onChange={(e) => setNewLimit(e.target.value)}
                    className="min-w-0 flex-1 min-h-[40px] px-2 rounded border border-outline-variant bg-surface-container-lowest text-body-md tabular-nums"
                  />
                  <Button
                    variant="primary"
                    className="min-h-[40px] px-3 py-1"
                    disabled={!newName.trim() || createCustomerMut.isPending}
                    onClick={() => createCustomerMut.mutate()}
                  >
                    Crear
                  </Button>
                </div>
              </div>
            )}

            <input
              type="search"
              value={customerSearch}
              onChange={(e) => setCustomerSearch(e.target.value)}
              placeholder="Buscar por nombre o teléfono..."
              className="w-full min-h-[44px] px-3 rounded border-2 border-primary text-body-md focus:outline-none"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-xs max-h-[180px] overflow-auto">
              {customers.length === 0 ? (
                <p className="col-span-2 p-3 text-center text-on-surface-variant font-body text-body-md">
                  No se encontraron clientes. Crea uno con "+ Nuevo cliente".
                </p>
              ) : (
                customers.map((c) => {
                  const selected = selectedCustomer?.id === c.id;
                  const available = c.creditLimitCents - c.balanceCents;
                  const exceeds = c.creditLimitCents === 0 || totalCents > available;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedCustomer(c);
                        setAdminPin('');
                        setError(null);
                      }}
                      className={`text-left rounded p-3 flex flex-col gap-1 transition-colors ${
                        selected
                          ? 'border-2 border-primary bg-primary-container/40'
                          : 'border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-label text-label-md text-on-surface truncate">
                          {c.name}
                        </span>
                        <Badge variant={exceeds ? 'error' : 'success'}>
                          {exceeds ? 'Excede' : 'Alcanza'}
                        </Badge>
                      </div>
                      <span className="font-label text-label-sm text-on-surface-variant tabular-nums">
                        {c.phone ? `Tel: ${c.phone} · ` : ''}Límite: {formatMoney(c.creditLimitCents)}
                      </span>
                      <div className="flex justify-between font-label text-label-sm tabular-nums pt-1 border-t border-outline-variant/60">
                        <span>Saldo: {formatMoney(c.balanceCents)}</span>
                        <span className={exceeds ? 'text-on-error-container' : 'text-on-primary-container'}>
                          Disp: {formatMoney(Math.max(0, available))}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {selectedCustomer && (
              <div
                className={`rounded px-gutter-md py-3 flex flex-col gap-2 border ${
                  fiadoExceeds
                    ? 'bg-error-container border-error/30 text-on-error-container'
                    : 'bg-success-container border-success/30 text-on-success-container'
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <p className="font-label text-label-md">
                      {fiadoExceeds
                        ? 'Límite de crédito excedido'
                        : 'Cargo autorizado — crédito disponible suficiente'}
                    </p>
                    <p className="font-label text-label-sm tabular-nums">
                      Saldo después del cargo: <strong>{formatMoney(fiadoNextBalance)}</strong> de{' '}
                      {formatMoney(selectedCustomer.creditLimitCents)} (no entra efectivo a caja)
                    </p>
                  </div>
                  {fiadoExceeds && <Badge variant="error">Requiere PIN Admin</Badge>}
                </div>

                {fiadoExceeds && (
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    value={adminPin}
                    onChange={(e) => setAdminPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="PIN de administrador para autorizar"
                    className="min-h-[42px] px-3 rounded border border-error bg-surface-container-lowest text-on-surface tabular-nums focus:outline-none"
                  />
                )}
              </div>
            )}
          </div>
        )}

        {stockBlocked && (
          <div className="rounded bg-warning-container border border-warning/40 px-gutter-md py-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-on-warning-container">
              <p className="font-label text-label-md">{stockBlocked.message}</p>
              <p className="font-label text-label-sm">
                Puedes completar esta venta sin existencia sin salir de esta pantalla.
              </p>
            </div>
            <Button
              variant="primary"
              className="min-h-[40px] px-4 py-1.5 text-label-sm"
              disabled={submitMut.isPending}
              onClick={() =>
                submitMut.mutate({
                  shouldPrint: stockBlocked.shouldPrint,
                  allowNegativeOverride: true,
                })
              }
            >
              Vender sin existencia
            </Button>
          </div>
        )}

        {error && (
          <p className="rounded bg-error-container text-on-error-container px-3 py-2 font-label text-label-sm">
            {error}
          </p>
        )}

        <div className="grid grid-cols-2 gap-gutter-md pt-gutter-sm border-t border-outline-variant">
          <Button
            variant="secondary"
            disabled={submitMut.isPending}
            onClick={() => submitMut.mutate({ shouldPrint: false })}
          >
            {method === 'fiado' ? 'Registrar crédito sin ticket' : 'Confirmar sin ticket'}
          </Button>
          <Button
            variant="primary"
            disabled={submitMut.isPending}
            onClick={() => submitMut.mutate({ shouldPrint: true })}
          >
            <Printer className="w-5 h-5" aria-hidden="true" />
            {submitMut.isPending
              ? 'Registrando...'
              : method === 'fiado'
                ? 'Registrar crédito e imprimir'
                : 'Confirmar e imprimir ticket'}
          </Button>
        </div>
      </div>
    </div>
  );
}
