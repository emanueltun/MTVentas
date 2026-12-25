import { useEffect, useState } from 'react';
import { CheckCircle2, Percent, Save } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  computeTaxBreakdownCents,
  formatMoney,
  formatTaxRateBps,
  type StoreProfile,
} from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';

const PRESET_RATES_BPS = [
  { bps: 0, label: '0% Exento' },
  { bps: 800, label: '8% Frontera' },
  { bps: 1600, label: '16% General' },
];

export function TaxSettings() {
  const qc = useQueryClient();
  const [saved, setSaved] = useState(false);
  const [rateInput, setRateInput] = useState('16');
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

  const query = useQuery({
    queryKey: ['store-profile'],
    queryFn: () => getApiClient().getStoreProfile(),
  });

  useEffect(() => {
    if (query.data) {
      setForm(query.data);
      setRateInput(String(query.data.taxRateBps / 100));
    }
  }, [query.data]);

  const saveMut = useMutation({
    mutationFn: () => getApiClient().updateStoreProfile(form),
    onSuccess: (updated) => {
      setForm(updated);
      setRateInput(String(updated.taxRateBps / 100));
      setSaved(true);
      window.setTimeout(() => setSaved(false), 3000);
      void qc.invalidateQueries({ queryKey: ['store-profile'] });
    },
  });

  function updateRatePercent(raw: string) {
    setRateInput(raw);
    const num = Number(raw);
    if (Number.isFinite(num) && num >= 0 && num <= 100) {
      setForm((f) => ({ ...f, taxRateBps: Math.round(num * 100) }));
    }
  }

  const sampleCents = 10000; // $100.00 preview
  const sample = computeTaxBreakdownCents(sampleCents, {
    taxEnabled: form.taxEnabled,
    taxRateBps: form.taxRateBps,
    taxIncluded: form.taxIncluded,
  });

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-md max-w-5xl">
      <Card className="lg:col-span-7 flex flex-col gap-gutter-md">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-gutter-sm">
            <div className="w-10 h-10 rounded-md bg-primary-container text-on-primary-container flex items-center justify-center">
              <Percent className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-headline text-headline-md text-on-surface">
                Configuración de impuestos
              </h2>
              <p className="font-label text-label-sm text-on-surface-variant">
                Calculado con enteros exactos (puntos base) en cada venta.
              </p>
            </div>
          </div>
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
          className="flex flex-col gap-gutter-md"
        >
          <label className="flex items-center justify-between p-gutter-md rounded border border-outline-variant bg-surface-container-low cursor-pointer">
            <div>
              <p className="font-label text-label-md text-on-surface">
                Habilitar impuestos en ventas
              </p>
              <p className="font-label text-label-sm text-on-surface-variant">
                Muestra y guarda el desglose fiscal en tickets y transacciones.
              </p>
            </div>
            <input
              type="checkbox"
              checked={form.taxEnabled}
              onChange={(e) => setForm((f) => ({ ...f, taxEnabled: e.target.checked }))}
              className="w-5 h-5 accent-primary"
            />
          </label>

          <div
            className={`flex flex-col gap-gutter-md transition-opacity ${
              form.taxEnabled ? 'opacity-100' : 'opacity-60'
            }`}
          >
            <div className="grid grid-cols-2 gap-gutter-sm">
              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Nombre del impuesto</span>
                <input
                  type="text"
                  required
                  maxLength={20}
                  value={form.taxName}
                  onChange={(e) => setForm((f) => ({ ...f, taxName: e.target.value }))}
                  placeholder="Ej. IVA, IEPS"
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md focus:border-primary focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="font-label text-label-md">Tasa (%)</span>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="100"
                  value={rateInput}
                  onChange={(e) => updateRatePercent(e.target.value)}
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md tabular-nums focus:border-primary focus:outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-gutter-xs">
              {PRESET_RATES_BPS.map((p) => (
                <button
                  key={p.bps}
                  type="button"
                  onClick={() => {
                    setForm((f) => ({ ...f, taxRateBps: p.bps }));
                    setRateInput(String(p.bps / 100));
                  }}
                  className={`min-h-[38px] px-3 rounded-sm border font-label text-label-sm transition-colors ${
                    form.taxRateBps === p.bps
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface-container-lowest border-outline-variant text-on-surface-variant hover:bg-surface-container-low'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-gutter-xs">
              <span className="font-label text-label-md">Modo de cálculo</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                <label
                  className={`p-gutter-md rounded border-2 cursor-pointer flex flex-col gap-1 transition-colors ${
                    form.taxIncluded
                      ? 'border-primary bg-primary-container/30'
                      : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="taxMode"
                      checked={form.taxIncluded}
                      onChange={() => setForm((f) => ({ ...f, taxIncluded: true }))}
                      className="accent-primary"
                    />
                    <span className="font-label text-label-md">Incluido en el precio</span>
                  </div>
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Estándar en tiendas de México: se desglosa del precio de venta.
                  </span>
                </label>

                <label
                  className={`p-gutter-md rounded border-2 cursor-pointer flex flex-col gap-1 transition-colors ${
                    !form.taxIncluded
                      ? 'border-primary bg-primary-container/30'
                      : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="taxMode"
                      checked={!form.taxIncluded}
                      onChange={() => setForm((f) => ({ ...f, taxIncluded: false }))}
                      className="accent-primary"
                    />
                    <span className="font-label text-label-md">Agregar al subtotal</span>
                  </div>
                  <span className="font-label text-label-sm text-on-surface-variant">
                    Se suma al total final en el momento de cobrar.
                  </span>
                </label>
              </div>
            </div>
          </div>

          <div className="pt-gutter-sm border-t border-outline-variant flex justify-end">
            <Button variant="primary" type="submit" disabled={saveMut.isPending}>
              <Save className="w-4 h-4" aria-hidden="true" />
              {saveMut.isPending ? 'Guardando...' : 'Guardar impuestos'}
            </Button>
          </div>
        </form>
      </Card>

      {/* Live Tax Example Card */}
      <Card className="lg:col-span-5 flex flex-col gap-gutter-md bg-surface-container-low self-start">
        <div className="flex items-center justify-between">
          <h3 className="font-title text-title-md text-on-surface">Ejemplo en ticket ($ 100.00)</h3>
          <Badge variant={form.taxEnabled ? 'primary' : 'neutral'}>
            {form.taxEnabled
              ? `${form.taxName || 'IVA'} ${formatTaxRateBps(form.taxRateBps)}`
              : 'Desactivado'}
          </Badge>
        </div>

        <div className="bg-surface-container-lowest border border-outline-variant rounded-md p-gutter-md flex flex-col gap-2 text-body-md tabular-nums">
          <div className="flex justify-between text-on-surface-variant">
            <span>Precio en catálogo</span>
            <span>{formatMoney(sampleCents)}</span>
          </div>
          <div className="flex justify-between text-on-surface-variant">
            <span>Base gravable</span>
            <span>{formatMoney(sample.baseSubtotalCents)}</span>
          </div>
          <div className="flex justify-between text-on-surface-variant">
            <span>
              {form.taxName || 'IVA'} ({formatTaxRateBps(form.taxRateBps)}
              {form.taxEnabled && form.taxIncluded ? ' incl.' : ''})
            </span>
            <span>{formatMoney(sample.taxCents)}</span>
          </div>
          <div className="border-t border-outline-variant pt-2 mt-1 flex justify-between font-headline text-headline-md text-on-surface">
            <span>TOTAL A COBRAR</span>
            <span>{formatMoney(sample.totalCents)}</span>
          </div>
        </div>

        <p className="font-label text-label-sm text-on-surface-variant">
          {form.taxEnabled
            ? form.taxIncluded
              ? 'Tus precios actuales no cambian al cobrar; el sistema desglosa el impuesto automáticamente.'
              : 'El impuesto se sumará al final del ticket después de aplicar descuentos.'
            : 'Los tickets no calcularán ni mostrarán impuestos hasta que actives la opción.'}
        </p>
      </Card>
    </div>
  );
}
