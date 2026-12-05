import { DEFAULT_PLANS } from '@barbersuite/shared';
import { eq } from 'drizzle-orm';
import { getEnv } from '../env.js';
import { hashPassword } from '../lib/password.js';
import type { AppDatabase } from './client.js';
import {
  barbers,
  branchServicePrices,
  branchStocks,
  branches,
  customers,
  packages,
  plans,
  platformAdmins,
  platformSettings,
  products,
  services,
  subscriptions,
  tenants,
  userBranchRoles,
  users,
} from './schema/index.js';

export const DEMO_OWNER_EMAIL = 'demo@barbersuite.id';
export const DEMO_OWNER_PASSWORD = 'DemoBarberSuite#2026';

export async function seedCoreData(db: AppDatabase): Promise<void> {
  const env = getEnv();

  // 1. Seed / upsert 3 canonical plans (Basic, Bisnis, Enterprise)
  for (const planDef of DEFAULT_PLANS) {
    const existing = await db.select().from(plans).where(eq(plans.code, planDef.code)).limit(1);
    if (existing.length === 0) {
      await db.insert(plans).values({
        code: planDef.code,
        name: planDef.name,
        description: planDef.description,
        priceMonthly: planDef.price_monthly,
        priceYearly: planDef.price_yearly,
        addonBranchPriceMonthly: planDef.addon_branch_price_monthly,
        limitsJson: planDef.limits,
        featuresJson: planDef.features,
        sortOrder: planDef.sort_order,
        isActive: true,
      });
    }
  }

  // 2. Seed platform settings (manual billing WA & bank accounts)
  const defaultSettings: Array<{ key: string; valueJson: Record<string, unknown> }> = [
    {
      key: 'billing_config',
      valueJson: {
        adminWhatsapp: env.ADMIN_WHATSAPP,
        bankAccounts: [env.SAAS_BANK_INFO],
        trialDays: 14,
        gracePeriodDays: 3,
      },
    },
  ];

  for (const setting of defaultSettings) {
    await db
      .insert(platformSettings)
      .values(setting)
      .onConflictDoNothing({ target: platformSettings.key });
  }

  // 3. Seed initial Platform Super Admin
  const existingAdmin = await db
    .select()
    .from(platformAdmins)
    .where(eq(platformAdmins.email, env.SUPERADMIN_EMAIL))
    .limit(1);

  if (existingAdmin.length === 0) {
    await db.insert(platformAdmins).values({
      name: env.SUPERADMIN_NAME,
      email: env.SUPERADMIN_EMAIL,
      passwordHash: await hashPassword(env.SUPERADMIN_PASSWORD),
      isActive: true,
    });
  }

  // 4. Seed Demo Sandbox Tenant (1-click Demo Login)
  const existingDemo = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, 'barbersuite-demo'))
    .limit(1);

  if (existingDemo.length === 0) {
    const [businessPlan] = await db
      .select()
      .from(plans)
      .where(eq(plans.code, 'business'))
      .limit(1);

    if (!businessPlan) {
      throw new Error('Business plan must exist before seeding demo tenant.');
    }

    const [demoTenant] = await db
      .insert(tenants)
      .values({
        name: 'BarberSuite Demo Studio',
        slug: 'barbersuite-demo',
        ownerName: 'Owner Demo',
        ownerPhone: '628110000999',
        ownerEmail: DEMO_OWNER_EMAIL,
        isDemo: true,
        receiptBrandingJson: {
          tagline: 'Classic Cuts & Grooming',
          defaultFooter: 'Terima kasih telah berkunjung ke BarberSuite Demo!',
        },
      })
      .returning();

    const now = new Date();
    const periodEnd = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);

    await db.insert(subscriptions).values({
      tenantId: demoTenant.id,
      planId: businessPlan.id,
      status: 'active',
      billingCycle: 'yearly',
      addonBranchesCount: 0,
      currentPeriodStart: now,
      currentPeriodEnd: periodEnd,
      notes: 'Akun Demo Sandbox (auto-reset harian)',
    });

    const [branchPusat] = await db
      .insert(branches)
      .values({
        tenantId: demoTenant.id,
        code: 'PST01',
        name: 'Cabang Pusat — Kemang',
        slug: 'demo-kemang',
        address: 'Jl. Kemang Raya No. 18, Jakarta Selatan',
        phone: '628110000101',
        latitude: -6.2607,
        longitude: 106.8133,
        geofenceRadiusMeters: 150,
        receiptHeader: 'BARBERSUITE DEMO - KEMANG',
        receiptFooter: 'Sampai jumpa di potongan berikutnya!',
      })
      .returning();

    const [branchSelatan] = await db
      .insert(branches)
      .values({
        tenantId: demoTenant.id,
        code: 'SLT02',
        name: 'Cabang Selatan — Tebet',
        slug: 'demo-tebet',
        address: 'Jl. Tebet Barat Dalam No. 45, Jakarta Selatan',
        phone: '628110000102',
        receiptHeader: 'BARBERSUITE DEMO - TEBET',
        receiptFooter: 'Sampai jumpa di potongan berikutnya!',
      })
      .returning();

    // Seed demo services + branch price override
    const seededServices = await db
      .insert(services)
      .values([
        { tenantId: demoTenant.id, name: 'Potong Rambut Dewasa', defaultPrice: 45000, durationMinutes: 30 },
        { tenantId: demoTenant.id, name: 'Skin Fade + Cuci + Tonic', defaultPrice: 60000, durationMinutes: 45 },
        { tenantId: demoTenant.id, name: 'Cukur Jenggot & Kumis', defaultPrice: 25000, durationMinutes: 20 },
        { tenantId: demoTenant.id, name: 'Creambath & Pijat Kepala', defaultPrice: 55000, durationMinutes: 35 },
      ])
      .returning();

    if (seededServices[0]) {
      await db.insert(branchServicePrices).values({
        tenantId: demoTenant.id,
        branchId: branchSelatan.id,
        serviceId: seededServices[0].id,
        priceOverride: 50000,
      });
    }

    // Seed demo retail products & initial branch stocks
    const seededProducts = await db
      .insert(products)
      .values([
        {
          tenantId: demoTenant.id,
          sku: 'PMD-001',
          name: 'Waterbased Pomade 100g',
          category: 'retail',
          unit: 'pcs',
          sellPrice: 65000,
          costPrice: 35000,
          commissionType: 'fixed',
          commissionValue: 7500,
          trackStock: true,
        },
        {
          tenantId: demoTenant.id,
          sku: 'CLY-002',
          name: 'Matte Hair Clay 80g',
          category: 'retail',
          unit: 'pcs',
          sellPrice: 75000,
          costPrice: 40000,
          commissionType: 'percent',
          commissionValue: 10,
          trackStock: true,
        },
      ])
      .returning();

    for (const prod of seededProducts) {
      await db.insert(branchStocks).values([
        { tenantId: demoTenant.id, branchId: branchPusat.id, productId: prod.id, qtyOnHand: 12, minStockAlert: 5 },
        { tenantId: demoTenant.id, branchId: branchSelatan.id, productId: prod.id, qtyOnHand: 4, minStockAlert: 5 },
      ]);
    }

    // Seed demo bundling package
    await db.insert(packages).values({
      tenantId: demoTenant.id,
      branchId: branchPusat.id,
      name: 'Paket Hemat 4x Potong (Bayar 3x)',
      price: 135000,
      quotaVisits: 4,
      validityDays: 120,
    });

    // Seed demo barbers
    const seededBarbers = await db
      .insert(barbers)
      .values([
        {
          tenantId: demoTenant.id,
          homeBranchId: branchPusat.id,
          name: 'Bang Roni',
          phone: '628121111222',
          commissionType: 'percent',
          commissionValue: 40,
          baseSalary: 1500000,
        },
        {
          tenantId: demoTenant.id,
          homeBranchId: branchPusat.id,
          name: 'Mas Hendra',
          phone: '628121111333',
          commissionType: 'fixed_per_trx',
          commissionValue: 18000,
          baseSalary: 1200000,
        },
        {
          tenantId: demoTenant.id,
          homeBranchId: branchSelatan.id,
          name: 'Kang Asep',
          phone: '628121111444',
          commissionType: 'percent',
          commissionValue: 35,
          baseSalary: 1500000,
        },
      ])
      .returning();

    // Seed Demo Barber Portal user linked to Bang Roni
    if (seededBarbers[0]) {
      const [demoBarberUser] = await db
        .insert(users)
        .values({
          tenantId: demoTenant.id,
          name: 'Bang Roni (Barber)',
          email: 'roni.barber@barbersuite.id',
          phone: '628121111222',
          passwordHash: await hashPassword(DEMO_OWNER_PASSWORD),
          baseRole: 'barber',
          barberId: seededBarbers[0].id,
          isActive: true,
        })
        .returning();

      await db.insert(userBranchRoles).values({
        tenantId: demoTenant.id,
        userId: demoBarberUser.id,
        branchId: branchPusat.id,
        role: 'barber',
      });
    }

    // Seed demo customers (including >30 days inactive for WA follow-up demo)
    const daysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    await db.insert(customers).values([
      {
        tenantId: demoTenant.id,
        originBranchId: branchPusat.id,
        name: 'Dimas Pratama',
        phone: '628129000111',
        notes: 'Suka fade rapi, samping tipis 0.5',
        stampBalance: 4,
        visitCount: 6,
        totalSpent: 310000,
        lastVisitAt: daysAgo(7),
      },
      {
        tenantId: demoTenant.id,
        originBranchId: branchPusat.id,
        name: 'Fajar Nugroho',
        phone: '628129000222',
        notes: 'Belah samping kiri, tidak suka pomade berminyak',
        stampBalance: 2,
        visitCount: 3,
        totalSpent: 150000,
        lastVisitAt: daysAgo(38),
      },
      {
        tenantId: demoTenant.id,
        originBranchId: branchSelatan.id,
        name: 'Reza Mahendra',
        phone: '628129000333',
        notes: 'Langganan paket cukur + creambath',
        stampBalance: 5,
        visitCount: 9,
        totalSpent: 540000,
        lastVisitAt: daysAgo(45),
      },
    ]);

    const [demoOwner] = await db
      .insert(users)
      .values({
        tenantId: demoTenant.id,
        name: 'Owner Demo',
        email: DEMO_OWNER_EMAIL,
        phone: '628110000999',
        passwordHash: await hashPassword(DEMO_OWNER_PASSWORD),
        baseRole: 'owner',
        isActive: true,
      })
      .returning();

    await db.insert(userBranchRoles).values({
      tenantId: demoTenant.id,
      userId: demoOwner.id,
      branchId: null, // Owner accesses all branches
      role: 'owner',
    });

    const [demoCashier] = await db
      .insert(users)
      .values({
        tenantId: demoTenant.id,
        name: 'Kasir Demo Kemang',
        email: 'kasir.demo@barbersuite.id',
        phone: '628110000888',
        passwordHash: await hashPassword(DEMO_OWNER_PASSWORD),
        baseRole: 'cashier',
        isActive: true,
      })
      .returning();

    await db.insert(userBranchRoles).values({
      tenantId: demoTenant.id,
      userId: demoCashier.id,
      branchId: branchPusat.id,
      role: 'cashier',
    });
  }
}
