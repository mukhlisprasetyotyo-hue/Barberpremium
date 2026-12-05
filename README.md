# BarberSuite Premium SaaS

Platform SaaS operasional barbershop **multi-tenant, multi-cabang, dan multi-role** berbasis **mobile-first** (evolusi cloud dari *Barber Suite* single-outlet).

## Struktur Monorepo

- `packages/shared` — Skema validasi Zod, matriks paket & fitur (`Basic`, `Bisnis`, `Enterprise`), kalkulasi Rupiah/diskon, generator ESC/POS thermal (`58mm` / `80mm`), RawBT URL, dan template WhatsApp manual (`wa.me`).
- `apps/api` — Backend REST API + SSE (`Hono`, `Drizzle ORM`, `PostgreSQL` / `PGlite` untuk dev & test lokal), autentikasi JWT + rotasi refresh token, RBAC & isolasi cabang, POS atomik, shift kasir, payroll, inventaris, booking publik, dan panel Super Admin.
- `apps/web` — Frontend PWA/Web **mobile-first** (`React 18`, `Vite`, `Tailwind CSS`, `TanStack Query`, `Zustand`) selaras dengan desain *Barber Suite* (`BottomNav`, `BottomSheet`, Kasir POS cepat, Portal Mandiri Barber, Layar TV Antrean, Booking Online, dan Portal Super Admin Mobile-First).
- `infra` — Konfigurasi produksi VPS (`Docker Compose`, `Dockerfile.api`, `Dockerfile.web`, `Caddyfile` dengan On-Demand TLS, serta skrip backup lokal `pg_dump` & pembersihan foto selfie 30 hari).
- `docs` — [BLUEPRINT.md](./docs/BLUEPRINT.md) & panduan deployment produksi [DEPLOY_VPS.md](./docs/DEPLOY_VPS.md).

## Menjalankan Secara Lokal

```bash
# 1. Install dependencies
npm install

# 2. Jalankan API (mode PGlite lokal tanpa perlu instalasi PostgreSQL eksternal)
USE_LOCAL_PGLITE=true npm run dev:api

# 3. Jalankan Web (Vite dev server)
npm run dev:web
```

## Build, Typecheck & Test

```bash
npm run build
npm run typecheck
npm test
```

## Dokumentasi Lengkap

- Arsitektur, skema database & spesifikasi fitur: [docs/BLUEPRINT.md](./docs/BLUEPRINT.md)
- Panduan deploy Docker + Caddy di VPS Ubuntu: [docs/DEPLOY_VPS.md](./docs/DEPLOY_VPS.md)
