import { z } from 'zod';

export const commissionTypeSchema = z.enum(['percent', 'fixed_per_trx', 'fixed_per_item']);

export const createBranchSchema = z.object({
  name: z.string().trim().min(2, 'Nama cabang minimal 2 karakter').max(100),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,10}$/, 'Kode cabang 2-10 karakter huruf/angka')
    .optional(),
  address: z.string().trim().max(300).optional().nullable(),
  phone: z.string().trim().max(20).optional().nullable(),
  receiptHeader: z.string().trim().max(120).optional().nullable(),
  receiptFooter: z.string().trim().max(200).optional().nullable(),
  receiptLogoPath: z.string().max(400_000).optional().nullable(),
  qrisImagePath: z.string().max(600_000).optional().nullable(),
  showQrisOnPos: z.boolean().optional(),
  geofenceRadiusMeters: z.number().int().min(20).max(2000).optional(),
});

export const updateBranchSchema = createBranchSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(100),
  email: z.string().trim().toLowerCase().email('Format email tidak valid'),
  phone: z.string().trim().max(20).optional().nullable(),
  password: z.string().min(8, 'Password minimal 8 karakter').max(72),
  baseRole: z.enum(['branch_manager', 'cashier', 'barber']),
  barberId: z.string().uuid().optional().nullable(),
  branchIds: z.array(z.string().uuid()).min(1, 'Pilih minimal 1 cabang penugasan'),
});

export const updateUserSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(20).optional().nullable(),
  baseRole: z.enum(['branch_manager', 'cashier', 'barber']).optional(),
  isActive: z.boolean().optional(),
  branchIds: z.array(z.string().uuid()).min(1).optional(),
});

export const createServiceSchema = z.object({
  name: z.string().trim().min(2, 'Nama layanan minimal 2 karakter').max(100),
  defaultPrice: z.number().int().min(0, 'Harga minimal Rp 0'),
  durationMinutes: z.number().int().min(5).max(480).optional().nullable(),
  isActive: z.boolean().default(true),
});

export const updateServiceSchema = createServiceSchema.partial();

export const upsertBranchServicePriceSchema = z.object({
  branchId: z.string().uuid(),
  priceOverride: z.number().int().min(0),
  isActive: z.boolean().default(true),
});

export const createBarberSchema = z.object({
  homeBranchId: z.string().uuid('Cabang asal barber wajib dipilih'),
  name: z.string().trim().min(2, 'Nama barber minimal 2 karakter').max(100),
  phone: z.string().trim().max(20).optional().nullable(),
  commissionType: commissionTypeSchema.default('percent'),
  commissionValue: z.number().int().min(0).default(0),
  baseSalary: z.number().int().min(0).default(0),
  isActive: z.boolean().default(true),
});

export const updateBarberSchema = createBarberSchema.partial();

export const createCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Nama pelanggan minimal 2 karakter').max(100),
  phone: z.string().trim().max(20).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  originBranchId: z.string().uuid().optional().nullable(),
});

export const updateCustomerSchema = createCustomerSchema.partial();

export const bulkImportCustomersSchema = z.object({
  branchId: z.string().uuid().optional(),
  customers: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(100),
        phone: z.string().trim().max(20).optional().nullable(),
        notes: z.string().trim().max(500).optional().nullable(),
      }),
    )
    .min(1)
    .max(2000),
});

export const importBmsBackupSchema = z.object({
  meta: z.object({
    app: z.string().optional(),
    appVersion: z.string().optional(),
    schemaVersion: z.number().optional(),
    checksum: z.string().optional(),
  }),
  data: z.object({
    services: z
      .array(
        z.object({
          name: z.string().min(1),
          price: z.number().int().min(0),
          duration_minutes: z.number().int().nullable().optional(),
          is_active: z.number().optional(),
          is_deleted: z.number().optional(),
        }),
      )
      .default([]),
    barbers: z
      .array(
        z.object({
          name: z.string().min(1),
          phone: z.string().nullable().optional(),
          commission_type: commissionTypeSchema.optional(),
          commission_value: z.number().int().min(0).optional(),
          base_salary: z.number().int().min(0).optional(),
          is_active: z.number().optional(),
          is_deleted: z.number().optional(),
        }),
      )
      .default([]),
    customers: z
      .array(
        z.object({
          name: z.string().min(1),
          phone: z.string().nullable().optional(),
          notes: z.string().nullable().optional(),
          stamp_balance: z.number().int().min(0).optional(),
          total_redeemed_stamps: z.number().int().min(0).optional(),
          is_deleted: z.number().optional(),
        }),
      )
      .default([]),
  }),
});

export type CommissionType = z.infer<typeof commissionTypeSchema>;
export type CreateBranchInput = z.infer<typeof createBranchSchema>;
export type UpdateBranchInput = z.infer<typeof updateBranchSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type CreateServiceInput = z.infer<typeof createServiceSchema>;
export type UpdateServiceInput = z.infer<typeof updateServiceSchema>;
export type CreateBarberInput = z.infer<typeof createBarberSchema>;
export type UpdateBarberInput = z.infer<typeof updateBarberSchema>;
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
