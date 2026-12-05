import { type RegisterTenantInput, registerTenantSchema } from '@barbersuite/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { Scissors } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';

interface RegisterResponse {
  tokens: { accessToken: string; refreshToken: string };
  branches: Array<{ id: string }>;
}

export function RegisterPage() {
  const navigate = useNavigate();
  const setTokens = useAuthStore((s) => s.setTokens);
  const showToast = useUiStore((s) => s.showToast);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterTenantInput>({
    resolver: zodResolver(registerTenantSchema),
  });

  async function onSubmit(values: RegisterTenantInput) {
    try {
      const res = await apiFetch<RegisterResponse>('/api/v1/auth/register', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(values),
      });
      setTokens(res.tokens.accessToken, res.tokens.refreshToken, res.branches[0]?.id ?? null);
      showToast('Pendaftaran berhasil! Free Trial 14 Hari Paket Bisnis aktif.', 'success');
      navigate('/', { replace: true });
    } catch (err) {
      const msg = err instanceof ApiRequestError ? err.message : 'Pendaftaran gagal.';
      showToast(msg, 'error');
    }
  }

  return (
    <div className="min-h-screen bg-canvas">
      <div className="bg-brand-900 text-white">
        <div className="barber-stripe h-1 w-full" />
        <div className="mx-auto max-w-lg px-4 pb-10 pt-8 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-black text-amber-400 shadow-lg ring-1 ring-amber-400/30">
            <Scissors className="h-6 w-6" />
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/20 px-3 py-0.5 text-[11px] font-bold tracking-wide text-amber-300">
            GRATIS TRIAL 14 HARI · PAKET BISNIS
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold">Daftarkan Barbershop Anda</h1>
          <p className="mt-1 text-xs text-stone-400">
            Kelola cabang, kasir mobile-first, cetak thermal, dan laporan keuangan di cloud.
          </p>
        </div>
      </div>

      <div className="mx-auto -mt-6 max-w-lg px-4 pb-10">
        <Card className="shadow-card">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Nama Brand Barbershop"
                autoComplete="organization"
                placeholder="Klasik Cuts Studio"
                error={errors.brandName?.message}
                {...register('brandName')}
              />
              <Input
                label="Nama Cabang Pertama"
                placeholder="Cabang Pusat (opsional)"
                error={errors.branchName?.message}
                {...register('branchName', {
                  setValueAs: (v: string) =>
                    typeof v === 'string' && v.trim() === '' ? undefined : v,
                })}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Nama Owner"
                autoComplete="name"
                placeholder="Nama lengkap Anda"
                error={errors.ownerName?.message}
                {...register('ownerName')}
              />
              <Input
                label="Nomor WhatsApp"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="081234567890"
                error={errors.ownerPhone?.message}
                {...register('ownerPhone')}
              />
            </div>

            <Input
              label="Email Login Owner"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="owner@brandanda.id"
              error={errors.email?.message}
              {...register('email')}
            />

            <Input
              label="Password"
              type="password"
              autoComplete="new-password"
              showPasswordToggle
              placeholder="Minimal 8 karakter"
              hint="Minimal 8 karakter"
              error={errors.password?.message}
              {...register('password')}
            />

            <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
              Mulai Free Trial 14 Hari
            </Button>
          </form>

          <p className="mt-4 text-center text-xs text-muted">
            Sudah punya akun?{' '}
            <Link to="/login" className="font-semibold text-brand-600 hover:underline">
              Masuk di sini
            </Link>
          </p>
        </Card>
      </div>
    </div>
  );
}
