import {
  formatMoney,
  formatQuantity,
  formatTaxRateBps,
  type CashSessionSummary,
  type SaleResponse,
  type StoreProfile,
} from '@mtventas/shared';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapReceiptHtml(bodyHtml: string, paperWidth: '58' | '80'): string {
  const widthMm = paperWidth === '58' ? '54mm' : '76mm';
  return `<!doctype html>
<html lang="es-MX">
<head>
<meta charset="utf-8" />
<style>
  @page { margin: 0; }
  body {
    margin: 0 auto;
    padding: 8px;
    width: ${widthMm};
    font-family: 'Courier New', monospace;
    font-size: 11px;
    line-height: 1.3;
    color: #000;
  }
  .c { text-align: center; }
  .b { font-weight: bold; }
  .sep { border-top: 1px dashed #000; margin: 6px 0; }
  .row { display: flex; justify-content: space-between; gap: 6px; }
</style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

export function buildSaleTicketHtml(sale: SaleResponse, profile: StoreProfile): string {
  const itemsHtml = sale.items
    .map(
      (item) =>
        `<div>${escapeHtml(item.name)}</div>
         <div class="row"><span>${escapeHtml(formatQuantity(item.quantityMilli, item.unit))} x ${escapeHtml(formatMoney(item.unitPriceCents))}</span><span>${escapeHtml(formatMoney(item.lineTotalCents))}</span></div>`,
    )
    .join('');

  const body = `
    <div class="c b">${escapeHtml(profile.storeName || 'MTVentas')}</div>
    ${profile.address ? `<div class="c">${escapeHtml(profile.address)}</div>` : ''}
    ${profile.phone ? `<div class="c">Tel: ${escapeHtml(profile.phone)}</div>` : ''}
    <div class="sep"></div>
    <div>Ticket: ${escapeHtml(sale.folio)}</div>
    <div>Fecha: ${escapeHtml(new Date(sale.createdAt).toLocaleString('es-MX'))}</div>
    <div class="sep"></div>
    ${itemsHtml}
    <div class="sep"></div>
    ${sale.discountCents > 0 ? `<div class="row"><span>Subtotal</span><span>${escapeHtml(formatMoney(sale.subtotalCents))}</span></div><div class="row"><span>Descuento</span><span>${escapeHtml(formatMoney(-sale.discountCents))}</span></div>` : ''}
    ${sale.taxCents > 0 ? `<div class="row"><span>${escapeHtml(profile.taxName || 'IVA')} ${escapeHtml(formatTaxRateBps(sale.taxRateBps))}${sale.taxIncluded ? ' (incl.)' : ''}</span><span>${escapeHtml(formatMoney(sale.taxCents))}</span></div>` : ''}
    <div class="row b"><span>TOTAL</span><span>${escapeHtml(formatMoney(sale.totalCents))}</span></div>
    <div class="row"><span>Pago (${escapeHtml(sale.payment.method)})</span><span>${escapeHtml(formatMoney(sale.payment.receivedCents))}</span></div>
    ${sale.payment.changeCents > 0 ? `<div class="row"><span>Cambio</span><span>${escapeHtml(formatMoney(sale.payment.changeCents))}</span></div>` : ''}
    <div class="sep"></div>
    ${profile.footerText ? `<div class="c">${escapeHtml(profile.footerText)}</div>` : ''}
  `;
  return wrapReceiptHtml(body, profile.paperWidth);
}

export function buildCashCutHtml(
  summary: CashSessionSummary,
  countedCashCents: number,
  profile: StoreProfile,
): string {
  const diff = countedCashCents - summary.expectedCashCents;
  const body = `
    <div class="c b">${escapeHtml(profile.storeName || 'MTVentas')}</div>
    <div class="c b">CORTE DE CAJA</div>
    <div class="sep"></div>
    <div>Caja: ${escapeHtml(summary.session.terminalCode)}</div>
    <div>Cajero: ${escapeHtml(summary.session.userName)}</div>
    <div>Fecha: ${escapeHtml(new Date().toLocaleString('es-MX'))}</div>
    <div class="sep"></div>
    <div class="row"><span>Fondo inicial</span><span>${escapeHtml(formatMoney(summary.session.openingFloatCents))}</span></div>
    <div class="row"><span>Ventas efectivo</span><span>${escapeHtml(formatMoney(summary.cashSalesCents))}</span></div>
    <div class="row"><span>Abonos efectivo</span><span>${escapeHtml(formatMoney(summary.cashAbonosCents))}</span></div>
    <div class="row"><span>Ingresos caja</span><span>${escapeHtml(formatMoney(summary.ingresosCents))}</span></div>
    <div class="row"><span>Retiros caja</span><span>${escapeHtml(formatMoney(-summary.retirosCents))}</span></div>
    <div class="row"><span>Gastos caja</span><span>${escapeHtml(formatMoney(-summary.expensesCents))}</span></div>
    <div class="sep"></div>
    <div class="row b"><span>Efectivo esperado</span><span>${escapeHtml(formatMoney(summary.expectedCashCents))}</span></div>
    <div class="row b"><span>Efectivo contado</span><span>${escapeHtml(formatMoney(countedCashCents))}</span></div>
    <div class="row b"><span>Diferencia</span><span>${escapeHtml(formatMoney(diff))}</span></div>
    <div class="sep"></div>
    <div class="row"><span>Tarjeta / Transf.</span><span>${escapeHtml(formatMoney(summary.cardSalesCents + summary.transferSalesCents))}</span></div>
    <div class="row"><span>Ventas a crédito</span><span>${escapeHtml(formatMoney(summary.fiadoSalesCents))}</span></div>
    <div class="row"><span>Abonos no efectivo</span><span>${escapeHtml(formatMoney(summary.nonCashAbonosCents))}</span></div>
  `;
  return wrapReceiptHtml(body, profile.paperWidth);
}

export async function printReceiptHtmlNonBlocking(html: string): Promise<void> {
  if (!window.mostrador?.printHtml) return;
  try {
    await window.mostrador.printHtml(html);
  } catch {
    // Non-blocking: checkout/close never fails if printer is disconnected
  }
}
