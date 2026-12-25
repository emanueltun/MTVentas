import { create } from 'zustand';
import type { AppMode } from '@mtventas/shared';

export type NavRoute =
  | 'venta'
  | 'transacciones'
  | 'clientes'
  | 'productos'
  | 'inventario'
  | 'caja'
  | 'reportes'
  | 'configuracion';

export const ADMIN_ONLY_ROUTES: ReadonlySet<NavRoute> = new Set<NavRoute>([
  'productos',
  'inventario',
  'reportes',
  'configuracion',
]);

export function isAdminOnlyRoute(route: NavRoute): boolean {
  return ADMIN_ONLY_ROUTES.has(route);
}

interface AppState {
  activeRoute: NavRoute;
  sidebarCollapsed: boolean;
  mode: AppMode;
  storeName: string;
  terminalCode: string;
  terminalName: string;
  activeUserName: string;
  activeUserRole: 'admin' | 'cajero';
  isAuthenticated: boolean;
  connectionLost: boolean;
  setActiveRoute: (route: NavRoute) => void;
  toggleSidebar: () => void;
  setMeta: (meta: {
    mode?: AppMode;
    storeName?: string;
    terminalCode?: string;
    terminalName?: string;
    activeUserName?: string;
    activeUserRole?: 'admin' | 'cajero';
  }) => void;
  setAuthenticated: (authenticated: boolean) => void;
  logout: () => void;
  setConnectionLost: (lost: boolean) => void;
}

export const useAppStore = create<AppState>((set) => ({
  activeRoute: 'venta',
  sidebarCollapsed: false,
  mode: 'monocaja',
  storeName: 'MTVentas',
  terminalCode: 'C1',
  terminalName: 'Caja Principal',
  activeUserName: '',
  activeUserRole: 'cajero',
  isAuthenticated: false,
  connectionLost: false,
  setActiveRoute: (activeRoute) => set({ activeRoute }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMeta: (meta) => set((s) => ({ ...s, ...meta })),
  setAuthenticated: (isAuthenticated) => set({ isAuthenticated }),
  logout: () =>
    set({
      isAuthenticated: false,
      activeUserName: '',
      activeUserRole: 'cajero',
      activeRoute: 'venta',
    }),
  setConnectionLost: (connectionLost) => set({ connectionLost }),
}));
