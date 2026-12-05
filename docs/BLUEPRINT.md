# Blueprint Master — BarberSuite Premium SaaS

Dokumen ini menjadi panduan teknis dan arsitektural tunggal untuk pengembangan **BarberSuite Premium SaaS** dari **Tahap 1 (MVP Launch)** hingga **Tahap 3 (Full Enterprise)**.

---

## 1. Ringkasan Produk, Model SaaS & Alur Billing Manual

### 1.1 Transformasi Produk
**BarberSuite Premium SaaS** dibangun dengan mengadopsi domain bisnis dan UX kasir cepat dari basis aplikasi **`barber-suite-final` (v4.3.0)** — yang semula merupakan aplikasi *single-outlet offline-first* berbasis SQLite lokal — menjadi platform **SaaS Multi-Tenant, Multi-Cabang, dan Multi-User** dengan database terpusat **PostgreSQL di VPS**.

### 1.2 Target Perangkat & Cetak Struk
- **Perangkat Kasir & Operasional**: Web Browser (PC/Laptop), Tablet, dan HP (PWA + Android APK via Capacitor).
- **Cetak Struk Thermal**: Mendukung kertas **58mm** dan **80mm** melalui **RawBT Bridge** (browser Android untuk printer Bluetooth Classic murah), Bluetooth Classic/BLE (Capacitor APK / Web Bluetooth), USB/Web Serial (PC), serta fallback Print CSS terformat (universal PC & iOS Safari).
- **Custom Branding Struk**: Tersedia di **semua paket** (Basic, Bisnis, Enterprise) meliputi logo toko, nama cabang/brand, alamat, kontak, footer struk, dan tanpa watermark paksa.
- **Tampil QRIS Statis Cabang (Opsional)**: Setiap cabang dapat mengunggah gambar QRIS statis dan menampilkannya di layar POS melalui checkbox opsional saat metode bayar QRIS dipilih.

### 1.3 Batasan Tegas (*Out of Scope*)
Untuk menjaga fokus produk dan efisiensi operasional VPS:
1. **Tidak ada integrasi WhatsApp Gateway otomatis**: Semua pengiriman struk pelanggan, follow-up pelanggan >30 hari, dan konfirmasi pembayaran SaaS tetap menggunakan mekanisme manual klik `wa.me` / Web Share API.
2. **Tidak ada galeri foto / catatan gaya rambut bergambar**: Profil pelanggan hanya menyimpan catatan teks biasa (misal preferensi potongan atau catatan alergi/kebiasaan).
3. **Tidak ada perhitungan MDR QRIS maupun Pajak / Service Charge**: Nominal transaksi dihitung bersih dari subtotal dikurangi diskon tanpa layer pajak, biaya layanan (*service charge*), ataupun potongan MDR QRIS.
4. **Tidak ada backup off-site ke cloud eksternal**: Backup database PostgreSQL menggunakan `pg_dump` terjadwal lokal di volume VPS dengan retensi otomatis (tanpa integrasi R2/S3/Google Drive).

### 1.4 Alur Billing SaaS Manual + Chat WhatsApp Admin + Aktivasi Super Admin
1. **Registrasi Tenant Baru**:
   - Owner mendaftar akun baru (Brand Barbershop, Nama Owner, Email/No. HP, Password).
   - Sistem otomatis membuat `tenant`, cabang pertama, serta langganan **Free Trial 14 Hari** dengan akses fitur setara paket **Bisnis**.
2. **Pilih / Upgrade Paket atau Tambah Add-on Cabang**:
   - Di halaman **Langganan & Tagihan**, owner memilih paket (`Basic`, `Bisnis`, `Enterprise`), siklus bayar (`Bulanan` atau `Tahunan`), atau add-on tambahan cabang (khusus paket Bisnis).
   - Sistem menerbitkan `subscription_invoices` berstatus `pending` dengan nomor invoice unik (misal `INV-20261205-0001`), rincian nominal, dan informasi rekening tujuan transfer milik pengelola SaaS.
3. **Konfirmasi via WhatsApp Admin**:
   - Owner menekan tombol **"Konfirmasi Pembayaran via WhatsApp Admin"** yang langsung membuka `wa.me/<ADMIN_WA>` berisi template pesan terisi otomatis:
     - Nama Brand & Tenant ID
     - Email / No. HP Owner
     - Nomor Invoice & Paket yang dipilih
     - Periode (Bulanan/Tahunan) & Total Nominal Transfer
4. **Verifikasi & Aktivasi oleh Super Admin**:
   - Admin pengelola SaaS mengecek mutasi transfer bank secara manual.
   - Admin membuka **Super Admin Panel**, memilih invoice `pending` terkait, lalu klik **Approve & Aktifkan**.
   - Sistem otomatis mengubah invoice menjadi `paid`, memperbarui status langganan menjadi `active`, dan menghitung ulang `period_end_at` serta kuota paket.
5. **Siklus Status Langganan**:
   - `trial` (14 hari) → `active` (selama masa aktif) → `grace_period` (H+1 s.d. H+3 setelah jatuh tempo, muncul banner peringatan & tombol perpanjang via WA) → `suspended` (H+4 ke atas: akses input transaksi terkunci / *read-only* dengan layar informasi tagihan + tombol WA Admin; seluruh data tetap tersimpan aman).

---

## 2. Klasifikasi Final Paket (Basic, Bisnis, Enterprise) & Feature Flag Schema

### 2.1 Matriks Fitur & Kuota Paket

