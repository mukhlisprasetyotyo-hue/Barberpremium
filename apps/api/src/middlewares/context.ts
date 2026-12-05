import type {
  BaseRole,
  PlanCode,
  PlanFeatures,
  PlanLimits,
  SubscriptionStatus,
} from '@barbersuite/shared';
import type { AppDatabase } from '../db/client.js';

export interface AuthUserContext {
  userId: string;
  tenantId: string;
  baseRole: BaseRole;
  isImpersonating: boolean;
  impersonatedByAdminId?: string;
}

export interface SuperAdminContext {
  adminId: string;
  email: string;
}

export interface EffectiveSubscriptionContext {
  subscriptionId: string;
  planId: string;
  planCode: PlanCode;
  planName: string;
  status: SubscriptionStatus;
  billingCycle: 'monthly' | 'yearly';
  addonBranchesCount: number;
  trialEndsAt: string | null;
  currentPeriodEnd: string | null;
  effectiveLimits: PlanLimits;
  features: PlanFeatures;
}

export interface TenantContext {
  tenantId: string;
  name: string;
  slug: string;
  isDemo: boolean;
  subscription: EffectiveSubscriptionContext;
}

export interface AppVariables {
  db: AppDatabase;
  authUser?: AuthUserContext;
  superAdmin?: SuperAdminContext;
  tenantCtx?: TenantContext;
}

export type AppEnvHono = {
  Variables: AppVariables;
};
