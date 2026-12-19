import { create } from 'zustand';
import type { AppMode } from '@mtventas/shared';

export type NavRoute =
  | 'venta'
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
  setConnectionLost: (lost: boolean) => void;
}

export const useAppStore = create<AppState>((set) => ({
  activeRoute: 'venta',
  sidebarCollapsed: false,
  mode: 'monocaja',
  storeName: 'Mostrador',
  terminalCode: 'C1',
  terminalName: 'Caja Principal',
  activeUserName: 'Administrador',
  activeUserRole: 'admin',
  connectionLost: false,
  setActiveRoute: (activeRoute) => set({ activeRoute }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMeta: (meta) => set((s) => ({ ...s, ...meta })),
  setConnectionLost: (connectionLost) => set({ connectionLost }),
}));
