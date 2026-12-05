import 'dotenv/config';

export interface AppEnv {
  NODE_ENV: string;
  PORT: number;
  CORS_ORIGIN: string;
  DATABASE_URL: string;
  JWT_SECRET: string;
  JWT_REFRESH_SECRET: string;
  SUPERADMIN_NAME: string;
  SUPERADMIN_EMAIL: string;
  SUPERADMIN_PASSWORD: string;
  ADMIN_WHATSAPP: string;
  SAAS_BANK_INFO: string;
}

export function getEnv(): AppEnv {
  return {
    NODE_ENV: process.env.NODE_ENV ?? 'development',
    PORT: Number.parseInt(process.env.PORT ?? '4000', 10) || 4000,
    CORS_ORIGIN: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
    DATABASE_URL:
      process.env.DATABASE_URL ??
      'postgresql://barbersuite:barbersuite_dev@localhost:5432/barbersuite_premium',
    JWT_SECRET:
      process.env.JWT_SECRET ?? 'dev-barbersuite-access-secret-change-in-production-32chars',
    JWT_REFRESH_SECRET:
      process.env.JWT_REFRESH_SECRET ??
      'dev-barbersuite-refresh-secret-change-in-production-32chars',
    SUPERADMIN_NAME: process.env.SUPERADMIN_NAME ?? 'Super Admin BarberSuite',
    SUPERADMIN_EMAIL: (process.env.SUPERADMIN_EMAIL ?? 'admin@barbersuite.id').toLowerCase(),
    SUPERADMIN_PASSWORD: process.env.SUPERADMIN_PASSWORD ?? 'AdminBarberSuite#2026',
    ADMIN_WHATSAPP: process.env.ADMIN_WHATSAPP ?? '6281234567890',
    SAAS_BANK_INFO:
      process.env.SAAS_BANK_INFO ?? 'BCA 1234567890 a.n. PT BarberSuite Indonesia',
  };
}
