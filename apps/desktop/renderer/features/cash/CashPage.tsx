import { useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Calculator,
  CheckCircle2,
  Printer,
  Receipt,
} from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMoney, parseMoneyToCents, type CashSession } from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { buildCashCutHtml, printReceiptHtmlNonBlocking } from '../../lib/ticket-print';
import { useAppStore } from '../../stores/app-store';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';
import { AperturaTurnoView } from '../sales/AperturaTurnoView';

const MXN_DENOMS = [1000, 500, 200, 100, 50, 20, 10, 5, 2, 1];

export function CashPage() {
  const qc = useQueryClient();
  const isAdmin = useAppStore((s) => s.activeUserRole === 'admin');
  const [countedInput, setCountedInput] = useState('');
  const [closeNotes, setCloseNotes] = useState('');
  const [showDenoms, setShowDenoms] = useState(false);
  const [denomCounts, setDenomCounts] = useState<Record<number, number>>({});
  const [expAmount, setExpAmount] = useState('');
  const [expReason, setExpReason] = useState('');
  const [expCategory, setExpCategory] = useState('General');
  const [movType, setMovType] = useState<'ingreso' | 'retiro'>('ingreso');
  const [movAmount, setMovAmount] = useState('');
  const [movReason, setMovReason] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const summaryQuery = useQuery({
    queryKey: ['cash-session-summary'],
    queryFn: () => getApiClient().getCashSessionSummary(),
  });

  const historyQuery = useQuery({
    queryKey: ['cash-session-history'],
    queryFn: () => getApiClient().listCashSessionHistory(),
    enabled: isAdmin,
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['cash-session-summary'] });
    void qc.invalidateQueries({ queryKey: ['cash-session-current'] });
    void qc.invalidateQueries({ queryKey: ['cash-session-history'] });
  };

  const expenseMut = useMutation({
    mutationFn: async (cashSessionId: string) => {
      const amountCents = parseMoneyToCents(expAmount);
      if (!amountCents || amountCents <= 0) throw new Error('Ingresa un monto válido');
      if (!expReason.trim()) throw new Error('Describe el motivo del gasto');
      return getApiClient().createExpense({
        cashSessionId,
        amountCents,
        category: expCategory,
        reason: expReason.trim(),
      });
    },
    onSuccess: () => {
      setExpAmount('');
      setExpReason('');
      setFeedback({ kind: 'ok', text: 'Gasto registrado en caja' });
      invalidateAll();
    },
    onError: (err) => setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Error' }),
  });

  const movMut = useMutation({
    mutationFn: async (cashSessionId: string) => {
      const amountCents = parseMoneyToCents(movAmount);
      if (!amountCents || amountCents <= 0) throw new Error('Ingresa un monto válido');
      if (!movReason.trim()) throw new Error('Describe el motivo');
      return getApiClient().createCashMovement({
        cashSessionId,
        type: movType,
        amountCents,
        reason: movReason.trim(),
      });
    },
    onSuccess: () => {
      setMovAmount('');
      setMovReason('');
      setFeedback({
        kind: 'ok',
        text: movType === 'ingreso' ? 'Ingreso registrado' : 'Retiro registrado',
      });
      invalidateAll();
    },
    onError: (err) => setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Error' }),
  });

  const closeMut = useMutation({
    mutationFn: async ({
      cashSessionId,
      countedCashCents,
    }: {
      cashSessionId: string;
      countedCashCents: number;
    }) =>
      getApiClient().closeCashSession({
        cashSessionId,
        countedCashCents,
        notes: closeNotes.trim() || null,
      }),
    onSuccess: (_closed, vars) => {
      if (summary) {
        const snapshot = summary;
        void getApiClient()
          .getStoreProfile()
          .then((profile) =>
            printReceiptHtmlNonBlocking(
              buildCashCutHtml(snapshot, vars.countedCashCents, profile),
            ),
          )
          .catch(() => undefined);
      }
      setCountedInput('');
      setCloseNotes('');
      setDenomCounts({});
      setFeedback({ kind: 'ok', text: 'Turno cerrado y corte guardado correctamente' });
      invalidateAll();
    },
    onError: (err) => setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Error' }),
  });

  const summary = summaryQuery.data ?? null;
  const history = historyQuery.data ?? [];

  if (summaryQuery.isLoading) {
    return (
      <div className="h-full flex items-center justify-center text-on-surface-variant font-title text-title-md">
        Cargando resumen de caja...
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="flex flex-col gap-gutter-lg max-w-5xl mx-auto">
        <AperturaTurnoView
          onOpened={(_session: CashSession) => {
            invalidateAll();
          }}
        />
        {isAdmin && history.length > 0 && (
          <Card className="flex flex-col gap-gutter-sm">
            <h2 className="font-headline text-headline-md text-on-surface">
              Cortes anteriores
            </h2>
            <HistoryTable rows={history} />
          </Card>
        )}
      </div>
    );
  }

  const effectiveCountedCents =
    countedInput.trim() === ''
      ? summary.expectedCashCents
      : (parseMoneyToCents(countedInput) ?? 0);
  const diffCents = effectiveCountedCents - summary.expectedCashCents;
  const isZero = diffCents === 0;
  const isOver = diffCents > 0;

  const diffBoxClass = isZero
    ? 'bg-success-container border-success/30 text-on-success-container'
    : isOver
      ? 'bg-warning-container border-warning/30 text-on-warning-container'
      : 'bg-error-container border-error/30 text-on-error-container';

  const diffLabel = isZero
    ? 'Diferencia (Cuadrado)'
    : isOver
      ? 'Diferencia (Sobrante)'
      : 'Diferencia (Faltante)';

  function updateDenom(denom: number, qty: number) {
    const next = { ...denomCounts, [denom]: Math.max(0, qty) };
    setDenomCounts(next);
    const totalPesos = MXN_DENOMS.reduce((sum, d) => sum + d * (next[d] ?? 0), 0);
    setCountedInput(totalPesos.toFixed(2));
  }

  const openedTime = new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(summary.session.openedAt));

  return (
    <div className="flex flex-col gap-gutter-md max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div>
          <h1 className="font-headline text-headline-lg text-on-surface">
            Corte de caja — Caja {summary.session.terminalCode}
          </h1>
          <p className="font-body text-body-md text-on-surface-variant tabular-nums">
            Apertura: {openedTime} · Responsable: {summary.session.userName} · {summary.salesCount}{' '}
            ventas
          </p>
        </div>
        {feedback && (
          <Badge variant={feedback.kind === 'ok' ? 'success' : 'error'}>
            {feedback.kind === 'ok' && <CheckCircle2 className="w-4 h-4 mr-1" aria-hidden="true" />}
            {feedback.text}
          </Badge>
        )}
      </div>

      {/* Summary Cards Grid (Stitch 5. Corte de Caja + separate Fiado & Abonos lines) */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-gutter-sm tabular-nums">
        <MetricCard label="Fondo inicial" value={formatMoney(summary.openingFloatCents)} />
        <MetricCard label="Ventas en efectivo" value={formatMoney(summary.cashSalesCents)} />
        <MetricCard label="Ventas con tarjeta" value={formatMoney(summary.cardSalesCents)} />
        <MetricCard
          label="Transferencias"
          value={formatMoney(summary.transferSalesCents)}
        />
        <MetricCard
          label="Abonos en efectivo"
          sub="Suma a caja esperada"
          value={formatMoney(summary.cashAbonosCents)}
          tone="primary"
        />
        <MetricCard
          label="Ventas a crédito (no entra efectivo)"
          sub={
            summary.nonCashAbonosCents > 0
              ? `Abonos no efectivo: ${formatMoney(summary.nonCashAbonosCents)}`
              : 'Cuenta por cobrar'
          }
          value={formatMoney(summary.fiadoSalesCents)}
        />
        <MetricCard
          label="Ingresos / Retiros"
          sub={`+ ${formatMoney(summary.ingresosCents)} / - ${formatMoney(summary.retirosCents)}`}
          value={formatMoney(summary.ingresosCents - summary.retirosCents)}
        />
        <MetricCard
          label="Gastos"
          value={formatMoney(-summary.expensesCents)}
          tone="error"
        />
      </section>

      {/* Highlighted Expected Cash + Counted Input + Close Shift */}
      <section className="bg-surface-container-lowest border border-outline-variant rounded p-gutter-lg flex flex-col gap-gutter-md">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-gutter-md items-center">
          <div className="md:col-span-3 rounded bg-primary-container border border-primary/30 px-gutter-md py-3">
            <p className="font-label text-label-sm text-on-primary-container">Efectivo esperado</p>
            <p className="font-headline text-headline-lg text-on-primary-container tabular-nums">
              {formatMoney(summary.expectedCashCents)}
            </p>
          </div>

          <div className="md:col-span-3 flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <label htmlFor="counted-cash" className="font-label text-label-sm text-on-surface">
                Efectivo contado ($)
              </label>
              <button
                type="button"
                onClick={() => setShowDenoms((v) => !v)}
                className="text-primary font-label text-[13px] inline-flex items-center gap-1 hover:underline"
              >
                <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
                Contar billetes
              </button>
            </div>
            <input
              id="counted-cash"
              type="number"
              step="0.50"
              min="0"
              value={countedInput}
              onChange={(e) => setCountedInput(e.target.value)}
              placeholder={(summary.expectedCashCents / 100).toFixed(2)}
              className="min-h-[52px] px-3 rounded border-2 border-primary font-display text-display-md text-on-surface tabular-nums focus:outline-none"
            />
          </div>

          <div className={`md:col-span-3 rounded border px-gutter-md py-3 ${diffBoxClass}`}>
            <p className="font-label text-label-sm">{diffLabel}</p>
            <p className="font-headline text-headline-lg tabular-nums">
              {formatMoney(diffCents)}
            </p>
          </div>

          <div className="md:col-span-3">
            <Button
              variant="primary"
              className="w-full min-h-[56px]"
              disabled={closeMut.isPending}
              onClick={() =>
                closeMut.mutate({
                  cashSessionId: summary.session.id,
                  countedCashCents: effectiveCountedCents,
                })
              }
            >
              <Printer className="w-5 h-5" aria-hidden="true" />
              {closeMut.isPending ? 'Cerrando...' : 'Cerrar caja e imprimir corte'}
            </Button>
          </div>
        </div>

        {showDenoms && (
          <div className="grid grid-cols-5 gap-gutter-xs pt-gutter-sm border-t border-outline-variant tabular-nums">
            {MXN_DENOMS.map((denom) => (
              <label key={denom} className="flex flex-col gap-0.5 text-label-sm">
                <span className="text-on-surface-variant">$ {denom}</span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={denomCounts[denom] ?? ''}
                  onChange={(e) => updateDenom(denom, Number(e.target.value) || 0)}
                  placeholder="0"
                  className="min-h-[38px] px-2 rounded border border-outline-variant text-body-md tabular-nums"
                />
              </label>
            ))}
          </div>
        )}
      </section>

      {/* Two columns: Expenses & Cash Movements */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-md">
        <Card className="flex flex-col gap-gutter-sm">
          <div className="flex items-center gap-gutter-xs">
            <Receipt className="w-5 h-5 text-error" aria-hidden="true" />
            <h2 className="font-headline text-headline-md text-on-surface">Registrar gasto</h2>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              expenseMut.mutate(summary.session.id);
            }}
            className="grid grid-cols-12 gap-gutter-xs"
          >
            <input
              type="number"
              step="0.50"
              min="0.50"
              required
              placeholder="Monto $"
              value={expAmount}
              onChange={(e) => setExpAmount(e.target.value)}
              className="col-span-3 min-h-[42px] px-2.5 rounded border border-outline-variant text-body-md tabular-nums"
            />
            <select
              value={expCategory}
              onChange={(e) => setExpCategory(e.target.value)}
              className="col-span-3 min-h-[42px] px-2 rounded border border-outline-variant text-body-md"
            >
              <option>General</option>
              <option>Proveedor</option>
              <option>Servicios</option>
              <option>Insumos</option>
            </select>
            <input
              type="text"
              required
              placeholder="Motivo (ej. Hielo / Agua)"
              value={expReason}
              onChange={(e) => setExpReason(e.target.value)}
              className="col-span-6 min-h-[42px] px-2.5 rounded border border-outline-variant text-body-md"
            />
            <Button
              variant="secondary"
              type="submit"
              disabled={expenseMut.isPending}
              className="col-span-12 min-h-[40px] py-1"
            >
              Guardar gasto
            </Button>
          </form>
          <div className="divide-y divide-outline-variant max-h-[160px] overflow-auto">
            {summary.expenses.length === 0 ? (
              <p className="text-on-surface-variant font-label text-label-sm py-2">
                Sin gastos en este turno.
              </p>
            ) : (
              summary.expenses.map((ex) => (
                <div key={ex.id} className="py-2 flex justify-between gap-2 text-label-sm">
                  <span>
                    <strong>{ex.category}:</strong> {ex.reason}
                  </span>
                  <span className="text-error tabular-nums whitespace-nowrap">
                    {formatMoney(-ex.amountCents)}
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-headline-md text-on-surface">Ingresos y retiros</h2>
            <div className="inline-flex rounded border border-outline-variant overflow-hidden">
              <button
                type="button"
                onClick={() => setMovType('ingreso')}
                className={`px-3 py-1.5 text-label-sm font-label flex items-center gap-1 ${
                  movType === 'ingreso' ? 'bg-primary text-on-primary' : 'text-on-surface-variant'
                }`}
              >
                <ArrowDownCircle className="w-3.5 h-3.5" aria-hidden="true" />
                Ingreso
              </button>
              <button
                type="button"
                onClick={() => setMovType('retiro')}
                className={`px-3 py-1.5 text-label-sm font-label flex items-center gap-1 ${
                  movType === 'retiro' ? 'bg-error text-on-error' : 'text-on-surface-variant'
                }`}
              >
                <ArrowUpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                Retiro
              </button>
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              movMut.mutate(summary.session.id);
            }}
            className="grid grid-cols-12 gap-gutter-xs"
          >
            <input
              type="number"
              step="0.50"
              min="0.50"
              required
              placeholder="Monto $"
              value={movAmount}
              onChange={(e) => setMovAmount(e.target.value)}
              className="col-span-4 min-h-[42px] px-2.5 rounded border border-outline-variant text-body-md tabular-nums"
            />
            <input
              type="text"
              required
              placeholder={movType === 'ingreso' ? 'Ej. Cambio monedas' : 'Ej. Retiro parcial'}
              value={movReason}
              onChange={(e) => setMovReason(e.target.value)}
              className="col-span-8 min-h-[42px] px-2.5 rounded border border-outline-variant text-body-md"
            />
            <Button
              variant="secondary"
              type="submit"
              disabled={movMut.isPending}
              className="col-span-12 min-h-[40px] py-1"
            >
              Registrar {movType}
            </Button>
          </form>
          <div className="divide-y divide-outline-variant max-h-[160px] overflow-auto">
            {summary.movements.length === 0 ? (
              <p className="text-on-surface-variant font-label text-label-sm py-2">
                Sin movimientos de efectivo en este turno.
              </p>
            ) : (
              summary.movements.map((m) => (
                <div key={m.id} className="py-2 flex justify-between gap-2 text-label-sm">
                  <span>
                    <strong className="capitalize">{m.type}:</strong> {m.reason}
                  </span>
                  <span
                    className={`tabular-nums whitespace-nowrap ${
                      m.type === 'ingreso' ? 'text-on-success-container' : 'text-error'
                    }`}
                  >
                    {formatMoney(m.type === 'ingreso' ? m.amountCents : -m.amountCents)}
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* History */}
      {isAdmin && history.length > 0 && (
        <Card className="flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-headline-md text-on-surface">Cortes anteriores</h2>
          <HistoryTable rows={history} />
        </Card>
      )}
    </div>
  );
}

function MetricCard({
  label,
  value,
  sub,
  tone = 'default',
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: 'default' | 'primary' | 'error';
}) {
  const valClass =
    tone === 'error'
      ? 'text-error'
      : tone === 'primary'
        ? 'text-on-primary-container'
        : 'text-on-surface';
  return (
    <article
      className={`rounded border p-gutter-md flex flex-col justify-between gap-1 ${
        tone === 'primary'
          ? 'bg-primary-container/50 border-primary/30'
          : 'bg-surface-container-lowest border-outline-variant'
      }`}
    >
      <span className="font-label text-label-sm text-on-surface-variant">{label}</span>
      <span className={`font-headline text-headline-lg tabular-nums ${valClass}`}>{value}</span>
      {sub && <span className="font-label text-[12px] text-on-surface-variant">{sub}</span>}
    </article>
  );
}

function HistoryTable({
  rows,
}: {
  rows: Array<{
    id: string;
    closedAt: string | null;
    userName: string;
    expectedCashCents: number | null;
    countedCashCents: number | null;
    differenceCents: number | null;
  }>;
}) {
  return (
    <div className="overflow-auto border border-outline-variant rounded">
      <table className="w-full text-left border-collapse text-label-sm">
        <thead className="bg-surface-container-low border-b border-outline-variant">
          <tr>
            <th className="px-3 py-2">Cierre</th>
            <th className="px-3 py-2">Responsable</th>
            <th className="px-3 py-2 text-right">Esperado</th>
            <th className="px-3 py-2 text-right">Contado</th>
            <th className="px-3 py-2 text-right">Diferencia</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-outline-variant tabular-nums">
          {rows.map((r) => {
            const diff = r.differenceCents ?? 0;
            return (
              <tr key={r.id}>
                <td className="px-3 py-2">
                  {r.closedAt
                    ? new Intl.DateTimeFormat('es-MX', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(new Date(r.closedAt))
                    : '—'}
                </td>
                <td className="px-3 py-2">{r.userName}</td>
                <td className="px-3 py-2 text-right">{formatMoney(r.expectedCashCents ?? 0)}</td>
                <td className="px-3 py-2 text-right">{formatMoney(r.countedCashCents ?? 0)}</td>
                <td className="px-3 py-2 text-right">
                  <Badge variant={diff === 0 ? 'success' : diff > 0 ? 'warning' : 'error'}>
                    {formatMoney(diff)}
                  </Badge>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
