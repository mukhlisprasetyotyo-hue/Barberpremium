import { formatRupiah } from './money.js';
import { normalizePhone } from './phone.js';

export function buildWhatsAppUrl(phone: string, message: string): string {
  const normalized = normalizePhone(phone) ?? phone.replace(/\D/g, '');
  const encoded = encodeURIComponent(message);
  return `https://wa.me/${normalized}?text=${encoded}`;
}

export interface InvoiceWhatsAppPayload {
  adminWhatsapp: string;
  brandName: string;
  ownerEmail: string;
  invoiceNumber: string;
  planName: string;
  billingCycle: 'monthly' | 'yearly';
  addonBranchesCount?: number;
  amount: number;
}

export function buildInvoiceConfirmationWhatsAppUrl(payload: InvoiceWhatsAppPayload): string {
  const cycleLabel = payload.billingCycle === 'yearly' ? 'Tahunan' : 'Bulanan';
  const addonLine =
    payload.addonBranchesCount && payload.addonBranchesCount > 0
      ? `\n• Add-on Cabang: +${payload.addonBranchesCount} cabang`
      : '';

  const message = [
    'Halo Admin BarberSuite Premium,',
    'Saya ingin konfirmasi pembayaran langganan SaaS:',
    '',
    `• No. Invoice: ${payload.invoiceNumber}`,
    `• Brand: ${payload.brandName}`,
    `• Email Owner: ${payload.ownerEmail}`,
    `• Paket: ${payload.planName} (${cycleLabel})${addonLine}`,
    `• Total Transfer: ${formatRupiah(payload.amount)}`,
    '',
    'Berikut saya lampirkan bukti transfer. Mohon bantu aktivasi akun saya. Terima kasih!',
  ].join('\n');

  return buildWhatsAppUrl(payload.adminWhatsapp, message);
}
