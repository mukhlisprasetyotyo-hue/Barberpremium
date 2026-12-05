import { formatRupiah } from '../utils/money.js';

export type ThermalPaperWidth = '58mm' | '80mm';

export interface ThermalReceiptItem {
  name: string;
  qty: number;
  unitPrice: number;
  lineTotal: number;
}

export interface ThermalReceiptData {
  shopHeader: string;
  branchName: string;
  branchAddress?: string | null;
  branchPhone?: string | null;
  trxNumber: string;
  createdAtIso: string;
  cashierName: string;
  barberName: string;
  customerName: string;
  items: ThermalReceiptItem[];
  subtotal: number;
  discountAmount: number;
  total: number;
  paymentMethod: string;
  cashReceived?: number | null;
  cashChange?: number | null;
  footer?: string | null;
}

const ESC = 0x1b;
const GS = 0x1d;

function padRow(left: string, right: string, cols: number): string {
  const maxLeft = Math.max(1, cols - right.length - 1);
  const clippedLeft = left.length > maxLeft ? left.slice(0, maxLeft) : left;
  const spaces = Math.max(1, cols - clippedLeft.length - right.length);
  return `${clippedLeft}${' '.repeat(spaces)}${right}`;
}

function formatReceiptDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function paymentLabel(method: string): string {
  if (method === 'cash') return 'Tunai';
  if (method === 'qris') return 'QRIS';
  if (method === 'transfer') return 'Transfer';
  return method.toUpperCase();
}

/**
 * Builds plain-text WhatsApp receipt message (manual wa.me / Web Share).
 */
export function buildWhatsAppReceiptText(data: ThermalReceiptData): string {
  const lines: string[] = [
    `*${data.shopHeader || data.branchName}*`,
    data.branchName !== data.shopHeader ? data.branchName : '',
    data.branchAddress ? data.branchAddress : '',
    '--------------------------------',
    `No. Struk : ${data.trxNumber}`,
    `Tanggal   : ${formatReceiptDate(data.createdAtIso)}`,
    `Barber    : ${data.barberName}`,
    `Pelanggan : ${data.customerName}`,
    '--------------------------------',
    ...data.items.map(
      (i) => `• ${i.name} x${i.qty} = ${formatRupiah(i.lineTotal)}`,
    ),
    '--------------------------------',
    `Subtotal  : ${formatRupiah(data.subtotal)}`,
    ...(data.discountAmount > 0 ? [`Diskon    : -${formatRupiah(data.discountAmount)}`] : []),
    `*TOTAL    : ${formatRupiah(data.total)}*`,
    `Bayar (${paymentLabel(data.paymentMethod)})`,
    ...(data.paymentMethod === 'cash' && data.cashReceived
      ? [
          `Diterima  : ${formatRupiah(data.cashReceived)}`,
          `Kembalian : ${formatRupiah(data.cashChange ?? 0)}`,
        ]
      : []),
    '--------------------------------',
    data.footer || 'Terima kasih telah berkunjung!',
  ].filter(Boolean);

  return lines.join('\n');
}

/**
 * Builds standard ESC/POS byte buffer for 58mm (32 cols) or 80mm (48 cols) thermal printers.
 */
export function buildEscPosReceiptBytes(
  data: ThermalReceiptData,
  width: ThermalPaperWidth = '58mm',
): Uint8Array {
  const cols = width === '80mm' ? 48 : 32;
  const divider = '-'.repeat(cols);
  const encoder = new TextEncoder();
  const chunks: number[] = [];

  const pushBytes = (...bytes: number[]) => {
    for (const b of bytes) chunks.push(b);
  };
  const pushLine = (text: string) => {
    const encoded = encoder.encode(`${text}\n`);
    for (const b of encoded) chunks.push(b);
  };

  // Initialize printer
  pushBytes(ESC, 0x40);
  // Center align + bold header
  pushBytes(ESC, 0x61, 0x01);
  pushBytes(ESC, 0x45, 0x01);
  pushLine((data.shopHeader || data.branchName).slice(0, cols));
  pushBytes(ESC, 0x45, 0x00);

  if (data.branchName && data.branchName !== data.shopHeader) {
    pushLine(data.branchName.slice(0, cols));
  }
  if (data.branchAddress) {
    pushLine(data.branchAddress.slice(0, cols));
  }
  if (data.branchPhone) {
    pushLine(data.branchPhone.slice(0, cols));
  }

  // Left align metadata
  pushBytes(ESC, 0x61, 0x00);
  pushLine(divider);
  pushLine(padRow('No:', data.trxNumber, cols));
  pushLine(padRow('Tgl:', formatReceiptDate(data.createdAtIso), cols));
  pushLine(padRow('Kasir:', data.cashierName, cols));
  pushLine(padRow('Barber:', data.barberName, cols));
  pushLine(padRow('Plg:', data.customerName, cols));
  pushLine(divider);

  // Items
  for (const item of data.items) {
    pushLine(item.name.slice(0, cols));
    pushLine(padRow(`  ${item.qty} x ${formatRupiah(item.unitPrice)}`, formatRupiah(item.lineTotal), cols));
  }

  pushLine(divider);
  pushLine(padRow('Subtotal', formatRupiah(data.subtotal), cols));
  if (data.discountAmount > 0) {
    pushLine(padRow('Diskon', `-${formatRupiah(data.discountAmount)}`, cols));
  }

  pushBytes(ESC, 0x45, 0x01);
  pushLine(padRow('TOTAL', formatRupiah(data.total), cols));
  pushBytes(ESC, 0x45, 0x00);

  pushLine(padRow('Metode', paymentLabel(data.paymentMethod), cols));
  if (data.paymentMethod === 'cash' && data.cashReceived != null) {
    pushLine(padRow('Tunai', formatRupiah(data.cashReceived), cols));
    pushLine(padRow('Kembali', formatRupiah(data.cashChange ?? 0), cols));
  }

  pushLine(divider);
  // Center footer
  pushBytes(ESC, 0x61, 0x01);
  pushLine((data.footer || 'Terima kasih telah berkunjung!').slice(0, cols));
  pushLine('');
  pushLine('');
  // Partial cut
  pushBytes(GS, 0x56, 0x42, 0x00);

  return new Uint8Array(chunks);
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * RawBT Android Bridge intent URL for cheap Bluetooth Classic (SPP) thermal printers.
 */
export function buildRawBtIntentUrl(
  data: ThermalReceiptData,
  width: ThermalPaperWidth = '58mm',
): string {
  const bytes = buildEscPosReceiptBytes(data, width);
  return `rawbt:base64,${bytesToBase64(bytes)}`;
}
