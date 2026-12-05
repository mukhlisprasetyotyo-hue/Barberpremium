import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches } from './auth.js';
import { tenants } from './platform.js';

export const services = pgTable(
  'services',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    defaultPrice: integer('default_price').notNull().default(0),
    durationMinutes: integer('duration_minutes'),
    isActive: boolean('is_active').notNull().default(true),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ix_services_tenant_active').on(table.tenantId, table.isDeleted, table.isActive)],
);

export const branchServicePrices = pgTable(
  'branch_service_prices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
    priceOverride: integer('price_override').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ux_branch_service_price').on(table.branchId, table.serviceId),
    index('ix_bsp_tenant_branch').on(table.tenantId, table.branchId),
  ],
);

export const barbers = pgTable(
  'barbers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    homeBranchId: uuid('home_branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    phone: text('phone'),
    commissionType: text('commission_type').notNull().default('percent'), // 'percent' | 'fixed_per_trx' | 'fixed_per_item'
    commissionValue: integer('commission_value').notNull().default(0),
    baseSalary: integer('base_salary').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_barbers_tenant_branch').on(table.tenantId, table.homeBranchId, table.isDeleted),
  ],
);

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    originBranchId: uuid('origin_branch_id').references(() => branches.id, {
      onDelete: 'set null',
    }),
    name: text('name').notNull(),
    phone: text('phone'),
    notes: text('notes'), // catatan teks biasa, tanpa foto referensi
    stampBalance: integer('stamp_balance').notNull().default(0),
    totalRedeemedStamps: integer('total_redeemed_stamps').notNull().default(0),
    visitCount: integer('visit_count').notNull().default(0),
    totalSpent: integer('total_spent').notNull().default(0),
    lastVisitAt: timestamp('last_visit_at', { withTimezone: true }),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_customers_tenant_name').on(table.tenantId, table.isDeleted, table.name),
    index('ix_customers_tenant_phone').on(table.tenantId, table.phone),
  ],
);

export const customerBranchStamps = pgTable(
  'customer_branch_stamps',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    stampBalance: integer('stamp_balance').notNull().default(0),
    totalRedeemedStamps: integer('total_redeemed_stamps').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('ux_customer_branch_stamp').on(table.customerId, table.branchId)],
);
