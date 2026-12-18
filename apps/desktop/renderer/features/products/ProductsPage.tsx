import { useState } from 'react';
import {
  Download,
  FolderKanban,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatMoney,
  formatQuantity,
  parseMoneyToCents,
  parseQuantityToMilli,
  type Product,
  type ProductUnit,
} from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { useAppStore } from '../../stores/app-store';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { CategoriesModal } from './CategoriesModal';

interface ProductFormState {
  barcode: string;
  name: string;
  categoryId: string;
  unit: ProductUnit;
  price: string;
  cost: string;
  stock: string;
  minStock: string;
  allowNegativeStock: boolean;
}

const EMPTY_FORM: ProductFormState = {
  barcode: '',
  name: '',
  categoryId: '',
  unit: 'pieza',
  price: '',
  cost: '0.00',
  stock: '0',
  minStock: '0',
  allowNegativeStock: false,
};

function getStockStatus(product: Product): { label: string; variant: 'success' | 'warning' | 'error' } {
  if (product.stockMilli <= 0) return { label: 'Agotado', variant: 'error' };
  if (product.stockMilli <= product.minStockMilli) return { label: 'Bajo stock', variant: 'warning' };
  return { label: 'Suficiente', variant: 'success' };
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ProductsPage() {
  const qc = useQueryClient();
  const setActiveRoute = useAppStore((s) => s.setActiveRoute);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ok' | 'low' | 'out'>('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [form, setForm] = useState<ProductFormState>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Product | null>(null);

  const categoriesQuery = useQuery({
    queryKey: ['categories'],
    queryFn: () => getApiClient().listCategories(),
  });

  const productsQuery = useQuery({
    queryKey: ['products', search, categoryFilter, statusFilter],
    queryFn: () =>
      getApiClient().listProducts({
        search: search || undefined,
        categoryId: categoryFilter || undefined,
        status: statusFilter,
        limit: 200,
      }),
  });

  const saveMut = useMutation({
    mutationFn: async () => {
      const priceCents = parseMoneyToCents(form.price);
      const costCents = parseMoneyToCents(form.cost || '0');
      const stockMilli = parseQuantityToMilli(form.stock || '0');
      const minStockMilli = parseQuantityToMilli(form.minStock || '0');

      if (!form.barcode.trim()) throw new Error('El código de barras es obligatorio');
      if (!form.name.trim()) throw new Error('El nombre del producto es obligatorio');
      if (priceCents === null || priceCents < 0) throw new Error('Precio de venta inválido');
      if (costCents === null || costCents < 0) throw new Error('Costo inválido');
      if (stockMilli === null) throw new Error('Existencia inválida');
      if (minStockMilli === null || minStockMilli < 0) throw new Error('Mínimo inválido');

      const payload = {
        barcode: form.barcode.trim(),
        name: form.name.trim(),
        categoryId: form.categoryId || null,
        unit: form.unit,
        priceCents,
        costCents,
        stockMilli,
        minStockMilli,
        allowNegativeStock: form.allowNegativeStock,
      };

      if (editingProduct) {
        return getApiClient().updateProduct(editingProduct.id, payload);
      }
      return getApiClient().createProduct(payload);
    },
    onSuccess: () => {
      setFormError(null);
      setDrawerOpen(false);
      setEditingProduct(null);
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'No se pudo guardar el producto');
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => getApiClient().deleteProduct(id),
    onSuccess: () => {
      setDeleteTarget(null);
      if (editingProduct && editingProduct.id === deleteTarget?.id) {
        setDrawerOpen(false);
        setEditingProduct(null);
      }
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['categories'] });
    },
  });

  function openCreate() {
    setEditingProduct(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setDrawerOpen(true);
  }

  function openEdit(product: Product) {
    setEditingProduct(product);
    setForm({
      barcode: product.barcode,
      name: product.name,
      categoryId: product.categoryId ?? '',
      unit: product.unit,
      price: (product.priceCents / 100).toFixed(2),
      cost: (product.costCents / 100).toFixed(2),
      stock: String(product.stockMilli / 1000),
      minStock: String(product.minStockMilli / 1000),
      allowNegativeStock: product.allowNegativeStock,
    });
    setFormError(null);
    setDrawerOpen(true);
  }

  async function handleExport(format: 'xlsx' | 'csv') {
    const blob = await getApiClient().exportProducts(format);
    triggerDownload(blob, `productos-mostrador.${format}`);
  }

  const categories = categoriesQuery.data ?? [];
  const products = productsQuery.data?.items ?? [];

  return (
    <div className="h-full flex -m-gutter-md overflow-hidden">
      {/* Main Table Column */}
      <div className="flex-1 p-gutter-md flex flex-col gap-gutter-md overflow-hidden min-w-0">
        {/* Filters & Actions Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
          <div className="flex items-center gap-gutter-sm flex-1 min-w-[280px]">
            <label className="relative flex items-center flex-1 max-w-md">
              <span className="sr-only">Buscar producto</span>
              <Search
                className="w-5 h-5 absolute left-3 text-on-surface-variant"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por código o nombre..."
                className="w-full min-h-[44px] pl-10 pr-3 rounded bg-surface-container-lowest border border-outline-variant text-body-md text-on-surface placeholder:text-outline focus:border-primary focus:outline-none"
              />
            </label>

            <select
              aria-label="Filtrar categoría"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="min-h-[44px] px-3 rounded bg-surface-container-lowest border border-outline-variant text-body-md text-on-surface focus:border-primary focus:outline-none"
            >
              <option value="">Todas las categorías</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrar estado"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'ok' | 'low' | 'out')}
              className="min-h-[44px] px-3 rounded bg-surface-container-lowest border border-outline-variant text-body-md text-on-surface focus:border-primary focus:outline-none"
            >
              <option value="all">Todos los estados</option>
              <option value="ok">Suficiente</option>
              <option value="low">Bajo stock</option>
              <option value="out">Agotado</option>
            </select>
          </div>

          <div className="flex items-center gap-gutter-xs shrink-0">
            <Button variant="secondary" onClick={() => setCategoriesOpen(true)}>
              <FolderKanban className="w-4 h-4" aria-hidden="true" />
              Categorías
            </Button>
            <Button variant="secondary" onClick={() => void handleExport('xlsx')}>
              <Download className="w-4 h-4" aria-hidden="true" />
              Excel
            </Button>
            <Button variant="secondary" onClick={() => setActiveRoute('configuracion')}>
              <Upload className="w-4 h-4" aria-hidden="true" />
              Importar
            </Button>
            <Button variant="primary" onClick={openCreate} className="min-h-[44px] py-2">
              <Plus className="w-5 h-5" aria-hidden="true" />
              Nuevo producto
            </Button>
          </div>
        </div>

        {/* Products Table */}
        <div className="flex-1 bg-surface-container-lowest border border-outline-variant rounded overflow-auto">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10">
              <tr className="bg-surface-container-low border-b border-outline-variant">
                <th className="px-gutter-md py-3 font-label text-label-md text-on-surface-variant">
                  Código
                </th>
                <th className="px-gutter-md py-3 font-label text-label-md text-on-surface-variant">
                  Producto
                </th>
                <th className="px-gutter-md py-3 font-label text-label-md text-on-surface-variant">
                  Categoría
                </th>
                <th className="px-gutter-md py-3 text-right font-label text-label-md text-on-surface-variant">
                  Precio
                </th>
                <th className="px-gutter-md py-3 text-right font-label text-label-md text-on-surface-variant">
                  Costo
                </th>
                <th className="px-gutter-md py-3 text-right font-label text-label-md text-on-surface-variant">
                  Existencia
                </th>
                <th className="px-gutter-md py-3 font-label text-label-md text-on-surface-variant">
                  Estado
                </th>
                <th className="px-gutter-md py-3 text-center font-label text-label-md text-on-surface-variant">
                  Acciones
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant">
              {productsQuery.isLoading ? (
                <tr>
                  <td colSpan={8} className="p-gutter-lg text-center text-on-surface-variant">
                    Cargando productos...
                  </td>
                </tr>
              ) : products.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-gutter-xl text-center text-on-surface-variant">
                    No hay productos que coincidan. Agrega uno nuevo o importa un archivo CSV/Excel.
                  </td>
                </tr>
              ) : (
                products.map((product) => {
                  const status = getStockStatus(product);
                  return (
                    <tr
                      key={product.id}
                      className="hover:bg-surface-container-low transition-colors duration-state-change"
                    >
                      <td className="px-gutter-md py-3 tabular-nums font-body text-body-md text-on-surface-variant whitespace-nowrap">
                        {product.barcode}
                      </td>
                      <td className="px-gutter-md py-3 font-body text-body-md font-medium text-on-surface">
                        {product.name}
                      </td>
                      <td className="px-gutter-md py-3 font-body text-body-md text-on-surface-variant">
                        {product.categoryName ?? '—'}
                      </td>
                      <td className="px-gutter-md py-3 text-right tabular-nums font-body text-body-md whitespace-nowrap">
                        {formatMoney(product.priceCents)}
                      </td>
                      <td className="px-gutter-md py-3 text-right tabular-nums font-body text-body-md text-on-surface-variant whitespace-nowrap">
                        {formatMoney(product.costCents)}
                      </td>
                      <td className="px-gutter-md py-3 text-right tabular-nums font-body text-body-md whitespace-nowrap">
                        {formatQuantity(product.stockMilli, product.unit)}
                      </td>
                      <td className="px-gutter-md py-3">
                        <div className="flex flex-col items-start gap-1">
                          <Badge variant={status.variant}>{status.label}</Badge>
                          {product.allowNegativeStock && (
                            <span className="font-label text-[12px] text-primary">
                              Venta sin existencia
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-gutter-md py-3">
                        <div className="flex items-center justify-center gap-gutter-xs">
                          <button
                            type="button"
                            aria-label={`Editar ${product.name}`}
                            onClick={() => openEdit(product)}
                            className="w-9 h-9 rounded-sm border border-outline-variant text-on-surface-variant hover:bg-surface-container-low flex items-center justify-center"
                          >
                            <Pencil className="w-4 h-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Eliminar ${product.name}`}
                            onClick={() => setDeleteTarget(product)}
                            className="w-9 h-9 rounded-sm border border-outline-variant text-on-surface-variant hover:bg-error-container hover:text-on-error-container flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="text-label-sm font-label text-on-surface-variant tabular-nums">
          Mostrando {products.length} de {productsQuery.data?.total ?? 0} productos activos
        </div>
      </div>

      {/* Right Slide-Over Drawer (360px, Stitch 3. Productos) */}
      {drawerOpen && (
        <aside
          aria-label="Formulario de producto"
          className="w-[360px] shrink-0 bg-surface-container-lowest border-l border-outline-variant p-gutter-lg flex flex-col justify-between gap-gutter-md overflow-auto"
        >
          <form
            id="product-form"
            onSubmit={(e) => {
              e.preventDefault();
              saveMut.mutate();
            }}
            className="flex flex-col gap-gutter-sm"
          >
            <div className="flex items-center justify-between border-b border-outline-variant pb-gutter-sm mb-gutter-xs">
              <h2 className="font-headline text-headline-md text-on-surface">
                {editingProduct ? 'Editar producto' : 'Nuevo producto'}
              </h2>
              <button
                type="button"
                aria-label="Cerrar panel"
                onClick={() => setDrawerOpen(false)}
                className="w-9 h-9 rounded-sm border border-outline-variant text-on-surface-variant hover:bg-surface-container-low flex items-center justify-center"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Código de barras</span>
              <input
                type="text"
                required
                value={form.barcode}
                onChange={(e) => setForm((f) => ({ ...f, barcode: e.target.value }))}
                className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
              />
            </label>

            <label className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md text-on-surface">Nombre</span>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="Ej. Coca-Cola 600ml"
                className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">Categoría</span>
                <select
                  value={form.categoryId}
                  onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
                  className="min-h-[44px] px-2.5 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
                >
                  <option value="">Sin categoría</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">Unidad</span>
                <select
                  value={form.unit}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, unit: e.target.value as ProductUnit }))
                  }
                  className="min-h-[44px] px-2.5 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
                >
                  <option value="pieza">pieza</option>
                  <option value="kg">kg</option>
                  <option value="litro">litro</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">Precio de venta</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={form.price}
                  onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">Costo</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.cost}
                  onChange={(e) => setForm((f) => ({ ...f, cost: e.target.value }))}
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">Existencia</span>
                <input
                  type="number"
                  step={form.unit === 'pieza' ? '1' : '0.001'}
                  value={form.stock}
                  onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))}
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">Mínimo</span>
                <input
                  type="number"
                  step={form.unit === 'pieza' ? '1' : '0.001'}
                  min="0"
                  value={form.minStock}
                  onChange={(e) => setForm((f) => ({ ...f, minStock: e.target.value }))}
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
                />
              </label>
            </div>

            <label className="flex items-start gap-gutter-sm rounded border border-outline-variant bg-surface-container-low/60 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.allowNegativeStock}
                onChange={(e) =>
                  setForm((f) => ({ ...f, allowNegativeStock: e.target.checked }))
                }
                className="w-5 h-5 mt-0.5 accent-primary shrink-0"
              />
              <span className="flex flex-col gap-0.5">
                <span className="font-label text-label-md text-on-surface">
                  Vender sin existencia
                </span>
                <span className="font-label text-label-sm text-on-surface-variant">
                  Permite hacer ventas rápidas desde caja aunque no haya existencia disponible.
                </span>
              </span>
            </label>

            {editingProduct && (
              <p className="font-label text-label-sm text-on-surface-variant">
                Si modificas la existencia aquí, se registrará automáticamente un movimiento de{' '}
                <strong>ajuste</strong>.
              </p>
            )}

            {formError && (
              <p className="rounded bg-error-container text-on-error-container px-3 py-2 font-label text-label-sm">
                {formError}
              </p>
            )}
          </form>

          <div className="pt-gutter-sm border-t border-outline-variant flex gap-gutter-sm">
            <Button
              variant="primary"
              type="submit"
              form="product-form"
              disabled={saveMut.isPending}
              className="flex-1"
            >
              {saveMut.isPending
                ? 'Guardando...'
                : editingProduct
                  ? 'Guardar cambios'
                  : 'Crear producto'}
            </Button>
          </div>
        </aside>
      )}

      {categoriesOpen && (
        <CategoriesModal categories={categories} onClose={() => setCategoriesOpen(false)} />
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
            <h2 className="font-headline text-headline-md text-on-surface">
              ¿Desactivar producto?
            </h2>
            <p className="font-body text-body-md text-on-surface-variant">
              <strong>{deleteTarget.name}</strong> se ocultará del catálogo y de ventas, pero el
              historial de tickets anteriores se conservará intacto.
            </p>
            <div className="flex justify-end gap-gutter-sm pt-2 border-t border-outline-variant">
              <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
                Cancelar
              </Button>
              <Button
                variant="destructive"
                disabled={deleteMut.isPending}
                onClick={() => deleteMut.mutate(deleteTarget.id)}
              >
                Desactivar
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