| Kategori | Fitur / Batasan | Basic | Bisnis *(Best Seller)* | Enterprise |
| :--- | :--- | :---: | :---: | :---: |
| **Kuota** | Jumlah Cabang | 1 Cabang | Hingga 5 Cabang *(bisa add-on)* | Unlimited |
| | Jumlah User Login | Maks. 3 User | Maks. 25 User | Unlimited |
| | Jumlah Barber / Capster | Maks. 5 Barber | Maks. 30 Barber | Unlimited |
| | Data Transaksi & Pelanggan | Unlimited | Unlimited | Unlimited |
| | Backup VPS Otomatis | Harian (retensi 7 hari) | Harian (retensi 30 hari) | Harian (retensi 90 hari + export penuh) |
| **POS & Struk** | POS Multi-Device (PC, Tablet, HP) | ✅ | ✅ | ✅ |
| | Cetak Thermal (58mm/80mm — RawBT Android, Bluetooth, USB & Print CSS) | ✅ | ✅ | ✅ |
| | **Custom Branding Struk** | ✅ | ✅ | ✅ |
| | **Tampil QRIS Statis Cabang di Layar POS** *(opsional via checkbox)* | ✅ | ✅ | ✅ |
| | Kirim Struk WA Manual (`wa.me` / Share) | ✅ | ✅ | ✅ |
| | Tunai, Transfer, QRIS + Kembalian | ✅ | ✅ | ✅ |
| | Diskon Nominal/Persen & Void Transaksi | ✅ | ✅ | ✅ |
| | Offline-Resilient Mode *(antrean saat internet putus)* | — | ✅ | ✅ |
| | Split Payment *(campur metode bayar)* | — | ✅ | ✅ |
| | Paket / Bundling & Membership | — | ✅ *(per cabang)* | ✅ *(lintas cabang)* |
| **Multi-Cabang & SDM** | Role Dasar (Owner & Kasir) | ✅ | ✅ | ✅ |
| | Role Kepala Cabang / Manager *(isolasi 1 cabang)* | — | ✅ | ✅ |
| | Portal Mandiri Barber *(antrean, komisi, kasbon pribadi)* | — | ✅ | ✅ |
| | Dashboard Konsolidasi & Komparasi Cabang | — | ✅ | ✅ |
| | Absensi Barber (Clock-in Selfie + GPS Geofencing) | — | ✅ | ✅ |
| | Override Harga Layanan per Cabang | — | ✅ | ✅ |
| | Barber Roaming / Mutasi Antar Cabang | — | — | ✅ |
| | Custom Role & Granular Permission | — | — | ✅ |
| **Keuangan & Anti-Fraud** | Buka/Tutup Shift Kasir & Selisih Kas | ✅ | ✅ | ✅ |
| | Pengeluaran Operasional & Laba Bersih | ✅ | ✅ | ✅ |
| | Laporan Harian/Mingguan/Bulanan + Export CSV/PDF | ✅ | ✅ | ✅ |
| | Komisi Barber (%, per trx, per item) | ✅ | ✅ | ✅ |
| | Payroll Lengkap (Gaji Pokok, Kasbon, Bonus, Tip, Settlement) | — | ✅ | ✅ |
| | Approval Jarak Jauh In-App *(Void, Diskon Tinggi, Kasbon)* | — | ✅ | ✅ |
| | Alert Anti-Fraud In-App *(selisih kas, void, telat buka shift)* | — | ✅ | ✅ |
| | Audit Log Lengkap | 30 hari | 1 tahun | Unlimited + Export Audit |
| **Produk & Stok** | Jual Produk Retail di POS | ✅ *(tanpa kontrol stok)* | ✅ *(dengan stok cabang)* | ✅ *(dengan stok cabang)* |
| | Komisi Produk Terpisah dari Komisi Jasa | — | ✅ | ✅ |
| | Stok Opname & Alert Stok Menipis | — | ✅ | ✅ |
| | Transfer Stok Antar Cabang & Gudang Pusat | — | — | ✅ |
| | Pelacakan Bahan Habis Pakai (*Consumables* / HPP) | — | — | ✅ |
| **Pelanggan & Booking** | Database Pelanggan, Riwayat & Import | ✅ | ✅ | ✅ |
| | **Import Migrasi Backup `.bms`** *(dari `barber-suite-final`)* | ✅ | ✅ | ✅ |
| | Filter Pelanggan >30 Hari + Follow-Up WA Manual | ✅ | ✅ | ✅ |
| | Stamp Card Loyalty | ✅ *(per cabang)* | ✅ *(per cabang)* | ✅ *(lintas cabang)* |
| | Pelanggan Shared Lintas Cabang | — | ✅ | ✅ |
| | Layar Antrean Digital (TV Display) | — | ✅ | ✅ |
| | **Online Booking via Link Web per Cabang** | — | ✅ | ✅ |
| | **Custom Domain / White-Label Halaman Booking** | — | — | ✅ |

### 2.2 Skema Data-Driven Plan (`limits_json` & `features_json`)
Seluruh batasan dan fitur paket disimpan di tabel `plans` pada PostgreSQL dan dievaluasi secara dinamis di backend middleware serta frontend UI:

```json
{
  "code": "business",
  "name": "Bisnis",
  "price_monthly": 299000,
  "price_yearly": 2990000,
  "addon_branch_price_monthly": 75000,
  "limits": {
    "max_branches": 5,
    "max_users": 25,
    "max_barbers": 30,
    "audit_retention_days": 365,
    "backup_retention_days": 30
  },
  "features": {
    "custom_receipt_branding": true,
    "thermal_print": true,
    "offline_queue": true,
    "split_payment": true,
    "multi_branch_consolidation": true,
    "branch_price_override": true,
    "branch_manager_role": true,
    "barber_portal": true,
    "barber_full_payroll": true,
    "barber_gps_attendance": true,
    "in_app_approvals": true,
    "anti_fraud_alerts": true,
    "inventory_management": true,
    "product_commission": true,
    "shared_customers": true,
    "tv_queue_display": true,
    "online_booking": true,
    "packages_branch": true,
    "barber_roaming": false,
    "custom_roles": false,
    "stock_transfer": false,
    "consumables_hpp": false,
    "cross_branch_loyalty": false,
    "cross_branch_packages": false,
    "custom_booking_domain": false,
    "audit_export": false
  }
}
```

> **Catatan**: Paket `basic` mengatur `max_branches: 1, max_users: 3, max_barbers: 5, audit_retention_days: 30, backup_retention_days: 7` dengan `custom_receipt_branding: true` dan `thermal_print: true`. Paket `enterprise` menggunakan nilai `-1` untuk kuota unlimited (`max_branches: -1, max_users: -1, max_barbers: -1, audit_retention_days: -1`) dan seluruh `features` bernilai `true`.

---

## 3. Arsitektur Sistem, Tech Stack & Deployment VPS

### 3.1 Diagram Arsitektur Sistem

```mermaid
flowchart TD
    C1["Kasir & Backoffice (PC / Tablet / HP PWA & APK)"] --> RP["Caddy Reverse Proxy (Auto HTTPS & On-Demand TLS)"]
    C2["Portal Barber & Absensi GPS (HP)"] --> RP
    C3["TV Antrean & Halaman Booking Publik"] --> RP
    C4["Super Admin Panel"] --> RP
    C1 -. "Bluetooth / Web Serial / Print CSS" .-> TP["Printer Thermal 58mm / 80mm"]

    RP --> WEB["Static Frontend SPA (apps/web)"]
    RP --> API["Backend API Server (apps/api: Hono + Node 22 + Drizzle + SSE)"]

    API --> PG["PostgreSQL 16 (Multi-Tenant DB)"]
    API --> ST["File Storage Lokal VPS (Logo, QRIS Statis & Selfie WebP)"]
    CRON["Backup & Cleanup Cron Worker (pg_dump Harian + Hapus Selfie 30 Hari)"] --> PG
    CRON --> ST
    CRON --> BKP["Volume Backup Lokal VPS (pg_dump Harian)"]
```

### 3.2 Pilihan Tech Stack
- **Monorepo Manager**: `pnpm` workspaces.
- **Frontend (`apps/web`)**:
  - React 18 + TypeScript + Vite + Tailwind CSS + `lucide-react` + `recharts` (diadopsi dari `barber-suite-final`).
  - State & Data Fetching: **TanStack Query** (server state + cache), **Zustand** (UI & cart state POS), **Dexie (IndexedDB)** (cache offline & antrean transaksi saat Wi-Fi putus).
  - Form & Validasi: `react-hook-form` + `zod` (berbagi skema dari `packages/shared`).
  - Mobile & PWA: `vite-plugin-pwa` + **Capacitor 6** (untuk APK Android kasir & cetak Bluetooth native).
- **Backend (`apps/api`)**:
  - **Node.js 22 LTS + TypeScript + Hono** (sangat ringan di RAM VPS, cepat, middleware bersih, native SSE support).
  - **Drizzle ORM** + `pg` (query SQL eksplisit, type-safe, migrasi terstruktur, sangat efisien untuk agregasi laporan multi-cabang).
  - **Auth**: JWT Access Token (pendek, 15 menit) + Refresh Token tersimpan hash-nya di database (rotasi token), password hash dengan `argon2id` / `bcryptjs`.
  - **Image Processing**: `sharp` untuk kompresi otomatis logo struk, gambar QRIS statis, & foto selfie absensi ke format WebP (<50 KB).
