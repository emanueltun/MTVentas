import { useEffect, useState } from 'react';
import { CheckCircle2, WifiOff } from 'lucide-react';
import { getApiClient, initApiClient } from './lib/api';
import { useAppStore } from './stores/app-store';
import { AppShell } from './components/ui/AppShell';
import { Card } from './components/ui/Card';
import { Badge } from './components/ui/Badge';
import { SetupWizard } from './features/setup/SetupWizard';
import { SalesPage } from './features/sales/SalesPage';
import { CustomersPage } from './features/customers/CustomersPage';
import { ProductsPage } from './features/products/ProductsPage';
import { InventoryPage } from './features/inventory/InventoryPage';
import { CashPage } from './features/cash/CashPage';
import { ReportsPage } from './features/reports/ReportsPage';
import { SettingsPage } from './features/settings/SettingsPage';

const ROUTE_TITLES = {
  venta: 'Venta',
  clientes: 'Clientes y Crédito',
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

  // Automatic reconnect retry loop when connection to server is lost
  useEffect(() => {
    if (!connectionLost) return;
    const timer = window.setInterval(async () => {
      try {
        const client = getApiClient();
        await client.health();
        setConnectionLost(false);
      } catch {
        // Keep blocking sales until connection returns
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [connectionLost, setConnectionLost]);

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
        activeRoute === 'venta' ? (
          <>
            <div className="flex items-center gap-gutter-sm overflow-hidden whitespace-nowrap">
              <span>
                <strong className="text-on-surface">Enter</strong> Agregar
              </span>
              <span>
                <strong className="text-on-surface">INS</strong> Varios
              </span>
              <span>
                <strong className="text-on-surface">Ctrl+P</strong> Art. Común
              </span>
              <span>
                <strong className="text-on-surface">F4</strong> Descuento
              </span>
              <span>
                <strong className="text-on-surface">F5</strong> Pendientes
              </span>
              <span>
                <strong className="text-on-surface">F6</strong> Esperar
              </span>
              <span>
                <strong className="text-on-surface">F7/F8</strong> Ingreso/Retiro
              </span>
              <span>
                <strong className="text-on-surface">F10</strong> Buscar
              </span>
              <span>
                <strong className="text-on-surface">Esc</strong> Cancelar
              </span>
            </div>
            <span className="text-primary font-semibold shrink-0">F12 Cobrar</span>
          </>
        ) : (
          <>
            <span>
              <strong className="text-on-surface">Fase 6</strong> Clientes, Crédito e Impresión
              activos · Sin llamadas externas
            </span>
            <span className="text-primary font-semibold">
              Modo: {mode === 'monocaja' ? 'Una sola caja (127.0.0.1)' : mode}
            </span>
          </>
        )
      }
    >
      {activeRoute === 'venta' ? (
        <SalesPage />
      ) : activeRoute === 'clientes' ? (
        <CustomersPage />
      ) : activeRoute === 'inventario' ? (
        <InventoryPage />
      ) : activeRoute === 'caja' ? (
        <CashPage />
      ) : activeRoute === 'reportes' ? (
        <ReportsPage />
      ) : activeRoute === 'productos' ? (
        <ProductsPage />
      ) : activeRoute === 'configuracion' ? (
        <SettingsPage />
      ) : (
        <div className="max-w-3xl flex flex-col gap-gutter-md">
          <Card className="flex flex-col gap-gutter-sm">
            <div className="flex items-center justify-between">
              <h1 className="font-headline text-headline-lg text-on-surface">
                {ROUTE_TITLES[activeRoute]}
              </h1>
              <Badge variant="neutral">
                <CheckCircle2 className="w-4 h-4 mr-1" aria-hidden="true" />
                Próxima fase
              </Badge>
            </div>
            <p className="font-body text-body-md text-on-surface-variant">
              Este módulo se implementará en la siguiente fase. Ya puedes usar{' '}
              <strong>Venta</strong>, <strong>Productos</strong> y{' '}
              <strong>Configuración → Importar datos</strong>.
            </p>
          </Card>
        </div>
      )}
    </AppShell>
  );
}
