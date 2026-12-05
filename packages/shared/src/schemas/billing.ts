import { z } from 'zod';

export const planCodeSchema = z.enum(['basic', 'business', 'enterprise']);
export const billingCycleSchema = z.enum(['monthly', 'yearly']);
export const subscriptionStatusSchema = z.enum(['trial', 'active', 'grace_period', 'suspended']);

export const createInvoiceSchema = z.object({
  planCode: planCodeSchema,
  billingCycle: billingCycleSchema.default('monthly'),
  addonBranchesCount: z.number().int().min(0).max(50).default(0),
  notes: z.string().trim().max(300).optional(),
});

export const approveInvoiceSchema = z.object({
  notes: z.string().trim().max(300).optional(),
});

export const rejectInvoiceSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan penolakan minimal 3 karakter').max(300),
});

export const updateTenantSubscriptionSchema = z.object({
  planCode: planCodeSchema.optional(),
  status: subscriptionStatusSchema.optional(),
  billingCycle: billingCycleSchema.optional(),
  addonBranchesCount: z.number().int().min(0).max(50).optional(),
  currentPeriodEnd: z.string().datetime().optional(),
  notes: z.string().trim().max(300).optional(),
});

export const updatePlanSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(300).optional(),
  priceMonthly: z.number().int().min(0).optional(),
  priceYearly: z.number().int().min(0).optional(),
  addonBranchPriceMonthly: z.number().int().min(0).optional(),
  limits: z
    .object({
      max_branches: z.number().int().min(-1),
      max_users: z.number().int().min(-1),
      max_barbers: z.number().int().min(-1),
      audit_retention_days: z.number().int().min(-1),
      backup_retention_days: z.number().int().min(1),
    })
    .optional(),
  features: z.record(z.boolean()).optional(),
});

export const updatePlatformBillingSettingsSchema = z.object({
  adminWhatsapp: z.string().trim().min(9, 'Nomor WhatsApp admin tidak valid').max(20),
  bankAccounts: z.array(z.string().trim().min(5)).min(1, 'Minimal 1 rekening bank tujuan'),
  trialDays: z.number().int().min(1).max(90).default(14),
  gracePeriodDays: z.number().int().min(0).max(30).default(3),
});

export const resolveDowngradeBranchesSchema = z.object({
  activeBranchIds: z.array(z.string().uuid()).min(1, 'Minimal 1 cabang harus tetap aktif'),
});

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;
export type ApproveInvoiceInput = z.infer<typeof approveInvoiceSchema>;
export type RejectInvoiceInput = z.infer<typeof rejectInvoiceSchema>;
export type UpdateTenantSubscriptionInput = z.infer<typeof updateTenantSubscriptionSchema>;
export type UpdatePlanInput = z.infer<typeof updatePlanSchema>;
export type UpdatePlatformBillingSettingsInput = z.infer<
  typeof updatePlatformBillingSettingsSchema
>;
export type ResolveDowngradeBranchesInput = z.infer<typeof resolveDowngradeBranchesSchema>;
