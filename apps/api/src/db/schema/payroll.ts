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
import { branches, users } from './auth.js';
import { barbers } from './master.js';
import { tenants } from './platform.js';

export const barberAdjustments = pgTable(
  'barber_adjustments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    barberId: uuid('barber_id')
      .notNull()
      .references(() => barbers.id, { onDelete: 'cascade' }),
    adjDate: text('adj_date').notNull(), // YYYY-MM-DD
    type: text('type').notNull(), // 'kasbon' | 'bonus' | 'tip' | 'deduction'
    amount: integer('amount').notNull().default(0),
    note: text('note'),
    approvalStatus: text('approval_status').notNull().default('approved'), // 'approved' | 'pending' | 'rejected'
    settlementId: uuid('settlement_id'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_barber_adj_tenant_barber').on(table.tenantId, table.barberId, table.adjDate),
  ],
);

export const barberSettlements = pgTable(
  'barber_settlements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    barberId: uuid('barber_id')
      .notNull()
      .references(() => barbers.id, { onDelete: 'cascade' }),
    barberName: text('barber_name').notNull(),
    periodFrom: text('period_from').notNull(),
    periodTo: text('period_to').notNull(),
    trxCount: integer('trx_count').notNull().default(0),
    grossRevenue: integer('gross_revenue').notNull().default(0),
    commissionTotal: integer('commission_total').notNull().default(0),
    baseSalary: integer('base_salary').notNull().default(0),
    bonusTotal: integer('bonus_total').notNull().default(0),
    kasbonTotal: integer('kasbon_total').notNull().default(0),
    deductionTotal: integer('deduction_total').notNull().default(0),
    netPayout: integer('net_payout').notNull().default(0),
    paidAt: timestamp('paid_at', { withTimezone: true }).notNull().defaultNow(),
    paidByUserId: uuid('paid_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_barber_settle_tenant').on(table.tenantId, table.barberId, table.periodTo),
  ],
);

export const approvalRequests = pgTable(
  'approval_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    requestType: text('request_type').notNull(), // 'void_trx' | 'high_discount' | 'kasbon'
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>(),
    reason: text('reason').notNull(),
    requestedByUserId: uuid('requested_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    requestedByName: text('requested_by_name').notNull(),
    status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    reviewedByName: text('reviewed_by_name'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_approvals_tenant_status').on(table.tenantId, table.status, table.createdAt),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    recipientUserId: uuid('recipient_user_id').references(() => users.id, {
      onDelete: 'cascade',
    }),
    type: text('type').notNull(), // 'approval_needed' | 'approval_result' | 'cash_variance' | 'trx_void' | 'subscription_due'
    title: text('title').notNull(),
    body: text('body').notNull(),
    entityUrl: text('entity_url'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_notifications_recipient').on(table.tenantId, table.recipientUserId, table.isRead),
  ],
);
