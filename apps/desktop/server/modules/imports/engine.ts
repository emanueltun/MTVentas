import type Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import {
  normalizeUnit,
  parseMoneyToCents,
  parseQuantityToMilli,
  suggestColumnMapping,
  type ImportBatch,
  type ImportEntity,
  type ImportMapping,
  type ImportPolicy,
  type ImportPreviewResponse,
  type ImportPreviewRow,
  type ImportRowIssue,
  type ProductUnit,
} from '@mtventas/shared';
import { resolveActiveActor } from '../../lib/actor.js';

export interface ParsedSpreadsheet {
  uploadId: string;
  filename: string;
  entity: ImportEntity;
  headers: string[];
  rows: Array<Record<string, string>>;
  createdAt: number;
}

const MAX_PREVIEW_ROWS = 50;
const UPLOAD_TTL_MS = 30 * 60 * 1000;
const uploadCache = new Map<string, ParsedSpreadsheet>();

function pruneUploads(): void {
  const cutoff = Date.now() - UPLOAD_TTL_MS;
  for (const [id, entry] of uploadCache.entries()) {
    if (entry.createdAt < cutoff) uploadCache.delete(id);
  }
}

export function getCachedUpload(uploadId: string): ParsedSpreadsheet | undefined {
  pruneUploads();
  return uploadCache.get(uploadId);
}

/**
 * Decodes a CSV buffer as UTF-8 if valid, falling back to Windows-1252 / Latin-1
 * so accented Mexican POS exports (Eleventa, etc.) always preserve ñ and accents.
 */
function decodeCsvBuffer(buf: Buffer): string {
  // Strip UTF-8 BOM if present
  const content =
    buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
      ? buf.subarray(3)
      : buf;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    return new TextDecoder('latin1').decode(content);
  }
}

export function parseSpreadsheetBuffer(
  entity: ImportEntity,
  filename: string,
  buffer: Buffer,
): ParsedSpreadsheet {
  pruneUploads();
  if (!buffer || buffer.length === 0) {
    throw Object.assign(new Error('El archivo está vacío'), {
      statusCode: 400,
      code: 'EMPTY_FILE',
    });
  }

  const ext = path.extname(filename).toLowerCase();
  if (!['.csv', '.xlsx', '.xls'].includes(ext)) {
    throw Object.assign(
      new Error('Formato no compatible. Usa archivos .xlsx, .xls o .csv'),
      { statusCode: 400, code: 'UNSUPPORTED_FORMAT' },
    );
  }

  let workbook: XLSX.WorkBook;
  try {
    if (ext === '.csv') {
      const text = decodeCsvBuffer(buffer);
      workbook = XLSX.read(text, { type: 'string', raw: true });
    } else {
      workbook = XLSX.read(buffer, { type: 'buffer', raw: true });
    }
  } catch {
    throw Object.assign(
      new Error('El archivo está dañado o no se pudo leer correctamente'),
      { statusCode: 400, code: 'MALFORMED_FILE' },
    );
  }

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw Object.assign(new Error('El archivo no contiene hojas de datos'), {
      statusCode: 400,
      code: 'EMPTY_WORKBOOK',
    });
  }
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) {
    throw Object.assign(new Error('La hoja principal no contiene datos'), {
      statusCode: 400,
      code: 'EMPTY_SHEET',
    });
  }

  const matrix = XLSX.utils.sheet_to_json<Array<string | number | boolean | null>>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  if (matrix.length < 2) {
    throw Object.assign(
      new Error('El archivo debe incluir una fila de encabezados y al menos una fila de datos'),
      { statusCode: 400, code: 'NO_DATA_ROWS' },
    );
  }

  const rawHeaders = matrix[0] ?? [];
  const headers: string[] = rawHeaders.map((h, i) => {
    const label = String(h ?? '').trim();
    return label || `Columna_${i + 1}`;
  });

  const rows: Array<Record<string, string>> = [];
  for (let i = 1; i < matrix.length; i++) {
    const line = matrix[i];
    if (!line) continue;
    const record: Record<string, string> = {};
    let hasAnyValue = false;
    for (let c = 0; c < headers.length; c++) {
      const key = headers[c]!;
      const value = String(line[c] ?? '').trim();
      if (value) hasAnyValue = true;
      record[key] = value;
    }
    if (hasAnyValue) {
      rows.push(record);
    }
  }

  const parsed: ParsedSpreadsheet = {
    uploadId: crypto.randomUUID(),
    filename,
    entity,
    headers,
    rows,
    createdAt: Date.now(),
  };
  uploadCache.set(parsed.uploadId, parsed);
  return parsed;
}

