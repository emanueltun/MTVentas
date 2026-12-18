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

interface AppState {
  activeRoute: NavRoute;
  sidebarCollapsed: boolean;
  mode: AppMode;
  storeName: string;
  terminalCode: string;
  terminalName: string;
  connectionLost: boolean;
  setActiveRoute: (route: NavRoute) => void;
  toggleSidebar: () => void;
  setMeta: (meta: {
    mode?: AppMode;
    storeName?: string;
    terminalCode?: string;
    terminalName?: string;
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
  connectionLost: false,
  setActiveRoute: (activeRoute) => set({ activeRoute }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setMeta: (meta) => set((s) => ({ ...s, ...meta })),
  setConnectionLost: (connectionLost) => set({ connectionLost }),
}));
