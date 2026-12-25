import { useEffect, useState } from 'react';
import { CheckCircle2, Save } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { StoreProfile } from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { useAppStore } from '../../stores/app-store';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';

export function StoreAndTicketSettings({ section = 'tienda' }: { section?: 'tienda' | 'ticket' }) {
  const qc = useQueryClient();
  const setMeta = useAppStore((s) => s.setMeta);
  const [saved, setSaved] = useState(false);

  const query = useQuery({
    queryKey: ['store-profile'],
    queryFn: () => getApiClient().getStoreProfile(),
  });

  const [form, setForm] = useState<StoreProfile>({
    storeName: 'MTVentas',
    address: '',
    phone: '',
    footerText: '¡Gracias por su compra!',
    paperWidth: '80',
    autoPrint: true,
    openDrawer: true,
    taxEnabled: false,
    taxName: 'IVA',
    taxRateBps: 1600,
    taxIncluded: true,
  });

  useEffect(() => {
    if (query.data) setForm(query.data);
  }, [query.data]);

  const saveMut = useMutation({
    mutationFn: () => getApiClient().updateStoreProfile(form),
    onSuccess: (updated) => {
      setMeta({ storeName: updated.storeName });
      setSaved(true);
      window.setTimeout(() => setSaved(false), 3000);
      void qc.invalidateQueries({ queryKey: ['store-profile'] });
    },
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md max-w-5xl">
      <Card className="lg:col-span-7 flex flex-col gap-gutter-md">
        <div className="flex items-center justify-between">
          <h2 className="font-headline text-headline-md text-on-surface">
            {section === 'tienda' ? 'Datos de la tienda' : 'Configuración del ticket térmico'}
          </h2>
          {saved && (
            <Badge variant="success">
              <CheckCircle2 className="w-4 h-4 mr-1" aria-hidden="true" />
              Guardado
            </Badge>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMut.mutate();
          }}
          className="flex flex-col gap-gutter-sm"
        >
          {section === 'tienda' ? (
            <>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Nombre de la tienda</span>
                <input
                  type="text"
                  required
                  value={form.storeName}
                  onChange={(e) => setForm((f) => ({ ...f, storeName: e.target.value }))}
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Teléfono</span>
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                  placeholder="Ej. 55 1234 5678"
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Dirección</span>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
                  placeholder="Ej. Calle Hidalgo #14, Col. Centro"
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
                />
              </label>
            </>
          ) : (
            <>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Ancho de papel</span>
                <select
                  value={form.paperWidth}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, paperWidth: e.target.value as '58' | '80' }))
                  }
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
                >
                  <option value="80">80 mm (48 columnas)</option>
                  <option value="58">58 mm (32 columnas)</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Texto al pie del ticket</span>
                <input
                  type="text"
                  value={form.footerText}
                  onChange={(e) => setForm((f) => ({ ...f, footerText: e.target.value }))}
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
                />
              </label>
              <div className="flex flex-col gap-2 pt-1">
                <label className="flex items-center gap-2 font-body text-body-md cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.autoPrint}
                    onChange={(e) => setForm((f) => ({ ...f, autoPrint: e.target.checked }))}
                    className="w-5 h-5 accent-primary"
                  />
                  Imprimir ticket automáticamente al cobrar
                </label>
                <label className="flex items-center gap-2 font-body text-body-md cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.openDrawer}
                    onChange={(e) => setForm((f) => ({ ...f, openDrawer: e.target.checked }))}
                    className="w-5 h-5 accent-primary"
                  />
                  Abrir cajón de dinero al cobrar en efectivo (ESC/POS)
                </label>
              </div>
            </>
          )}

          <div className="pt-gutter-sm border-t border-outline-variant flex justify-end">
            <Button variant="primary" type="submit" disabled={saveMut.isPending}>
              <Save className="w-4 h-4" aria-hidden="true" />
              {saveMut.isPending ? 'Guardando...' : 'Guardar configuración'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Live Thermal Ticket Preview */}
      <Card className="lg:col-span-5 flex flex-col gap-gutter-sm bg-surface-container-low">
        <h3 className="font-title text-title-md text-on-surface">
          Vista previa ({form.paperWidth} mm)
        </h3>
        <div
          className={`mx-auto bg-surface-container-lowest border border-outline-variant p-4 font-mono text-[12px] leading-snug text-on-surface whitespace-pre-wrap ${
            form.paperWidth === '58' ? 'w-[240px]' : 'w-[300px]'
          }`}
        >
          <p className="text-center font-bold">{form.storeName || 'MTVentas'}</p>
          {form.address && <p className="text-center">{form.address}</p>}
          {form.phone && <p className="text-center">Tel: {form.phone}</p>}
          <p className="my-1 border-t border-dashed border-outline" />
          <p>Ticket: C1-000148</p>
          <p>Fecha: 18/12/2026 12:30</p>
          <p className="my-1 border-t border-dashed border-outline" />
          <div className="flex justify-between">
            <span>2x Coca-Cola 600ml</span>
            <span>$ 36.00</span>
          </div>
          <div className="flex justify-between">
            <span>0.5kg Huevo</span>
            <span>$ 21.00</span>
          </div>
          <p className="my-1 border-t border-dashed border-outline" />
          <div className="flex justify-between font-bold">
            <span>TOTAL</span>
            <span>$ 57.00</span>
          </div>
          <div className="flex justify-between">
            <span>Efectivo</span>
            <span>$ 100.00</span>
          </div>
          <div className="flex justify-between">
            <span>Cambio</span>
            <span>$ 43.00</span>
          </div>
          <p className="my-1 border-t border-dashed border-outline" />
          <p className="text-center">{form.footerText}</p>
        </div>
      </Card>
    </div>
  );
}