- **Database (`PostgreSQL 16`)**:
  - Mendukung row-level locking (`SELECT ... FOR UPDATE`) untuk penomoran transaksi per cabang, CTE/window functions untuk laporan komparasi cabang, dan JSONB untuk konfigurasi paket & snapshot metadata.
- **Reverse Proxy, Monitoring & Deployment VPS**:
  - **Docker Compose** pada 1 VPS (rekomendasi awal: **2 vCPU / 4 GB RAM / 60 GB NVMe SSD**, Ubuntu 24.04 LTS).
  - **Caddy** menangani Auto HTTPS (Let's Encrypt) untuk domain utama SaaS sekaligus **On-Demand TLS** untuk custom domain halaman booking paket Enterprise.
  - **Backup & Cleanup Cron**: Container cron menjalankan `pg_dump` terkompres setiap pukul 02.00 WIB dan menyimpannya ke volume lokal VPS dengan rotasi retensi otomatis (tanpa backup off-site ke cloud eksternal), sekaligus menjalankan **pembersihan otomatis file foto selfie absensi yang berusia >30 hari** agar disk VPS tetap hemat.
  - **Monitoring VPS Ringan**: **Uptime Kuma** untuk memantau uptime API, penggunaan RAM, dan kapasitas disk VPS dengan notifikasi alert ke admin.

---

## 4. Struktur Monorepo & Peta Adopsi dari `barber-suite-final`

### 4.1 Pohon Direktori Monorepo

```text
BARBERSUITE PREMIUM/
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
├── .env.example
├── docs/
│   └── BLUEPRINT.md
├── infra/
│   ├── docker-compose.yml
│   ├── docker-compose.prod.yml
│   ├── Caddyfile
│   ├── Dockerfile.api
│   ├── Dockerfile.web
│   └── scripts/
│       └── backup-db.sh
├── packages/
│   └── shared/
│       ├── package.json
│       └── src/
│           ├── types/          # Domain types, API DTOs, Plan limits & features
│           ├── schemas/        # Zod schemas (Auth, POS, Branch, Plan, Booking, dll.)
│           ├── constants/      # Roles, Permissions, Audit actions, Expense categories
│           ├── utils/          # money, date, phone, commission calculator, receipt formatter
│           └── thermal/        # ESC/POS command builder 58mm & 80mm
├── apps/
│   ├── api/
│   │   ├── package.json
│   │   ├── drizzle.config.ts
│   │   └── src/
│   │       ├── index.ts
│   │       ├── env.ts
│   │       ├── db/
│   │       │   ├── index.ts
│   │       │   ├── schema/     # Definisi tabel Drizzle per domain
│   │       │   ├── migrations/
│   │       │   └── seed.ts     # Seed plans (Basic, Bisnis, Enterprise) & Super Admin awal
│   │       ├── middlewares/    # auth, tenant, subscription, featureGate, quota, rbac, branchScope
│   │       ├── modules/
│   │       │   ├── superadmin/
│   │       │   ├── auth/
│   │       │   ├── billing/
│   │       │   ├── tenants/
│   │       │   ├── branches/
│   │       │   ├── users/
│   │       │   ├── services/
│   │       │   ├── products/
│   │       │   ├── inventory/
│   │       │   ├── barbers/
│   │       │   ├── customers/
│   │       │   ├── pos/
│   │       │   ├── shifts/
│   │       │   ├── expenses/
│   │       │   ├── reports/
│   │       │   ├── approvals/
│   │       │   ├── notifications/
│   │       │   ├── bookings/
│   │       │   ├── attendance/
│   │       │   └── audit/
│   │       └── realtime/       # SSE hub (TV queue, approvals, alerts)
│   └── web/
│       ├── package.json
│       ├── vite.config.ts
│       ├── capacitor.config.ts
│       └── src/
│           ├── main.tsx
│           ├── routes.tsx
│           ├── lib/            # apiClient, authStorage, offlineDb (Dexie), thermalAdapters
│           ├── stores/         # authStore, branchStore, cartStore, uiStore
│           ├── components/     # UI primitives, AppShell + BranchSwitcher, FeatureGateBanner
│           └── features/
│               ├── auth/
│               ├── billing/
│               ├── superadmin/
│               ├── dashboard/
│               ├── branches/
│               ├── users/
│               ├── pos/
│               ├── receipt/
│               ├── shifts/
│               ├── services/
│               ├── products/
│               ├── inventory/
│               ├── barbers/
│               ├── barber-portal/
│               ├── attendance/
│               ├── customers/
│               ├── expenses/
│               ├── reports/
│               ├── approvals/
│               ├── queue-tv/
│               ├── booking-public/
│               ├── audit/
│               └── settings/
```

### 4.2 Peta Adopsi dari `barber-suite-final`

| Aspek di `barber-suite-final` | Keputusan di `BARBERSUITE PREMIUM` | Penjelasan Konkret |
| :--- | :--- | :--- |
| `src/components/ui/*` (Button, Card, Modal, Input, Select, Badge, Toast, ConfirmDialog, Skeleton, EmptyState) | **Diadopsi & disempurnakan** | Dipindahkan ke `apps/web/src/components/ui/` dengan dukungan responsif PC/Tablet/HP yang lebih luas (tidak hanya mobile-narrow). |
| `src/components/layout/*` (`AppShell`, `BottomNav`, `PageHeader`) | **Diadopsi & diperluas** | Ditambah sidebar desktop/tablet, **Branch Switcher**, **Bell Notifikasi/Approval**, dan banner status langganan (`trial`/`grace_period`). |
| `src/lib/*` (`money.ts`, `date.ts`, `phone.ts`, `csv.ts`, `pdf.ts`) | **Diadopsi ke `packages/shared` & `apps/web`** | Format Rupiah, normalisasi nomor WA `62xxx`, export CSV UTF-8 BOM, dan generator laporan PDF dipertahankan. |
| Alur fitur `pos`, `receipt`, `barbers`, `customers`, `expenses`, `reports`, `services`, `audit`, `settings` | **Diadopsi alur bisnis & UX-nya** | Flow kasir <30 detik, hitung kembalian, void transaksi, komisi (`percent` / `fixed_per_trx` / `fixed_per_item`), kasbon/bonus/tip/settlement, shift kasir, dan stamp loyalty diadaptasi ke API multi-cabang. |
| `src/db/*` (`sql.js`, `jeep-sqlite`, `@capacitor-community/sqlite`, `migrations/001..003`) | **Diganti total** | Diganti dengan PostgreSQL + Drizzle ORM di `apps/api` dan REST API + TanStack Query di `apps/web`. |
| `OwnerPinGateModal`, `PinLockScreen`, `activeRole` lokal | **Diganti total** | Diganti dengan autentikasi JWT + RBAC per cabang + **In-App Approval Request** jarak jauh ke Owner/Kepala Cabang. |
| `BackupPage.tsx` & file `.bms` (`backupService.ts`) | **Diganti + Import Migrasi** | Backup database ditangani otomatis di volume lokal VPS (`pg_dump`), Owner mendapat fitur Export Laporan/Data (CSV/PDF/JSON), plus fitur **Import Backup `.bms`** untuk migrasi pengguna `barber-suite-final` ke cabang cloud. |
| `freeTier.ts`, `license.ts`, `ProGlassLock.tsx` | **Diganti total** | Diganti dengan sistem `plans` + `subscriptions` + `FeatureGate` berbasis server & Super Admin Panel. |
| Fitur Baru (belum ada di `barber-suite-final`) | **Dibangun baru** | Super Admin Panel, Billing Manual + WA Admin, Multi-Cabang & Konsolidasi, Thermal ESC/POS Printer Engine, Offline Queue (`Dexie`), Inventory & Transfer Stok, Portal Barber & Absensi GPS/Selfie, TV Antrean, Online Booking, SSE Realtime. |

---

## 5. Desain Database PostgreSQL Menyeluruh (ERD & Spesifikasi Tabel)

Konvensi standar seluruh tabel:
- **Primary Key**: `uuid` (`gen_random_uuid()`).
- **Timestamp**: `timestamptz` (UTC di DB, ditampilkan dalam zona waktu cabang misal `Asia/Jakarta`).
- **Uang / Nominal**: `bigint` atau `integer` dalam satuan Rupiah bulat (menghindari galat *floating-point*).
- **Isolasi Tenant**: Semua tabel operasional tenant wajib memiliki `tenant_id` dengan index komposit `(tenant_id, ...)` untuk mencegah kebocoran data lintas penyewa.

### 5.1 Entity-Relationship Diagram (Inti SaaS & Operasional)

```mermaid
erDiagram
    PLANS ||--o{ SUBSCRIPTIONS : defines
    TENANTS ||--|| SUBSCRIPTIONS : has
    TENANTS ||--o{ SUBSCRIPTION_INVOICES : billed_by
    TENANTS ||--o{ BRANCHES : owns
    TENANTS ||--o{ USERS : employs
    TENANTS ||--o{ SERVICES : offers
    TENANTS ||--o{ PRODUCTS : sells
    TENANTS ||--o{ BARBERS : has
    TENANTS ||--o{ CUSTOMERS : serves

    BRANCHES ||--o{ USER_BRANCH_ROLES : scopes
    USERS ||--o{ USER_BRANCH_ROLES : assigned_to
    CUSTOM_ROLES ||--o{ USER_BRANCH_ROLES : customizes

    BRANCHES ||--o{ CASH_SHIFTS : opens
    BRANCHES ||--o{ TRANSACTIONS : records
    CASH_SHIFTS ||--o{ TRANSACTIONS : groups
    BARBERS ||--o{ TRANSACTIONS : performs
    CUSTOMERS ||--o{ TRANSACTIONS : pays

    TRANSACTIONS ||--o{ TRANSACTION_ITEMS : contains
    TRANSACTIONS ||--o{ TRANSACTION_PAYMENTS : settled_with
    BRANCHES ||--o{ EXPENSES : spends
    BRANCHES ||--o{ BOOKINGS : schedules
    BARBERS ||--o{ BARBER_ATTENDANCES : clocks_in
```

### 5.2 Spesifikasi Tabel per Domain

#### Domain A — SaaS Platform, Paket & Billing Manual
1. `platform_admins`: `id`, `name`, `email` (unique), `password_hash`, `is_active`, `created_at`.
2. `platform_settings`: `key` (PK), `value_json` (nomor WA admin SaaS, template pesan konfirmasi WA, daftar rekening bank transfer tujuan, durasi trial default), `updated_at`.
3. `plans`: `id`, `code` (`basic` | `business` | `enterprise`, unique), `name`, `description`, `price_monthly`, `price_yearly`, `addon_branch_price_monthly`, `limits_json`, `features_json`, `is_active`, `sort_order`.
4. `tenants`: `id`, `name`, `slug` (unique), `owner_name`, `owner_phone`, `owner_email` (unique), `timezone` (default `'Asia/Jakarta'`), `currency` (default `'IDR'`), `receipt_branding_json` (logo path, tagline, default footer), `is_demo` (boolean default `false` — untuk tenant Sandbox 1-klik yang di-reset harian), `created_at`, `updated_at`.
5. `subscriptions`: `id`, `tenant_id` (unique FK), `plan_id` (FK), `status` (`trial` | `active` | `grace_period` | `suspended`), `billing_cycle` (`monthly` | `yearly`), `addon_branches_count`, `trial_ends_at`, `current_period_start`, `current_period_end`, `suspended_at`, `notes`, `updated_at`.
6. `subscription_invoices`: `id`, `invoice_number` (unique), `tenant_id` (FK), `plan_id` (FK), `invoice_type` (`new` | `renewal` | `upgrade` | `addon_branch`), `billing_cycle`, `addon_branches_count`, `amount`, `status` (`pending` | `paid` | `rejected` | `expired`), `wa_sent_at`, `verified_by_admin_id` (FK nullable), `verified_at`, `rejection_reason`, `notes`, `created_at`.

#### Domain B — Auth, Cabang & RBAC
7. `branches`: `id`, `tenant_id`, `code` (kode pendek misal `CBG1`, unique per tenant), `name`, `slug` (unique untuk link booking `/book/:slug`), `address`, `phone`, `receipt_logo_path`, `receipt_header`, `receipt_footer`, `qris_image_path` (nullable — gambar QRIS statis cabang), `show_qris_on_pos` (boolean default `false` — default centang tampil QRIS di POS), `opening_hours_json`, `latitude`, `longitude`, `geofence_radius_meters` (default `100`), `custom_domain` (nullable, unique — Enterprise), `is_archived_by_plan` (boolean default `false` — *soft-lock* saat downgrade paket), `is_active`, `is_deleted`, `created_at`, `updated_at`.
8. `users`: `id`, `tenant_id`, `name`, `email` (unique per tenant atau global unique), `phone`, `password_hash`, `base_role` (`owner` | `branch_manager` | `cashier` | `barber`), `barber_id` (nullable FK ke `barbers` untuk akun Portal Barber), `is_active`, `last_login_at`, `created_at`, `updated_at`.
9. `custom_roles` *(Enterprise)*: `id`, `tenant_id`, `name`, `permissions_json` (array granular permission key), `created_at`, `updated_at`.
10. `user_branch_roles`: `id`, `tenant_id`, `user_id` (FK), `branch_id` (FK nullable — null untuk owner yang akses semua cabang), `role` (`owner` | `branch_manager` | `cashier` | `barber` | `custom`), `custom_role_id` (nullable FK), `created_at`.
11. `refresh_tokens`: `id`, `user_id` (FK), `token_hash`, `device_info`, `expires_at`, `revoked_at`, `created_at`.

#### Domain C — Layanan, Produk Retail, Inventory & Paket Bundling
12. `services`: `id`, `tenant_id`, `name`, `default_price`, `duration_minutes`, `is_active`, `is_deleted`, `created_at`, `updated_at`.
13. `branch_service_prices` *(Bisnis/Enterprise)*: `id`, `tenant_id`, `branch_id`, `service_id`, `price_override`, `is_active`, unique `(branch_id, service_id)`.
14. `products`: `id`, `tenant_id`, `sku`, `name`, `category` (`retail` | `consumable`), `unit` (`pcs` | `ml` | `pack`), `sell_price`, `cost_price`, `commission_type` (`none` | `percent` | `fixed`), `commission_value`, `track_stock` (boolean), `is_active`, `is_deleted`, `created_at`, `updated_at`.
15. `branch_stocks` *(Bisnis/Enterprise)*: `id`, `tenant_id`, `branch_id` (nullable untuk Gudang Pusat Enterprise), `warehouse_name` (nullable), `product_id`, `qty_on_hand`, `min_stock_alert`, `updated_at`.
16. `stock_movements`: `id`, `tenant_id`, `branch_id`, `product_id`, `movement_type` (`in` | `sale` | `void_revert` | `opname_adjust` | `transfer_out` | `transfer_in` | `consumable_use`), `qty_delta`, `qty_after`, `reference_type`, `reference_id`, `note`, `created_by_user_id`, `created_at`.
17. `stock_transfers` & `stock_transfer_items` *(Enterprise)*: `id`, `tenant_id`, `transfer_number`, `from_branch_id`, `to_branch_id`, `status` (`draft` | `in_transit` | `received` | `cancelled`), `requested_by`, `received_by`, `shipped_at`, `received_at`, `notes`; item berisi `product_id`, `qty_sent`, `qty_received`.
18. `service_consumables` *(Enterprise HPP)*: `id`, `tenant_id`, `service_id`, `product_id`, `qty_per_service`.
19. `packages` *(Bisnis/Enterprise)*: `id`, `tenant_id`, `branch_id` (nullable = lintas cabang Enterprise), `name`, `price`, `quota_visits`, `validity_days`, `applicable_service_ids_json`, `is_active`, `created_at`.
20. `customer_packages`: `id`, `tenant_id`, `customer_id`, `package_id`, `branch_id` (nullable = lintas cabang), `remaining_visits`, `expires_at`, `status` (`active` | `exhausted` | `expired`), `created_at`.

#### Domain D — Barber, Komisi, Payroll & Absensi
21. `barbers`: `id`, `tenant_id`, `home_branch_id`, `name`, `phone`, `commission_type` (`percent` | `fixed_per_trx` | `fixed_per_item`), `commission_value`, `base_salary`, `is_active`, `is_deleted`, `created_at`, `updated_at`.
22. `barber_branch_assignments` *(Enterprise Roaming)*: `id`, `tenant_id`, `barber_id`, `branch_id`, `valid_from`, `valid_to`, `is_primary`, `created_at`.
23. `barber_adjustments`: `id`, `tenant_id`, `branch_id`, `barber_id`, `adj_date`, `type` (`kasbon` | `bonus` | `tip` | `deduction`), `amount`, `note`, `approval_status` (`approved` | `pending` | `rejected`), `settlement_id`, `created_by_user_id`, `created_at`.
24. `barber_settlements`: `id`, `tenant_id`, `branch_id`, `barber_id`, `barber_name`, `period_from`, `period_to`, `trx_count`, `gross_revenue`, `commission_total`, `base_salary`, `bonus_total`, `kasbon_total`, `deduction_total`, `net_payout`, `paid_at`, `paid_by_user_id`, `notes`, `created_at`.
25. `barber_attendances` *(Bisnis/Enterprise)*: `id`, `tenant_id`, `branch_id`, `barber_id`, `attendance_date`, `clock_in_at`, `clock_in_lat`, `clock_in_lng`, `clock_in_distance_m`, `clock_in_photo_path`, `clock_out_at`, `clock_out_photo_path`, `status` (`present` | `late` | `out_of_range`), `created_at`. *(File foto selfie `clock_in_photo_path` & `clock_out_photo_path` otomatis dihapus oleh cron setelah **30 hari**, sedangkan record kehadiran tetap tersimpan).*

#### Domain E — POS, Pembayaran, Shift & Pengeluaran
26. `cash_shifts`: `id`, `tenant_id`, `branch_id`, `shift_date`, `opened_at`, `closed_at`, `opened_by_user_id`, `closed_by_user_id`, `opening_cash`, `expected_cash_sales`, `expected_cash_expenses`, `expected_cash_drawer`, `actual_cash_counted`, `cash_variance`, `total_qris`, `total_transfer`, `trx_count`, `status` (`open` | `closed`), `notes`.
27. `trx_counters`: `branch_id` (PK part 1), `trx_date` (PK part 2, `YYYY-MM-DD`), `last_seq` — diakses via `INSERT ... ON CONFLICT DO UPDATE SET last_seq = last_seq + 1 RETURNING last_seq` di dalam transaksi DB untuk menjamin nomor struk `TRX-<KODE>-YYYYMMDD-NNNN` bebas bentrok.
28. `transactions`: `id`, `tenant_id`, `branch_id`, `shift_id`, `trx_number` (unique per tenant), `client_offline_id` (nullable, unique per tenant untuk idempotency sync offline), `trx_date`, `created_at`, `cashier_user_id`, `customer_id`, `customer_name`, `customer_phone`, `barber_id`, `barber_name`, `subtotal`, `discount_type` (`amount` | `percent`), `discount_value`, `discount_amount`, `total`, `barber_commission_amount`, `loyalty_stamp_earned`, `loyalty_redeemed`, `payment_method` (`cash` | `transfer` | `qris` | `split`), `cash_received`, `cash_change`, `notes`, `status` (`completed` | `void`), `void_reason`, `voided_at`, `voided_by_user_id`, `is_offline_synced`.
29. `transaction_items`: `id`, `tenant_id`, `transaction_id`, `item_type` (`service` | `product` | `package`), `service_id`, `product_id`, `package_id`, `item_name`, `unit_price`, `qty`, `line_total`, `commission_amount`.
30. `transaction_payments` *(mendukung Split Payment)*: `id`, `tenant_id`, `transaction_id`, `method` (`cash` | `transfer` | `qris` | `package_redeem`), `amount`, `reference_no`, `created_at`.
31. `expenses`: `id`, `tenant_id`, `branch_id`, `shift_id` (nullable), `expense_date`, `category` (`sewa` | `listrik_air` | `bahan_produk` | `gaji_komisi` | `kebersihan` | `lainnya`), `title`, `amount`, `payment_method`, `settlement_id`, `notes`, `created_by_user_id`, `is_deleted`, `created_at`, `updated_at`.

#### Domain F — Pelanggan, Loyalty & Online Booking / Antrean
32. `customers`: `id`, `tenant_id`, `origin_branch_id`, `name`, `phone` (unique per tenant bila tidak null & tidak deleted), `notes` (teks biasa, tanpa foto), `stamp_balance` (dipakai untuk saldo global Enterprise), `total_redeemed_stamps`, `is_deleted`, `created_at`, `updated_at`.
33. `customer_branch_stamps` *(untuk stamp card per cabang pada Basic/Bisnis)*: `id`, `tenant_id`, `customer_id`, `branch_id`, `stamp_balance`, `total_redeemed_stamps`, unique `(customer_id, branch_id)`.
34. `loyalty_logs`: `id`, `tenant_id`, `branch_id`, `customer_id`, `transaction_id`, `delta`, `balance_after`, `reason` (`earn` | `redeem` | `void_revert` | `manual_adjust`), `created_at`.
35. `bookings` *(Online Booking & Antrean TV — Bisnis/Enterprise)*: `id`, `tenant_id`, `branch_id`, `booking_code`, `source` (`online` | `walk_in`), `customer_id`, `customer_name`, `customer_phone`, `barber_id`, `service_id`, `booking_date`, `slot_time`, `queue_number`, `status` (`booked` | `checked_in` | `in_service` | `done` | `cancelled` | `no_show`), `transaction_id`, `notes`, `created_at`, `updated_at`.

#### Domain G — Anti-Fraud, Approval & Notifikasi In-App
36. `approval_requests`: `id`, `tenant_id`, `branch_id`, `request_type` (`void_trx` | `high_discount` | `kasbon`), `entity_type`, `entity_id`, `payload_json`, `reason`, `requested_by_user_id`, `status` (`pending` | `approved` | `rejected`), `reviewed_by_user_id`, `reviewed_at`, `review_note`, `created_at`.
37. `notifications`: `id`, `tenant_id`, `branch_id`, `recipient_user_id`, `type` (`approval_needed` | `approval_result` | `cash_variance` | `trx_void` | `late_shift_open` | `low_stock` | `new_booking` | `subscription_due`), `title`, `body`, `entity_url`, `is_read`, `created_at`.
38. `audit_logs`: `id`, `tenant_id`, `branch_id`, `actor_user_id`, `actor_role`, `action`, `entity_type`, `entity_id`, `summary`, `metadata_json`, `ip_address`, `created_at`.

---

## 6. Arsitektur Teknis Kritis

### 6.1 Rantai Middleware Keamanan, Downgrade & Operasional SaaS
Setiap request terautentikasi melewati pipeline middleware berurutan:
1. **`authMiddleware`**: Verifikasi JWT Access Token → muat `user_id`, `tenant_id`, `base_role`.
2. **`tenantContextMiddleware`**: Pastikan `tenant_id` valid (tidak pernah percaya `tenant_id` dari body request client).
3. **`subscriptionGuardMiddleware`**:
   - Cek status `subscriptions`: jika `suspended`, izinkan hanya `GET` (read-only) + endpoint `/billing/*`, tolak semua mutasi operasional dengan HTTP `402 Payment Required` (`SUBSCRIPTION_SUSPENDED`).
   - Jika `grace_period`, izinkan operasional normal dan sertakan header/flag peringatan jatuh tempo.
4. **`featureGateMiddleware(featureKey)`**: Cek `plans.features_json[featureKey]`; jika `false`, kembalikan HTTP `403` (`FEATURE_UPGRADE_REQUIRED`) agar frontend menampilkan ajakan upgrade paket.
5. **`quotaCheckMiddleware(resource)`**: Cek jumlah cabang aktif (termasuk `addon_branches_count`), user aktif, atau barber aktif terhadap `plans.limits_json`.
6. **`rbacAndBranchScopeMiddleware(permission)`**:
   - `owner`: boleh mengakses semua cabang milik `tenant_id` tersebut.
   - `branch_manager` & `cashier`: wajib terikat pada `branch_id` yang ditugaskan di `user_branch_roles`.
   - `barber`: hanya bisa mengakses data miliknya sendiri (`barber_id = user.barber_id`).

#### Aturan Downgrade Paket (*Soft-Lock*) & Kebijakan Operasional SaaS
- **Downgrade Paket (*Soft-Lock*, Tanpa Hapus Data)**: Jika tenant turun paket (misal dari Bisnis dengan 4 cabang menjadi Basic dengan kuota 1 cabang), sistem tidak menghapus data cabang berlebih. Owner diminta memilih cabang yang tetap aktif, sedangkan cabang lain ditandai `is_archived_by_plan = true` (status *read-only*: laporan historis tetap bisa dibuka, transaksi baru diblokir sampai upgrade lagi). Aturan serupa berlaku jika jumlah user/barber melebihi kuota baru (user/barber berlebih dinonaktifkan sementara hingga disesuaikan atau upgrade).
- **Super Admin Impersonation (*"View as Tenant"*)**: Super Admin dapat masuk melihat dashboard & laporan tenant dalam mode **read-only** untuk membantu troubleshooting tanpa meminta password owner. Setiap sesi impersonation wajib tercatat di `audit_logs`.
- **Alur Reset Password Praktis**:
  - *Staf (Kasir, Kepala Cabang, Barber)*: Owner atau Kepala Cabang langsung mereset password melalui menu User (menghasilkan password sementara sekali pakai).
  - *Owner*: Menggunakan reset password mandiri via email (SMTP / Resend free tier), dengan fallback verifikasi manual melalui Super Admin + WhatsApp Admin.
- **Proteksi Anti-Spam Online Booking**: Endpoint publik `/public/book/:slug` menerapkan rate limiting per IP, pembatasan maksimal **2 booking aktif per nomor HP per hari**, dan opsi verifikasi ringan / konfirmasi cabang.
- **Akun Demo 1-Klik (*Sandbox*)**: Menyediakan 1 tenant khusus (`is_demo = true`) berisi data realistis (2 cabang, beberapa barber, riwayat transaksi) yang di-reset otomatis setiap tengah malam oleh cron agar calon pelanggan SaaS bisa langsung mencoba tanpa registrasi.
- **Migrasi Backup `.bms` (`barber-suite-final`)**: Endpoint import memvalidasi struktur & checksum SHA-256 file `.bms`, lalu memetakan layanan, barber, pelanggan, dan riwayat transaksi ke cabang target secara atomik dalam satu transaksi PostgreSQL.

### 6.2 Protokol Offline-Resilient POS Sync *(Paket Bisnis & Enterprise)*
1. **Prefetch & Cache Lokal**: Saat kasir login dan memilih cabang, `apps/web` menyinkronkan data ringan (`services`, `branch_service_prices`, `barbers`, `products`, `customers` terbaru, `branch_settings`) ke **IndexedDB (Dexie)**.
2. **Saat Koneksi Terputus**:
   - POS tetap berjalan normal menggunakan data cache lokal dan menampilkan badge **"Mode Offline (Antrean Lokal)"**.
   - Transaksi diberi `client_offline_id` (UUID v4) dan nomor sementara `OFF-<KODE_CABANG>-<COUNTER_LOKAL>`, lalu disimpan ke tabel `offline_queue` di IndexedDB. Struk thermal tetap langsung bisa dicetak.
3. **Saat Koneksi Kembali**:
   - Background sync worker (terpicu event `online` / interval / klik manual) mengirim item antrean satu per satu berurutan ke `POST /api/v1/pos/transactions/sync`.
   - Server melakukan pengecekan idempoten berdasarkan `(tenant_id, client_offline_id)`: jika sudah pernah masuk, server mengembalikan transaksi yang sudah ada tanpa membuat duplikat; jika belum, server menerbitkan `trx_number` resmi, mencatat stok & komisi, dan menandai `is_offline_synced = true`.

### 6.3 Mesin Cetak Thermal 58mm / 80mm *(Semua Paket)*
- **`packages/shared/src/thermal/`** bertugas mengubah data transaksi + konfigurasi `receipt_branding` cabang (logo monokrom raster, nama cabang, alamat, header, item, diskon, kembalian, footer) menjadi command byte **ESC/POS** (untuk 32 kolom `58mm` atau 48 kolom `80mm`).
- Mempertimbangkan realitas di lapangan Indonesia (mayoritas printer thermal murah seperti Panda, Eppos, VSC, RPP02N memakai **Bluetooth Classic SPP** sehingga Web Bluetooth BLE di browser sering gagal, dan **iOS/iPad Safari** tidak mendukung Web Bluetooth maupun Web Serial), **`apps/web/src/lib/thermalAdapters/`** menyediakan **4 driver seragam**:
  1. **RawBT Bridge Adapter (Browser Android)**: Mengirim payload ESC/POS melalui URL intent `rawbt:base64,...` sehingga 95% printer thermal Bluetooth Classic murah bisa langsung cetak dari browser Chrome Android.
  2. **Native Bluetooth Classic / BLE Adapter**: Menggunakan Capacitor Bluetooth plugin pada APK Android, serta Web Bluetooth API untuk printer yang mendukung BLE.
  3. **USB / Serial Adapter**: Menggunakan Web Serial API untuk printer meja USB/Serial di PC/Laptop.
  4. **Print CSS Fallback (`58mm` / `80mm`)**: Layout `@media print` presisi sebagai solusi universal di PC maupun iOS/iPad Safari.

### 6.4 Realtime Updates via SSE (Server-Sent Events)
Endpoint `GET /api/v1/realtime/stream?branchId=...` menjaga koneksi ringan satu arah dari server ke klien untuk 3 kebutuhan utama:
- **Layar Antrean TV (`queue-tv`)**: Update langsung nomor antrean dipanggil, barber bertugas, dan status *in-service*.
- **Approval In-App (`Owner/Manager`)**: Notifikasi instan saat kasir mengajukan permohonan Void, Diskon melebihi batas, atau Kasbon, serta pembaruan langsung ke kasir begitu di-approve.
- **Alert Anti-Fraud**: Peringatan langsung saat terjadi selisih kas tutup shift, void transaksi, atau cabang terlambat buka shift.

### 6.5 Tampil QRIS Statis di POS & Retensi Storage VPS
- **QRIS Statis Cabang (Opsional)**: Di halaman Pengaturan Cabang, Owner/Manager dapat mengunggah gambar QRIS statis cabang dan menentukan nilai default `show_qris_on_pos`. Di layar POS saat metode bayar **QRIS** dipilih, tersedia checkbox **"Tampilkan QRIS di layar"** untuk memunculkan modal gambar QRIS berukuran besar agar pelanggan dapat langsung memindai sebelum kasir menyelesaikan transaksi.
- **Retensi & Pembersihan Storage VPS**:
  - Cron harian menghapus file foto selfie absensi (`barber_attendances`) yang berusia **>30 hari** dari disk VPS (data waktu, koordinat GPS, dan status hadir di PostgreSQL tetap utuh).
  - Cron harian merotasi file backup lokal `pg_dump` sesuai retensi paket/server agar disk VPS tidak penuh.

---

## 7. Sitemap UI & Ringkasan Kontrak API (`/api/v1/*`)

### 7.1 Sitemap 6 Area Antarmuka (`apps/web`)
1. **Auth & Billing SaaS**: `/login`, `/register`, `/billing` (pilih paket, invoice, tombol Konfirmasi WA Admin), `/suspended`.
2. **Backoffice Owner & Kepala Cabang**:
   - `/` (Dashboard cabang atau Dashboard Konsolidasi Multi-Cabang untuk Owner)
   - `/branches` (kelola cabang, jam buka, geofence GPS, branding struk, slug booking)
   - `/users` (tambah kasir, kepala cabang, akun barber, custom role Enterprise)
   - `/services`, `/products`, `/inventory` (stok cabang, opname, transfer stok Enterprise)
   - `/barbers`, `/barbers/:id` (komisi, kasbon/bonus/tip, settlement payroll)
   - `/customers`, `/customers/:id` (CRM lintas cabang, stamp loyalty, follow-up WA manual)
   - `/shifts`, `/expenses`, `/reports` (keuangan, komparasi cabang, export PDF/CSV)
   - `/approvals`, `/audit`, `/settings`
3. **POS Kasir**: `/pos` (layar kasir cepat + indicator online/offline + status shift), `/pos/success/:id` (preview struk, cetak thermal, kirim WA manual), `/transactions`, `/transactions/:id`.
4. **Portal Mandiri Barber**: `/barber/home` (antrean & jadwal hari ini), `/barber/attendance` (clock-in/out selfie + GPS), `/barber/earnings` (komisi harian, kasbon, riwayat slip gaji).
5. **Public Booking & TV Display**: `/book/:branchSlug` (halaman booking online pelanggan, atau root `/` pada custom domain Enterprise), `/tv/:branchSlug` (layar ruang tunggu barbershop).
6. **Super Admin SaaS**: `/superadmin/login`, `/superadmin/dashboard` (MRR, tenant aktif/trial/suspended), `/superadmin/tenants`, `/superadmin/invoices` (verifikasi & aktivasi paket), `/superadmin/plans`, `/superadmin/settings` (no WA admin, rekening tujuan, template pesan).

### 7.2 Ringkasan Kontrak API (`/api/v1/*`)

| Kelompok Endpoint | Fungsi Utama | Akses Peran |
| :--- | :--- | :--- |
| `/auth/*` | Register tenant (+ trial), login, `POST /auth/demo-login` (sandbox 1-klik), lupa/reset password, refresh token, logout | Publik / Authenticated |
| `/billing/*` | Lihat paket, buat invoice upgrade/renewal/add-on, catat klik WA admin | Owner |
| `/superadmin/*` | Kelola tenant, approve/reject invoice, `POST /superadmin/tenants/:id/impersonate` (read-only audited), edit plans & WA admin | Platform Super Admin |
| `/branches/*` | CRUD cabang, branding struk & logo upload, upload QRIS statis, `POST /branches/:id/import-bms` (migrasi `.bms`), geofence, custom domain | Owner / Branch Manager (read/edit terbatas) |
| `/users/*` & `/roles/*` | Manajemen user cabang, `POST /users/:id/reset-password`, custom roles (Enterprise) | Owner / Branch Manager |
| `/services/*` & `/products/*` | Master layanan (+ override harga cabang), master produk, paket bundling | Owner / Branch Manager / Kasir (read) |
| `/inventory/*` | Stok cabang, stok opname, kartu stok, transfer stok antar cabang (Enterprise) | Owner / Branch Manager |
| `/barbers/*` | Master barber, roaming (Enterprise), kasbon/bonus/tip, settlement payroll | Owner / Branch Manager / Barber (self-read) |
| `/barber-portal/*` & `/attendance/*` | Ringkasan komisi pribadi, antrean pribadi, clock-in/out selfie + GPS | Barber / Owner / Branch Manager |
| `/customers/*` | CRUD pelanggan, import CSV/Excel, riwayat kunjungan, stamp loyalty, filter >30 hari | Owner / Branch Manager / Kasir |
| `/shifts/*` & `/expenses/*` | Buka/tutup shift kasir + hitung variance, catat pengeluaran | Kasir / Branch Manager / Owner |
| `/pos/*` & `/transactions/*` | Checkout (online & sync offline), split payment, detail transaksi, request void | Kasir / Branch Manager / Owner |
| `/approvals/*` & `/notifications/*` | Daftar pengajuan Void/Diskon/Kasbon, Approve/Reject, inbox notifikasi | Owner / Branch Manager / Kasir (create & read own) |
| `/reports/*` & `/audit/*` | Dashboard konsolidasi, komparasi cabang, laporan keuangan, export CSV/PDF, audit log | Owner / Branch Manager |
| `/bookings/*` & `/public/*` | Endpoint publik halaman booking (`/public/book/:slug`), manajemen antrean & TV display | Publik (booking) / Kasir / Manager / Barber |
| `/realtime/stream` | Stream SSE untuk TV antrean, approval, dan alert anti-fraud | Authenticated / TV Token |

---

## 8. Roadmap Pengembangan Bertahap (Tahap 1 → Tahap 2 → Tahap 3)

### Tahap 1 — MVP Launch-Ready *(Target Rilis Pertama)*
Fokus agar SaaS langsung siap dipakai secara nyata oleh tenant Basic maupun Bisnis (multi-cabang, multi-user, thermal, payroll, konsolidasi, manual billing):

- **Sprint 1.1 — Fondasi Monorepo, Database & Auth**
  - Setup monorepo `pnpm` (`apps/api`, `apps/web`, `packages/shared`, `infra`).
  - Setup PostgreSQL + Drizzle ORM + skema inti (Plans, Tenants, Subscriptions, Branches, Users, Roles) + seed data 3 paket, tenant Demo Sandbox (`is_demo = true`), & akun Super Admin.
  - Implementasi Auth JWT + Refresh Token + Reset Password Owner (email/fallback) + Login Demo 1-klik + rantai middleware (`tenantContext`, `subscriptionGuard`, `featureGate`, `quotaCheck`, `rbac`, `soft-lock downgrade`).
- **Sprint 1.2 — Super Admin Panel & Manual Billing SaaS**
  - Register tenant baru (otomatis Trial 14 hari) & manajemen langganan di UI Owner.
  - Pembuatan invoice manual + tombol **Konfirmasi via WhatsApp Admin** (`wa.me` pre-filled).
  - Halaman Super Admin Panel: daftar tenant, verifikasi & aktivasi invoice, edit batas kuota/fitur paket, pengaturan nomor WA Admin & rekening bank, **View as Tenant (*impersonation* read-only & audited)**, serta mekanisme `grace_period` & `suspended`.
- **Sprint 1.3 — Multi-Cabang, User & Master Data**
  - Manajemen cabang (kode cabang, branding logo/header/footer struk, upload QRIS statis cabang, batas kuota cabang & soft-lock downgrade).
  - Manajemen user (Owner, Kepala Cabang, Kasir, reset password staf 1-klik oleh Owner/Manager) + Branch Switcher di `AppShell`.
  - Porting & upgrade Master Layanan (+ override harga per cabang), Master Barber, Master Pelanggan (+ import data & filter follow-up WA >30 hari), serta **Import Migrasi Backup `.bms` (`barber-suite-final`)**.
- **Sprint 1.4 — POS Multi-Device, Thermal Printer, Shift & Pengeluaran**
  - Porting & upgrade layar POS cepat + penomoran atomik per cabang + jual produk retail dasar + opsi **tampil QRIS statis di layar via checkbox**.
  - Mesin cetak **Struk Thermal 58mm/80mm** (**RawBT Android**, Bluetooth, USB Web Serial, Print CSS fallback) dengan **Custom Branding Struk** di semua paket + struk WA manual.
  - Manajemen Buka/Tutup Shift kasir (perhitungan selisih kas) + Pengeluaran Operasional + Audit Log.
- **Sprint 1.5 — Payroll Barber, Konsolidasi, Approval In-App, Offline Dasar & Deploy VPS**
  - Komisi & Payroll lengkap (kasbon, bonus, tip, settlement gajian).
  - Dashboard Konsolidasi & Komparasi Multi-Cabang + Laporan Keuangan (Export PDF & CSV).
  - Alur **Approval Jarak Jauh In-App** (Void, Diskon tinggi, Kasbon) + Alert Anti-Fraud In-App + SSE dasar.
  - Offline Queue dasar di POS (`Dexie` + idempotent sync endpoint) untuk paket Bisnis/Enterprise.
  - Setup `docker-compose.prod.yml`, `Caddyfile` (Auto HTTPS), **cron backup `pg_dump` lokal VPS** + cron reset tenant demo harian + monitoring **Uptime Kuma**.

#### Definition of Done (DoD) Tahap 1
1. Tenant baru bisa mendaftar, mendapat Trial 14 hari, membuat invoice manual, kirim konfirmasi WA ke Admin, dan diaktifkan oleh Super Admin.
2. Owner bisa menambah cabang & user sesuai batas paket, mengimpor backup `.bms` lama jika ada, serta melihat laporan konsolidasi lintas cabang.
3. Kasir di PC, Tablet, atau HP bisa membuka shift, menyelesaikan transaksi POS (termasuk opsi tampil QRIS statis), mencetak struk thermal 58mm/80mm berlogo toko (via RawBT/Bluetooth/USB/Print CSS), dan mengirim struk via `wa.me` manual.
4. Permintaan void/diskon tinggi dari Kasir masuk sebagai approval ke Owner/Kepala Cabang dan tercatat lengkap di Audit Log.
5. Seluruh query API terisolasi ketat berdasarkan `tenant_id` dan lolos uji otomatis (`typecheck`, unit test, dan integration test tenant isolation).

---

### Tahap 2 — Full Paket Bisnis
Melengkapi seluruh keunggulan paket **Bisnis**:
1. **Inventory Stok Cabang**: tracking stok produk retail per cabang, komisi jual produk terpisah dari jasa, stok opname, dan alert stok menipis.
2. **Pembayaran & Produk Lanjutan**: Split Payment (`cash` + `qris`/dll.) dan Paket/Bundling layanan per cabang.
3. **Portal Mandiri Barber**: dashboard HP khusus barber untuk pantau antrean, jumlah kepala, komisi harian, dan kasbon pribadi.
4. **Absensi Barber (Selfie + GPS Geofencing)**: validasi radius cabang, kompresi foto WebP (<50 KB), rekap kehadiran untuk payroll, dan **cron pembersihan otomatis file foto selfie setelah 30 hari**.
5. **Layar Antrean TV & Online Booking**: halaman publik `domain.com/book/:slug` (dilengkapi **proteksi anti-spam**: rate limit per IP + maks. 2 booking aktif per nomor HP/hari), antrean walk-in + online booking terintegrasi ke POS, dan layar TV Display realtime via SSE.
6. **Penyempurnaan Offline-Resilient Sync**: penanganan konflik stok/pelanggan dan indikator status sinkronisasi yang lebih lengkap.

---

### Tahap 3 — Full Paket Enterprise
Melengkapi fitur jaringan besar & franchise:
1. **Barber Roaming / Mutasi Antar Cabang**: penugasan barber sementara/lintas cabang dengan pembagian komisi rapi per cabang.
2. **Custom Role & Granular Permission**: owner bisa merancang peran khusus di luar peran bawaan.
3. **Transfer Stok Antar Cabang & Gudang Pusat**: alur *request → in-transit → received* serta kartu stok terintegrasi.
4. **Pelacakan Bahan Habis Pakai (*Consumables* / HPP)**: pemotongan otomatis bahan pakai per layanan untuk menghitung margin laba lebih presisi.
5. **Loyalty & Membership Lintas Cabang**: saldo stamp dan paket bundling berlaku di seluruh cabang milik tenant.
6. **Custom Domain / White-Label Halaman Booking**: dukungan domain milik brand barbershop (via Caddy On-Demand TLS) + export Audit Log penuh + retensi backup 90 hari.
