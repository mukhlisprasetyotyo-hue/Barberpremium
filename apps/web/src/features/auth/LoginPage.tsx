import { type LoginInput, loginSchema } from '@barbersuite/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { Scissors, ShieldCheck, ShoppingBag, Sparkles, UserCheck } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';

interface AuthResponse {
  tokens: { accessToken: string; refreshToken: string };
  branches: Array<{ id: string }>;
}

const showDemo = import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO === 'true';

export function LoginPage() {
  const navigate = useNavigate();
  const setTokens = useAuthStore((s) => s.setTokens);
  const showToast = useUiStore((s) => s.showToast);
  const [demoRoleLoading, setDemoRoleLoading] = useState<'owner' | 'cashier' | 'barber' | null>(
    null,
  );

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
  });

  async function onSubmit(values: LoginInput) {
    try {
      const res = await apiFetch<AuthResponse>('/api/v1/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(values),
      });
      setTokens(res.tokens.accessToken, res.tokens.refreshToken, res.branches[0]?.id ?? null);
      showToast('Selamat datang kembali di BarberSuite Premium!', 'success');
      navigate('/', { replace: true });
    } catch (err) {
      const msg = err instanceof ApiRequestError ? err.message : 'Gagal login.';
      showToast(msg, 'error');
    }
  }

  async function handleQuickDemo(role: 'owner' | 'cashier' | 'barber') {
    setDemoRoleLoading(role);
    try {
      const res = await apiFetch<AuthResponse>('/api/v1/auth/demo-login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ role }),
      });
      setTokens(res.tokens.accessToken, res.tokens.refreshToken, res.branches[0]?.id ?? null);
      const label =
        role === 'owner' ? 'Owner Demo' : role === 'cashier' ? 'Kasir Demo' : 'Barber Demo';
      showToast(`Masuk sebagai ${label}!`, 'success');
      navigate(role === 'cashier' ? '/pos' : role === 'barber' ? '/barber' : '/', { replace: true });
    } catch (err) {
      const msg = err instanceof ApiRequestError ? err.message : 'Akun demo belum tersedia.';
      showToast(msg, 'error');
    } finally {
      setDemoRoleLoading(null);
    }
  }

  return (
    <div className="min-h-screen bg-canvas">
      {/* Dark barbershop top header matching barber-suite-final */}
      <div className="bg-brand-900 text-white">
        <div className="barber-stripe h-1 w-full" />
        <div className="mx-auto max-w-md px-4 pb-10 pt-8 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-black text-amber-400 shadow-lg ring-1 ring-amber-400/30">
            <Scissors className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight">BarberSuite Premium</h1>
          <p className="mt-1 text-xs text-stone-400">
            Operasional Barbershop Multi-Cabang · Mobile-First Suite
          </p>
        </div>
      </div>

      <div className="mx-auto -mt-6 max-w-md px-4 pb-10">
        <Card className="space-y-5 shadow-card">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <Input
              label="Email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="owner@barbershop.id"
              error={errors.email?.message}
              {...register('email')}
            />
            <div className="space-y-1">
              <Input
                label="Password"
                type="password"
                autoComplete="current-password"
                showPasswordToggle
                placeholder="Masukkan password Anda"
                error={errors.password?.message}
                {...register('password')}
              />
              <div className="text-right">
                <Link
                  to="/forgot-password"
                  className="text-xs font-semibold text-brand-600 hover:underline"
                >
                  Lupa password?
                </Link>
              </div>
            </div>
            <Button type="submit" fullWidth size="lg" loading={isSubmitting}>
              Masuk
            </Button>
          </form>

          {/* 1-Click Role Demo Switcher (Dev / Explicit Demo Env Only) */}
          {showDemo && (
            <div className="space-y-2.5 pt-1">
              <div className="relative flex items-center">
                <div className="flex-grow border-t border-stone-200" />
                <span className="mx-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Coba Demo 1-Klik
                </span>
                <div className="flex-grow border-t border-stone-200" />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={demoRoleLoading !== null}
                  onClick={() => void handleQuickDemo('owner')}
                  className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-2xl bg-brand-900 px-2 py-2.5 text-white transition hover:bg-stone-800 active:scale-[0.97] disabled:opacity-60"
                >
                  <Sparkles className="h-4 w-4 text-amber-400" />
                  <span className="text-xs font-bold">
                    {demoRoleLoading === 'owner' ? 'Memuat...' : 'Owner'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={demoRoleLoading !== null}
                  onClick={() => void handleQuickDemo('cashier')}
                  className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-2xl border border-stone-200 bg-white px-2 py-2.5 text-brand-900 transition hover:border-brand-500 hover:bg-brand-50 active:scale-[0.97] disabled:opacity-60"
                >
                  <ShoppingBag className="h-4 w-4 text-brand-600" />
                  <span className="text-xs font-bold">
                    {demoRoleLoading === 'cashier' ? 'Memuat...' : 'Kasir'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={demoRoleLoading !== null}
                  onClick={() => void handleQuickDemo('barber')}
                  className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-2xl border border-stone-200 bg-white px-2 py-2.5 text-brand-900 transition hover:border-brand-500 hover:bg-brand-50 active:scale-[0.97] disabled:opacity-60"
                >
                  <UserCheck className="h-4 w-4 text-brand-600" />
                  <span className="text-xs font-bold">
                    {demoRoleLoading === 'barber' ? 'Memuat...' : 'Barber'}
                  </span>
                </button>
              </div>
            </div>
          )}

          <div className="space-y-2 border-t border-stone-100 pt-3 text-center text-xs text-muted">
            <p>
              Belum punya akun barbershop?{' '}
              <Link to="/register" className="font-semibold text-brand-600 hover:underline">
                Daftar & Gratis Trial 14 Hari
              </Link>
            </p>
            <p>
              <Link
                to="/superadmin/login"
                className="inline-flex items-center gap-1 text-stone-500 hover:text-ink"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Portal Super Admin SaaS
              </Link>
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}
