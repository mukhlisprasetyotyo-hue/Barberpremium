import { z } from 'zod';

export const createBarberRoamingSchema = z.object({
  barberId: z.string().uuid(),
  branchId: z.string().uuid(),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  validTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const createCustomRoleSchema = z.object({
  name: z.string().trim().min(2, 'Nama role minimal 2 karakter').max(60),
  permissions: z.array(z.string().min(2)).min(1, 'Pilih minimal 1 izin akses'),
});

export const createStockTransferSchema = z.object({
  fromBranchId: z.string().uuid().nullable().optional(), // null = Gudang Pusat
  toBranchId: z.string().uuid(),
  notes: z.string().trim().max(300).optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        qtySent: z.number().int().min(1),
      }),
    )
    .min(1, 'Minimal 1 produk untuk ditransfer'),
});

export const upsertServiceConsumableSchema = z.object({
  serviceId: z.string().uuid(),
  productId: z.string().uuid(),
  qtyPerService: z.number().int().min(1).max(500),
});

export const updateBranchCustomDomainSchema = z.object({
  customDomain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, 'Format domain tidak valid (mis. booking.barberanda.com)')
    .nullable(),
});

export const redeemCustomerStampsSchema = z.object({
  branchId: z.string().uuid().optional(),
  stampsToRedeem: z.number().int().min(1).max(100),
  note: z.string().trim().max(200).optional(),
});

export type CreateBarberRoamingInput = z.infer<typeof createBarberRoamingSchema>;
export type CreateCustomRoleInput = z.infer<typeof createCustomRoleSchema>;
export type CreateStockTransferInput = z.infer<typeof createStockTransferSchema>;
export type UpsertServiceConsumableInput = z.infer<typeof upsertServiceConsumableSchema>;
