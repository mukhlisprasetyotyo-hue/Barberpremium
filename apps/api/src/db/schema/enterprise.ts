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
import { branches, users } from './auth.js';
import { barbers, services } from './master.js';
import { tenants } from './platform.js';
import { products } from './pos.js';

export const barberBranchAssignments = pgTable(
  'barber_branch_assignments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    barberId: uuid('barber_id')
      .notNull()
      .references(() => barbers.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    validFrom: text('valid_from').notNull(), // YYYY-MM-DD
    validTo: text('valid_to').notNull(), // YYYY-MM-DD
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_barber_roam_branch').on(table.tenantId, table.branchId, table.validFrom, table.validTo),
  ],
);

export const stockTransfers = pgTable(
  'stock_transfers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    transferNumber: text('transfer_number').notNull().unique(),
    fromBranchId: uuid('from_branch_id').references(() => branches.id, { onDelete: 'set null' }), // null = Gudang Pusat
    toBranchId: uuid('to_branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('in_transit'), // 'in_transit' | 'received' | 'cancelled'
    requestedByUserId: uuid('requested_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    receivedByUserId: uuid('received_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    shippedAt: timestamp('shipped_at', { withTimezone: true }).notNull().defaultNow(),
    receivedAt: timestamp('received_at', { withTimezone: true }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ix_stock_transfers_tenant').on(table.tenantId, table.status)],
);

export const stockTransferItems = pgTable(
  'stock_transfer_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    transferId: uuid('transfer_id')
      .notNull()
      .references(() => stockTransfers.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    productName: text('product_name').notNull(),
    qtySent: integer('qty_sent').notNull(),
    qtyReceived: integer('qty_received'),
  },
  (table) => [index('ix_stock_transfer_items_tf').on(table.transferId)],
);

export const serviceConsumables = pgTable(
  'service_consumables',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    serviceId: uuid('service_id')
      .notNull()
      .references(() => services.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    qtyPerService: integer('qty_per_service').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('ux_service_consumable').on(table.serviceId, table.productId)],
);
