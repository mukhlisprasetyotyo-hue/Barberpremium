import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLANS,
  buildEscPosReceiptBytes,
  buildInvoiceConfirmationWhatsAppUrl,
  buildRawBtIntentUrl,
  buildWhatsAppReceiptText,
  calculateDiscountAmount,
  formatRupiah,
  generateBranchCode,
  normalizePhone,
  slugify,
} from './index.js';

describe('@barbersuite/shared', () => {
  it('formats Rupiah and computes discounts cleanly', () => {
    expect(formatRupiah(35000)).toBe('Rp 35.000');
    expect(formatRupiah(-15000)).toBe('-Rp 15.000');
    expect(calculateDiscountAmount(50000, 'percent', 10)).toBe(5000);
    expect(calculateDiscountAmount(50000, 'amount', 60000)).toBe(50000);
  });

  it('normalizes Indonesian phone numbers to 62xxx', () => {
    expect(normalizePhone('0812-3456-7890')).toBe('6281234567890');
    expect(normalizePhone('+62 812 3456 7890')).toBe('6281234567890');
    expect(normalizePhone('81234567890')).toBe('6281234567890');
    expect(normalizePhone('123')).toBeNull();
  });

  it('generates clean slugs, branch codes, and manual WhatsApp invoice links', () => {
    expect(slugify('Klasik Barbershop — Kemang!')).toBe('klasik-barbershop-kemang');
    expect(generateBranchCode('Kemang Selatan', 1)).toBe('KEM01');

    const url = buildInvoiceConfirmationWhatsAppUrl({
      adminWhatsapp: '081234567890',
      brandName: 'Klasik Barber',
      ownerEmail: 'owner@klasik.id',
      invoiceNumber: 'INV-20261205-0001',
      planName: 'Bisnis',
      billingCycle: 'monthly',
      amount: 299000,
    });
    expect(url).toContain('https://wa.me/6281234567890?text=');
    expect(decodeURIComponent(url)).toContain('INV-20261205-0001');
  });

  it('enforces final plan matrix decisions across Basic, Bisnis, and Enterprise', () => {
    const basic = DEFAULT_PLANS.find((p) => p.code === 'basic')!;
    const business = DEFAULT_PLANS.find((p) => p.code === 'business')!;
    const enterprise = DEFAULT_PLANS.find((p) => p.code === 'enterprise')!;

    // Custom receipt branding, thermal, QRIS static, and BMS import enabled in all plans
    for (const plan of [basic, business, enterprise]) {
      expect(plan.features.custom_receipt_branding).toBe(true);
      expect(plan.features.thermal_print).toBe(true);
      expect(plan.features.qris_static_display).toBe(true);
      expect(plan.features.bms_import).toBe(true);
    }

    // Online booking in Bisnis & Enterprise, custom domain only in Enterprise
    expect(basic.features.online_booking).toBe(false);
    expect(business.features.online_booking).toBe(true);
    expect(business.features.custom_booking_domain).toBe(false);
    expect(enterprise.features.online_booking).toBe(true);
    expect(enterprise.features.custom_booking_domain).toBe(true);
  });

  it('builds ESC/POS 58mm/80mm bytes, RawBT intent URL, and WhatsApp receipt text', () => {
    const sample = {
      shopHeader: 'KLASIK CUTS',
      branchName: 'Cabang Kemang',
      branchAddress: 'Jl. Kemang Raya 18',
      trxNumber: 'TRX-KEM01-20261205-0001',
      createdAtIso: '2026-12-05T10:00:00.000Z',
      cashierName: 'Kasir Demo',
      barberName: 'Bang Roni',
      customerName: 'Dimas',
      items: [{ name: 'Skin Fade', qty: 1, unitPrice: 60000, lineTotal: 60000 }],
      subtotal: 60000,
      discountAmount: 5000,
      total: 55000,
      paymentMethod: 'cash',
      cashReceived: 100000,
      cashChange: 45000,
      footer: 'Terima kasih!',
    };

    const bytes58 = buildEscPosReceiptBytes(sample, '58mm');
    const bytes80 = buildEscPosReceiptBytes(sample, '80mm');
    expect(bytes58[0]).toBe(0x1b);
    expect(bytes80.length).toBeGreaterThan(bytes58.length);
    expect(buildRawBtIntentUrl(sample, '58mm')).toMatch(/^rawbt:base64,/);

    const waText = buildWhatsAppReceiptText(sample);
    expect(waText).toContain('TRX-KEM01-20261205-0001');
    expect(waText).toContain('Rp 55.000');
  });
});
