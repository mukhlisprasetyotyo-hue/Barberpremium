import {
  boolean,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { branches, users } from './auth.js';
import { barbers, customers, services } from './master.js';
import { tenants } from './platform.js';
import { products, transactions } from './pos.js';

export const branchStocks = pgTable(
  'branch_stocks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'cascade' }),
    warehouseName: text('warehouse_name'),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    qtyOnHand: integer('qty_on_hand').notNull().default(0),
    minStockAlert: integer('min_stock_alert').notNull().default(5),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('ux_branch_stock_product').on(table.branchId, table.productId),
    index('ix_branch_stocks_tenant').on(table.tenantId, table.branchId),
  ],
);

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    movementType: text('movement_type').notNull(), // 'in' | 'sale' | 'void_revert' | 'opname_adjust' | 'transfer_out' | 'transfer_in'
    qtyDelta: integer('qty_delta').notNull(),
    qtyAfter: integer('qty_after').notNull(),
    referenceType: text('reference_type'),
    referenceId: text('reference_id'),
    note: text('note'),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_stock_movements_branch').on(table.tenantId, table.branchId, table.createdAt),
  ],
);

export const transactionPayments = pgTable(
  'transaction_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    transactionId: uuid('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    method: text('method').notNull(), // 'cash' | 'transfer' | 'qris' | 'package_redeem'
    amount: integer('amount').notNull(),
    referenceNo: text('reference_no'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ix_trx_payments_trx').on(table.transactionId)],
);

export const packages = pgTable(
  'packages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'cascade' }), // null = cross-branch (Enterprise)
    name: text('name').notNull(),
    price: integer('price').notNull().default(0),
    quotaVisits: integer('quota_visits').notNull().default(4),
    validityDays: integer('validity_days').notNull().default(90),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ix_packages_tenant').on(table.tenantId, table.branchId)],
);

export const customerPackages = pgTable(
  'customer_packages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    packageId: uuid('package_id')
      .notNull()
      .references(() => packages.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').references(() => branches.id, { onDelete: 'set null' }),
    remainingVisits: integer('remaining_visits').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    status: text('status').notNull().default('active'), // 'active' | 'exhausted' | 'expired'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ix_cust_packages_customer').on(table.tenantId, table.customerId, table.status)],
);

export const barberAttendances = pgTable(
  'barber_attendances',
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
    attendanceDate: text('attendance_date').notNull(), // YYYY-MM-DD
    clockInAt: timestamp('clock_in_at', { withTimezone: true }).notNull().defaultNow(),
    clockInLat: doublePrecision('clock_in_lat'),
    clockInLng: doublePrecision('clock_in_lng'),
    clockInDistanceM: integer('clock_in_distance_m'),
    clockInPhotoPath: text('clock_in_photo_path'), // auto-cleaned on VPS disk after 30 days
    clockOutAt: timestamp('clock_out_at', { withTimezone: true }),
    clockOutPhotoPath: text('clock_out_photo_path'),
    status: text('status').notNull().default('present'), // 'present' | 'late' | 'out_of_range'
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_barber_att_date').on(table.tenantId, table.branchId, table.attendanceDate),
  ],
);

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
    bookingCode: text('booking_code').notNull(),
    source: text('source').notNull().default('online'), // 'online' | 'walk_in'
    customerId: uuid('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    customerName: text('customer_name').notNull(),
    customerPhone: text('customer_phone'),
    barberId: uuid('barber_id').references(() => barbers.id, { onDelete: 'set null' }),
    barberName: text('barber_name'),
    serviceId: uuid('service_id').references(() => services.id, { onDelete: 'set null' }),
    serviceName: text('service_name'),
    bookingDate: text('booking_date').notNull(), // YYYY-MM-DD
    slotTime: text('slot_time').notNull(), // HH:MM
    queueNumber: integer('queue_number').notNull(),
    status: text('status').notNull().default('booked'), // 'booked' | 'checked_in' | 'in_service' | 'done' | 'cancelled' | 'no_show'
    transactionId: uuid('transaction_id').references(() => transactions.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('ix_bookings_branch_date').on(table.tenantId, table.branchId, table.bookingDate, table.status),
  ],
);
