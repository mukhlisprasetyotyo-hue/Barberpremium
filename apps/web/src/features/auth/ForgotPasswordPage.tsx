import {
  type ForgotPasswordInput,
  type ResetPasswordConfirmInput,
  forgotPasswordSchema,
  resetPasswordConfirmSchema,
} from '@barbersuite/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, CheckCircle2, HelpCircle, KeyRound, Scissors } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import { useUiStore } from '@/stores/uiStore';

interface ForgotResponse {
  ok: boolean;
  message: string;
  devResetToken?: string;
}

export function ForgotPasswordPage() {
  const navigate = useNavigate();
  const showToast = useUiStore((s) => s.showToast);
  const [step, setStep] = useState<'request' | 'confirm' | 'done'>('request');
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [devToken, setDevToken] = useState<string | null>(null);

  const requestForm = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
  });

  const confirmForm = useForm<ResetPasswordConfirmInput>({
    resolver: zodResolver(resetPasswordConfirmSchema),
  });

  async function onRequestReset(values: ForgotPasswordInput) {
    try {
      const res = await apiFetch<ForgotResponse>('/api/v1/auth/forgot-password', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(values),
      });
      setInfoMessage(res.message);
      if (res.devResetToken) {
        setDevToken(res.devResetToken);
        confirmForm.setValue('token', res.devResetToken);
      } else {
        setDevToken(null);
      }
      setStep('confirm');
      showToast('Permintaan reset password berhasil diproses.', 'success');
    } catch (err) {
      const msg = err instanceof ApiRequestError ? err.message : 'Gagal memproses permintaan.';
      showToast(msg, 'error');
    }
  }

  async function onConfirmReset(values: ResetPasswordConfirmInput) {
    try {
      await apiFetch<{ ok: boolean; message: string }>('/api/v1/auth/reset-password', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(values),
      });
      setStep('done');
      showToast('Password berhasil diperbarui! Silakan login.', 'success');
    } catch (err) {
      const msg = err instanceof ApiRequestError ? err.message : 'Gagal memperbarui password.';
      showToast(msg, 'error');
    }
  }

  return (
    <div className="min-h-screen bg-canvas">
      <div className="bg-brand-900 text-white">
        <div className="barber-stripe h-1 w-full" />
        <div className="mx-auto max-w-md px-4 pb-10 pt-8 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-black text-amber-400 shadow-lg ring-1 ring-amber-400/30">
            <Scissors className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-bold">Reset Password</h1>
          <p className="mt-1 text-xs text-stone-400">
            Pulihkan akses akun Owner atau Staf BarberSuite Premium
          </p>
        </div>
      </div>

      <div className="mx-auto -mt-6 max-w-md px-4 pb-10">
        <Card className="space-y-5 shadow-card">
          {step !== 'done' && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                {step === 'request' ? 'Langkah 1 dari 2' : 'Langkah 2 dari 2'}
              </span>
              {step === 'confirm' && (
                <button
                  type="button"
                  onClick={() => setStep('request')}
                  className="text-xs font-semibold text-brand-600 hover:underline"
                >
                  ← Ubah email / minta token ulang
                </button>
              )}
            </div>
          )}

          {step === 'request' && (
            <form onSubmit={requestForm.handleSubmit(onRequestReset)} className="space-y-4">
              <p className="text-xs text-muted">
                Masukkan email akun Anda untuk mendapatkan token reset password. Untuk staf
                kasir/barber, Owner juga dapat mereset password 1-klik di menu{' '}
                <strong>Tim & Akses</strong>.
              </p>
              <Input
                label="Email Terdaftar"
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="owner@barbershop.id"
                error={requestForm.formState.errors.email?.message}
                {...requestForm.register('email')}
              />
              <Button
                type="submit"
                fullWidth
                size="lg"
                loading={requestForm.formState.isSubmitting}
                leftIcon={<KeyRound className="h-4 w-4" />}
              >
                Kirim Token Reset Password
              </Button>
              <div className="text-center">
                <button
                  type="button"
                  onClick={() => setStep('confirm')}
                  className="text-xs font-semibold text-brand-600 hover:underline"
                >
                  Sudah punya token reset? Masukkan langsung →
                </button>
              </div>
            </form>
          )}

          {step === 'confirm' && (
            <form onSubmit={confirmForm.handleSubmit(onConfirmReset)} className="space-y-4">
              {infoMessage && (
                <div className="rounded-xl border border-brand-200 bg-brand-50 px-3 py-2.5 text-xs text-brand-900">
                  {infoMessage}
                </div>
              )}
              {devToken ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                  <p className="font-bold">Mode Dev — Token Reset Otomatis Terisi:</p>
                  <p className="mt-0.5 break-all font-mono text-[11px]">{devToken}</p>
                </div>
              ) : (
                <div className="flex items-start gap-2.5 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-3 text-xs text-ink">
                  <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                  <div className="space-y-1">
                    <p className="font-semibold text-brand-900">Belum menerima token reset?</p>
                    <p className="text-muted">
                      Staf kasir/barber dapat meminta <strong>Owner</strong> melakukan reset
                      password 1-klik melalui menu <strong>Tim & Akses</strong>. Untuk akun Owner,
                      hubungi <strong>Super Admin</strong> via WhatsApp untuk bantuan pemulihan
                      instan.
                    </p>
                  </div>
                </div>
              )}
              <Input
                label="Token Reset Password"
                autoComplete="one-time-code"
                placeholder="Tempel token reset di sini"
                error={confirmForm.formState.errors.token?.message}
                {...confirmForm.register('token')}
              />
              <Input
                label="Password Baru"
                type="password"
                autoComplete="new-password"
                showPasswordToggle
                placeholder="Minimal 8 karakter"
                hint="Minimal 8 karakter"
                error={confirmForm.formState.errors.newPassword?.message}
                {...confirmForm.register('newPassword')}
              />
              <Button
                type="submit"
                fullWidth
                size="lg"
                loading={confirmForm.formState.isSubmitting}
              >
                Simpan Password Baru
              </Button>
            </form>
          )}

          {step === 'done' && (
            <div className="space-y-4 text-center">
              <CheckCircle2 className="mx-auto h-12 w-12 text-success" />
              <div>
                <h2 className="text-base font-bold text-brand-900">Password Berhasil Diperbarui</h2>
                <p className="mt-1 text-xs text-muted">
                  Semua sesi lama telah dicabut demi keamanan. Silakan masuk dengan password baru
                  Anda.
                </p>
              </div>
              <Button fullWidth size="lg" onClick={() => navigate('/login', { replace: true })}>
                Kembali ke Halaman Login
              </Button>
            </div>
          )}

          {step !== 'done' && (
            <div className="border-t border-stone-200 pt-3 text-center">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted hover:text-ink"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Kembali ke Login
              </Link>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
