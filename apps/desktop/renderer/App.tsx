import { useEffect, useState } from 'react';
import { CheckCircle2, ShieldAlert, WifiOff } from 'lucide-react';
import { ApiClientError } from '@mtventas/shared';
import { useQueryClient } from '@tanstack/react-query';
import {
  getApiClient,
  getUserSessionToken,
  initApiClient,
  setUserSessionToken,
} from './lib/api';
import { isAdminOnlyRoute, useAppStore } from './stores/app-store';
import { AppShell } from './components/ui/AppShell';
import { Button } from './components/ui/Button';
import { Card } from './components/ui/Card';
import { Badge } from './components/ui/Badge';
import { PinLoginModal } from './features/auth/PinLoginModal';
import { PinLoginScreen } from './features/auth/PinLoginScreen';
import { SetupWizard } from './features/setup/SetupWizard';
import { SalesPage } from './features/sales/SalesPage';
import { TransactionsPage } from './features/transactions/TransactionsPage';
import { CustomersPage } from './features/customers/CustomersPage';
import { ProductsPage } from './features/products/ProductsPage';
import { InventoryPage } from './features/inventory/InventoryPage';
import { CashPage } from './features/cash/CashPage';
import { ReportsPage } from './features/reports/ReportsPage';
import { SettingsPage } from './features/settings/SettingsPage';

const ROUTE_TITLES = {
  venta: 'Venta',
  transacciones: 'Transacciones',
  clientes: 'Clientes y Crédito',
  productos: 'Productos',
  inventario: 'Inventario',
  caja: 'Corte de Caja',
  reportes: 'Reportes',
  configuracion: 'Configuración',
} as const;

export function App() {
  const qc = useQueryClient();
  const {
    activeRoute,
    activeUserRole,
    isAuthenticated,
    storeName,
    terminalCode,
    connectionLost,
    setActiveRoute,
    setMeta,
    setAuthenticated,
    setConnectionLost,
    mode,
  } = useAppStore();
  const [loading, setLoading] = useState(true);
  const [setupCompleted, setSetupCompleted] = useState(false);
  const [adminPromptOpen, setAdminPromptOpen] = useState(false);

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
          storeName: status.storeName || 'MTVentas',
          terminalCode: status.terminalCode,
          terminalName: status.terminalName,
        });
        if (status.setupCompleted && getUserSessionToken()) {
          try {
            const me = await client.getCurrentUser();
            if (!active) return;
            setMeta({ activeUserName: me.name, activeUserRole: me.role });
            setAuthenticated(true);
          } catch (err) {
            if (err instanceof ApiClientError && err.status === 401) {
              setUserSessionToken(null);
              setAuthenticated(false);
            } else {
              throw err;
            }
          }
        } else {
          setAuthenticated(false);
        }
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
  }, [setAuthenticated, setConnectionLost, setMeta]);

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
      <div className="h-screen w-screen bg-surface-container-lowest flex flex-col items-center justify-center gap-gutter-md">
        <img
          src="./logo-full.png"
          alt="MTVentas — Punto de Venta"
          className="w-56 h-auto object-contain"
        />
        <p className="font-title text-title-md text-on-surface-variant">Cargando MTVentas...</p>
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
          if (getUserSessionToken()) {
            setAuthenticated(true);
          }
        }}
      />
    );
  }

  if (!isAuthenticated) {
    return (
      <PinLoginScreen
        storeName={storeName}
        terminalCode={terminalCode}
        onSuccess={(user) => {
          setUserSessionToken(user.sessionToken);
          setMeta({ activeUserName: user.name, activeUserRole: user.role });
          if (user.role === 'cajero' && isAdminOnlyRoute(activeRoute)) {
            setActiveRoute('venta');
          }
          setAuthenticated(true);
          void qc.invalidateQueries();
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
              <strong className="text-on-surface">MT Ventas</strong> 
            </span>
            <span className="text-primary font-semibold">
              Modo: {mode === 'monocaja' ? 'Una sola caja (127.0.0.1)' : mode}
            </span>
          </>
        )
      }
    >
      {isAdminOnlyRoute(activeRoute) && activeUserRole !== 'admin' ? (
        <div className="max-w-lg mx-auto mt-10">
          <Card className="flex flex-col items-center text-center gap-gutter-md">
            <div className="w-12 h-12 rounded-full bg-warning-container text-on-warning-container flex items-center justify-center">
              <ShieldAlert className="w-6 h-6" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-1">
              <h1 className="font-headline text-headline-md text-on-surface">Acceso restringido</h1>
              <p className="font-body text-body-md text-on-surface-variant">
                El módulo <strong>{ROUTE_TITLES[activeRoute]}</strong> solo está disponible para
                administradores.
              </p>
            </div>
            <div className="flex gap-gutter-sm">
              <Button variant="secondary" onClick={() => setActiveRoute('venta')}>
                Ir a Venta
              </Button>
              <Button variant="primary" onClick={() => setAdminPromptOpen(true)}>
                Entrar como administrador
              </Button>
            </div>
          </Card>
        </div>
      ) : activeRoute === 'venta' ? (
        <SalesPage />
      ) : activeRoute === 'transacciones' ? (
        <TransactionsPage />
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
      {adminPromptOpen && (
        <PinLoginModal
          onSuccess={(user) => {
            const previousToken = getUserSessionToken();
            if (previousToken && previousToken !== user.sessionToken) {
              void getApiClient().logoutUser().catch(() => undefined);
            }
            setUserSessionToken(user.sessionToken);
            setMeta({ activeUserName: user.name, activeUserRole: user.role });
            void qc.invalidateQueries();
            setAdminPromptOpen(false);
          }}
          onClose={() => setAdminPromptOpen(false)}
        />
      )}
    </AppShell>
  );
}
