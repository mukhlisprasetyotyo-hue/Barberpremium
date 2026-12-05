import { sql } from 'drizzle-orm';
import type { AppDatabase } from './client.js';

export const CORE_SCHEMA_SQL: string[] = [
  `CREATE TABLE IF NOT EXISTS platform_admins (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    email text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  `CREATE TABLE IF NOT EXISTS platform_settings (
    key text PRIMARY KEY,
    value_json jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  `CREATE TABLE IF NOT EXISTS plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code text NOT NULL UNIQUE,
    name text NOT NULL,
    description text NOT NULL DEFAULT '',
    price_monthly integer NOT NULL,
    price_yearly integer NOT NULL,
    addon_branch_price_monthly integer NOT NULL DEFAULT 0,
    limits_json jsonb NOT NULL,
    features_json jsonb NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  `CREATE TABLE IF NOT EXISTS tenants (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    slug text NOT NULL UNIQUE,
    owner_name text NOT NULL,
    owner_phone text,
    owner_email text NOT NULL UNIQUE,
    timezone text NOT NULL DEFAULT 'Asia/Jakarta',
    currency text NOT NULL DEFAULT 'IDR',
    receipt_branding_json jsonb NOT NULL DEFAULT '{}'::jsonb,
    is_demo boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  `CREATE TABLE IF NOT EXISTS subscriptions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL UNIQUE REFERENCES tenants(id) ON DELETE CASCADE,
    plan_id uuid NOT NULL REFERENCES plans(id),
    status text NOT NULL DEFAULT 'trial',
    billing_cycle text NOT NULL DEFAULT 'monthly',
    addon_branches_count integer NOT NULL DEFAULT 0,
    trial_ends_at timestamptz,
    current_period_start timestamptz,
    current_period_end timestamptz,
    suspended_at timestamptz,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_subscriptions_status ON subscriptions (status)`,

  `CREATE TABLE IF NOT EXISTS subscription_invoices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_number text NOT NULL UNIQUE,
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    plan_id uuid NOT NULL REFERENCES plans(id),
    invoice_type text NOT NULL DEFAULT 'new',
    billing_cycle text NOT NULL DEFAULT 'monthly',
    addon_branches_count integer NOT NULL DEFAULT 0,
    amount integer NOT NULL,
    status text NOT NULL DEFAULT 'pending',
    wa_sent_at timestamptz,
    verified_by_admin_id uuid REFERENCES platform_admins(id),
    verified_at timestamptz,
    rejection_reason text,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_sub_invoices_tenant ON subscription_invoices (tenant_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS ix_sub_invoices_status ON subscription_invoices (status, created_at)`,

  `CREATE TABLE IF NOT EXISTS branches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    code text NOT NULL,
    name text NOT NULL,
    slug text NOT NULL UNIQUE,
    address text,
    phone text,
    receipt_logo_path text,
    receipt_header text,
    receipt_footer text DEFAULT 'Terima kasih telah berkunjung!',
    qris_image_path text,
    show_qris_on_pos boolean NOT NULL DEFAULT false,
    opening_hours_json jsonb DEFAULT '{}'::jsonb,
    latitude double precision,
    longitude double precision,
    geofence_radius_meters integer NOT NULL DEFAULT 100,
    custom_domain text UNIQUE,
    is_archived_by_plan boolean NOT NULL DEFAULT false,
    is_active boolean NOT NULL DEFAULT true,
    is_deleted boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_branches_tenant_code ON branches (tenant_id, code)`,
  `CREATE INDEX IF NOT EXISTS ix_branches_tenant_active ON branches (tenant_id, is_deleted, is_active)`,

  `CREATE TABLE IF NOT EXISTS custom_roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name text NOT NULL,
    permissions_json jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_custom_roles_tenant_name ON custom_roles (tenant_id, name)`,

  `CREATE TABLE IF NOT EXISTS users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name text NOT NULL,
    email text NOT NULL UNIQUE,
    phone text,
    password_hash text NOT NULL,
    base_role text NOT NULL,
    barber_id uuid,
    is_active boolean NOT NULL DEFAULT true,
    is_archived_by_plan boolean NOT NULL DEFAULT false,
    last_login_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_users_tenant_role ON users (tenant_id, base_role, is_active)`,

  `CREATE TABLE IF NOT EXISTS user_branch_roles (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES branches(id) ON DELETE CASCADE,
    role text NOT NULL,
    custom_role_id uuid REFERENCES custom_roles(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_ubr_tenant_user ON user_branch_roles (tenant_id, user_id, branch_id)`,

  `CREATE TABLE IF NOT EXISTS refresh_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    device_info text,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_refresh_tokens_user ON refresh_tokens (user_id)`,

  `CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_pwd_reset_user ON password_reset_tokens (user_id)`,

  `CREATE TABLE IF NOT EXISTS audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES branches(id) ON DELETE SET NULL,
    actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    actor_role text NOT NULL,
    action text NOT NULL,
    entity_type text,
    entity_id text,
    summary text NOT NULL,
    metadata_json jsonb,
    ip_address text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_audit_logs_tenant_created ON audit_logs (tenant_id, created_at)`,

  `CREATE TABLE IF NOT EXISTS services (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name text NOT NULL,
    default_price integer NOT NULL DEFAULT 0,
    duration_minutes integer,
    is_active boolean NOT NULL DEFAULT true,
    is_deleted boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_services_tenant_active ON services (tenant_id, is_deleted, is_active)`,

  `CREATE TABLE IF NOT EXISTS branch_service_prices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    service_id uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    price_override integer NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_branch_service_price ON branch_service_prices (branch_id, service_id)`,
  `CREATE INDEX IF NOT EXISTS ix_bsp_tenant_branch ON branch_service_prices (tenant_id, branch_id)`,

  `CREATE TABLE IF NOT EXISTS barbers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    home_branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    name text NOT NULL,
    phone text,
    commission_type text NOT NULL DEFAULT 'percent',
    commission_value integer NOT NULL DEFAULT 0,
    base_salary integer NOT NULL DEFAULT 0,
    is_active boolean NOT NULL DEFAULT true,
    is_deleted boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_barbers_tenant_branch ON barbers (tenant_id, home_branch_id, is_deleted)`,

  `CREATE TABLE IF NOT EXISTS customers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    origin_branch_id uuid REFERENCES branches(id) ON DELETE SET NULL,
    name text NOT NULL,
    phone text,
    notes text,
    stamp_balance integer NOT NULL DEFAULT 0,
    total_redeemed_stamps integer NOT NULL DEFAULT 0,
    visit_count integer NOT NULL DEFAULT 0,
    total_spent integer NOT NULL DEFAULT 0,
    last_visit_at timestamptz,
    is_deleted boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_customers_tenant_name ON customers (tenant_id, is_deleted, name)`,
  `CREATE INDEX IF NOT EXISTS ix_customers_tenant_phone ON customers (tenant_id, phone)`,

  `CREATE TABLE IF NOT EXISTS customer_branch_stamps (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    stamp_balance integer NOT NULL DEFAULT 0,
    total_redeemed_stamps integer NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_customer_branch_stamp ON customer_branch_stamps (customer_id, branch_id)`,

  `CREATE TABLE IF NOT EXISTS products (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    sku text,
    name text NOT NULL,
    category text NOT NULL DEFAULT 'retail',
    unit text NOT NULL DEFAULT 'pcs',
    sell_price integer NOT NULL DEFAULT 0,
    cost_price integer NOT NULL DEFAULT 0,
    commission_type text NOT NULL DEFAULT 'none',
    commission_value integer NOT NULL DEFAULT 0,
    track_stock boolean NOT NULL DEFAULT false,
    is_active boolean NOT NULL DEFAULT true,
    is_deleted boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_products_tenant_active ON products (tenant_id, is_deleted, is_active)`,

  `CREATE TABLE IF NOT EXISTS cash_shifts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    shift_date text NOT NULL,
    opened_at timestamptz NOT NULL DEFAULT now(),
    closed_at timestamptz,
    opened_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    opened_by_name text NOT NULL,
    closed_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    closed_by_name text,
    opening_cash integer NOT NULL DEFAULT 0,
    expected_cash_sales integer NOT NULL DEFAULT 0,
    expected_cash_expenses integer NOT NULL DEFAULT 0,
    expected_cash_drawer integer NOT NULL DEFAULT 0,
    actual_cash_counted integer,
    cash_variance integer,
    total_qris integer NOT NULL DEFAULT 0,
    total_transfer integer NOT NULL DEFAULT 0,
    trx_count integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'open',
    notes text
  )`,
  `CREATE INDEX IF NOT EXISTS ix_cash_shifts_branch_status ON cash_shifts (tenant_id, branch_id, status)`,

  `CREATE TABLE IF NOT EXISTS trx_counters (
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    trx_date text NOT NULL,
    last_seq integer NOT NULL DEFAULT 0,
    PRIMARY KEY (branch_id, trx_date)
  )`,

  `CREATE TABLE IF NOT EXISTS transactions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    shift_id uuid REFERENCES cash_shifts(id) ON DELETE SET NULL,
    trx_number text NOT NULL,
    client_offline_id text,
    trx_date text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    cashier_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    cashier_name text NOT NULL,
    customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
    customer_name text NOT NULL,
    customer_phone text,
    barber_id uuid NOT NULL REFERENCES barbers(id),
    barber_name text NOT NULL,
    subtotal integer NOT NULL DEFAULT 0,
    discount_type text,
    discount_value integer NOT NULL DEFAULT 0,
    discount_amount integer NOT NULL DEFAULT 0,
    total integer NOT NULL DEFAULT 0,
    barber_commission_amount integer NOT NULL DEFAULT 0,
    loyalty_stamp_earned integer NOT NULL DEFAULT 0,
    loyalty_redeemed integer NOT NULL DEFAULT 0,
    payment_method text NOT NULL,
    cash_received integer,
    cash_change integer,
    notes text,
    status text NOT NULL DEFAULT 'completed',
    void_reason text,
    voided_at timestamptz,
    voided_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    is_offline_synced boolean NOT NULL DEFAULT false
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_trx_tenant_number ON transactions (tenant_id, trx_number)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_trx_tenant_offline ON transactions (tenant_id, client_offline_id) WHERE client_offline_id IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS ix_trx_branch_date ON transactions (tenant_id, branch_id, trx_date, status)`,
  `CREATE INDEX IF NOT EXISTS ix_trx_shift ON transactions (shift_id)`,

  `CREATE TABLE IF NOT EXISTS transaction_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    transaction_id uuid NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    item_type text NOT NULL,
    service_id uuid REFERENCES services(id) ON DELETE SET NULL,
    product_id uuid REFERENCES products(id) ON DELETE SET NULL,
    item_name text NOT NULL,
    unit_price integer NOT NULL DEFAULT 0,
    qty integer NOT NULL DEFAULT 1,
    line_total integer NOT NULL DEFAULT 0,
    commission_amount integer NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS ix_trx_items_trx ON transaction_items (transaction_id)`,

  `CREATE TABLE IF NOT EXISTS expenses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    shift_id uuid REFERENCES cash_shifts(id) ON DELETE SET NULL,
    expense_date text NOT NULL,
    category text NOT NULL,
    title text NOT NULL,
    amount integer NOT NULL DEFAULT 0,
    payment_method text NOT NULL DEFAULT 'cash',
    settlement_id uuid,
    notes text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    is_deleted boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_expenses_branch_date ON expenses (tenant_id, branch_id, expense_date)`,

  `CREATE TABLE IF NOT EXISTS barber_adjustments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    barber_id uuid NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
    adj_date text NOT NULL,
    type text NOT NULL,
    amount integer NOT NULL DEFAULT 0,
    note text,
    approval_status text NOT NULL DEFAULT 'approved',
    settlement_id uuid,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_barber_adj_tenant_barber ON barber_adjustments (tenant_id, barber_id, adj_date)`,

  `CREATE TABLE IF NOT EXISTS barber_settlements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    barber_id uuid NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
    barber_name text NOT NULL,
    period_from text NOT NULL,
    period_to text NOT NULL,
    trx_count integer NOT NULL DEFAULT 0,
    gross_revenue integer NOT NULL DEFAULT 0,
    commission_total integer NOT NULL DEFAULT 0,
    base_salary integer NOT NULL DEFAULT 0,
    bonus_total integer NOT NULL DEFAULT 0,
    kasbon_total integer NOT NULL DEFAULT 0,
    deduction_total integer NOT NULL DEFAULT 0,
    net_payout integer NOT NULL DEFAULT 0,
    paid_at timestamptz NOT NULL DEFAULT now(),
    paid_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_barber_settle_tenant ON barber_settlements (tenant_id, barber_id, period_to)`,

  `CREATE TABLE IF NOT EXISTS approval_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    request_type text NOT NULL,
    entity_type text,
    entity_id text,
    payload_json jsonb,
    reason text NOT NULL,
    requested_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    requested_by_name text NOT NULL,
    status text NOT NULL DEFAULT 'pending',
    reviewed_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    reviewed_by_name text,
    reviewed_at timestamptz,
    review_note text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_approvals_tenant_status ON approval_requests (tenant_id, status, created_at)`,

  `CREATE TABLE IF NOT EXISTS notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES branches(id) ON DELETE SET NULL,
    recipient_user_id uuid REFERENCES users(id) ON DELETE CASCADE,
    type text NOT NULL,
    title text NOT NULL,
    body text NOT NULL,
    entity_url text,
    is_read boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_notifications_recipient ON notifications (tenant_id, recipient_user_id, is_read)`,

  `CREATE TABLE IF NOT EXISTS branch_stocks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES branches(id) ON DELETE CASCADE,
    warehouse_name text,
    product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    qty_on_hand integer NOT NULL DEFAULT 0,
    min_stock_alert integer NOT NULL DEFAULT 5,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_branch_stock_product ON branch_stocks (branch_id, product_id)`,
  `CREATE INDEX IF NOT EXISTS ix_branch_stocks_tenant ON branch_stocks (tenant_id, branch_id)`,

  `CREATE TABLE IF NOT EXISTS stock_movements (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES branches(id) ON DELETE CASCADE,
    product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    movement_type text NOT NULL,
    qty_delta integer NOT NULL,
    qty_after integer NOT NULL,
    reference_type text,
    reference_id text,
    note text,
    created_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_stock_movements_branch ON stock_movements (tenant_id, branch_id, created_at)`,

  `CREATE TABLE IF NOT EXISTS transaction_payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    transaction_id uuid NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    method text NOT NULL,
    amount integer NOT NULL,
    reference_no text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_trx_payments_trx ON transaction_payments (transaction_id)`,

  `CREATE TABLE IF NOT EXISTS packages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES branches(id) ON DELETE CASCADE,
    name text NOT NULL,
    price integer NOT NULL DEFAULT 0,
    quota_visits integer NOT NULL DEFAULT 4,
    validity_days integer NOT NULL DEFAULT 90,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_packages_tenant ON packages (tenant_id, branch_id)`,

  `CREATE TABLE IF NOT EXISTS customer_packages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    package_id uuid NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
    branch_id uuid REFERENCES branches(id) ON DELETE SET NULL,
    remaining_visits integer NOT NULL,
    expires_at timestamptz NOT NULL,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_cust_packages_customer ON customer_packages (tenant_id, customer_id, status)`,

  `CREATE TABLE IF NOT EXISTS barber_attendances (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    barber_id uuid NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
    attendance_date text NOT NULL,
    clock_in_at timestamptz NOT NULL DEFAULT now(),
    clock_in_lat double precision,
    clock_in_lng double precision,
    clock_in_distance_m integer,
    clock_in_photo_path text,
    clock_out_at timestamptz,
    clock_out_photo_path text,
    status text NOT NULL DEFAULT 'present',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_barber_att_date ON barber_attendances (tenant_id, branch_id, attendance_date)`,

  `CREATE TABLE IF NOT EXISTS bookings (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    booking_code text NOT NULL,
    source text NOT NULL DEFAULT 'online',
    customer_id uuid REFERENCES customers(id) ON DELETE SET NULL,
    customer_name text NOT NULL,
    customer_phone text,
    barber_id uuid REFERENCES barbers(id) ON DELETE SET NULL,
    barber_name text,
    service_id uuid REFERENCES services(id) ON DELETE SET NULL,
    service_name text,
    booking_date text NOT NULL,
    slot_time text NOT NULL,
    queue_number integer NOT NULL,
    status text NOT NULL DEFAULT 'booked',
    transaction_id uuid REFERENCES transactions(id) ON DELETE SET NULL,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_bookings_branch_date ON bookings (tenant_id, branch_id, booking_date, status)`,

  `CREATE TABLE IF NOT EXISTS barber_branch_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    barber_id uuid NOT NULL REFERENCES barbers(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    valid_from text NOT NULL,
    valid_to text NOT NULL,
    is_primary boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_barber_roam_branch ON barber_branch_assignments (tenant_id, branch_id, valid_from, valid_to)`,

  `CREATE TABLE IF NOT EXISTS stock_transfers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    transfer_number text NOT NULL UNIQUE,
    from_branch_id uuid REFERENCES branches(id) ON DELETE SET NULL,
    to_branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    status text NOT NULL DEFAULT 'in_transit',
    requested_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    received_by_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
    shipped_at timestamptz NOT NULL DEFAULT now(),
    received_at timestamptz,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS ix_stock_transfers_tenant ON stock_transfers (tenant_id, status)`,

  `CREATE TABLE IF NOT EXISTS stock_transfer_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    transfer_id uuid NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
    product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    product_name text NOT NULL,
    qty_sent integer NOT NULL,
    qty_received integer
  )`,
  `CREATE INDEX IF NOT EXISTS ix_stock_transfer_items_tf ON stock_transfer_items (transfer_id)`,

  `CREATE TABLE IF NOT EXISTS service_consumables (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    service_id uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    qty_per_service integer NOT NULL DEFAULT 1,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ux_service_consumable ON service_consumables (service_id, product_id)`,
];

export async function ensureCoreSchema(db: AppDatabase): Promise<void> {
  for (const stmt of CORE_SCHEMA_SQL) {
    await db.execute(sql.raw(stmt));
  }
}
