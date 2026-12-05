# Panduan Deploy VPS Production — BarberSuite Premium SaaS

Spesifikasi VPS minimum yang disarankan: **Ubuntu 24.04 LTS • 2 vCPU • 4 GB RAM • 60 GB NVMe SSD**.

## 1. Persiapan VPS
```bash
sudo apt update && sudo apt upgrade -y
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER
```
Logout lalu login ulang agar grup `docker` aktif. Arahkan DNS `A Record` domain SaaS kamu (mis. `app.barbersuite.id`) ke IP VPS.

## 2. Konfigurasi Environment Produksi
Di folder root repo pada VPS:
```bash
cp .env.example .env
nano .env
```
Pastikan variabel wajib terisi aman:
- `SAAS_DOMAIN=app.barbersuite.id`
- `POSTGRES_PASSWORD=<password-kuat>`
- `JWT_SECRET=<random-minimal-32-karakter>`
- `JWT_REFRESH_SECRET=<random-minimal-32-karakter>`
- `SUPERADMIN_EMAIL` & `SUPERADMIN_PASSWORD`
- `ADMIN_WHATSAPP` & `SAAS_BANK_INFO`

## 3. Build & Jalankan Stack Production
```bash
docker compose -f infra/docker-compose.prod.yml --env-file .env up -d --build
```
Caddy akan otomatis menerbitkan sertifikat HTTPS (Let's Encrypt) untuk `SAAS_DOMAIN`.

## 4. Migrasi & Seed Awal (3 Paket, Super Admin & Demo Sandbox)
```bash
docker compose -f infra/docker-compose.prod.yml exec api node apps/api/dist/db/runSeed.js
```

## 5. Verifikasi Health, Backup Lokal & Monitoring
- Cek API Health: `curl https://app.barbersuite.id/api/v1/health`
- Uji manual backup lokal `pg_dump` + cleanup selfie 30 hari:
  ```bash
  docker compose -f infra/docker-compose.prod.yml exec maintenance-cron /bin/sh /usr/local/bin/backup-db.sh
  ```
- Monitoring **Uptime Kuma** berjalan di `127.0.0.1:3001` (bisa diakses aman via SSH tunnel `ssh -L 3001:127.0.0.1:3001 user@vps-ip`).
