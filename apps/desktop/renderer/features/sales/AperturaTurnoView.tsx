import { useState } from 'react';
import { Banknote } from 'lucide-react';
import { useMutation } from '@tanstack/react-query';
import { parseMoneyToCents, type CashSession } from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { useAppStore } from '../../stores/app-store';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';

const QUICK_FLOATS = [500, 1000, 1500, 2000];

export function AperturaTurnoView({ onOpened }: { onOpened: (session: CashSession) => void }) {
  const { terminalCode } = useAppStore();
  const [amount, setAmount] = useState('1000.00');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const openMut = useMutation({
    mutationFn: async () => {
      const openingFloatCents = parseMoneyToCents(amount);
      if (openingFloatCents === null || openingFloatCents < 0) {
        throw new Error('Ingresa un fondo inicial válido');
      }
      return getApiClient().openCashSession({
        openingFloatCents,
        notes: notes.trim() || null,
      });
    },
    onSuccess: (session) => onOpened(session),
    onError: (err) => setError(err instanceof Error ? err.message : 'No se pudo abrir el turno'),
  });

  return (
    <div className="h-full flex items-center justify-center p-gutter-md">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          openMut.mutate();
        }}
        className="w-full max-w-xl bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl flex flex-col gap-gutter-lg"
      >
        <div className="flex items-start justify-between gap-gutter-md border-b border-outline-variant pb-gutter-md">
          <div className="flex flex-col gap-gutter-xs">
            <Badge variant="warning" className="self-start">
              Turno cerrado
            </Badge>
            <h1 className="font-headline text-headline-lg text-on-surface">Apertura de turno</h1>
            <p className="font-body text-body-md text-on-surface-variant">
              Ingresa el fondo inicial de efectivo en caja para comenzar a vender.
            </p>
          </div>
          <div className="w-12 h-12 rounded bg-primary-container text-on-primary-container flex items-center justify-center shrink-0">
            <Banknote className="w-6 h-6" aria-hidden="true" />
          </div>
        </div>

        <div className="flex flex-col gap-gutter-md">
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-on-surface">
              Fondo inicial en caja ($ MXN)
            </span>
            <input
              autoFocus
              type="number"
              step="0.50"
              min="0"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full min-h-[56px] px-gutter-md rounded bg-surface-container-lowest border-2 border-primary font-display text-display-md text-on-surface tabular-nums focus:ring-4 focus:ring-primary/15 focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-4 gap-gutter-sm">
            {QUICK_FLOATS.map((val) => {
              const selected = Number(amount) === val;
              return (
                <button
                  key={val}
                  type="button"
                  onClick={() => setAmount(val.toFixed(2))}
                  className={`min-h-[44px] rounded font-label text-label-md tabular-nums transition-colors ${
                    selected
                      ? 'bg-primary-container border border-primary text-on-primary-container'
                      : 'bg-surface-container-low border border-outline-variant text-on-surface hover:bg-primary-container/60'
                  }`}
                >
                  $ {val.toLocaleString('es-MX')}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-gutter-sm">
            <div className="rounded bg-surface-container-low border border-outline-variant p-3">
              <p className="font-label text-label-sm text-on-surface-variant">Terminal</p>
              <p className="font-title text-title-md text-on-surface">Caja {terminalCode}</p>
            </div>
            <div className="rounded bg-surface-container-low border border-outline-variant p-3">
              <p className="font-label text-label-sm text-on-surface-variant">Estado</p>
              <p className="font-title text-title-md text-on-surface">Listo para abrir</p>
            </div>
          </div>

          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-sm text-on-surface">Nota opcional</span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej. Cambio incluido en monedas de $5 y $10"
              className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
            />
          </label>

          {error && (
            <p className="rounded bg-error-container text-on-error-container px-3 py-2 font-label text-label-sm">
              {error}
            </p>
          )}
        </div>

        <div className="flex justify-end pt-gutter-sm border-t border-outline-variant">
          <Button variant="primary" type="submit" disabled={openMut.isPending} className="w-full">
            {openMut.isPending ? 'Abriendo turno...' : 'Abrir turno y comenzar (Enter)'}
          </Button>
        </div>
      </form>
    </div>
  );
}
