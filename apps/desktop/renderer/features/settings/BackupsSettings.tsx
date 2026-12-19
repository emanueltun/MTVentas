import { useEffect, useState } from 'react';
import { HardDrive, Lock, RotateCcw, Save } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getApiClient } from '../../lib/api';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BackupsSettings() {
  const qc = useQueryClient();
  const [directory, setDirectory] = useState('');
  const [keepLast, setKeepLast] = useState(10);
  const [enabled, setEnabled] = useState(true);
  const [autoStart, setAutoStart] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [restoreTarget, setRestoreTarget] = useState<{ filename: string; encrypted: boolean } | null>(null);
  const [restorePass, setRestorePass] = useState('');
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [restoreDone, setRestoreDone] = useState(false);

  const cfgQuery = useQuery({
    queryKey: ['backup-config'],
    queryFn: () => getApiClient().getBackupConfig(),
  });

  const listQuery = useQuery({
    queryKey: ['backups'],
    queryFn: () => getApiClient().listBackups(),
  });

  useEffect(() => {
    if (cfgQuery.data) {
      setDirectory(cfgQuery.data.directory);
      setKeepLast(cfgQuery.data.keepLast);
      setEnabled(cfgQuery.data.enabled);
    }
  }, [cfgQuery.data]);

  useEffect(() => {
    window.mostrador?.getRuntime().then((r) => setAutoStart(r.autoStart)).catch(() => undefined);
  }, []);

  const saveCfgMut = useMutation({
    mutationFn: () => getApiClient().updateBackupConfig({ enabled, keepLast, directory }),
    onSuccess: () => {
      setFeedback({ kind: 'ok', text: 'Configuración de respaldos guardada' });
      void qc.invalidateQueries({ queryKey: ['backup-config'] });
      void qc.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Error' }),
  });

  const runMut = useMutation({
    mutationFn: () => getApiClient().runBackup(passphrase.trim() || undefined),
    onSuccess: (file) => {
      setPassphrase('');
      setFeedback({
        kind: 'ok',
        text: `Respaldo creado: ${file.filename}${file.encrypted ? ' (cifrado AES-256)' : ''}`,
      });
      void qc.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Error' }),
  });

  const restoreMut = useMutation({
    mutationFn: () => {
      if (!restoreTarget) throw new Error('Sin archivo seleccionado');
      return getApiClient().restoreBackup(
        restoreTarget.filename,
        restorePass.trim() || undefined,
      );
    },
    onSuccess: (res) => {
      setRestoreTarget(null);
      setRestorePass('');
      setRestoreDone(true);
      setFeedback({
        kind: 'ok',
        text: `Restauración completada. Se guardó copia previa (${res.safetyBackup}). Reinicia MTVentas para aplicar los cambios.`,
      });
      void qc.invalidateQueries({ queryKey: ['backups'] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Error' }),
  });

  async function toggleAutoStart(checked: boolean) {
    setAutoStart(checked);
    if (window.mostrador) {
      await window.mostrador.setAutoStart(checked);
    }
  }

  const backups = listQuery.data ?? [];

  return (
    <div className="flex flex-col gap-gutter-md max-w-4xl">
      <Card className="flex flex-col gap-gutter-md">
        <div className="flex items-center gap-gutter-sm">
          <HardDrive className="w-6 h-6 text-primary" aria-hidden="true" />
          <div>
            <h2 className="font-headline text-headline-md text-on-surface">
              Respaldos automáticos locales
            </h2>
            <p className="font-label text-label-sm text-on-surface-variant">
              Copia segura de productos, ventas y datos de clientes. Cifrado AES-256-GCM opcional.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-gutter-sm">
          <label className="md:col-span-8 flex flex-col gap-1">
            <span className="font-label text-label-sm">Carpeta de respaldos</span>
            <input
              type="text"
              value={directory}
              onChange={(e) => setDirectory(e.target.value)}
              className="min-h-[42px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
            />
          </label>
          <label className="md:col-span-4 flex flex-col gap-1">
            <span className="font-label text-label-sm">Conservar últimos N</span>
            <input
              type="number"
              min="1"
              max="100"
              value={keepLast}
              onChange={(e) => setKeepLast(Math.max(1, Number(e.target.value) || 10))}
              className="min-h-[42px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
            />
          </label>
        </div>

        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2 font-body text-body-md cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-5 h-5 accent-primary"
            />
            Habilitar respaldos automáticos diarios
          </label>
          <label className="flex items-center gap-2 font-body text-body-md cursor-pointer">
            <input
              type="checkbox"
              checked={autoStart}
              onChange={(e) => void toggleAutoStart(e.target.checked)}
              className="w-5 h-5 accent-primary"
            />
            Iniciar MTVentas automáticamente al encender la computadora
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-sm pt-gutter-sm border-t border-outline-variant">
          <Button variant="secondary" onClick={() => saveCfgMut.mutate()} disabled={saveCfgMut.isPending}>
            <Save className="w-4 h-4" aria-hidden="true" />
            Guardar opciones
          </Button>
          <div className="flex-1" />
          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="Contraseña cifrado (opcional)"
            className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md w-64"
          />
          <Button variant="primary" onClick={() => runMut.mutate()} disabled={runMut.isPending}>
            <Lock className="w-4 h-4" aria-hidden="true" />
            {runMut.isPending ? 'Respaldando...' : 'Respaldar ahora'}
          </Button>
        </div>

        {feedback && (
          <div
            className={`rounded px-3 py-2 font-label text-label-sm flex items-center justify-between gap-2 ${
              feedback.kind === 'ok'
                ? 'bg-success-container text-on-success-container'
                : 'bg-error-container text-on-error-container'
            }`}
          >
            <span>{feedback.text}</span>
            {restoreDone && window.mostrador?.relaunchApp && (
              <Button
                variant="secondary"
                className="min-h-[34px] py-1 px-3 shrink-0"
                onClick={() => void window.mostrador?.relaunchApp()}
              >
                Reiniciar ahora
              </Button>
            )}
          </div>
        )}
      </Card>

      <Card className="flex flex-col gap-gutter-sm">
        <h3 className="font-headline text-headline-md text-on-surface">Respaldos disponibles</h3>
        {backups.length === 0 ? (
          <p className="font-body text-body-md text-on-surface-variant">
            No hay respaldos en la carpeta configurada.
          </p>
        ) : (
          <div className="overflow-auto border border-outline-variant rounded">
            <table className="w-full text-left border-collapse text-label-sm">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-3 py-2">Archivo</th>
                  <th className="px-3 py-2">Seguridad</th>
                  <th className="px-3 py-2 text-right">Tamaño</th>
                  <th className="px-3 py-2 text-center">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant tabular-nums">
                {backups.map((b) => (
                  <tr key={b.filename}>
                    <td className="px-3 py-2">{b.filename}</td>
                    <td className="px-3 py-2">
                      <Badge variant={b.encrypted ? 'primary' : 'neutral'}>
                        {b.encrypted ? 'Cifrado AES-256' : 'Estándar'}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right">{formatBytes(b.sizeBytes)}</td>
                    <td className="px-3 py-2 text-center">
                      <Button
                        variant="secondary"
                        className="min-h-[34px] px-3 py-1 text-label-sm"
                        onClick={() => setRestoreTarget(b)}
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        Restaurar
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {restoreTarget && (
        <div className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg" role="dialog" aria-modal="true">
          <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-headline text-headline-md text-on-surface">
              Confirmar restauración
            </h2>
            <p className="font-body text-body-md text-on-surface-variant">
              Se restaurará <strong>{restoreTarget.filename}</strong>. Antes se creará una copia de
              seguridad de tus datos actuales.
            </p>
            {restoreTarget.encrypted && (
              <input
                type="password"
                value={restorePass}
                onChange={(e) => setRestorePass(e.target.value)}
                placeholder="Contraseña del respaldo cifrado"
                className="min-h-[44px] px-3 rounded border border-primary text-body-md"
              />
            )}
            <div className="flex justify-end gap-gutter-sm pt-2 border-t border-outline-variant">
              <Button variant="secondary" onClick={() => setRestoreTarget(null)}>
                Cancelar
              </Button>
              <Button
                variant="destructive"
                disabled={restoreMut.isPending}
                onClick={() => restoreMut.mutate()}
              >
                {restoreMut.isPending ? 'Restaurando...' : 'Restaurar'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
