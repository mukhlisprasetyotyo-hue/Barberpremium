import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, users } from './auth.js';
import { barbers, customers, services } from './master.js';
import { tenants } from './platform.js';

export const products = pgTable(
  'products',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sku: text('sku'),
    name: text('name').notNull(),
    category: text('category').notNull().default('retail'), // 'retail' | 'consumable'
    unit: text('unit').notNull().default('pcs'),
    sellPrice: integer('sell_price').notNull().default(0),
    costPrice: integer('cost_price').notNull().default(0),
    commissionType: text('commission_type').notNull().default('none'), // 'none' | 'percent' | 'fixed'
    commissionValue: integer('commission_value').notNull().default(0),
    trackStock: boolean('track_stock').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ix_products_tenant_active').on(table.tenantId, table.isDeleted, table.isActive)],
);

export const cashShifts = pgTable(
  'cash_shifts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    shiftDate: text('shift_date').notNull(), // YYYY-MM-DD
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    openedByUserId: uuid('opened_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    openedByName: text('opened_by_name').notNull(),
    closedByUserId: uuid('closed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    closedByName: text('closed_by_name'),
    openingCash: integer('opening_cash').notNull().default(0),
    expectedCashSales: integer('expected_cash_sales').notNull().default(0),
    expectedCashExpenses: integer('expected_cash_expenses').notNull().default(0),
    expectedCashDrawer: integer('expected_cash_drawer').notNull().default(0),
    actualCashCounted: integer('actual_cash_counted'),
    cashVariance: integer('cash_variance'),
    totalQris: integer('total_qris').notNull().default(0),
    totalTransfer: integer('total_transfer').notNull().default(0),
    trxCount: integer('trx_count').notNull().default(0),
    status: text('status').notNull().default('open'), // 'open' | 'closed'
    notes: text('notes'),
  },
  (table) => [
    index('ix_cash_shifts_branch_status').on(table.tenantId, table.branchId, table.status),
  ],
);

export const trxCounters = pgTable(
  'trx_counters',
  {
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    trxDate: text('trx_date').notNull(), // YYYY-MM-DD
    lastSeq: integer('last_seq').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.branchId, table.trxDate] })],
);

export const transactions = pgTable(
  'transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    shiftId: uuid('shift_id').references(() => cashShifts.id, { onDelete: 'set null' }),
    trxNumber: text('trx_number').notNull(),
    clientOfflineId: text('client_offline_id'),
    trxDate: text('trx_date').notNull(), // YYYY-MM-DD
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    cashierUserId: uuid('cashier_user_id').references(() => users.id, { onDelete: 'set null' }),
    cashierName: text('cashier_name').notNull(),
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    customerName: text('customer_name').notNull(),
    customerPhone: text('customer_phone'),
    barberId: uuid('barber_id')
      .notNull()
      .references(() => barbers.id),
    barberName: text('barber_name').notNull(),
    subtotal: integer('subtotal').notNull().default(0),
    discountType: text('discount_type'), // 'amount' | 'percent'
    discountValue: integer('discount_value').notNull().default(0),
    discountAmount: integer('discount_amount').notNull().default(0),
    total: integer('total').notNull().default(0),
    barberCommissionAmount: integer('barber_commission_amount').notNull().default(0),
    loyaltyStampEarned: integer('loyalty_stamp_earned').notNull().default(0),
    loyaltyRedeemed: integer('loyalty_redeemed').notNull().default(0),
    paymentMethod: text('payment_method').notNull(), // 'cash' | 'transfer' | 'qris' | 'split'
    cashReceived: integer('cash_received'),
    cashChange: integer('cash_change'),
    notes: text('notes'),
    status: text('status').notNull().default('completed'), // 'completed' | 'void'
    voidReason: text('void_reason'),
    voidedAt: timestamp('voided_at', { withTimezone: true }),
    voidedByUserId: uuid('voided_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    isOfflineSynced: boolean('is_offline_synced').notNull().default(false),
  },
  (table) => [
    uniqueIndex('ux_trx_tenant_number').on(table.tenantId, table.trxNumber),
    uniqueIndex('ux_trx_tenant_offline').on(table.tenantId, table.clientOfflineId),
    index('ix_trx_branch_date').on(table.tenantId, table.branchId, table.trxDate, table.status),
    index('ix_trx_shift').on(table.shiftId),
  ],
);

export const transactionItems = pgTable(
  'transaction_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    transactionId: uuid('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    itemType: text('item_type').notNull(), // 'service' | 'product'
    serviceId: uuid('service_id').references(() => services.id, { onDelete: 'set null' }),
    productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),
    itemName: text('item_name').notNull(),
    unitPrice: integer('unit_price').notNull().default(0),
    qty: integer('qty').notNull().default(1),
    lineTotal: integer('line_total').notNull().default(0),
    commissionAmount: integer('commission_amount').notNull().default(0),
  },
  (table) => [index('ix_trx_items_trx').on(table.transactionId)],
);

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    shiftId: uuid('shift_id').references(() => cashShifts.id, { onDelete: 'set null' }),
    expenseDate: text('expense_date').notNull(), // YYYY-MM-DD
    category: text('category').notNull(),
    title: text('title').notNull(),
    amount: integer('amount').notNull().default(0),
    paymentMethod: text('payment_method').notNull().default('cash'),
    settlementId: uuid('settlement_id'),
    notes: text('notes'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_expenses_branch_date').on(table.tenantId, table.branchId, table.expenseDate),
  ],
);
