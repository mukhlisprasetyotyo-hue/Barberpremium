import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '../../db/client.js';
import { branches, platformSettings } from '../../db/schema/index.js';
import { getEnv } from '../../env.js';

export interface PlatformBillingConfig {
  adminWhatsapp: string;
  bankAccounts: string[];
  trialDays: number;
  gracePeriodDays: number;
}

export async function getPlatformBillingConfig(db: AppDatabase): Promise<PlatformBillingConfig> {
  const env = getEnv();
  const [row] = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'billing_config'))
    .limit(1);

  const val = (row?.valueJson ?? {}) as Partial<PlatformBillingConfig>;
  return {
    adminWhatsapp:
      typeof val.adminWhatsapp === 'string' && val.adminWhatsapp.trim()
        ? val.adminWhatsapp
        : env.ADMIN_WHATSAPP,
    bankAccounts:
      Array.isArray(val.bankAccounts) && val.bankAccounts.length > 0
        ? val.bankAccounts.map(String)
        : [env.SAAS_BANK_INFO],
    trialDays: typeof val.trialDays === 'number' && val.trialDays > 0 ? val.trialDays : 14,
    gracePeriodDays:
      typeof val.gracePeriodDays === 'number' && val.gracePeriodDays >= 0
        ? val.gracePeriodDays
        : 3,
  };
}

export function calculateInvoiceAmount(
  plan: {
    priceMonthly: number;
    priceYearly: number;
    addonBranchPriceMonthly: number;
  },
  billingCycle: 'monthly' | 'yearly',
  addonBranchesCount: number,
): number {
  const basePrice = billingCycle === 'yearly' ? plan.priceYearly : plan.priceMonthly;
  const effectiveAddons = plan.addonBranchPriceMonthly > 0 ? Math.max(0, addonBranchesCount) : 0;
  const addonMultiplier = billingCycle === 'yearly' ? 10 : 1;
  const addonTotal = effectiveAddons * plan.addonBranchPriceMonthly * addonMultiplier;
  return basePrice + addonTotal;
}

/**
 * Reconciles branch soft-lock status (`isArchivedByPlan`) when a tenant upgrades or downgrades:
 * - Never deletes any branch or historical data.
 * - If effectiveMaxBranches === -1 (unlimited), unarchives all branches.
 * - If active branches > limit, keeps oldest `limit` branches active and archives the rest.
 * - If active branches < limit and there are archived branches, unarchives oldest archived ones up to limit.
 */
export async function reconcileBranchPlanQuota(
  db: Pick<AppDatabase, 'select' | 'update'>,
  tenantId: string,
  effectiveMaxBranches: number,
): Promise<{ archivedIds: string[]; restoredIds: string[] }> {
  const allBranches = await db
    .select({
      id: branches.id,
      isArchivedByPlan: branches.isArchivedByPlan,
      createdAt: branches.createdAt,
    })
    .from(branches)
    .where(and(eq(branches.tenantId, tenantId), eq(branches.isDeleted, false)))
    .orderBy(asc(branches.createdAt));

  const archivedIds: string[] = [];
  const restoredIds: string[] = [];

  if (effectiveMaxBranches === -1) {
    const toRestore = allBranches.filter((b) => b.isArchivedByPlan).map((b) => b.id);
    if (toRestore.length > 0) {
      await db
        .update(branches)
        .set({ isArchivedByPlan: false, updatedAt: new Date() })
        .where(and(eq(branches.tenantId, tenantId), inArray(branches.id, toRestore)));
      restoredIds.push(...toRestore);
    }
    return { archivedIds, restoredIds };
  }

  const active = allBranches.filter((b) => !b.isArchivedByPlan);
  const archived = allBranches.filter((b) => b.isArchivedByPlan);

  if (active.length > effectiveMaxBranches) {
    const excess = active.slice(effectiveMaxBranches).map((b) => b.id);
    if (excess.length > 0) {
      await db
        .update(branches)
        .set({ isArchivedByPlan: true, updatedAt: new Date() })
        .where(and(eq(branches.tenantId, tenantId), inArray(branches.id, excess)));
      archivedIds.push(...excess);
    }
  } else if (active.length < effectiveMaxBranches && archived.length > 0) {
    const slots = effectiveMaxBranches - active.length;
    const toRestore = archived.slice(0, slots).map((b) => b.id);
    if (toRestore.length > 0) {
      await db
        .update(branches)
        .set({ isArchivedByPlan: false, updatedAt: new Date() })
        .where(and(eq(branches.tenantId, tenantId), inArray(branches.id, toRestore)));
      restoredIds.push(...toRestore);
    }
  }

  return { archivedIds, restoredIds };
}

export function generateInvoiceNumber(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `INV-${y}${m}${d}-${suffix}`;
}
