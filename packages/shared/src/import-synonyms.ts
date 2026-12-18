export type ImportEntity = 'productos' | 'clientes' | 'ventas';

export function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export const IMPORT_SYNONYMS: Record<ImportEntity, Record<string, string[]>> = {
  productos: {
    barcode: ['codigo', 'codigo de barras', 'clave', 'sku', 'barras', 'ean', 'upc', 'id'],
    name: ['descripcion', 'producto', 'nombre', 'articulo', 'item'],
    price: ['precio venta', 'precio', 'p venta', 'precio publico', 'venta', 'pvp'],
    cost: ['costo', 'precio costo', 'p costo', 'precio compra', 'p compra', 'compra'],
    stock: ['existencia', 'existencias', 'stock', 'inventario', 'cantidad', 'cant'],
    minStock: ['minimo', 'min', 'stock minimo', 'reorden', 'inv minimo'],
    category: ['departamento', 'categoria', 'linea', 'grupo', 'familia', 'depto'],
    unit: ['unidad', 'u m', 'um', 'medida', 'tipo venta', 'venta por'],
  },
  clientes: {
    name: ['nombre', 'cliente', 'nombre completo', 'razon social'],
    phone: ['telefono', 'tel', 'celular', 'cel', 'whatsapp'],
    address: ['direccion', 'domicilio', 'calle', 'referencia'],
    creditLimit: ['limite', 'limite credito', 'limite de credito', 'credito'],
    balance: ['saldo', 'adeudo', 'saldo actual', 'balance', 'deuda'],
  },
  ventas: {
    folio: ['folio', 'ticket', 'nota', 'numero'],
    createdAt: ['fecha', 'fecha venta', 'created at'],
    barcode: ['codigo', 'clave', 'sku'],
    productName: ['descripcion', 'producto', 'nombre', 'articulo'],
    quantity: ['cantidad', 'cant', 'qty'],
    unitPrice: ['precio', 'precio unitario', 'p venta'],
    total: ['total', 'importe', 'subtotal'],
    paymentMethod: ['metodo', 'forma pago', 'pago', 'tipo pago'],
  },
};

export function suggestColumnMapping(
  entity: ImportEntity,
  headers: string[],
): Record<string, string | null> {
  const dict = IMPORT_SYNONYMS[entity];
  const normalizedHeaders = headers.map((h) => ({ raw: h, norm: normalizeHeader(h) }));
  const mapping: Record<string, string | null> = {};
  const used = new Set<string>();

  for (const [field, synonyms] of Object.entries(dict)) {
    // Exact normalized match first
    const exact = normalizedHeaders.find(
      (h) => !used.has(h.raw) && synonyms.includes(h.norm),
    );
    if (exact) {
      mapping[field] = exact.raw;
      used.add(exact.raw);
      continue;
    }
    // Partial contains match fallback
    const partial = normalizedHeaders.find(
      (h) => !used.has(h.raw) && synonyms.some((syn) => h.norm.includes(syn)),
    );
    if (partial) {
      mapping[field] = partial.raw;
      used.add(partial.raw);
    } else {
      mapping[field] = null;
    }
  }

  return mapping;
}
