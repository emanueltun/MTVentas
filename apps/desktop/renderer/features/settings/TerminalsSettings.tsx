import { useState } from 'react';
import { KeyRound, Monitor, Network, Server, ShieldOff } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PairingCodeResponse } from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { useAppStore } from '../../stores/app-store';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';

export function TerminalsSettings() {
  const qc = useQueryClient();
  const { mode, setMeta } = useAppStore();
  const [pairing, setPairing] = useState<PairingCodeResponse | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const terminalsQuery = useQuery({
    queryKey: ['terminals'],
    queryFn: () => getApiClient().listTerminals(),
  });

  const codeMut = useMutation({
    mutationFn: () => getApiClient().generatePairingCode(),
    onSuccess: (res) => {
      setPairing(res);
      setMessage(null);
    },
    onError: (err) => setMessage({ kind: 'err', text: err instanceof Error ? err.message : 'Error' }),
  });

  const revokeMut = useMutation({
    mutationFn: (id: string) => getApiClient().revokeTerminal(id),
    onSuccess: () => {
      setMessage({ kind: 'ok', text: 'Caja revocada correctamente' });
      void qc.invalidateQueries({ queryKey: ['terminals'] });
    },
    onError: (err) => setMessage({ kind: 'err', text: err instanceof Error ? err.message : 'Error' }),
  });

  async function handleSwitchMode(nextMode: 'monocaja' | 'server') {
    if (!window.mostrador) {
      setMessage({
        kind: 'err',
        text: 'El cambio de modo de red está disponible dentro de la app de escritorio Electron.',
      });
      return;
    }
    try {
      const res = await window.mostrador.switchMode(nextMode);
      setMeta({ mode: res.mode });
      setPairing(null);
      setMessage({
        kind: 'ok',
        text:
          nextMode === 'server'
            ? 'Modo servidor multicaja activo sin pérdida de datos.'
            : 'Modo una sola caja activo. Clientes remotos revocados.',
      });
      void qc.invalidateQueries({ queryKey: ['terminals'] });
    } catch (err) {
      setMessage({ kind: 'err', text: err instanceof Error ? err.message : 'No se pudo cambiar el modo' });
    }
  }

  const terminals = terminalsQuery.data ?? [];

  return (
    <div className="flex flex-col gap-gutter-md max-w-4xl">
      {/* Mode card */}
      <Card className="flex flex-col gap-gutter-md">
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm">
            {mode === 'server' ? (
              <Server className="w-6 h-6 text-primary" aria-hidden="true" />
            ) : (
              <Monitor className="w-6 h-6 text-primary" aria-hidden="true" />
            )}
            <div>
              <h2 className="font-headline text-headline-md text-on-surface">
                Modo de operación: {mode === 'monocaja' ? 'Una sola caja' : mode === 'server' ? 'Servidor multicaja' : 'Caja cliente'}
              </h2>
              <p className="font-label text-label-sm text-on-surface-variant">
                {mode === 'monocaja'
                  ? 'La API escucha solo en 127.0.0.1. Puedes cambiar a multicaja en cualquier momento sin perder datos.'
                  : mode === 'server'
                    ? 'Escuchando en la red local (LAN) para cajas emparejadas.'
                    : 'Conectado a un servidor principal en red local.'}
              </p>
            </div>
          </div>

          <div className="flex gap-gutter-xs">
            {mode === 'monocaja' && (
              <Button variant="primary" onClick={() => void handleSwitchMode('server')}>
                <Network className="w-4 h-4" aria-hidden="true" />
                Activar modo servidor
              </Button>
            )}
            {mode === 'server' && (
              <>
                <Button variant="primary" onClick={() => codeMut.mutate()} disabled={codeMut.isPending}>
                  <KeyRound className="w-4 h-4" aria-hidden="true" />
                  Generar código de emparejamiento
                </Button>
                <Button variant="secondary" onClick={() => void handleSwitchMode('monocaja')}>
                  Volver a una caja
                </Button>
              </>
            )}
          </div>
        </div>

        {message && (
          <p
            className={`rounded px-3 py-2 font-label text-label-sm ${
              message.kind === 'ok'
                ? 'bg-success-container text-on-success-container'
                : 'bg-error-container text-on-error-container'
            }`}
          >
            {message.text}
          </p>
        )}

        {pairing && (
          <div className="rounded bg-primary-container/50 border border-primary/40 p-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
            <div>
              <p className="font-label text-label-sm text-on-primary-container">
                Código de emparejamiento (válido 10 minutos)
              </p>
              <p className="font-display text-display-lg text-on-primary-container tabular-nums tracking-widest">
                {pairing.code}
              </p>
            </div>
            <div className="text-right tabular-nums">
              <p className="font-label text-label-sm text-on-primary-container">
                Dirección para ingresar en la caja cliente:
              </p>
              {pairing.lanAddresses.map((ip) => (
                <p key={ip} className="font-title text-title-md text-on-surface">
                  http://{ip}:{pairing.port}
                </p>
              ))}
            </div>
          </div>
        )}
      </Card>

      {/* Terminals List */}
      <Card className="flex flex-col gap-gutter-sm">
        <h3 className="font-headline text-headline-md text-on-surface">Cajas registradas</h3>
        <div className="overflow-auto border border-outline-variant rounded">
          <table className="w-full text-left border-collapse text-label-sm">
            <thead className="bg-surface-container-low border-b border-outline-variant">
              <tr>
                <th className="px-3 py-2">Código</th>
                <th className="px-3 py-2">Nombre</th>
                <th className="px-3 py-2">Modo</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2 text-center">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {terminals.map((t) => {
                const revoked = Boolean(t.revokedAt);
                return (
                  <tr key={t.id}>
                    <td className="px-3 py-2 font-semibold tabular-nums">{t.code}</td>
                    <td className="px-3 py-2">{t.name}</td>
                    <td className="px-3 py-2 capitalize">{t.mode}</td>
                    <td className="px-3 py-2">
                      <Badge variant={revoked ? 'error' : 'success'}>
                        {revoked ? 'Revocada' : 'Activa'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-center">
                      {t.mode === 'client' && !revoked ? (
                        <Button
                          variant="destructive"
                          className="min-h-[34px] px-3 py-1 text-label-sm"
                          onClick={() => revokeMut.mutate(t.id)}
                        >
                          <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
                          Revocar
                        </Button>
                      ) : (
                        <span className="text-on-surface-variant">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
