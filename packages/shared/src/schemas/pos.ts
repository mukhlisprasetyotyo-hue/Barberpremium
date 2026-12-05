import { z } from 'zod';

export const expenseCategorySchema = z.enum([
  'sewa',
  'listrik_air',
  'bahan_produk',
  'gaji_komisi',
  'kebersihan',
  'lainnya',
]);

export const posPaymentMethodSchema = z.enum(['cash', 'transfer', 'qris', 'split']);

export const createProductSchema = z.object({
  sku: z.string().trim().max(40).optional().nullable(),
  name: z.string().trim().min(2, 'Nama produk minimal 2 karakter').max(100),
  category: z.enum(['retail', 'consumable']).default('retail'),
  unit: z.string().trim().min(1).max(20).default('pcs'),
  sellPrice: z.number().int().min(0),
  costPrice: z.number().int().min(0).default(0),
  commissionType: z.enum(['none', 'percent', 'fixed']).default('none'),
  commissionValue: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
});

export const updateProductSchema = createProductSchema.partial();

export const openShiftSchema = z.object({
  branchId: z.string().uuid(),
  openingCash: z.number().int().min(0, 'Modal awal kas minimal Rp 0'),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const closeShiftSchema = z.object({
  actualCashCounted: z.number().int().min(0, 'Nominal kas fisik wajib diisi'),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const createExpenseSchema = z.object({
  branchId: z.string().uuid(),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  category: expenseCategorySchema,
  title: z.string().trim().min(2, 'Judul pengeluaran minimal 2 karakter').max(140),
  amount: z.number().int().min(1, 'Nominal pengeluaran minimal Rp 1'),
  paymentMethod: posPaymentMethodSchema.default('cash'),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const checkoutPosItemSchema = z.object({
  itemType: z.enum(['service', 'product']),
  itemId: z.string().uuid(),
  qty: z.number().int().min(1).max(99).default(1),
});

export const checkoutPosSchema = z.object({
  branchId: z.string().uuid(),
  barberId: z.string().uuid('Barber wajib dipilih'),
  customerId: z.string().uuid().optional().nullable(),
  customerName: z.string().trim().max(100).optional().nullable(),
  customerPhone: z.string().trim().max(20).optional().nullable(),
  items: z.array(checkoutPosItemSchema).min(1, 'Pilih minimal 1 layanan atau produk'),
  discountType: z.enum(['amount', 'percent']).optional().nullable(),
  discountValue: z.number().int().min(0).default(0),
  paymentMethod: posPaymentMethodSchema,
  payments: z
    .array(
      z.object({
        method: z.enum(['cash', 'transfer', 'qris', 'package_redeem']),
        amount: z.number().int().min(1),
        referenceNo: z.string().trim().max(80).optional().nullable(),
      }),
    )
    .optional(),
  cashReceived: z.number().int().min(0).optional(),
  notes: z.string().trim().max(300).optional().nullable(),
  clientOfflineId: z.string().trim().max(100).optional().nullable(),
});

export const voidTransactionSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan void minimal 3 karakter').max(240),
});

export type ExpenseCategory = z.infer<typeof expenseCategorySchema>;
export type PosPaymentMethod = z.infer<typeof posPaymentMethodSchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type OpenShiftInput = z.infer<typeof openShiftSchema>;
export type CloseShiftInput = z.infer<typeof closeShiftSchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type CheckoutPosInput = z.infer<typeof checkoutPosSchema>;
export type VoidTransactionInput = z.infer<typeof voidTransactionSchema>;

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  sewa: 'Sewa Tempat',
  listrik_air: 'Listrik & Air',
  bahan_produk: 'Bahan & Produk',
  gaji_komisi: 'Gaji & Komisi',
  kebersihan: 'Kebersihan',
  lainnya: 'Lainnya',
};
