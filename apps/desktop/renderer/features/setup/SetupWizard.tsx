import { useState } from 'react';
import { Monitor, Network, Server } from 'lucide-react';
import type { AppMode, SetupStatus } from '@mtventas/shared';
import { CompleteSetupRequestSchema } from '@mtventas/shared';
import { getApiClient, setUserSessionToken } from '../../lib/api';
import { useAppStore } from '../../stores/app-store';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';

interface SetupWizardProps {
  onCompleted: (status: SetupStatus) => void;
}

export function SetupWizard({ onCompleted }: SetupWizardProps) {
  const [step, setStep] = useState<'mode' | 'multi-role' | 'details' | 'client-url'>('mode');
  const [mode, setMode] = useState<AppMode>('monocaja');
  const [storeName, setStoreName] = useState('Mi Tienda');
  const [terminalName, setTerminalName] = useState('Caja Principal');
  const [adminName, setAdminName] = useState('');
  const [adminPin, setAdminPin] = useState('');
  const [serverUrl, setServerUrl] = useState('http://192.168.1.10:47831');
  const [pairingCode, setPairingCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleComplete(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = CompleteSetupRequestSchema.safeParse({
      mode,
      storeName,
      terminalName,
      adminName,
      adminPin,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Revisa los campos del formulario');
      return;
    }

    setSaving(true);
    try {
      const client = getApiClient();
      const status = await client.completeSetup(parsed.data);
      const login = await client.pinLogin(parsed.data.adminPin);
      setUserSessionToken(login.sessionToken);
      useAppStore.getState().setMeta({
        activeUserName: login.name,
        activeUserRole: login.role,
      });
      onCompleted(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la configuración');
    } finally {
      setSaving(false);
    }
  }

  async function handleClientSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const cleanUrl = serverUrl.trim().replace(/\/+$/, '');
    if (!cleanUrl.startsWith('http://') && !cleanUrl.startsWith('https://')) {
      setError('Ingresa una dirección válida (ej. http://192.168.1.10:47831)');
      return;
    }
    if (!/^\d{6}$/.test(pairingCode.trim())) {
      setError('Ingresa el código de emparejamiento de 6 dígitos que muestra el servidor');
      return;
    }
    setSaving(true);
    try {
      const resp = await fetch(`${cleanUrl}/api/pairing/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: pairingCode.trim(),
          terminalName: terminalName.trim() || 'Caja Cliente',
        }),
      });
      if (!resp.ok) {
        const body = (await resp.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? 'Código inválido o servidor inaccesible');
      }
      const data = (await resp.json()) as {
        token: string;
        terminal: { code: string; name: string };
      };
      if (window.mostrador) {
        await window.mostrador.saveClientConfig({
          serverUrl: cleanUrl,
          clientToken: data.token,
          terminalCode: data.terminal.code,
        });
      }
      onCompleted({
        setupCompleted: true,
        mode: 'client',
        storeName: 'Mostrador',
        terminalCode: data.terminal.code,
        terminalName: data.terminal.name,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo emparejar con el servidor');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-surface flex items-center justify-center p-gutter-lg">
      <div className="w-full max-w-2xl bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-xl flex flex-col gap-gutter-lg">
        <header className="flex items-center justify-between border-b border-outline-variant pb-gutter-md">
          <div className="flex items-center gap-gutter-md">
            <img
              src="./logo-full.png"
              alt="MTVentas — Punto de Venta"
              className="h-14 w-auto object-contain shrink-0"
            />
            <div>
              <h1 className="font-headline text-headline-lg text-on-surface">
                Bienvenido a MTVentas
              </h1>
              <p className="font-body text-body-md text-on-surface-variant">
                Configuración inicial de tu punto de venta
              </p>
            </div>
          </div>
          <Badge variant="primary">Paso inicial</Badge>
        </header>

        {step === 'mode' && (
          <div className="flex flex-col gap-gutter-md">
            <p className="font-title text-title-md text-on-surface">
              ¿Cómo vas a usar Mostrador en esta tienda?
            </p>
            <div className="grid grid-cols-2 gap-gutter-md">
              <button
                type="button"
                onClick={() => {
                  setMode('monocaja');
                  setStep('details');
                }}
                className="text-left p-gutter-lg rounded border-2 border-primary bg-primary-container/30 hover:bg-primary-container/60 flex flex-col gap-gutter-sm transition-colors duration-state-change"
              >
                <Monitor className="w-8 h-8 text-primary" aria-hidden="true" />
                <span className="font-headline text-headline-md text-on-surface">
                  Una sola caja
                </span>
                <span className="font-body text-body-md text-on-surface-variant">
                  Ideal para tiendas con una sola computadora. Funciona 100% sin internet ni red.
                </span>
                <Badge variant="success">Recomendado</Badge>
              </button>

              <button
                type="button"
                onClick={() => setStep('multi-role')}
                className="text-left p-gutter-lg rounded border border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low flex flex-col gap-gutter-sm transition-colors duration-state-change"
              >
                <Network className="w-8 h-8 text-on-surface-variant" aria-hidden="true" />
                <span className="font-headline text-headline-md text-on-surface">
                  Varias cajas
                </span>
                <span className="font-body text-body-md text-on-surface-variant">
                  Conecta dos o más computadoras en la misma red local (LAN).
                </span>
                <Badge variant="neutral">Multicaja · Fase 7</Badge>
              </button>
            </div>
          </div>
        )}

        {step === 'multi-role' && (
          <div className="flex flex-col gap-gutter-md">
            <p className="font-title text-title-md text-on-surface">
              ¿Qué función tendrá esta computadora?
            </p>
            <div className="grid grid-cols-2 gap-gutter-md">
              <button
                type="button"
                onClick={() => {
                  setMode('server');
                  setStep('details');
                }}
                className="text-left p-gutter-lg rounded border border-outline-variant bg-surface-container-lowest hover:border-primary hover:bg-primary-container/20 flex flex-col gap-gutter-sm"
              >
                <Server className="w-7 h-7 text-primary" aria-hidden="true" />
                <span className="font-headline text-headline-md text-on-surface">
                  Esta PC es el servidor
                </span>
                <span className="font-body text-body-md text-on-surface-variant">
                  Guarda la base de datos y atiende a las demás cajas en la red local.
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('client');
                  setStep('client-url');
                }}
                className="text-left p-gutter-lg rounded border border-outline-variant bg-surface-container-lowest hover:border-primary hover:bg-primary-container/20 flex flex-col gap-gutter-sm"
              >
                <Monitor className="w-7 h-7 text-on-surface-variant" aria-hidden="true" />
                <span className="font-headline text-headline-md text-on-surface">
                  Esta PC es una caja cliente
                </span>
                <span className="font-body text-body-md text-on-surface-variant">
                  Se conecta al servidor principal usando dirección IP:puerto y código.
                </span>
              </button>
            </div>
            <div>
              <Button variant="secondary" onClick={() => setStep('mode')}>
                Volver
              </Button>
            </div>
          </div>
        )}

        {step === 'client-url' && (
          <form onSubmit={handleClientSave} className="flex flex-col gap-gutter-md">
            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">
                Dirección del servidor (IP:puerto)
              </span>
              <input
                type="text"
                required
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="http://192.168.1.10:47831"
                className="min-h-[48px] px-gutter-md rounded border border-outline-variant bg-surface-container-lowest text-body-md text-on-surface tabular-nums focus:border-primary focus:outline-none"
              />
            </label>
            <div className="grid grid-cols-2 gap-gutter-md">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">
                  Nombre de esta caja
                </span>
                <input
                  type="text"
                  required
                  value={terminalName}
                  onChange={(e) => setTerminalName(e.target.value)}
                  placeholder="Ej. Caja 2"
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">
                  Código de 6 dígitos
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  value={pairingCode}
                  onChange={(e) => setPairingCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
                />
              </label>
            </div>
            {error && (
              <p className="rounded bg-error-container text-on-error-container px-gutter-md py-2 font-label text-label-sm">
                {error}
              </p>
            )}
            <div className="flex items-center justify-between pt-gutter-sm border-t border-outline-variant">
              <Button variant="secondary" onClick={() => setStep('multi-role')}>
                Volver
              </Button>
              <Button variant="primary" type="submit" disabled={saving}>
                {saving ? 'Emparejando...' : 'Conectar caja'}
              </Button>
            </div>
          </form>
        )}

        {step === 'details' && (
          <form onSubmit={handleComplete} className="flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <p className="font-title text-title-md text-on-surface">Datos de la tienda</p>
              <Badge variant={mode === 'monocaja' ? 'success' : 'primary'}>
                {mode === 'monocaja' ? 'Una sola caja' : 'Servidor multicaja'}
              </Badge>
            </div>

            <div className="grid grid-cols-2 gap-gutter-md">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">
                  Nombre de la tienda
                </span>
                <input
                  type="text"
                  required
                  value={storeName}
                  onChange={(e) => setStoreName(e.target.value)}
                  placeholder="Ej. Abarrotes La Lupita"
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">
                  Nombre de esta caja
                </span>
                <input
                  type="text"
                  required
                  value={terminalName}
                  onChange={(e) => setTerminalName(e.target.value)}
                  placeholder="Ej. Caja Principal"
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-gutter-md">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">
                  Nombre del administrador
                </span>
                <input
                  type="text"
                  required
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="Ej. María González"
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">
                  PIN de administrador (4–6 dígitos)
                </span>
                <input
                  type="password"
                  inputMode="numeric"
                  required
                  maxLength={6}
                  value={adminPin}
                  onChange={(e) => setAdminPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
                />
              </label>
            </div>

            {error && (
              <p className="rounded bg-error-container text-on-error-container px-gutter-md py-2 font-label text-label-sm">
                {error}
              </p>
            )}

            <div className="flex items-center justify-between pt-gutter-sm border-t border-outline-variant">
              <Button variant="secondary" onClick={() => setStep('mode')}>
                Volver
              </Button>
              <Button variant="primary" type="submit" disabled={saving}>
                {saving ? 'Guardando...' : 'Finalizar configuración'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
