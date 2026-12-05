import { z } from 'zod';
import { posPaymentMethodSchema } from './pos.js';

export const barberAdjustmentTypeSchema = z.enum(['kasbon', 'bonus', 'tip', 'deduction']);
export const approvalRequestTypeSchema = z.enum(['void_trx', 'high_discount', 'kasbon']);

export const createBarberAdjustmentSchema = z.object({
  barberId: z.string().uuid(),
  branchId: z.string().uuid(),
  adjDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  type: barberAdjustmentTypeSchema,
  amount: z.number().int().min(1, 'Nominal minimal Rp 1'),
  note: z.string().trim().max(300).optional().nullable(),
});

export const createBarberSettlementSchema = z.object({
  barberId: z.string().uuid(),
  branchId: z.string().uuid(),
  periodFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  includeBaseSalary: z.boolean().default(true),
  recordAsExpense: z.boolean().default(true),
  paymentMethod: posPaymentMethodSchema.default('transfer'),
  notes: z.string().trim().max(300).optional().nullable(),
});

export const createApprovalRequestSchema = z.object({
  branchId: z.string().uuid(),
  requestType: approvalRequestTypeSchema,
  entityType: z.string().trim().max(60).optional().nullable(),
  entityId: z.string().trim().max(80).optional().nullable(),
  reason: z.string().trim().min(3, 'Alasan pengajuan minimal 3 karakter').max(300),
  payload: z.record(z.unknown()).optional(),
});

export const reviewApprovalRequestSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reviewNote: z.string().trim().max(300).optional().nullable(),
});

export type BarberAdjustmentType = z.infer<typeof barberAdjustmentTypeSchema>;
export type ApprovalRequestType = z.infer<typeof approvalRequestTypeSchema>;
export type CreateBarberAdjustmentInput = z.infer<typeof createBarberAdjustmentSchema>;
export type CreateBarberSettlementInput = z.infer<typeof createBarberSettlementSchema>;
export type CreateApprovalRequestInput = z.infer<typeof createApprovalRequestSchema>;
export type ReviewApprovalRequestInput = z.infer<typeof reviewApprovalRequestSchema>;

export const ADJUSTMENT_TYPE_LABELS: Record<BarberAdjustmentType, string> = {
  kasbon: 'Kasbon',
  bonus: 'Bonus',
  tip: 'Tip',
  deduction: 'Potongan',
};
