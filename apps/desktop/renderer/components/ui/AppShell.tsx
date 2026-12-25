import { useState, type ReactNode } from 'react';
import {
  BarChart3,
  Clock,
  Keyboard,
  LogOut,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  ReceiptText,
  Settings,
  ShoppingCart,
  User,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { getApiClient, getUserSessionToken, setUserSessionToken } from '../../lib/api';
import { isAdminOnlyRoute, useAppStore, type NavRoute } from '../../stores/app-store';
import { PinLoginModal } from '../../features/auth/PinLoginModal';
import { Badge } from './Badge';

const NAV_ITEMS: Array<{
  id: NavRoute;
  label: string;
  icon: typeof ShoppingCart;
  adminOnly?: boolean;
}> = [
  { id: 'venta', label: 'Venta', icon: ShoppingCart },
  { id: 'transacciones', label: 'Transacciones', icon: ReceiptText },
  { id: 'clientes', label: 'Clientes', icon: Users },
  { id: 'productos', label: 'Productos', icon: Package, adminOnly: true },
  { id: 'inventario', label: 'Inventario', icon: Warehouse, adminOnly: true },
  { id: 'caja', label: 'Caja', icon: Wallet },
  { id: 'reportes', label: 'Reportes', icon: BarChart3, adminOnly: true },
  { id: 'configuracion', label: 'Configuración', icon: Settings, adminOnly: true },
];

export function AppShell({
  children,
  footer,
}: {
  children: ReactNode;
  footer?: ReactNode;
}) {
  const qc = useQueryClient();
  const {
    activeRoute,
    setActiveRoute,
    sidebarCollapsed,
    toggleSidebar,
    storeName,
    terminalCode,
    activeUserName,
    activeUserRole,
    setMeta,
    logout,
  } = useAppStore();
  const [pinOpen, setPinOpen] = useState(false);

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.adminOnly || activeUserRole === 'admin',
  );

  const nowFormatted = new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());

  return (
    <div className="h-screen w-screen flex bg-surface overflow-hidden">
      {/* Collapsible Left Sidebar (72px collapsed / 216px expanded) */}
      <aside
        className={`${sidebarCollapsed ? 'w-[72px]' : 'w-[216px]'} shrink-0 h-full bg-surface-container-lowest border-r border-outline-variant flex flex-col justify-between p-gutter-sm transition-[width] duration-state-change`}
      >
        <div className="flex flex-col gap-gutter-md">
          <div
            className={`flex ${sidebarCollapsed ? 'flex-col items-center gap-1' : 'items-center justify-between gap-1'} px-1 py-1.5`}
          >
            {sidebarCollapsed ? (
              <img
                src="./logo-mark.png"
                alt="MTVentas"
                className="w-9 h-9 object-contain shrink-0 mx-auto"
              />
            ) : (
              <img
                src="./logo-full.png"
                alt="MTVentas — Punto de Venta"
                className="h-11 w-auto max-w-[148px] object-contain shrink-0"
              />
            )}
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? 'Expandir menú' : 'Contraer menú'}
              className="w-8 h-8 rounded-sm text-on-surface-variant hover:bg-surface-container-low flex items-center justify-center shrink-0"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-5 h-5" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="w-5 h-5" aria-hidden="true" />
              )}
            </button>
          </div>

          <nav aria-label="Navegación principal" className="flex flex-col gap-gutter-xs">
            {visibleNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveRoute(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  title={sidebarCollapsed ? item.label : undefined}
                  className={`flex items-center ${sidebarCollapsed ? 'justify-center' : ''} gap-gutter-sm min-h-[44px] px-3 py-2 rounded transition-colors duration-state-change ${
                    isActive
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-variant hover:bg-surface-container-low'
                  }`}
                >
                  <Icon className="w-5 h-5 shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && (
                    <span className="font-label text-label-lg whitespace-nowrap">{item.label}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div
          className={`px-2 py-2 border-t border-outline-variant flex items-center ${sidebarCollapsed ? 'justify-center' : ''} gap-gutter-sm text-on-surface-variant`}
        >
          <Keyboard className="w-5 h-5 shrink-0" aria-hidden="true" />
          {!sidebarCollapsed && (
            <span className="font-label text-label-sm whitespace-nowrap">Modo teclado</span>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* 56px Top Status Bar */}
        <header className="h-14 shrink-0 bg-surface-container-lowest border-b border-outline-variant px-gutter-lg flex items-center justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm min-w-0">
            <span className="font-headline text-title-md text-on-surface truncate">
              MTVentas — {storeName}
            </span>
            <Badge variant="neutral">Caja {terminalCode}</Badge>
          </div>
          <div className="flex items-center gap-gutter-md shrink-0 text-on-surface-variant">
            <button
              type="button"
              onClick={() => setPinOpen(true)}
              className="flex items-center gap-gutter-xs hover:text-primary transition-colors"
              title="Cambiar usuario con PIN"
            >
              <User className="w-5 h-5" aria-hidden="true" />
              <span className="font-body text-body-md">{activeUserName}</span>
              <Badge variant={activeUserRole === 'admin' ? 'neutral' : 'warning'}>
                {activeUserRole === 'admin' ? 'Admin' : 'Cajero'}
              </Badge>
            </button>
            <button
              type="button"
              onClick={() => {
                if (getUserSessionToken()) {
                  void getApiClient().logoutUser().catch(() => undefined);
                }
                setUserSessionToken(null);
                qc.clear();
                logout();
              }}
              aria-label="Cerrar sesión"
              title="Bloquear pantalla / Cerrar sesión"
              className="flex items-center gap-1 px-2 py-1.5 rounded-sm border border-outline-variant hover:bg-surface-container-low hover:text-on-surface font-label text-label-sm transition-colors"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
              <span>Salir</span>
            </button>
            <div className="flex items-center gap-gutter-xs tabular-nums">
              <Clock className="w-5 h-5" aria-hidden="true" />
              <span className="font-body text-body-md">{nowFormatted}</span>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-auto p-gutter-md">{children}</main>

        {pinOpen && (
          <PinLoginModal
            onSuccess={(user) => {
              const previousToken = getUserSessionToken();
              if (previousToken && previousToken !== user.sessionToken) {
                void getApiClient().logoutUser().catch(() => undefined);
              }
              setUserSessionToken(user.sessionToken);
              setMeta({ activeUserName: user.name, activeUserRole: user.role });
              if (user.role === 'cajero' && isAdminOnlyRoute(activeRoute)) {
                setActiveRoute('venta');
              }
              void qc.invalidateQueries();
              setPinOpen(false);
            }}
            onClose={() => setPinOpen(false)}
          />
        )}

        {footer && (
          <footer className="h-11 shrink-0 bg-surface-container-lowest border-t border-outline-variant px-gutter-lg flex items-center justify-between text-on-surface-variant font-label text-label-sm">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}
