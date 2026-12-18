import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  formatMoney,
  formatQuantity,
  type ImportBatch,
  type ImportEntity,
  type ImportMapping,
  type ImportParseResponse,
  type ImportPolicy,
  type ImportPreviewResponse,
} from '@mtventas/shared';
import { getApiClient } from '../../lib/api';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Card } from '../../components/ui/Card';

const ENTITY_FIELDS: Record<
  Exclude<ImportEntity, 'ventas'>,
  Array<{ key: string; label: string; required?: boolean }>
> = {
  productos: [
    { key: 'barcode', label: 'Código de barras / SKU', required: true },
    { key: 'name', label: 'Descripción / Nombre', required: true },
    { key: 'price', label: 'Precio de venta', required: true },
    { key: 'cost', label: 'Costo' },
    { key: 'stock', label: 'Existencia inicial' },
    { key: 'minStock', label: 'Stock mínimo' },
    { key: 'category', label: 'Categoría / Departamento' },
    { key: 'unit', label: 'Unidad (pieza/kg/litro)' },
  ],
  clientes: [
    { key: 'name', label: 'Nombre completo', required: true },
    { key: 'phone', label: 'Teléfono' },
    { key: 'address', label: 'Dirección / Referencia' },
    { key: 'creditLimit', label: 'Límite de crédito' },
    { key: 'balance', label: 'Saldo inicial (Crédito)' },
  ],
};

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
    reader.readAsDataURL(file);
  });
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ImportWizard() {
  const qc = useQueryClient();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [entity, setEntity] = useState<'productos' | 'clientes'>('productos');
  const [parsed, setParsed] = useState<ImportParseResponse | null>(null);
  const [mapping, setMapping] = useState<ImportMapping>({});
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [policy, setPolicy] = useState<ImportPolicy>('skip');
  const [result, setResult] = useState<ImportBatch | null>(null);
  const [presetName, setPresetName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const presetsQuery = useQuery({
    queryKey: ['import-presets', entity],
    queryFn: () => getApiClient().listImportPresets(entity),
  });

  const batchesQuery = useQuery({
    queryKey: ['import-batches'],
    queryFn: () => getApiClient().listImportBatches(),
  });

  const savePresetMut = useMutation({
    mutationFn: () =>
      getApiClient().createImportPreset({
        name: presetName.trim(),
        entity,
        mapping,
      }),
    onSuccess: () => {
      setPresetName('');
      void qc.invalidateQueries({ queryKey: ['import-presets', entity] });
    },
  });

  const deletePresetMut = useMutation({
    mutationFn: (id: string) => getApiClient().deleteImportPreset(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['import-presets', entity] }),
  });

  async function handleFileSelected(file: File | null) {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const contentBase64 = await readFileAsBase64(file);
      const res = await getApiClient().parseImportFile({
        entity,
        filename: file.name,
        contentBase64,
      });
      setParsed(res);
      setMapping(res.suggestedMapping);
      setPreview(null);
      setResult(null);
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al leer el archivo');
    } finally {
      setBusy(false);
    }
  }

  async function handlePreview() {
    if (!parsed) return;
    setError(null);
    setBusy(true);
    try {
      const res = await getApiClient().previewImport({
        uploadId: parsed.uploadId,
        entity,
        mapping,
      });
      setPreview(res);
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo generar la vista previa');
    } finally {
      setBusy(false);
    }
  }

  async function handleExecute() {
    if (!parsed) return;
    setError(null);
    setBusy(true);
    try {
      const batch = await getApiClient().executeImport({
        uploadId: parsed.uploadId,
        entity,
        mapping,
        policy,
      });
      setResult(batch);
      setStep(5);
      void qc.invalidateQueries({ queryKey: ['products'] });
      void qc.invalidateQueries({ queryKey: ['categories'] });
      void qc.invalidateQueries({ queryKey: ['import-batches'] });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al ejecutar la importación');
    } finally {
      setBusy(false);
    }
  }

  function resetWizard() {
    setStep(1);
    setParsed(null);
    setMapping({});
    setPreview(null);
    setResult(null);
    setError(null);
  }

  const fields = ENTITY_FIELDS[entity];
  const presets = presetsQuery.data ?? [];
  const batches = batchesQuery.data ?? [];

  return (
    <div className="flex flex-col gap-gutter-md max-w-5xl">
      {/* Step indicator */}
      <div className="flex items-center gap-gutter-xs flex-wrap">
        {[
          { n: 1, label: '1. Archivo' },
          { n: 2, label: '2. Columnas' },
          { n: 3, label: '3. Vista previa' },
          { n: 4, label: '4. Duplicados' },
          { n: 5, label: '5. Resultado' },
        ].map((s) => (
          <Badge key={s.n} variant={step === s.n ? 'primary' : step > s.n ? 'success' : 'neutral'}>
            {s.label}
          </Badge>
        ))}
      </div>

      {error && (
        <div className="rounded bg-error-container text-on-error-container px-gutter-md py-3 flex items-center gap-gutter-sm font-label text-label-sm">
          <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* STEP 1: Entity & File */}
      {step === 1 && (
        <Card className="flex flex-col gap-gutter-md">
          <div>
            <h2 className="font-headline text-headline-md text-on-surface">
              Importar desde archivo CSV o Excel
            </h2>
            <p className="font-body text-body-md text-on-surface-variant">
              Compatible con exportaciones <code>.xlsx</code>, <code>.xls</code> y{' '}
              <code>.csv</code> (por ejemplo, de Eleventa). Se crea un respaldo automático antes de
              importar.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-gutter-md">
            <button
              type="button"
              onClick={() => setEntity('productos')}
              className={`p-gutter-md rounded border-2 text-left transition-colors ${
                entity === 'productos'
                  ? 'border-primary bg-primary-container/30'
                  : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low'
              }`}
            >
              <p className="font-title text-title-md text-on-surface">Productos</p>
              <p className="font-body text-body-md text-on-surface-variant">
                Catálogo, precios, costos, existencia inicial y categorías automáticas.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setEntity('clientes')}
              className={`p-gutter-md rounded border-2 text-left transition-colors ${
                entity === 'clientes'
                  ? 'border-primary bg-primary-container/30'
                  : 'border-outline-variant bg-surface-container-lowest hover:bg-surface-container-low'
              }`}
            >
              <p className="font-title text-title-md text-on-surface">Clientes (Crédito)</p>
              <p className="font-body text-body-md text-on-surface-variant">
                Nombre, teléfono, límite de crédito y saldo inicial (registra movimiento{' '}
                <code>ajuste</code>).
              </p>
            </button>
          </div>

          <label className="border-2 border-dashed border-outline-variant hover:border-primary rounded-lg p-gutter-xl flex flex-col items-center justify-center gap-gutter-sm cursor-pointer bg-surface-container-low/40">
            <Upload className="w-8 h-8 text-primary" aria-hidden="true" />
            <span className="font-title text-title-md text-on-surface">
              {busy ? 'Leyendo archivo...' : 'Selecciona un archivo .xlsx, .xls o .csv'}
            </span>
            <span className="font-label text-label-sm text-on-surface-variant">
              Sin límites de acentos ni codificación (UTF-8 / Windows-1252)
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="sr-only"
              disabled={busy}
              onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
            />
          </label>
        </Card>
      )}

      {/* STEP 2: Column Mapping */}
      {step === 2 && parsed && (
        <Card className="flex flex-col gap-gutter-md">
          <div className="flex items-center justify-between flex-wrap gap-gutter-sm border-b border-outline-variant pb-gutter-sm">
            <div className="flex items-center gap-gutter-sm">
              <FileSpreadsheet className="w-6 h-6 text-primary" aria-hidden="true" />
              <div>
                <h2 className="font-headline text-headline-md text-on-surface">
                  Mapeo de columnas — {parsed.filename}
                </h2>
                <p className="font-label text-label-sm text-on-surface-variant tabular-nums">
                  {parsed.totalRows} filas detectadas · {parsed.headers.length} columnas
                </p>
              </div>
            </div>

            {presets.length > 0 && (
              <div className="flex items-center gap-gutter-xs flex-wrap">
                <span className="font-label text-label-sm text-on-surface-variant">Perfiles:</span>
                {presets.map((p) => (
                  <div key={p.id} className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setMapping(p.mapping)}
                      className="px-2.5 py-1 rounded-sm bg-surface-container-low border border-outline-variant text-label-sm font-label hover:bg-primary-container"
                    >
                      {p.name}
                    </button>
                    <button
                      type="button"
                      aria-label={`Eliminar perfil ${p.name}`}
                      onClick={() => deletePresetMut.mutate(p.id)}
                      className="p-1 text-on-surface-variant hover:text-error"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter-sm">
            {fields.map((field) => (
              <label key={field.key} className="flex flex-col gap-gutter-xs">
                <span className="font-label text-label-md text-on-surface">
                  {field.label}{' '}
                  {field.required && <span className="text-error">*</span>}
                </span>
                <select
                  value={mapping[field.key] ?? ''}
                  onChange={(e) =>
                    setMapping((m) => ({
                      ...m,
                      [field.key]: e.target.value || null,
                    }))
                  }
                  className="min-h-[44px] px-3 rounded border border-outline-variant text-body-md bg-surface-container-lowest focus:border-primary focus:outline-none"
                >
                  <option value="">— No importar —</option>
                  {parsed.headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          <div className="flex items-center gap-gutter-sm pt-gutter-sm border-t border-outline-variant flex-wrap">
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              placeholder="Guardar mapeo como perfil (ej. Eleventa)"
              className="min-h-[40px] px-3 rounded border border-outline-variant text-body-md w-72 focus:border-primary focus:outline-none"
            />
            <Button
              variant="secondary"
              disabled={!presetName.trim() || savePresetMut.isPending}
              onClick={() => savePresetMut.mutate()}
              className="min-h-[40px] py-1.5"
            >
              <Save className="w-4 h-4" aria-hidden="true" />
              Guardar perfil
            </Button>
            <div className="flex-1" />
            <Button variant="secondary" onClick={resetWizard}>
              Cancelar
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void handlePreview()}>
              {busy ? 'Validando...' : 'Ver vista previa'}
            </Button>
          </div>
        </Card>
      )}

      {/* STEP 3: Preview (first 50 rows) */}
      {step === 3 && preview && (
        <Card className="flex flex-col gap-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
            <h2 className="font-headline text-headline-md text-on-surface">
              Vista previa (primeras {preview.rows.length} de {preview.totalRows} filas)
            </h2>
            <div className="flex items-center gap-gutter-xs tabular-nums">
              <Badge variant="success">{preview.validCount} válidas</Badge>
              <Badge variant="warning">{preview.duplicateCount} duplicadas</Badge>
              <Badge variant="warning">{preview.warningCount} avisos</Badge>
              <Badge variant={preview.errorCount > 0 ? 'error' : 'neutral'}>
                {preview.errorCount} errores
              </Badge>
            </div>
          </div>

          <div className="max-h-[380px] overflow-auto border border-outline-variant rounded">
            <table className="w-full text-left border-collapse text-label-sm">
              <thead className="sticky top-0 bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-3 py-2">Fila</th>
                  {entity === 'productos' ? (
                    <>
                      <th className="px-3 py-2">Código</th>
                      <th className="px-3 py-2">Nombre</th>
                      <th className="px-3 py-2 text-right">Precio</th>
                      <th className="px-3 py-2 text-right">Existencia</th>
                    </>
                  ) : (
                    <>
                      <th className="px-3 py-2">Cliente</th>
                      <th className="px-3 py-2">Teléfono</th>
                      <th className="px-3 py-2 text-right">Saldo inicial</th>
                    </>
                  )}
                  <th className="px-3 py-2">Estado / Observaciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant">
                {preview.rows.map((row) => (
                  <tr
                    key={row.rowNumber}
                    className={
                      row.errors.length > 0
                        ? 'bg-error-container/30'
                        : row.warnings.length > 0 || row.isDuplicate
                          ? 'bg-warning-container/25'
                          : ''
                    }
                  >
                    <td className="px-3 py-2 tabular-nums text-on-surface-variant">
                      {row.rowNumber}
                    </td>
                    {entity === 'productos' ? (
                      <>
                        <td className="px-3 py-2 tabular-nums">
                          {String(row.normalized.barcode ?? '')}
                        </td>
                        <td className="px-3 py-2">{String(row.normalized.name ?? '')}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatMoney(Number(row.normalized.priceCents ?? 0))}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatQuantity(
                            Number(row.normalized.stockMilli ?? 0),
                            (row.normalized.unit as 'pieza' | 'kg' | 'litro') ?? 'pieza',
                          )}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-3 py-2">{String(row.normalized.name ?? '')}</td>
                        <td className="px-3 py-2 tabular-nums">
                          {String(row.normalized.phone ?? '—')}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatMoney(Number(row.normalized.balanceCents ?? 0))}
                        </td>
                      </>
                    )}
                    <td className="px-3 py-2">
                      {row.errors.length > 0 ? (
                        <span className="text-on-error-container font-semibold">
                          Error: {row.errors.join('; ')}
                        </span>
                      ) : row.isDuplicate ? (
                        <span className="text-on-warning-container">Duplicado</span>
                      ) : row.warnings.length > 0 ? (
                        <span className="text-on-warning-container">
                          {row.warnings.join('; ')}
                        </span>
                      ) : (
                        <span className="text-on-success-container">OK</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-between pt-gutter-sm border-t border-outline-variant">
            <Button variant="secondary" onClick={() => setStep(2)}>
              Volver al mapeo
            </Button>
            <Button variant="primary" onClick={() => setStep(4)}>
              Continuar
            </Button>
          </div>
        </Card>
      )}

      {/* STEP 4: Duplicate policy & confirm */}
      {step === 4 && preview && (
        <Card className="flex flex-col gap-gutter-md">
          <h2 className="font-headline text-headline-md text-on-surface">
            ¿Qué hacer con registros duplicados?
          </h2>
          <p className="font-body text-body-md text-on-surface-variant">
            Se encontraron <strong>{preview.duplicateCount}</strong> filas duplicadas (por código de
            barras o cliente).
          </p>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter-sm">
            {[
              {
                id: 'skip' as const,
                title: 'Omitir',
                desc: 'Conserva los registros existentes sin cambios.',
              },
              {
                id: 'update' as const,
                title: 'Actualizar',
                desc: 'Sobrescribe los datos existentes con los del archivo.',
              },
              {
                id: 'create_new' as const,
                title: 'Crear nuevo',
                desc: 'Inserta un registro nuevo agregando un sufijo al código.',
              },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPolicy(opt.id)}
                className={`p-gutter-md rounded border-2 text-left transition-colors ${
                  policy === opt.id
                    ? 'border-primary bg-primary-container/30'
                    : 'border-outline-variant hover:bg-surface-container-low'
                }`}
              >
                <p className="font-title text-title-md text-on-surface">{opt.title}</p>
                <p className="font-body text-body-md text-on-surface-variant">{opt.desc}</p>
              </button>
            ))}
          </div>

          <div className="flex justify-between pt-gutter-sm border-t border-outline-variant">
            <Button variant="secondary" onClick={() => setStep(3)}>
              Volver
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void handleExecute()}>
              {busy ? 'Importando en transacción...' : 'Confirmar e importar'}
            </Button>
          </div>
        </Card>
      )}

      {/* STEP 5: Result Report */}
      {step === 5 && result && (
        <Card className="flex flex-col gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <CheckCircle2 className="w-7 h-7 text-success" aria-hidden="true" />
            <div>
              <h2 className="font-headline text-headline-md text-on-surface">
                Importación completada
              </h2>
              <p className="font-label text-label-sm text-on-surface-variant">
                Archivo: {result.filename}
                {result.backupPath ? ' · Respaldo previo guardado automáticamente' : ''}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-gutter-sm tabular-nums">
            <div className="p-gutter-md rounded bg-success-container text-on-success-container">
              <p className="font-label text-label-sm">Creados</p>
              <p className="font-display text-display-md">{result.createdCount}</p>
            </div>
            <div className="p-gutter-md rounded bg-primary-container text-on-primary-container">
              <p className="font-label text-label-sm">Actualizados</p>
              <p className="font-display text-display-md">{result.updatedCount}</p>
            </div>
            <div className="p-gutter-md rounded bg-surface-container-low text-on-surface">
              <p className="font-label text-label-sm">Omitidos</p>
              <p className="font-display text-display-md">{result.skippedCount}</p>
            </div>
            <div className="p-gutter-md rounded bg-error-container text-on-error-container">
              <p className="font-label text-label-sm">Errores</p>
              <p className="font-display text-display-md">{result.errorCount}</p>
            </div>
          </div>

          <div className="flex items-center justify-between pt-gutter-sm border-t border-outline-variant">
            <Button
              variant="secondary"
              onClick={async () => {
                const blob = await getApiClient().downloadImportReportCsv(result.id);
                downloadBlob(blob, `reporte-importacion-${result.id.slice(0, 8)}.csv`);
              }}
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Exportar reporte CSV
            </Button>
            <Button variant="primary" onClick={resetWizard}>
              Nueva importación
            </Button>
          </div>
        </Card>
      )}

      {/* Recent Import History */}
      {batches.length > 0 && (
        <Card className="flex flex-col gap-gutter-sm">
          <h3 className="font-title text-title-md text-on-surface">Importaciones recientes</h3>
          <div className="overflow-auto border border-outline-variant rounded">
            <table className="w-full text-left border-collapse text-label-sm">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-3 py-2">Archivo</th>
                  <th className="px-3 py-2">Entidad</th>
                  <th className="px-3 py-2 text-right">Creados</th>
                  <th className="px-3 py-2 text-right">Actualizados</th>
                  <th className="px-3 py-2 text-right">Omitidos</th>
                  <th className="px-3 py-2 text-right">Errores</th>
                  <th className="px-3 py-2 text-center">Reporte</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant tabular-nums">
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-3 py-2">{b.filename}</td>
                    <td className="px-3 py-2 capitalize">{b.entity}</td>
                    <td className="px-3 py-2 text-right">{b.createdCount}</td>
                    <td className="px-3 py-2 text-right">{b.updatedCount}</td>
                    <td className="px-3 py-2 text-right">{b.skippedCount}</td>
                    <td className="px-3 py-2 text-right">{b.errorCount}</td>
                    <td className="px-3 py-2 text-center">
                      <button
                        type="button"
                        onClick={async () => {
                          const blob = await getApiClient().downloadImportReportCsv(b.id);
                          downloadBlob(blob, `reporte-importacion-${b.id.slice(0, 8)}.csv`);
                        }}
                        className="text-primary hover:underline font-semibold"
                      >
                        CSV
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
