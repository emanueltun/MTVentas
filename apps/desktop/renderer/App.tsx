import { useEffect, useState } from 'react';
import { CheckCircle2, WifiOff } from 'lucide-react';
import { initApiClient } from './lib/api';
import { useAppStore } from './stores/app-store';
import { AppShell } from './components/ui/AppShell';
import { Card } from './components/ui/Card';
import { Badge } from './components/ui/Badge';
import { SetupWizard } from './features/setup/SetupWizard';

const ROUTE_TITLES = {
  venta: 'Venta',
  clientes: 'Clientes y Fiado',
  productos: 'Productos',
  inventario: 'Inventario',
  caja: 'Corte de Caja',
  reportes: 'Reportes',
  configuracion: 'Configuración',
} as const;

export function App() {
  const { activeRoute, connectionLost, setMeta, setConnectionLost, mode } = useAppStore();
  const [loading, setLoading] = useState(true);
  const [setupCompleted, setSetupCompleted] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const client = await initApiClient();
        const status = await client.getSetupStatus();
        if (!active) return;
        setSetupCompleted(status.setupCompleted);
        setMeta({
          mode: status.mode,
          storeName: status.storeName || 'Mostrador',
          terminalCode: status.terminalCode,
          terminalName: status.terminalName,
        });
        setConnectionLost(false);
      } catch {
        if (active) setConnectionLost(true);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [setConnectionLost, setMeta]);

  if (connectionLost) {
    return (
      <div className="h-screen w-screen bg-surface flex items-center justify-center p-gutter-lg">
        <Card className="max-w-md w-full flex flex-col items-center text-center gap-gutter-md">
          <div className="w-14 h-14 rounded-full bg-error-container text-on-error-container flex items-center justify-center">
            <WifiOff className="w-7 h-7" aria-hidden="true" />
          </div>
          <h1 className="font-headline text-headline-lg text-on-surface">
            Sin conexión con el servidor
          </h1>
          <p className="font-body text-body-md text-on-surface-variant">
            No se pudo conectar con la API local. Las nuevas ventas están bloqueadas hasta
            restablecer la conexión.
          </p>
          <Badge variant="error">Reintento automático activo</Badge>
        </Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="h-screen w-screen bg-surface flex items-center justify-center">
        <p className="font-title text-title-md text-on-surface-variant">Cargando Mostrador...</p>
      </div>
    );
  }

  if (!setupCompleted) {
    return (
      <SetupWizard
        onCompleted={(status) => {
          setSetupCompleted(true);
          setMeta({
            mode: status.mode,
            storeName: status.storeName,
            terminalCode: status.terminalCode,
            terminalName: status.terminalName,
          });
        }}
      />
    );
  }

  return (
    <AppShell
      footer={
        <>
          <span>
            <strong className="text-on-surface">Fase 0</strong> Base lista · Sin llamadas externas
          </span>
          <span className="text-primary font-semibold">
            Modo: {mode === 'monocaja' ? 'Una sola caja (127.0.0.1)' : mode}
          </span>
        </>
      }
    >
      <div className="max-w-3xl flex flex-col gap-gutter-md">
        <Card className="flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between">
            <h1 className="font-headline text-headline-lg text-on-surface">
              {ROUTE_TITLES[activeRoute]}
            </h1>
            <Badge variant="success">
              <CheckCircle2 className="w-4 h-4 mr-1" aria-hidden="true" />
              Base lista
            </Badge>
          </div>
          <p className="font-body text-body-md text-on-surface-variant">
            La estructura de Mostrador (Electron + Fastify + SQLite WAL + React) está operando
            correctamente en español y sin dependencias externas. Este módulo se implementará en la
            siguiente fase.
          </p>
        </Card>
      </div>
    </AppShell>
  );
}
