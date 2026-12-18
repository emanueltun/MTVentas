import { create } from 'zustand';
import { computeLineTotalCents, type HeldSaleItem, type Product, type ProductUnit } from '@mtventas/shared';

export interface CartItem {
  key: string;
  productId: string | null;
  barcode: string;
  name: string;
  unit: ProductUnit;
  quantityMilli: number;
  unitPriceCents: number;
  stockMilli: number | null;
  allowNegativeStock?: boolean;
  overrideNegativeStock?: boolean;
  discountCents: number;
}

export interface LastSaleSummary {
  folio: string;
  totalCents: number;
  receivedCents: number;
  changeCents: number;
}

interface CartState {
  items: CartItem[];
  discountCents: number;
  selectedKey: string | null;
  pendingSaleId: string | null;
  lastSale: LastSaleSummary | null;
  addProduct: (
    product: Product,
    quantityMilli?: number,
    options?: { overrideNegativeStock?: boolean; allowNegativeStock?: boolean },
  ) => void;
  addAdHocItem: (name: string, unitPriceCents: number, quantityMilli?: number) => void;
  setQuantity: (key: string, quantityMilli: number, overrideNegativeStock?: boolean) => void;
  stepQuantity: (key: string, deltaMilli: number) => void;
  removeItem: (key: string) => void;
  setDiscountCents: (cents: number) => void;
  setSelectedKey: (key: string | null) => void;
  loadHeldSale: (items: HeldSaleItem[], discountCents: number) => void;
  clearCart: () => void;
  ensurePendingSaleId: () => string;
  recordCompletedSale: (summary: LastSaleSummary) => void;
}

export function getCartTotals(items: CartItem[], discountCents: number) {
  let subtotalCents = 0;
  let itemCount = 0;
  for (const item of items) {
    const lineGross = computeLineTotalCents(item.quantityMilli, item.unitPriceCents);
    subtotalCents += Math.max(0, lineGross - item.discountCents);
    itemCount += item.unit === 'pieza' ? item.quantityMilli / 1000 : 1;
  }
  const safeDiscount = Math.min(Math.max(0, discountCents), subtotalCents);
  return {
    subtotalCents,
    discountCents: safeDiscount,
    totalCents: subtotalCents - safeDiscount,
    itemCount: Math.round(itemCount * 1000) / 1000,
  };
}

export const useCartStore = create<CartState>((set, get) => ({
  items: [],
  discountCents: 0,
  selectedKey: null,
  pendingSaleId: null,
  lastSale: null,

  addProduct: (product, quantityMilli = 1000, options) => {
    set((state) => {
      const existing = state.items.find(
        (i) => i.productId === product.id && i.unit === product.unit,
      );
      if (existing && product.unit === 'pieza') {
        return {
          items: state.items.map((i) =>
            i.key === existing.key
              ? {
                  ...i,
                  quantityMilli: i.quantityMilli + quantityMilli,
                  allowNegativeStock:
                    options?.allowNegativeStock ?? i.allowNegativeStock ?? product.allowNegativeStock,
                  overrideNegativeStock:
                    options?.overrideNegativeStock || i.overrideNegativeStock || false,
                }
              : i,
          ),
          selectedKey: existing.key,
          pendingSaleId: state.pendingSaleId ?? crypto.randomUUID(),
        };
      }
      const key = crypto.randomUUID();
      return {
        items: [
          ...state.items,
          {
            key,
            productId: product.id,
            barcode: product.barcode,
            name: product.name,
            unit: product.unit,
            quantityMilli,
            unitPriceCents: product.priceCents,
            stockMilli: product.stockMilli,
            allowNegativeStock: options?.allowNegativeStock ?? product.allowNegativeStock,
            overrideNegativeStock: options?.overrideNegativeStock ?? false,
            discountCents: 0,
          },
        ],
        selectedKey: key,
        pendingSaleId: state.pendingSaleId ?? crypto.randomUUID(),
      };
    });
  },

  addAdHocItem: (name, unitPriceCents, quantityMilli = 1000) => {
    const key = crypto.randomUUID();
    set((state) => ({
      items: [
        ...state.items,
        {
          key,
          productId: null,
          barcode: 'COMUN',
          name,
          unit: 'pieza',
          quantityMilli,
          unitPriceCents,
          stockMilli: null,
          discountCents: 0,
        },
      ],
      selectedKey: key,
      pendingSaleId: state.pendingSaleId ?? crypto.randomUUID(),
    }));
  },

  setQuantity: (key, quantityMilli, overrideNegativeStock) => {
    if (quantityMilli <= 0) {
      get().removeItem(key);
      return;
    }
    set((state) => ({
      items: state.items.map((i) =>
        i.key === key
          ? {
              ...i,
              quantityMilli,
              ...(overrideNegativeStock !== undefined ? { overrideNegativeStock } : {}),
            }
          : i,
      ),
    }));
  },

  stepQuantity: (key, deltaMilli) => {
    const item = get().items.find((i) => i.key === key);
    if (!item) return;
    const next = item.quantityMilli + deltaMilli;
    if (next <= 0) return;
    get().setQuantity(key, next);
  },

  removeItem: (key) => {
    set((state) => {
      const next = state.items.filter((i) => i.key !== key);
      const nextSelected =
        state.selectedKey === key ? (next[next.length - 1]?.key ?? null) : state.selectedKey;
      return { items: next, selectedKey: nextSelected };
    });
  },

  setDiscountCents: (discountCents) => set({ discountCents: Math.max(0, discountCents) }),

  setSelectedKey: (selectedKey) => set({ selectedKey }),

  loadHeldSale: (heldItems, discountCents) => {
    const items: CartItem[] = heldItems.map((h) => ({ ...h, key: crypto.randomUUID() }));
    set({
      items,
      discountCents,
      selectedKey: items[0]?.key ?? null,
      pendingSaleId: crypto.randomUUID(),
    });
  },

  clearCart: () =>
    set({
      items: [],
      discountCents: 0,
      selectedKey: null,
      pendingSaleId: null,
    }),

  ensurePendingSaleId: () => {
    const current = get().pendingSaleId;
    if (current) return current;
    const next = crypto.randomUUID();
    set({ pendingSaleId: next });
    return next;
  },

  recordCompletedSale: (summary) =>
    set({
      items: [],
      discountCents: 0,
      selectedKey: null,
      pendingSaleId: null,
      lastSale: summary,
    }),
}));
