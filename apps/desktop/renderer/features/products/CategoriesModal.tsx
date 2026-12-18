import { useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Category } from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { Button } from '../../components/ui/Button';

interface CategoriesModalProps {
  categories: Category[];
  onClose: () => void;
}

export function CategoriesModal({ categories, onClose }: CategoriesModalProps) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const createMut = useMutation({
    mutationFn: (catName: string) => getApiClient().createCategory({ name: catName }),
    onSuccess: () => {
      setName('');
      setError(null);
      void qc.invalidateQueries({ queryKey: ['categories'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Error al crear categoría'),
  });

  const updateMut = useMutation({
    mutationFn: ({ id, nextName }: { id: string; nextName: string }) =>
      getApiClient().updateCategory(id, { name: nextName }),
    onSuccess: () => {
      setEditingId(null);
      setError(null);
      void qc.invalidateQueries({ queryKey: ['categories'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Error al actualizar'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => getApiClient().deleteCategory(id),
    onSuccess: () => {
      setError(null);
      void qc.invalidateQueries({ queryKey: ['categories'] });
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Error al eliminar'),
  });

  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/50 flex items-center justify-center p-gutter-lg"
      role="dialog"
      aria-modal="true"
      aria-labelledby="categories-title"
    >
      <div className="w-full max-w-lg bg-surface-container-lowest border border-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md max-h-[85vh]">
        <div className="flex items-center justify-between border-b border-outline-variant pb-gutter-sm">
          <h2 id="categories-title" className="font-headline text-headline-md text-on-surface">
            Categorías de productos
          </h2>
          <Button variant="icon" onClick={onClose} aria-label="Cerrar categorías">
            <X className="w-5 h-5" aria-hidden="true" />
          </Button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) createMut.mutate(name.trim());
          }}
          className="flex gap-gutter-sm"
        >
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nueva categoría (ej. Bebidas)"
            className="flex-1 min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
          />
          <Button variant="primary" type="submit" disabled={createMut.isPending || !name.trim()}>
            <Plus className="w-4 h-4" aria-hidden="true" />
            Agregar
          </Button>
        </form>

        {error && (
          <p className="rounded bg-error-container text-on-error-container px-3 py-2 font-label text-label-sm">
            {error}
          </p>
        )}

        <div className="flex-1 overflow-auto border border-outline-variant rounded divide-y divide-outline-variant">
          {categories.length === 0 ? (
            <p className="p-gutter-md text-center font-body text-body-md text-on-surface-variant">
              Aún no hay categorías registradas.
            </p>
          ) : (
            categories.map((cat) => (
              <div
                key={cat.id}
                className="px-gutter-md py-2.5 flex items-center justify-between gap-gutter-sm"
              >
                {editingId === cat.id ? (
                  <form
                    className="flex-1 flex gap-gutter-xs"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (editingName.trim()) {
                        updateMut.mutate({ id: cat.id, nextName: editingName.trim() });
                      }
                    }}
                  >
                    <input
                      autoFocus
                      type="text"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="flex-1 min-h-[38px] px-2.5 rounded border border-primary text-body-md focus:outline-none"
                    />
                    <Button variant="primary" type="submit" className="min-h-[38px] px-3 py-1">
                      Guardar
                    </Button>
                  </form>
                ) : (
                  <div className="flex flex-col">
                    <span className="font-body text-body-md font-medium text-on-surface">
                      {cat.name}
                    </span>
                    <span className="font-label text-label-sm text-on-surface-variant tabular-nums">
                      {cat.productCount ?? 0} productos
                    </span>
                  </div>
                )}

                {editingId !== cat.id && (
                  <div className="flex items-center gap-gutter-xs">
                    <button
                      type="button"
                      aria-label={`Editar ${cat.name}`}
                      onClick={() => {
                        setEditingId(cat.id);
                        setEditingName(cat.name);
                      }}
                      className="w-9 h-9 rounded-sm border border-outline-variant text-on-surface-variant hover:bg-surface-container-low flex items-center justify-center"
                    >
                      <Pencil className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Eliminar ${cat.name}`}
                      onClick={() => deleteMut.mutate(cat.id)}
                      className="w-9 h-9 rounded-sm border border-outline-variant text-on-surface-variant hover:bg-error-container hover:text-on-error-container flex items-center justify-center"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