export function getSuggestedMappingForUpload(parsed: ParsedSpreadsheet): ImportMapping {
  return suggestColumnMapping(parsed.entity, parsed.headers);
}

interface NormalizedProduct {
  barcode: string;
  name: string;
  categoryName: string | null;
  unit: ProductUnit;
  priceCents: number;
  costCents: number;
  stockMilli: number;
  minStockMilli: number;
}

interface NormalizedCustomer {
  name: string;
  phone: string | null;
  address: string | null;
  creditLimitCents: number;
  balanceCents: number;
}

function pickValue(raw: Record<string, string>, mapping: ImportMapping, field: string): string {
  const col = mapping[field];
  if (!col) return '';
  return (raw[col] ?? '').trim();
}

function normalizeProductRow(
  raw: Record<string, string>,
  mapping: ImportMapping,
): { data: NormalizedProduct; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  const barcode = pickValue(raw, mapping, 'barcode');
  const name = pickValue(raw, mapping, 'name');
  const priceStr = pickValue(raw, mapping, 'price');
  const costStr = pickValue(raw, mapping, 'cost');
  const stockStr = pickValue(raw, mapping, 'stock');
  const minStockStr = pickValue(raw, mapping, 'minStock');
  const categoryName = pickValue(raw, mapping, 'category') || null;
  const unitStr = pickValue(raw, mapping, 'unit');

  if (!barcode) errors.push('Código de barras vacío');
  if (!name) errors.push('Descripción / nombre vacío');

  const priceCents = parseMoneyToCents(priceStr);
  if (priceCents === null || priceCents < 0) {
    errors.push(`Precio inválido: "${priceStr}"`);
  }

  let costCents = 0;
  if (costStr) {
    const parsedCost = parseMoneyToCents(costStr);
    if (parsedCost === null || parsedCost < 0) {
      warnings.push(`Costo inválido ("${costStr}"), se guardará como $ 0.00`);
    } else {
      costCents = parsedCost;
    }
  } else {
    warnings.push('Sin costo especificado ($ 0.00)');
  }

  let stockMilli = 0;
  if (stockStr) {
    const parsedStock = parseQuantityToMilli(stockStr);
    if (parsedStock === null) {
      warnings.push(`Existencia inválida ("${stockStr}"), se guardará como 0`);
    } else {
      stockMilli = parsedStock;
    }
  }

  let minStockMilli = 0;
  if (minStockStr) {
    const parsedMin = parseQuantityToMilli(minStockStr);
    if (parsedMin === null || parsedMin < 0) {
      warnings.push(`Mínimo inválido ("${minStockStr}"), se guardará como 0`);
    } else {
      minStockMilli = parsedMin;
    }
  }

  const unitRes = normalizeUnit(unitStr);
  if (unitStr && !unitRes.recognized) {
    warnings.push(`Unidad "${unitStr}" no reconocida, se asignó "pieza"`);
  }

  return {
    data: {
      barcode,
      name,
      categoryName,
      unit: unitRes.unit,
      priceCents: priceCents ?? 0,
      costCents,
      stockMilli,
      minStockMilli,
    },
    errors,
    warnings,
  };
}

function normalizeCustomerRow(
  raw: Record<string, string>,
  mapping: ImportMapping,
): { data: NormalizedCustomer; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  const name = pickValue(raw, mapping, 'name');
  const phone = pickValue(raw, mapping, 'phone') || null;
  const address = pickValue(raw, mapping, 'address') || null;
  const limitStr = pickValue(raw, mapping, 'creditLimit');
  const balanceStr = pickValue(raw, mapping, 'balance');

  if (!name) errors.push('Nombre del cliente vacío');

  let creditLimitCents = 0;
  if (limitStr) {
    const parsedLimit = parseMoneyToCents(limitStr);
    if (parsedLimit === null || parsedLimit < 0) {
      errors.push(`Límite de crédito inválido: "${limitStr}"`);
    } else {
      creditLimitCents = parsedLimit;
    }
  }

  let balanceCents = 0;
  if (balanceStr) {
    const parsedBal = parseMoneyToCents(balanceStr);
    if (parsedBal === null) {
      errors.push(`Saldo inválido: "${balanceStr}"`);
    } else {
      balanceCents = parsedBal;
      if (balanceCents > creditLimitCents && creditLimitCents > 0) {
        warnings.push('Saldo inicial mayor al límite de crédito');
      }
    }
  }

  return {
    data: { name, phone, address, creditLimitCents, balanceCents },
    errors,
    warnings,
  };
}

