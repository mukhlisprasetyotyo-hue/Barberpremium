import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { ApiRequestError } from '@/lib/apiClient';
import { useUiStore } from '@/stores/uiStore';
import { superAdminFetch } from './superAdminApi';

interface BillingConfig {
  adminWhatsapp: string;
  bankAccounts: string[];
  trialDays: number;
  gracePeriodDays: number;
}

export function SuperAdminSettingsPage() {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const bankFieldId = useId();

  const query = useQuery({
    queryKey: ['superadmin', 'settings'],
    queryFn: () =>
      superAdminFetch<{ billingConfig: BillingConfig }>('/api/v1/superadmin/settings'),
  });

  const [adminWhatsapp, setAdminWhatsapp] = useState('');
  const [bankLines, setBankLines] = useState('');
  const [trialDaysStr, setTrialDaysStr] = useState('14');
  const [gracePeriodDaysStr, setGracePeriodDaysStr] = useState('3');

  useEffect(() => {
    if (query.data?.billingConfig) {
      const cfg = query.data.billingConfig;
      setAdminWhatsapp(cfg.adminWhatsapp);
      setBankLines(cfg.bankAccounts.join('\n'));
      setTrialDaysStr(String(cfg.trialDays));
      setGracePeriodDaysStr(String(cfg.gracePeriodDays));
    }
  }, [query.data]);

  const saveMutation = useMutation({
    mutationFn: (payload: BillingConfig) =>
      superAdminFetch('/api/v1/superadmin/settings/billing', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['superadmin', 'settings'] });
      showToast('Pengaturan WhatsApp Admin & Rekening Bank berhasil disimpan.', 'success');
    },
    onError: (err) => {
      showToast(
        err instanceof ApiRequestError ? err.message : 'Gagal menyimpan pengaturan.',
        'error',
      );
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();

    const cleanedPhone = adminWhatsapp.trim();
    if (cleanedPhone.length < 9) {
      showToast('Nomor WhatsApp Admin minimal 9 digit (contoh: 6281234567890).', 'error');
      return;
    }

    const bankAccounts = bankLines
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    if (bankAccounts.length === 0) {
      showToast('Masukkan minimal 1 rekening bank tujuan transfer.', 'error');
      return;
    }

    const parsedTrial = Number.parseInt(trialDaysStr, 10);
    if (trialDaysStr.trim() === '' || !Number.isInteger(parsedTrial) || parsedTrial < 1 || parsedTrial > 90) {
      showToast('Durasi Free Trial harus berupa angka bulat antara 1–90 hari.', 'error');
      return;
    }

    const parsedGrace = Number.parseInt(gracePeriodDaysStr, 10);
    if (
      gracePeriodDaysStr.trim() === '' ||
      !Number.isInteger(parsedGrace) ||
      parsedGrace < 0 ||
      parsedGrace > 30
    ) {
      showToast('Masa Tenggang (Grace Period) harus berupa angka bulat 0–30 hari.', 'error');
      return;
    }

    saveMutation.mutate({
      adminWhatsapp: cleanedPhone,
      bankAccounts,
      trialDays: parsedTrial,
      gracePeriodDays: parsedGrace,
    });
  }

  const trimmedWa = adminWhatsapp.trim();
  const waNeeds628Hint =
    trimmedWa.length > 0 && !trimmedWa.startsWith('628') && !trimmedWa.startsWith('+628');

  return (
    <div className="max-w-2xl space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-brand-900">Pengaturan Billing SaaS</h1>
        <p className="text-sm text-muted">
          Nomor WhatsApp & rekening bank ini ditampilkan otomatis di halaman Billing seluruh tenant.
        </p>
      </div>

      {query.isLoading ? (
        <ListSkeleton rows={3} />
      ) : query.isError || !query.isSuccess ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : (
        <Card>
          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Nomor WhatsApp Admin SaaS"
              type="tel"
              inputMode="tel"
              placeholder="6281234567890"
              hint={
                waNeeds628Hint
                  ? 'Disarankan diawali 628... (tanpa spasi/tanda hubung) untuk tautan wa.me.'
                  : 'Gunakan format 628... sebagai tujuan tombol Konfirmasi Pembayaran via WhatsApp.'
              }
              value={adminWhatsapp}
              onChange={(e) => setAdminWhatsapp(e.target.value)}
            />

            <div className="space-y-1.5">
              <label htmlFor={bankFieldId} className="block text-sm font-medium text-ink">
                Daftar Rekening Tujuan Transfer (1 rekening per baris)
              </label>
              <textarea
                id={bankFieldId}
                rows={4}
                value={bankLines}
                onChange={(e) => setBankLines(e.target.value)}
                placeholder="BCA 1234567890 a.n. PT BarberSuite Indonesia"
                className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2.5 text-base text-ink focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30 sm:text-sm"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Durasi Free Trial (Hari)"
                type="text"
                inputMode="numeric"
                placeholder="14"
                hint="Rentang 1–90 hari."
                value={trialDaysStr}
                onChange={(e) => setTrialDaysStr(e.target.value.replace(/\D/g, ''))}
              />
              <Input
                label="Masa Tenggang / Grace Period (Hari)"
                type="text"
                inputMode="numeric"
                placeholder="3"
                hint="Isi 0 jika tanpa masa tenggang (0–30 hari)."
                value={gracePeriodDaysStr}
                onChange={(e) => setGracePeriodDaysStr(e.target.value.replace(/\D/g, ''))}
              />
            </div>

            <div className="pt-1">
              <Button
                type="submit"
                leftIcon={<Save className="h-4 w-4" />}
                loading={saveMutation.isPending}
                className="w-full sm:w-auto"
              >
                Simpan Pengaturan Billing
              </Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
