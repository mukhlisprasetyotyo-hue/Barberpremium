import type { PlanFeatures, PlanLimits } from '@barbersuite/shared';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export interface TenantLoyaltySettings {
  enabled: boolean;
  targetStamps: number;
  rewardType: 'discount_percent' | 'discount_amount';
  rewardValue: number;
  minTransaction: number;
  followupTemplate: string;
}

export const DEFAULT_LOYALTY_SETTINGS: TenantLoyaltySettings = {
  enabled: true,
  targetStamps: 5,
  rewardType: 'discount_percent',
  rewardValue: 100,
  minTransaction: 0,
  followupTemplate:
    'Halo Kak {nama}, sudah lama nih belum mampir ke {toko}! Yuk rapikan rambut lagi minggu ini, kami tunggu ya.',
};

export interface TenantReceiptBranding {
  logoPath?: string | null;
  tagline?: string | null;
  defaultFooter?: string | null;
  loyalty?: Partial<TenantLoyaltySettings>;
}

export const platformAdmins = pgTable('platform_admins', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const platformSettings = pgTable('platform_settings', {
  key: text('key').primaryKey(),
  valueJson: jsonb('value_json').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const plans = pgTable('plans', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(), // 'basic' | 'business' | 'enterprise'
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  priceMonthly: integer('price_monthly').notNull(),
  priceYearly: integer('price_yearly').notNull(),
  addonBranchPriceMonthly: integer('addon_branch_price_monthly').notNull().default(0),
  limitsJson: jsonb('limits_json').$type<PlanLimits>().notNull(),
  featuresJson: jsonb('features_json').$type<PlanFeatures>().notNull(),
  isActive: boolean('is_active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tenants = pgTable('tenants', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  ownerName: text('owner_name').notNull(),
  ownerPhone: text('owner_phone'),
  ownerEmail: text('owner_email').notNull().unique(),
  timezone: text('timezone').notNull().default('Asia/Jakarta'),
  currency: text('currency').notNull().default('IDR'),
  receiptBrandingJson: jsonb('receipt_branding_json')
    .$type<TenantReceiptBranding>()
    .notNull()
    .default({}),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .unique()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id),
    status: text('status').notNull().default('trial'), // 'trial' | 'active' | 'grace_period' | 'suspended'
    billingCycle: text('billing_cycle').notNull().default('monthly'), // 'monthly' | 'yearly'
    addonBranchesCount: integer('addon_branches_count').notNull().default(0),
    trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
    currentPeriodStart: timestamp('current_period_start', { withTimezone: true }),
    currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ix_subscriptions_status').on(table.status)],
);

export const subscriptionInvoices = pgTable(
  'subscription_invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceNumber: text('invoice_number').notNull().unique(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    planId: uuid('plan_id')
      .notNull()
      .references(() => plans.id),
    invoiceType: text('invoice_type').notNull().default('new'), // 'new' | 'renewal' | 'upgrade' | 'addon_branch'
    billingCycle: text('billing_cycle').notNull().default('monthly'),
    addonBranchesCount: integer('addon_branches_count').notNull().default(0),
    amount: integer('amount').notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'paid' | 'rejected' | 'expired'
    waSentAt: timestamp('wa_sent_at', { withTimezone: true }),
    verifiedByAdminId: uuid('verified_by_admin_id').references(() => platformAdmins.id),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_sub_invoices_tenant').on(table.tenantId, table.createdAt),
    index('ix_sub_invoices_status').on(table.status, table.createdAt),
  ],
);
