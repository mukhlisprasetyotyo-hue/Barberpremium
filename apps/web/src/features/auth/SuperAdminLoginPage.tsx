import { type SuperAdminLoginInput, superAdminLoginSchema } from '@barbersuite/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { setSuperAdminToken } from '@/features/superadmin/superAdminApi';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { useUiStore } from '@/stores/uiStore';

export function SuperAdminLoginPage() {
  const navigate = useNavigate();
  const showToast = useUiStore((s) => s.showToast);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SuperAdminLoginInput>({
    resolver: zodResolver(superAdminLoginSchema),
  });

  async function onSubmit(values: SuperAdminLoginInput) {
    try {
      const res = await apiFetch<{ accessToken: string; admin: { name: string } }>(
        '/api/v1/superadmin/auth/login',
        {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify(values),
        },
      );
      setSuperAdminToken(res.accessToken);
      showToast(`Selamat datang, ${res.admin.name}!`, 'success');
      navigate('/superadmin/dashboard', { replace: true });
    } catch (err) {
      const msg = err instanceof ApiRequestError ? err.message : 'Gagal login Super Admin.';
      showToast(msg, 'error');
    }
  }

  return (
    <div className="min-h-screen bg-canvas">
      <div className="bg-brand-900 text-white">
        <div className="barber-stripe h-1 w-full" />
        <div className="mx-auto max-w-md px-4 pb-10 pt-8 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-black text-amber-400 shadow-lg ring-1 ring-amber-400/30">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Super Admin SaaS</h1>
          <p className="mt-1 text-xs text-stone-400">
            Verifikasi invoice manual, aktivasi tenant & pengelolaan paket BarberSuite
          </p>
        </div>
      </div>

      <div className="mx-auto -mt-6 max-w-md px-4 pb-10">
        <Card className="space-y-5 shadow-card text-ink">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <Input
              label="Email Super Admin"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="admin@barbersuite.id"
              error={errors.email?.message}
              {...register('email')}
            />
            <Input
              label="Password"
              type="password"
              autoComplete="current-password"
              showPasswordToggle
              placeholder="Password Super Admin"
              error={errors.password?.message}
              {...register('password')}
            />
            <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
              Masuk Panel Super Admin
            </Button>
          </form>

          <div className="border-t border-stone-100 pt-3 text-center">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Login Barbershop
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
