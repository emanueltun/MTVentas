import { formatMoney, formatQuantity, type ProductUnit, type StoreProfile } from '@mtventas/shared';

export interface PrintableTicket {
  folio: string;
  createdAt: string;
  cashierName?: string;
  customerName?: string | null;
  items: Array<{
    name: string;
    quantityMilli: number;
    unit: ProductUnit;
    unitPriceCents: number;
    lineTotalCents: number;
  }>;
  subtotalCents: number;
  discountCents: number;
  totalCents: number;
  paymentMethod: string;
  receivedCents: number;
  changeCents: number;
}

const ESC = 0x1b;
const GS = 0x1d;

// Exact CP850 code points for Spanish/Mexican POS text (ESC t 2)
const CP850_MAP: Record<string, number> = {
  á: 0xa0,
  í: 0xa1,
  ó: 0xa2,
  ú: 0xa3,
  ñ: 0xa4,
  Ñ: 0xa5,
  ª: 0xa6,
  º: 0xa7,
  '¿': 0xa8,
  '¡': 0xad,
  é: 0x82,
  ü: 0x81,
  Ü: 0x9a,
  É: 0x90,
  Á: 0xb5,
  Í: 0xd6,
  Ó: 0xe0,
  Ú: 0xe9,
};

/**
 * Encodes UTF-8 text into CP850 bytes for ESC/POS thermal printers, preserving
 * Spanish accents and ñ/Ñ without ASCII corruption.
 */
export function encodeCp850(text: string): Buffer {
  const bytes: number[] = [];
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0x00 && code <= 0x7f) {
      bytes.push(code);
    } else if (CP850_MAP[ch] !== undefined) {
      bytes.push(CP850_MAP[ch]);
    } else {
      // Strip diacritics for any other accented glyph; replace non-ASCII fallback with '?'
      const ascii = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const fallback = ascii.length === 1 && ascii.charCodeAt(0) <= 0x7f ? ascii.charCodeAt(0) : 0x3f;
      bytes.push(fallback);
    }
  }
  return Buffer.from(bytes);
}

function padRow(left: string, right: string, width: number): string {
  const space = Math.max(1, width - left.length - right.length);
  const clippedLeft =
    left.length + right.length + 1 > width ? left.slice(0, Math.max(0, width - right.length - 1)) : left;
  return `${clippedLeft}${' '.repeat(space)}${right}`;
}

function centerText(text: string, width: number): string {
  const trimmed = text.slice(0, width);
  const pad = Math.max(0, Math.floor((width - trimmed.length) / 2));
  return `${' '.repeat(pad)}${trimmed}`;
}

/**
 * Generates raw ESC/POS bytes for 58mm (32 cols) or 80mm (48 cols) thermal printers.
 * Optionally appends the standard cash-drawer kick pulse (ESC p 0 25 250).
 */
export function buildEscPosTicket(
  ticket: PrintableTicket,
  profile: StoreProfile,
  options?: { kickDrawer?: boolean },
): Buffer {
  const width = profile.paperWidth === '58' ? 32 : 48;
  const sep = '-'.repeat(width);
  const lines: string[] = [];

  lines.push(centerText(profile.storeName, width));
  if (profile.address) lines.push(centerText(profile.address, width));
  if (profile.phone) lines.push(centerText(`Tel: ${profile.phone}`, width));
  lines.push(sep);
  lines.push(`Ticket: ${ticket.folio}`);
  lines.push(`Fecha: ${ticket.createdAt}`);
  if (ticket.cashierName) lines.push(`Cajero: ${ticket.cashierName}`);
  if (ticket.customerName) lines.push(`Cliente: ${ticket.customerName}`);
  lines.push(sep);

  for (const item of ticket.items) {
    lines.push(item.name.slice(0, width));
    const qtyLabel = `${formatQuantity(item.quantityMilli, item.unit)} x ${formatMoney(item.unitPriceCents)}`;
    lines.push(padRow(qtyLabel, formatMoney(item.lineTotalCents), width));
  }

  lines.push(sep);
  if (ticket.discountCents > 0) {
    lines.push(padRow('Subtotal', formatMoney(ticket.subtotalCents), width));
    lines.push(padRow('Descuento', formatMoney(-ticket.discountCents), width));
  }
  lines.push(padRow('TOTAL', formatMoney(ticket.totalCents), width));
  lines.push(padRow(`Pago (${ticket.paymentMethod})`, formatMoney(ticket.receivedCents), width));
  if (ticket.changeCents > 0) {
    lines.push(padRow('Cambio', formatMoney(ticket.changeCents), width));
  }
  lines.push(sep);
  if (profile.footerText) lines.push(centerText(profile.footerText, width));
  lines.push('', '', '');

  const init = Buffer.from([ESC, 0x40]); // ESC @ initialize
  const codePage = Buffer.from([ESC, 0x74, 0x02]); // ESC t 2 = CP850 (Spanish accents & ñ)
  const body = encodeCp850(`${lines.join('\n')}\n`);
  const cut = Buffer.from([GS, 0x56, 0x00]); // GS V 0 full cut
  const kick =
    options?.kickDrawer ?? profile.openDrawer
      ? Buffer.from([ESC, 0x70, 0x00, 0x19, 0xfa]) // ESC p 0 25 250 drawer kick
      : Buffer.alloc(0);

  return Buffer.concat([init, codePage, kick, body, cut]);
}

/**
 * Non-blocking async print queue so checkout never waits on printer hardware.
 */
export class PrintQueue {
  private readonly queue: Buffer[] = [];
  private processing = false;

  constructor(private readonly transport: (bytes: Buffer) => Promise<void>) {}

  enqueue(bytes: Buffer): void {
    this.queue.push(bytes);
    void this.drain();
  }

  get pendingCount(): number {
    return this.queue.length;
  }

  private async drain(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const next = this.queue.shift();
        if (next) {
          await this.transport(next);
        }
      }
    } finally {
      this.processing = false;
    }
  }
}
