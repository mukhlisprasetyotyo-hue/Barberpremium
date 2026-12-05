import type {
  BaseRole,
  PlanCode,
  PlanFeatures,
  PlanLimits,
  SubscriptionStatus,
} from '@barbersuite/shared';
import { create } from 'zustand';

const STORAGE_KEY = 'barbersuite_auth_v1';

export interface AuthBranchSummary {
  id: string;
  code: string;
  name: string;
  slug: string;
  isArchivedByPlan: boolean;
  isActive: boolean;
}

export interface AuthSessionData {
  accessToken: string;
  refreshToken: string;
  activeBranchId: string | null;
}

export interface MeResponse {
  user: {
    id: string;
    tenantId: string;
    name: string;
    email: string;
    phone: string | null;
    baseRole: BaseRole;
  };
  impersonation: {
    active: boolean;
    adminId?: string;
  };
  tenant: {
    id: string;
    name: string;
    slug: string;
    isDemo: boolean;
  };
  subscription: {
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
  };
  branches: AuthBranchSummary[];
}

function loadInitialSession(): AuthSessionData | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSessionData;
    if (!parsed.accessToken || !parsed.refreshToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

function persistSession(session: AuthSessionData | null) {
  if (!session) {
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

interface AuthStoreState {
  session: AuthSessionData | null;
  setTokens: (accessToken: string, refreshToken: string, defaultBranchId?: string | null) => void;
  setActiveBranchId: (branchId: string | null) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthStoreState>((set, get) => ({
  session: loadInitialSession(),
  setTokens: (accessToken, refreshToken, defaultBranchId) => {
    const currentBranchId = get().session?.activeBranchId ?? null;
    const next: AuthSessionData = {
      accessToken,
      refreshToken,
      activeBranchId: defaultBranchId !== undefined ? defaultBranchId : currentBranchId,
    };
    persistSession(next);
    set({ session: next });
  },
  setActiveBranchId: (branchId) => {
    const current = get().session;
    if (!current) return;
    const next: AuthSessionData = { ...current, activeBranchId: branchId };
    persistSession(next);
    set({ session: next });
  },
  clearSession: () => {
    persistSession(null);
    set({ session: null });
  },
}));
