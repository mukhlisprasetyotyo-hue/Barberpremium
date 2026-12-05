export type PlanCode = 'basic' | 'business' | 'enterprise';

export type FeatureKey =
  | 'custom_receipt_branding'
  | 'thermal_print'
  | 'qris_static_display'
  | 'bms_import'
  | 'offline_queue'
  | 'split_payment'
  | 'multi_branch_consolidation'
  | 'branch_price_override'
  | 'branch_manager_role'
  | 'barber_portal'
  | 'barber_full_payroll'
  | 'barber_gps_attendance'
  | 'in_app_approvals'
  | 'anti_fraud_alerts'
  | 'inventory_management'
  | 'product_commission'
  | 'shared_customers'
  | 'tv_queue_display'
  | 'online_booking'
  | 'packages_branch'
  | 'barber_roaming'
  | 'custom_roles'
  | 'stock_transfer'
  | 'consumables_hpp'
  | 'cross_branch_loyalty'
  | 'cross_branch_packages'
  | 'custom_booking_domain'
  | 'audit_export';

export interface PlanLimits {
  /** -1 means unlimited */
  max_branches: number;
  /** -1 means unlimited */
  max_users: number;
  /** -1 means unlimited */
  max_barbers: number;
  /** -1 means unlimited */
  audit_retention_days: number;
  backup_retention_days: number;
}

export type PlanFeatures = Record<FeatureKey, boolean>;

export interface PlanDefinition {
  code: PlanCode;
  name: string;
  description: string;
  price_monthly: number;
  price_yearly: number;
  addon_branch_price_monthly: number;
  sort_order: number;
  limits: PlanLimits;
  features: PlanFeatures;
}

export const DEFAULT_PLANS: PlanDefinition[] = [
  {
    code: 'basic',
    name: 'Basic',
    description: 'Untuk barbershop 1 cabang yang ingin rapi di cloud dengan cetak struk thermal & branding sendiri.',
    price_monthly: 129000,
    price_yearly: 1290000,
    addon_branch_price_monthly: 0,
    sort_order: 1,
    limits: {
      max_branches: 1,
      max_users: 3,
      max_barbers: 5,
      audit_retention_days: 30,
      backup_retention_days: 7,
    },
    features: {
      custom_receipt_branding: true,
      thermal_print: true,
      qris_static_display: true,
      bms_import: true,
      offline_queue: false,
      split_payment: false,
      multi_branch_consolidation: false,
      branch_price_override: false,
      branch_manager_role: false,
      barber_portal: false,
      barber_full_payroll: false,
      barber_gps_attendance: false,
      in_app_approvals: false,
      anti_fraud_alerts: false,
      inventory_management: false,
      product_commission: false,
      shared_customers: false,
      tv_queue_display: false,
      online_booking: false,
      packages_branch: false,
      barber_roaming: false,
      custom_roles: false,
      stock_transfer: false,
      consumables_hpp: false,
      cross_branch_loyalty: false,
      cross_branch_packages: false,
      custom_booking_domain: false,
      audit_export: false,
    },
  },
  {
    code: 'business',
    name: 'Bisnis',
    description: 'Paket terpopuler untuk barbershop multi-cabang (hingga 5 cabang + add-on), stok, absensi GPS, payroll & online booking.',
    price_monthly: 299000,
    price_yearly: 2990000,
    addon_branch_price_monthly: 75000,
    sort_order: 2,
    limits: {
      max_branches: 5,
      max_users: 25,
      max_barbers: 30,
      audit_retention_days: 365,
      backup_retention_days: 30,
    },
    features: {
      custom_receipt_branding: true,
      thermal_print: true,
      qris_static_display: true,
      bms_import: true,
      offline_queue: true,
      split_payment: true,
      multi_branch_consolidation: true,
      branch_price_override: true,
      branch_manager_role: true,
      barber_portal: true,
      barber_full_payroll: true,
      barber_gps_attendance: true,
      in_app_approvals: true,
      anti_fraud_alerts: true,
      inventory_management: true,
      product_commission: true,
      shared_customers: true,
      tv_queue_display: true,
      online_booking: true,
      packages_branch: true,
      barber_roaming: false,
      custom_roles: false,
      stock_transfer: false,
      consumables_hpp: false,
      cross_branch_loyalty: false,
      cross_branch_packages: false,
      custom_booking_domain: false,
      audit_export: false,
    },
  },
  {
    code: 'enterprise',
    name: 'Enterprise',
    description: 'Untuk jaringan barbershop & franchise skala besar tanpa batas cabang, transfer stok, roaming barber & white-label booking.',
    price_monthly: 699000,
    price_yearly: 6990000,
    addon_branch_price_monthly: 0,
    sort_order: 3,
    limits: {
      max_branches: -1,
      max_users: -1,
      max_barbers: -1,
      audit_retention_days: -1,
      backup_retention_days: 90,
    },
    features: {
      custom_receipt_branding: true,
      thermal_print: true,
      qris_static_display: true,
      bms_import: true,
      offline_queue: true,
      split_payment: true,
      multi_branch_consolidation: true,
      branch_price_override: true,
      branch_manager_role: true,
      barber_portal: true,
      barber_full_payroll: true,
      barber_gps_attendance: true,
      in_app_approvals: true,
      anti_fraud_alerts: true,
      inventory_management: true,
      product_commission: true,
      shared_customers: true,
      tv_queue_display: true,
      online_booking: true,
      packages_branch: true,
      barber_roaming: true,
      custom_roles: true,
      stock_transfer: true,
      consumables_hpp: true,
      cross_branch_loyalty: true,
      cross_branch_packages: true,
      custom_booking_domain: true,
      audit_export: true,
    },
  },
];

export const FEATURE_LABELS: Record<FeatureKey, string> = {
  custom_receipt_branding: 'Custom Branding Struk',
  thermal_print: 'Cetak Struk Thermal 58mm/80mm',
  qris_static_display: 'Tampil QRIS Statis di POS',
  bms_import: 'Import Migrasi Backup .bms',
  offline_queue: 'Mode Offline-Resilient POS',
  split_payment: 'Split Payment',
  multi_branch_consolidation: 'Dashboard Konsolidasi Cabang',
  branch_price_override: 'Override Harga per Cabang',
  branch_manager_role: 'Role Kepala Cabang',
  barber_portal: 'Portal Mandiri Barber',
  barber_full_payroll: 'Payroll & Settlement Barber',
  barber_gps_attendance: 'Absensi Selfie & GPS',
  in_app_approvals: 'Approval Jarak Jauh In-App',
  anti_fraud_alerts: 'Alert Anti-Fraud In-App',
  inventory_management: 'Inventory Stok per Cabang',
  product_commission: 'Komisi Produk Terpisah',
  shared_customers: 'Pelanggan Shared Lintas Cabang',
  tv_queue_display: 'Layar Antrean TV Display',
  online_booking: 'Online Booking Link Web',
  packages_branch: 'Paket / Bundling Cabang',
  barber_roaming: 'Barber Roaming Lintas Cabang',
  custom_roles: 'Custom Role & Permission',
  stock_transfer: 'Transfer Stok Antar Cabang',
  consumables_hpp: 'Bahan Habis Pakai (HPP)',
  cross_branch_loyalty: 'Stamp Loyalty Lintas Cabang',
  cross_branch_packages: 'Membership Lintas Cabang',
  custom_booking_domain: 'Custom Domain Booking (White-Label)',
  audit_export: 'Export Audit Log Penuh',
};
