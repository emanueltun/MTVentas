import { useState } from 'react';
import { Calendar, Download, Printer } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { formatMoney, formatQuantity } from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';

type Preset = 'today' | '7d' | 'month';

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getPresetRange(preset: Preset): { from: string; to: string } {
  const now = new Date();
  const to = toIsoDate(now);
  if (preset === 'today') return { from: to, to };
  if (preset === '7d') {
    const start = new Date(now);
    start.setDate(start.getDate() - 6);
    return { from: toIsoDate(start), to };
  }
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  return { from: toIsoDate(monthStart), to };
}

const METHOD_LABELS: Record<string, string> = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
  fiado: 'Crédito',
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

export function ReportsPage() {
  const [preset, setPreset] = useState<Preset>('7d');
  const [range, setRange] = useState(() => getPresetRange('7d'));

  const query = useQuery({
    queryKey: ['report-summary', range.from, range.to],
    queryFn: () => getApiClient().getReportSummary(range),
  });

  function applyPreset(next: Preset) {
    setPreset(next);
    setRange(getPresetRange(next));
  }

  const data = query.data;
  const maxDayCents = Math.max(1, ...(data?.byDay.map((d) => d.totalCents) ?? [1]));

  return (
    <div className="flex flex-col gap-gutter-md max-w-6xl">
      {/* Header + Date Selector */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <h1 className="font-headline text-headline-lg text-on-surface">Reportes de ventas</h1>
        <div className="flex flex-wrap items-center gap-gutter-xs">
          <div className="inline-flex p-1 rounded bg-surface-container-lowest border border-outline-variant gap-1">
            {(
              [
                { id: 'today', label: 'Hoy' },
                { id: '7d', label: 'Últimos 7 días' },
                { id: 'month', label: 'Este mes' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => applyPreset(opt.id)}
                className={`min-h-[38px] px-3 rounded-sm font-label text-label-sm ${
                  preset === opt.id
                    ? 'bg-primary text-on-primary'
                    : 'text-on-surface-variant hover:bg-surface-container-low'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-surface-container-lowest border border-outline-variant rounded px-2 py-1 tabular-nums">
            <Calendar className="w-4 h-4 text-primary shrink-0" aria-hidden="true" />
            <input
              type="date"
              value={range.from}
              onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
              className="text-label-sm bg-transparent focus:outline-none"
            />
            <span className="text-on-surface-variant">—</span>
            <input
              type="date"
              value={range.to}
              onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
              className="text-label-sm bg-transparent focus:outline-none"
            />
          </div>

          <Button
            variant="secondary"
            className="min-h-[42px] py-1.5"
            onClick={async () => {
              const blob = await getApiClient().exportReportExcel(range);
              downloadBlob(blob, `reporte-mostrador-${range.from}-${range.to}.xlsx`);
            }}
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            Excel
          </Button>
          <Button
            variant="secondary"
            className="min-h-[42px] py-1.5"
            onClick={() => window.print()}
          >
            <Printer className="w-4 h-4" aria-hidden="true" />
            PDF / Imprimir
          </Button>
        </div>
      </div>

      {/* 4 KPI Cards (Stitch 6. Reportes) */}
      <section className="grid grid-cols-2 md:grid-cols-4 gap-gutter-md tabular-nums">
        <KpiCard label="Ventas" value={formatMoney(data?.salesTotalCents ?? 0)} />
        <KpiCard
          label="Ganancia"
          value={formatMoney(data?.profitCents ?? 0)}
          valueClass="text-on-success-container"
        />
        <KpiCard label="Tickets" value={String(data?.ticketsCount ?? 0)} />
        <KpiCard label="Ticket promedio" value={formatMoney(data?.averageTicketCents ?? 0)} />
      </section>

      {/* Chart + Top Products */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md">
        <Card className="lg:col-span-7 flex flex-col gap-gutter-md">
          <h2 className="font-headline text-headline-md text-on-surface">Ventas por día</h2>
          {(data?.byDay.length ?? 0) === 0 ? (
            <div className="min-h-[200px] flex items-center justify-center text-on-surface-variant font-body text-body-md">
              No hay ventas completadas en este periodo.
            </div>
          ) : (
            <div className="min-h-[220px] flex items-end justify-around gap-gutter-sm pt-gutter-md border-b border-outline-variant pb-2">
              {data!.byDay.map((d) => {
                const heightPx = Math.max(12, Math.round((d.totalCents / maxDayCents) * 165));
                const shortLabel = d.date.slice(5).replace('-', '/');
                return (
                  <div
                    key={d.date}
                    className="flex-1 flex flex-col items-center gap-1.5 tabular-nums min-w-0"
                  >
                    <span className="font-label text-[12px] text-on-surface-variant truncate">
                      {formatMoney(d.totalCents).replace('.00', '')}
                    </span>
                    <div
                      style={{ height: `${heightPx}px` }}
                      className="w-full max-w-[48px] rounded-t bg-primary"
                    />
                    <span className="font-label text-label-sm text-on-surface">{shortLabel}</span>
                  </div>
                );
              })}
            </div>
          )}

          {/* Payment method breakdown */}
          {(data?.byPaymentMethod.length ?? 0) > 0 && (
            <div className="flex flex-wrap gap-gutter-sm pt-1">
              {data!.byPaymentMethod.map((m) => (
                <Badge key={m.method} variant={m.method === 'fiado' ? 'warning' : 'neutral'}>
                  {METHOD_LABELS[m.method] ?? m.method}: {formatMoney(m.totalCents)} (
                  {m.ticketsCount})
                </Badge>
              ))}
            </div>
          )}
        </Card>

        <Card className="lg:col-span-5 flex flex-col gap-gutter-sm">
          <h2 className="font-headline text-headline-md text-on-surface">
            Productos más vendidos
          </h2>
          {(data?.topProducts.length ?? 0) === 0 ? (
            <p className="text-on-surface-variant font-body text-body-md py-6 text-center">
              Sin ventas registradas aún.
            </p>
          ) : (
            <ul className="divide-y divide-outline-variant max-h-[300px] overflow-auto">
              {data!.topProducts.map((p) => (
                <li key={`${p.name}-${p.unit}`} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-body text-body-md font-medium text-on-surface truncate">
                      {p.name}
                    </p>
                    <p className="font-label text-label-sm text-on-surface-variant tabular-nums">
                      {formatQuantity(p.quantityMilli, p.unit)} · Ganancia:{' '}
                      {formatMoney(p.profitCents)}
                    </p>
                  </div>
                  <span className="font-label text-label-lg text-on-surface tabular-nums whitespace-nowrap">
                    {formatMoney(p.revenueCents)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Customers with Balance (simple list required for v1 Fiado) */}
      <Card className="flex flex-col gap-gutter-sm">
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-headline-md text-on-surface">
            Clientes con saldo (Crédito)
          </h2>
          <Badge variant={(data?.totalReceivableCents ?? 0) > 0 ? 'warning' : 'success'}>
            Por cobrar: {formatMoney(data?.totalReceivableCents ?? 0)}
          </Badge>
        </div>

        {(data?.customersWithBalance.length ?? 0) === 0 ? (
          <p className="text-on-surface-variant font-body text-body-md">
            Todos los clientes están al corriente.
          </p>
        ) : (
          <div className="overflow-auto border border-outline-variant rounded">
            <table className="w-full text-left border-collapse text-label-sm">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-3 py-2">Cliente</th>
                  <th className="px-3 py-2">Teléfono</th>
                  <th className="px-3 py-2 text-right">Límite</th>
                  <th className="px-3 py-2 text-right">Saldo actual</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant tabular-nums">
                {data!.customersWithBalance.map((c) => (
                  <tr key={c.id}>
                    <td className="px-3 py-2 font-medium text-on-surface">{c.name}</td>
                    <td className="px-3 py-2 text-on-surface-variant">{c.phone ?? '—'}</td>
                    <td className="px-3 py-2 text-right text-on-surface-variant">
                      {formatMoney(c.creditLimitCents)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-on-warning-container">
                      {formatMoney(c.balanceCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function KpiCard({
  label,
  value,
  valueClass = 'text-on-surface',
}: {
  label: string;
  value: string;
  valueClass?: string;
}) {
  return (
    <article className="bg-surface-container-lowest border border-outline-variant rounded p-gutter-lg flex flex-col gap-1">
      <span className="font-label text-label-md text-on-surface-variant">{label}</span>
      <span className={`font-display text-display-md tabular-nums ${valueClass}`}>{value}</span>
    </article>
  );
}