export function previewImport(
  db: Database.Database,
  parsed: ParsedSpreadsheet,
  mapping: ImportMapping,
): ImportPreviewResponse {
  if (parsed.entity === 'ventas') {
    throw Object.assign(
      new Error('La importación de historial de ventas estará disponible en v1.1'),
      { statusCode: 400, code: 'ENTITY_DEFERRED' },
    );
  }

  const existingBarcodes = new Set<string>();
  const existingCustomerKeys = new Set<string>();

  if (parsed.entity === 'productos') {
    const rows = db.prepare('SELECT barcode FROM products').all() as Array<{ barcode: string }>;
    for (const r of rows) existingBarcodes.add(r.barcode);
  } else if (parsed.entity === 'clientes') {
    const rows = db.prepare('SELECT name, phone FROM customers').all() as Array<{
      name: string;
      phone: string | null;
    }>;
    for (const r of rows) {
      existingCustomerKeys.add(`${r.name.toLowerCase()}|${(r.phone ?? '').trim()}`);
    }
  }

  const seenInFile = new Set<string>();
  let validCount = 0;
  let errorCount = 0;
  let warningCount = 0;
  let duplicateCount = 0;
  const previewRows: ImportPreviewRow[] = [];

  for (let i = 0; i < parsed.rows.length; i++) {
    const raw = parsed.rows[i]!;
    const rowNumber = i + 2; // 1-based Excel row number (header is row 1)

    if (parsed.entity === 'productos') {
      const { data, errors, warnings } = normalizeProductRow(raw, mapping);
      const isDuplicate =
        Boolean(data.barcode) &&
        (existingBarcodes.has(data.barcode) || seenInFile.has(data.barcode));
      if (data.barcode) seenInFile.add(data.barcode);
      if (isDuplicate) duplicateCount++;
      if (errors.length > 0) errorCount++;
      else validCount++;
      if (warnings.length > 0) warningCount++;

      if (previewRows.length < MAX_PREVIEW_ROWS) {
        previewRows.push({
          rowNumber,
          raw,
          normalized: data as unknown as Record<string, unknown>,
          errors,
          warnings,
          isDuplicate,
        });
      }
    } else {
      const { data, errors, warnings } = normalizeCustomerRow(raw, mapping);
      const key = `${data.name.toLowerCase()}|${(data.phone ?? '').trim()}`;
      const isDuplicate =
        Boolean(data.name) && (existingCustomerKeys.has(key) || seenInFile.has(key));
      if (data.name) seenInFile.add(key);
      if (isDuplicate) duplicateCount++;
      if (errors.length > 0) errorCount++;
      else validCount++;
      if (warnings.length > 0) warningCount++;

      if (previewRows.length < MAX_PREVIEW_ROWS) {
        previewRows.push({
          rowNumber,
          raw,
          normalized: data as unknown as Record<string, unknown>,
          errors,
          warnings,
          isDuplicate,
        });
      }
    }
  }

  return {
    totalRows: parsed.rows.length,
    validCount,
    errorCount,
    warningCount,
    duplicateCount,
    rows: previewRows,
  };
}

export async function createPreImportBackup(
  db: Database.Database,
  backupsDir: string | null,
): Promise<string | null> {
  if (!backupsDir) return null;
  if (db.memory) return null;

  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destPath = path.join(backupsDir, `pre-import-${stamp}.db`);
  await db.backup(destPath);
  return destPath;
}

