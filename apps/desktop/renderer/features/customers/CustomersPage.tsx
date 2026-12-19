import { useState } from 'react';
import { Banknote, Pencil, Search, UserMinus, UserPlus, Users, Wallet, X } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatMoney,
  parseMoneyToCents,
  type AbonoMethod,
  type Customer,
} from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { useAppStore } from '../../stores/app-store';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';

type FilterMode = 'all' | 'with_balance' | 'ok' | 'exceeded';

interface CustomerFormState {
  name: string;
  phone: string;
  address: string;
  creditLimit: string;
}

const EMPTY_FORM: CustomerFormState = {
  name: '',
  phone: '',
  address: '',
  creditLimit: '1000.00',
};

function getCreditStatus(c: Customer): { label: string; variant: 'success' | 'warning' | 'error' } {
  if (c.balanceCents > c.creditLimitCents && c.balanceCents > 0) {
    return { label: 'Límite excedido', variant: 'error' };
  }
  if (c.balanceCents > 0) return { label: 'Con adeudo', variant: 'warning' };
  return { label: 'Al corriente', variant: 'success' };
}

export function CustomersPage() {
  const qc = useQueryClient();
  const isAdmin = useAppStore((s) => s.activeUserRole === 'admin');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterMode>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<CustomerFormState>(EMPTY_FORM);
  const [abonoAmount, setAbonoAmount] = useState('');
  const [abonoMethod, setAbonoMethod] = useState<AbonoMethod>('efectivo');
  const [abonoNote, setAbonoNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const listQuery = useQuery({
    queryKey: ['customers-page', search, filter],
    queryFn: () => getApiClient().listCustomers(search || undefined, filter),
  });

  const allQuery = useQuery({
    queryKey: ['customers-all-metrics'],
    queryFn: () => getApiClient().listCustomers(undefined, 'all'),
  });

  const detailQuery = useQuery({
    queryKey: ['customer-detail', selectedId],
    queryFn: () => getApiClient().getCustomerDetail(selectedId!),
    enabled: Boolean(selectedId) && !creating,
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['customers-page'] });
    void qc.invalidateQueries({ queryKey: ['customers-all-metrics'] });
    void qc.invalidateQueries({ queryKey: ['customers'] });
    void qc.invalidateQueries({ queryKey: ['customer-detail'] });
    void qc.invalidateQueries({ queryKey: ['cash-session-summary'] });
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      const creditLimitCents = parseMoneyToCents(form.creditLimit || '0');
      if (!form.name.trim()) throw new Error('El nombre es obligatorio');
      if (creditLimitCents === null || creditLimitCents < 0) {
        throw new Error('Límite de crédito inválido');
      }
      const payload = {
        name: form.name.trim(),
        phone: form.phone.trim() || null,
        address: form.address.trim() || null,
        creditLimitCents,
      };
      if (creating) return getApiClient().createCustomer(payload);
      if (!selectedId) throw new Error('Selecciona un cliente');
      return getApiClient().updateCustomer(selectedId, payload);
    },
    onSuccess: (saved) => {
      setError(null);
      setOkMsg(creating ? 'Cliente registrado' : 'Datos actualizados');
      setCreating(false);
      setSelectedId(saved.id);
      invalidate();
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Error al guardar'),
  });

  const abonoMut = useMutation({
    mutationFn: async () => {
      if (!selectedId) throw new Error('Selecciona un cliente');
      const amountCents = parseMoneyToCents(abonoAmount);
      if (!amountCents || amountCents <= 0) throw new Error('Ingresa un abono válido');
      return getApiClient().recordCustomerAbono(selectedId, {
        amountCents,
        paymentMethod: abonoMethod,
        note: abonoNote.trim() || null,
      });
    },
    onSuccess: () => {
      setAbonoAmount('');
      setAbonoNote('');
      setError(null);
      setOkMsg('Abono registrado correctamente');
      invalidate();
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Error al registrar abono'),
  });

  const deactivateMut = useMutation({
    mutationFn: (id: string) => getApiClient().deactivateCustomer(id),
    onSuccess: () => {
      setSelectedId(null);
      setOkMsg('Cliente desactivado');
      invalidate();
    },
  });

  function openNew() {
    setCreating(true);
    setSelectedId(null);
    setForm(EMPTY_FORM);
    setError(null);
    setOkMsg(null);
  }

  function openCustomer(c: Customer) {
    setCreating(false);
    setSelectedId(c.id);
    setForm({
      name: c.name,
      phone: c.phone ?? '',
      address: c.address ?? '',
      creditLimit: (c.creditLimitCents / 100).toFixed(2),
    });
    setAbonoAmount('');
    setError(null);
    setOkMsg(null);
  }

  const rows = listQuery.data ?? [];
  const allCustomers = allQuery.data ?? [];
  const totalReceivable = allCustomers.reduce((sum, c) => sum + Math.max(0, c.balanceCents), 0);
  const withDebtCount = allCustomers.filter((c) => c.balanceCents > 0).length;
  const activeDetail = detailQuery.data;
  const drawerVisible = creating || Boolean(selectedId);

  return (
    <div className="h-full flex -m-gutter-md overflow-hidden">
      {/* Main Column */}
      <div className="flex-1 p-gutter-md flex flex-col gap-gutter-md overflow-hidden min-w-0">
        {/* Search & Filter */}
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm flex-1 min-w-[260px]">
            <label className="relative flex items-center flex-1 max-w-md">
              <Search className="w-5 h-5 absolute left-3 text-on-surface-variant" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por nombre o teléfono..."
                className="w-full min-h-[44px] pl-10 pr-3 rounded border border-outline-variant bg-surface-container-lowest text-body-md focus:border-primary focus:outline-none"
              />
            </label>
            <select
              aria-label="Filtrar estado de crédito"
              value={filter}
              onChange={(e) => setFilter(e.target.value as FilterMode)}
              className="min-h-[44px] px-3 rounded border border-outline-variant bg-surface-container-lowest text-body-md focus:border-primary focus:outline-none"
            >
              <option value="all">Todos los clientes</option>
              <option value="with_balance">Con saldo</option>
              <option value="ok">Al corriente</option>
              <option value="exceeded">Límite excedido</option>
            </select>
          </div>
          <Button variant="primary" onClick={openNew} className="min-h-[44px] py-2">
            <UserPlus className="w-5 h-5" aria-hidden="true" />
            Nuevo cliente
          </Button>
        </div>

        {/* 3 Metric Cards (Stitch 7. Clientes) */}
        <div className="grid grid-cols-3 gap-gutter-sm">
          <div className="bg-surface-container-lowest border border-outline-variant rounded p-gutter-md flex items-center justify-between">
            <div>
              <p className="font-label text-label-sm text-on-surface-variant">
                Clientes registrados
              </p>
              <p className="font-headline text-headline-lg text-on-surface tabular-nums">
                {allCustomers.length}
              </p>
            </div>
            <div className="w-11 h-11 rounded bg-primary-container text-on-primary-container flex items-center justify-center">
              <Users className="w-6 h-6" aria-hidden="true" />
            </div>
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded p-gutter-md flex items-center justify-between">
            <div>
              <p className="font-label text-label-sm text-on-surface-variant">
                Saldo por cobrar (Crédito)
              </p>
              <p className="font-headline text-headline-lg text-on-surface tabular-nums">
                {formatMoney(totalReceivable)}
              </p>
            </div>
            <div className="w-11 h-11 rounded bg-warning-container text-on-warning-container flex items-center justify-center">
              <Banknote className="w-6 h-6" aria-hidden="true" />
            </div>
          </div>

          <div className="bg-surface-container-lowest border border-outline-variant rounded p-gutter-md flex items-center justify-between">
            <div>
              <p className="font-label text-label-sm text-on-surface-variant">Con adeudo activo</p>
              <p className="font-headline text-headline-lg text-on-surface tabular-nums">
                {withDebtCount} {withDebtCount === 1 ? 'cliente' : 'clientes'}
              </p>
            </div>
            <div className="w-11 h-11 rounded bg-surface-container-low text-on-surface-variant flex items-center justify-center">
              <Wallet className="w-6 h-6" aria-hidden="true" />
            </div>
          </div>
        </div>

        {/* Customers Table */}
        <div className="flex-1 bg-surface-container-lowest border border-outline-variant rounded overflow-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th className="px-gutter-sm py-3 font-label text-label-md text-on-surface-variant">
                  Cliente
                </th>
                <th className="px-gutter-sm py-3 font-label text-label-md text-on-surface-variant">
                  Teléfono
                </th>
                <th className="px-gutter-sm py-3 text-right font-label text-label-md text-on-surface-variant">
                  Límite
                </th>
                <th className="px-gutter-sm py-3 text-right font-label text-label-md text-on-surface-variant">
                  Saldo
                </th>
                <th className="px-gutter-sm py-3 font-label text-label-md text-on-surface-variant">
                  Estado
                </th>
                <th className="px-gutter-sm py-3 text-center font-label text-label-md text-on-surface-variant">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-gutter-xl text-center text-on-surface-variant">
                    No hay clientes registrados. Crea uno con "Nuevo cliente" o impórtalos en
                    Configuración.
                  </td>
                </tr>
              ) : (
                rows.map((c) => {
                  const status = getCreditStatus(c);
                  const selected = c.id === selectedId && !creating;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => openCustomer(c)}
                      className={`cursor-pointer transition-colors ${
                        selected ? 'bg-primary-container/30' : 'hover:bg-surface-container-low'
                      }`}
                    >
                      <td className="px-gutter-sm py-3">
                        <p className="font-body text-body-md font-medium text-on-surface">
                          {c.name}
                        </p>
                        {c.address && (
                          <p className="font-label text-label-sm text-on-surface-variant">
                            {c.address}
                          </p>
                        )}
                      </td>
                      <td className="px-gutter-sm py-3 tabular-nums text-on-surface-variant whitespace-nowrap">
                        {c.phone ?? '—'}
                      </td>
                      <td className="px-gutter-sm py-3 text-right tabular-nums text-on-surface-variant whitespace-nowrap">
                        {formatMoney(c.creditLimitCents)}
                      </td>
                      <td className="px-gutter-sm py-3 text-right tabular-nums font-label text-label-lg whitespace-nowrap">
                        {formatMoney(c.balanceCents)}
                      </td>
                      <td className="px-gutter-sm py-3">
                        <Badge variant={status.variant}>{status.label}</Badge>
                      </td>
                      <td className="px-gutter-sm py-3 text-center">
                        <button
                          type="button"
                          aria-label={`Ver o abonar ${c.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openCustomer(c);
                          }}
                          className="w-9 h-9 rounded-sm border border-outline-variant text-primary hover:bg-primary-container inline-flex items-center justify-center"
                        >
                          <Pencil className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right Slide-Over Drawer (Stitch 7. Clientes) */}
      {drawerVisible && (
        <aside className="w-[380px] shrink-0 bg-surface-container-lowest border-l border-outline-variant p-gutter-lg flex flex-col gap-gutter-md overflow-auto">
          <div className="flex items-center justify-between border-b border-outline-variant pb-gutter-sm">
            <h2 className="font-headline text-headline-md text-on-surface truncate">
              {creating ? 'Nuevo cliente' : (activeDetail?.customer.name ?? 'Cliente')}
            </h2>
            <button
              type="button"
              aria-label="Cerrar panel"
              onClick={() => {
                setCreating(false);
                setSelectedId(null);
              }}
              className="w-9 h-9 rounded-sm border border-outline-variant text-on-surface-variant hover:bg-surface-container-low flex items-center justify-center shrink-0"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>

          {error && (
            <p className="rounded bg-error-container text-on-error-container px-3 py-2 font-label text-label-sm">
              {error}
            </p>
          )}
          {okMsg && (
            <p className="rounded bg-success-container text-on-success-container px-3 py-2 font-label text-label-sm">
              {okMsg}
            </p>
          )}

          {/* Abono Card (existing customer only) */}
          {!creating && activeDetail && (
            <div className="bg-surface-container-low border border-outline-variant rounded p-gutter-md flex flex-col gap-gutter-sm">
              <div className="flex items-center justify-between">
                <span className="font-label text-label-md text-on-surface-variant">
                  Saldo actual
                </span>
                <span className="font-headline text-headline-md text-on-warning-container tabular-nums">
                  {formatMoney(activeDetail.customer.balanceCents)}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1">
                {(['efectivo', 'tarjeta', 'transferencia'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setAbonoMethod(m)}
                    className={`min-h-[34px] rounded-sm text-[13px] font-label capitalize ${
                      abonoMethod === m
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface-container-lowest border border-outline-variant text-on-surface-variant'
                    }`}
                  >
                    {m === 'transferencia' ? 'Transfer.' : m}
                  </button>
                ))}
              </div>

              <div className="flex gap-gutter-xs">
                <input
                  type="number"
                  step="0.50"
                  min="0.50"
                  value={abonoAmount}
                  onChange={(e) => setAbonoAmount(e.target.value)}
                  placeholder="Monto $"
                  className="flex-1 min-w-0 min-h-[42px] px-3 rounded border border-outline-variant bg-surface-container-lowest tabular-nums"
                />
                <Button
                  variant="primary"
                  disabled={abonoMut.isPending || activeDetail.customer.balanceCents <= 0}
                  onClick={() => abonoMut.mutate()}
                  className="min-h-[42px] px-4 py-1"
                >
                  Abonar
                </Button>
              </div>

              <div className="grid grid-cols-3 gap-gutter-xs">
                {[50, 100].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setAbonoAmount(v.toFixed(2))}
                    className="min-h-[36px] rounded-sm bg-surface-container-lowest border border-outline-variant hover:bg-surface-container font-label text-label-sm tabular-nums"
                  >
                    $ {v}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={activeDetail.customer.balanceCents <= 0}
                  onClick={() =>
                    setAbonoAmount((activeDetail.customer.balanceCents / 100).toFixed(2))
                  }
                  className="min-h-[36px] rounded-sm bg-surface-container-lowest border border-outline-variant text-primary hover:bg-primary-container font-label text-label-sm disabled:opacity-50"
                >
                  Liquidar
                </button>
              </div>

              <input
                type="text"
                value={abonoNote}
                onChange={(e) => setAbonoNote(e.target.value)}
                placeholder="Nota opcional"
                className="min-h-[38px] px-3 rounded border border-outline-variant bg-surface-container-lowest text-label-sm"
              />
            </div>
          )}

          {/* Customer Data Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveMut.mutate();
            }}
            className="flex flex-col gap-gutter-sm"
          >
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Nombre completo</span>
              <input
                type="text"
                required
                disabled={!creating && !isAdmin}
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                className="min-h-[42px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none disabled:bg-surface-container-low disabled:text-on-surface-variant"
              />
            </label>
            <div className="grid grid-cols-2 gap-gutter-xs">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Teléfono</span>
                <input
                  type="tel"
                  disabled={!creating && !isAdmin}
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  className="min-h-[42px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none disabled:bg-surface-container-low disabled:text-on-surface-variant"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-sm">Límite crédito</span>
                <input
                  type="number"
                  step="50"
                  min="0"
                  disabled={!creating && !isAdmin}
                  value={form.creditLimit}
                  onChange={(e) => setForm((f) => ({ ...f, creditLimit: e.target.value }))}
                  className="min-h-[42px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none disabled:bg-surface-container-low disabled:text-on-surface-variant"
                />
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-sm">Dirección / Referencia</span>
              <input
                type="text"
                disabled={!creating && !isAdmin}
                value={form.address}
                onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                className="min-h-[42px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none disabled:bg-surface-container-low disabled:text-on-surface-variant"
              />
            </label>

            {creating || isAdmin ? (
              <div className="flex gap-gutter-xs pt-1">
                <Button variant="primary" type="submit" disabled={saveMut.isPending} className="flex-1">
                  {creating ? 'Crear cliente' : 'Guardar cambios'}
                </Button>
                {!creating && selectedId && isAdmin && (
                  <Button
                    variant="destructive"
                    aria-label="Desactivar cliente"
                    onClick={() => deactivateMut.mutate(selectedId)}
                    className="px-3"
                  >
                    <UserMinus className="w-5 h-5" aria-hidden="true" />
                  </Button>
                )}
              </div>
            ) : (
              <p className="rounded bg-surface-container-low border border-outline-variant px-3 py-2 font-label text-label-sm text-on-surface-variant">
                Solo un administrador puede editar o desactivar clientes.
              </p>
            )}
          </form>

          {/* Account Statement (Estado de cuenta) */}
          {!creating && activeDetail && (
            <div className="flex flex-col gap-gutter-xs pt-gutter-sm border-t border-outline-variant">
              <h3 className="font-title text-title-md text-on-surface">Estado de cuenta</h3>
              <div className="divide-y divide-outline-variant border border-outline-variant rounded max-h-[220px] overflow-auto">
                {activeDetail.movements.length === 0 ? (
                  <p className="p-3 text-label-sm text-on-surface-variant text-center">
                    Sin movimientos registrados.
                  </p>
                ) : (
                  activeDetail.movements.map((m) => (
                    <div key={m.id} className="px-3 py-2 flex items-center justify-between gap-2 text-label-sm">
                      <div className="min-w-0">
                        <p className="font-medium capitalize text-on-surface">
                          {m.type}
                          {m.paymentMethod ? ` (${m.paymentMethod})` : ''}
                        </p>
                        <p className="text-[12px] text-on-surface-variant truncate">
                          {m.note ?? '—'}
                        </p>
                      </div>
                      <span
                        className={`tabular-nums font-semibold whitespace-nowrap ${
                          m.amountCents > 0 ? 'text-on-warning-container' : 'text-on-success-container'
                        }`}
                      >
                        {m.amountCents > 0 ? '+' : ''}
                        {formatMoney(m.amountCents)}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </aside>
      )}
    </div>
  );
}