export async function executeImport(
  db: Database.Database,
  parsed: ParsedSpreadsheet,
  mapping: ImportMapping,
  policy: ImportPolicy,
  backupsDir: string | null,
): Promise<ImportBatch> {
  if (parsed.entity === 'ventas') {
    throw Object.assign(
      new Error('La importación de historial de ventas estará disponible en v1.1'),
      { statusCode: 400, code: 'ENTITY_DEFERRED' },
    );
  }

  const actor = resolveActiveActor(db);
  const backupPath = await createPreImportBackup(db, backupsDir);
  const batchId = crypto.randomUUID();
  const now = new Date().toISOString();

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  const errors: ImportRowIssue[] = [];

  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO import_batches (
         id, entity, filename, policy, backup_path,
         created_count, updated_count, skipped_count, error_count,
         errors_json, user_id, created_at
       ) VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0, '[]', ?, ?)`,
    ).run(batchId, parsed.entity, parsed.filename, policy, backupPath, actor.userId, now);

    const insertBatchItem = db.prepare(
      `INSERT INTO import_batch_items (id, batch_id, entity, entity_id, action, previous_snapshot_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );

    if (parsed.entity === 'productos') {
      const categoryCache = new Map<string, string>();
      for (const c of db.prepare('SELECT id, name FROM categories').all() as Array<{
        id: string;
        name: string;
      }>) {
        categoryCache.set(c.name.toLowerCase(), c.id);
      }

      const insertCategory = db.prepare(
        'INSERT INTO categories (id, name, color, created_at) VALUES (?, ?, NULL, ?)',
      );
      const findByBarcode = db.prepare('SELECT * FROM products WHERE barcode = ?');
      const insertProduct = db.prepare(
        `INSERT INTO products (
           id, barcode, name, category_id, unit, price_cents, cost_cents,
           stock_milli, min_stock_milli, active, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      );
      const updateProduct = db.prepare(
        `UPDATE products
         SET name = ?, category_id = ?, unit = ?, price_cents = ?, cost_cents = ?,
             stock_milli = ?, min_stock_milli = ?, active = 1, updated_at = ?
         WHERE id = ?`,
      );
      const insertInvMov = db.prepare(
        `INSERT INTO inventory_movements (
           id, product_id, type, quantity_milli, stock_after_milli,
           reason, user_id, terminal_id, import_batch_id, created_at
         ) VALUES (?, ?, 'entrada', ?, ?, 'Inventario inicial (importación)', ?, ?, ?, ?)`,
      );

      for (let i = 0; i < parsed.rows.length; i++) {
        const raw = parsed.rows[i]!;
        const rowNumber = i + 2;
        const { data, errors: rowErrors } = normalizeProductRow(raw, mapping);

        if (rowErrors.length > 0) {
          errors.push({
            rowNumber,
            identifier: data.barcode || data.name || undefined,
            message: rowErrors.join('; '),
          });
          continue;
        }

        let categoryId: string | null = null;
        if (data.categoryName) {
          const key = data.categoryName.toLowerCase();
          const cached = categoryCache.get(key);
          if (cached) {
            categoryId = cached;
          } else {
            categoryId = crypto.randomUUID();
            insertCategory.run(categoryId, data.categoryName, now);
            categoryCache.set(key, categoryId);
          }
        }

        const existing = findByBarcode.get(data.barcode) as
          | {
              id: string;
              barcode: string;
              name: string;
              category_id: string | null;
              unit: string;
              price_cents: number;
              cost_cents: number;
              stock_milli: number;
              min_stock_milli: number;
              active: number;
            }
          | undefined;

        if (existing) {
          if (policy === 'skip') {
            skippedCount++;
            continue;
          }
          if (policy === 'update') {
            updateProduct.run(
              data.name,
              categoryId,
              data.unit,
              data.priceCents,
              data.costCents,
              data.stockMilli,
              data.minStockMilli,
              now,
              existing.id,
            );
            insertBatchItem.run(
              crypto.randomUUID(),
              batchId,
              'productos',
              existing.id,
              'updated',
              JSON.stringify(existing),
            );
            updatedCount++;
            continue;
          }
          // policy === 'create_new': append unique suffix to barcode
          let suffix = 1;
          let candidate = `${data.barcode}-${suffix}`;
          while (findByBarcode.get(candidate)) {
            suffix++;
            candidate = `${data.barcode}-${suffix}`;
          }
          const newId = crypto.randomUUID();
          insertProduct.run(
            newId,
            candidate,
            data.name,
            categoryId,
            data.unit,
            data.priceCents,
            data.costCents,
            data.stockMilli,
            data.minStockMilli,
            now,
            now,
          );
          if (data.stockMilli !== 0) {
            insertInvMov.run(
              crypto.randomUUID(),
              newId,
              data.stockMilli,
              data.stockMilli,
              actor.userId,
              actor.terminalId,
              batchId,
              now,
            );
          }
          insertBatchItem.run(crypto.randomUUID(), batchId, 'productos', newId, 'created', null);
          createdCount++;
          continue;
        }

        const newId = crypto.randomUUID();
        insertProduct.run(
          newId,
          data.barcode,
          data.name,
          categoryId,
          data.unit,
          data.priceCents,
          data.costCents,
          data.stockMilli,
          data.minStockMilli,
          now,
          now,
        );
        if (data.stockMilli !== 0) {
          insertInvMov.run(
            crypto.randomUUID(),
            newId,
            data.stockMilli,
            data.stockMilli,
            actor.userId,
            actor.terminalId,
            batchId,
            now,
          );
        }
        insertBatchItem.run(crypto.randomUUID(), batchId, 'productos', newId, 'created', null);
        createdCount++;
      }
    } else if (parsed.entity === 'clientes') {
      const findCustomer = db.prepare(
        "SELECT * FROM customers WHERE LOWER(name) = LOWER(?) AND COALESCE(phone, '') = COALESCE(?, '')",
      );
      const insertCustomer = db.prepare(
        `INSERT INTO customers (
           id, name, phone, address, credit_limit_cents, balance_cents, active, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      );
      const updateCustomer = db.prepare(
        `UPDATE customers
         SET phone = ?, address = ?, credit_limit_cents = ?, active = 1, updated_at = ?
         WHERE id = ?`,
      );
      const insertCustomerMov = db.prepare(
        `INSERT INTO customer_movements (
           id, customer_id, type, amount_cents, payment_method, sale_id,
           cash_session_id, override_by_user_id, note, user_id, terminal_id,
           import_batch_id, created_at
         ) VALUES (?, ?, 'ajuste', ?, NULL, NULL, NULL, NULL, 'Saldo inicial (importación)', ?, ?, ?, ?)`,
      );

      for (let i = 0; i < parsed.rows.length; i++) {
        const raw = parsed.rows[i]!;
        const rowNumber = i + 2;
        const { data, errors: rowErrors } = normalizeCustomerRow(raw, mapping);

        if (rowErrors.length > 0) {
          errors.push({
            rowNumber,
            identifier: data.name || undefined,
            message: rowErrors.join('; '),
          });
          continue;
        }

        const existing = findCustomer.get(data.name, data.phone) as
          | {
              id: string;
              name: string;
              phone: string | null;
              address: string | null;
              credit_limit_cents: number;
              balance_cents: number;
            }
          | undefined;

        if (existing) {
          if (policy === 'skip') {
            skippedCount++;
            continue;
          }
          if (policy === 'update') {
            updateCustomer.run(
              data.phone,
              data.address,
              data.creditLimitCents,
              now,
              existing.id,
            );
            insertBatchItem.run(
              crypto.randomUUID(),
              batchId,
              'clientes',
              existing.id,
              'updated',
              JSON.stringify(existing),
            );
            updatedCount++;
            continue;
          }
        }

        const newId = crypto.randomUUID();
        insertCustomer.run(
          newId,
          data.name,
          data.phone,
          data.address,
          data.creditLimitCents,
          data.balanceCents,
          now,
          now,
        );
        if (data.balanceCents !== 0) {
          insertCustomerMov.run(
            crypto.randomUUID(),
            newId,
            data.balanceCents,
            actor.userId,
            actor.terminalId,
            batchId,
            now,
          );
        }
        insertBatchItem.run(crypto.randomUUID(), batchId, 'clientes', newId, 'created', null);
        createdCount++;
      }
    }

    db.prepare(
      `UPDATE import_batches
       SET created_count = ?, updated_count = ?, skipped_count = ?, error_count = ?, errors_json = ?
       WHERE id = ?`,
    ).run(
      createdCount,
      updatedCount,
      skippedCount,
      errors.length,
      JSON.stringify(errors.slice(0, 5000)),
      batchId,
    );

    db.prepare(
      `INSERT INTO audit_log (id, action, entity_type, entity_id, user_id, terminal_id, payload_json, created_at)
       VALUES (?, 'import.executed', 'import_batch', ?, ?, ?, ?, ?)`,
    ).run(
      crypto.randomUUID(),
      batchId,
      actor.userId,
      actor.terminalId,
      JSON.stringify({
        entity: parsed.entity,
        filename: parsed.filename,
        policy,
        createdCount,
        updatedCount,
        skippedCount,
        errorCount: errors.length,
      }),
      now,
    );
  });

  tx.immediate();
  uploadCache.delete(parsed.uploadId);

  return {
    id: batchId,
    entity: parsed.entity,
    filename: parsed.filename,
    policy,
    backupPath,
    createdCount,
    updatedCount,
    skippedCount,
    errorCount: errors.length,
    errors,
    createdAt: now,
  };
}

export function buildImportReportCsv(batch: ImportBatch): string {
  const escape = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const lines = [
    ['Fila', 'Identificador', 'Mensaje'].map(escape).join(','),
    ...batch.errors.map((e) =>
      [String(e.rowNumber), e.identifier ?? '', e.message].map(escape).join(','),
    ),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}
