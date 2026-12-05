import {
  FEATURE_LABELS,
  type FeatureKey,
  type PlanCode,
  type PlanFeatures,
  type PlanLimits,
  formatRupiah,
} from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Infinity as InfinityIcon, Save, Sliders } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { ApiRequestError } from '@/lib/apiClient';
import { useUiStore } from '@/stores/uiStore';
import { superAdminFetch } from './superAdminApi';

interface EditablePlan {
  id: string;
  code: PlanCode;
  name: string;
  description: string;
  priceMonthly: number;
  priceYearly: number;
  addonBranchPriceMonthly: number;
  limits: PlanLimits;
  features: PlanFeatures;
}

function QuotaLimitInput({
  label,
  value,
  fallbackPositive = 5,
  onChange,
}: {
  label: string;
  value: number;
  fallbackPositive?: number;
  onChange: (next: number) => void;
}) {
  const inputId = useId();
  const isUnlimited = value === -1;
  const [text, setText] = useState(() => (value === -1 ? '' : String(value)));
  const [lastPositive, setLastPositive] = useState(() =>
    value > 0 ? value : fallbackPositive,
  );

  useEffect(() => {
    if (value === -1) {
      setText('');
    } else {
      setText(String(value));
      if (value > 0) setLastPositive(value);
    }
  }, [value]);

  function handleToggleUnlimited() {
    if (isUnlimited) {
      onChange(lastPositive);
    } else {
      if (value > 0) setLastPositive(value);
      onChange(-1);
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className="text-sm font-medium text-ink">
          {label}
        </label>
        <button
          type="button"
          onClick={handleToggleUnlimited}
          aria-pressed={isUnlimited}
          className={`inline-flex min-h-[28px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold transition ${
            isUnlimited
              ? 'border-brand-900 bg-brand-900 text-amber-400'
              : 'border-stone-300 bg-white text-muted hover:border-stone-400 hover:text-ink'
          }`}
        >
          <InfinityIcon className="h-3 w-3" />
          Unlimited
        </button>
      </div>

      <input
        id={inputId}
        type="text"
        inputMode="numeric"
        disabled={isUnlimited}
        value={isUnlimited ? 'Tanpa Batas (-1)' : text}
        placeholder="1"
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '');
          setText(digits);
          if (digits !== '') {
            const parsed = Number.parseInt(digits, 10);
            if (Number.isFinite(parsed)) {
              onChange(parsed);
            }
          }
        }}
        onBlur={() => {
          if (!isUnlimited && text === '') {
            setText(String(lastPositive));
            onChange(lastPositive);
          }
        }}
        className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3.5 text-base font-bold tabular-nums text-brand-900 transition focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30 disabled:cursor-not-allowed disabled:bg-stone-100 disabled:font-semibold disabled:text-stone-500 sm:text-sm"
      />
    </div>
  );
}

function PlanEditorCard({ plan }: { plan: EditablePlan }) {
  const queryClient = useQueryClient();
  const showToast = useUiStore((s) => s.showToast);
  const retentionId = useId();

  const [priceMonthly, setPriceMonthly] = useState(plan.priceMonthly);
  const [priceYearly, setPriceYearly] = useState(plan.priceYearly);
  const [addonPrice, setAddonPrice] = useState(plan.addonBranchPriceMonthly);
  const [limits, setLimits] = useState<PlanLimits>(plan.limits);
  const [retentionStr, setRetentionStr] = useState(() => String(plan.limits.backup_retention_days));
  const [features, setFeatures] = useState<PlanFeatures>(plan.features);

  useEffect(() => {
    setPriceMonthly(plan.priceMonthly);
    setPriceYearly(plan.priceYearly);
    setAddonPrice(plan.addonBranchPriceMonthly);
    setLimits(plan.limits);
    setRetentionStr(String(plan.limits.backup_retention_days));
    setFeatures(plan.features);
  }, [plan]);

  const featureKeys = Object.keys(FEATURE_LABELS) as FeatureKey[];

  const isDirty =
    priceMonthly !== plan.priceMonthly ||
    priceYearly !== plan.priceYearly ||
    addonPrice !== plan.addonBranchPriceMonthly ||
    limits.max_branches !== plan.limits.max_branches ||
    limits.max_users !== plan.limits.max_users ||
    limits.max_barbers !== plan.limits.max_barbers ||
    limits.audit_retention_days !== plan.limits.audit_retention_days ||
    limits.backup_retention_days !== plan.limits.backup_retention_days ||
    featureKeys.some((k) => Boolean(features[k]) !== Boolean(plan.features[k]));

  const saveMutation = useMutation({
    mutationFn: () => {
      const normalizedRetention = Math.max(
        1,
        Number.parseInt(retentionStr, 10) || limits.backup_retention_days || 1,
      );
      const nextLimits: PlanLimits = {
        ...limits,
        backup_retention_days: normalizedRetention,
      };
      return superAdminFetch(`/api/v1/superadmin/plans/${plan.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          priceMonthly,
          priceYearly,
          addonBranchPriceMonthly: addonPrice,
          limits: nextLimits,
          features,
        }),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['superadmin', 'plans'] });
      showToast(`Konfigurasi paket ${plan.name} berhasil disimpan.`, 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal menyimpan paket.', 'error');
    },
  });

  return (
    <Card className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-stone-100 pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-bold text-brand-900">
              Paket {plan.name}{' '}
              <span className="font-mono text-xs font-normal text-muted">({plan.code})</span>
            </h2>
            {isDirty && <Badge tone="warning">Perubahan belum disimpan</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-muted">
            Harga aktif: <strong className="tabular-nums">{formatRupiah(priceMonthly)}</strong>/bln
            • <strong className="tabular-nums">{formatRupiah(priceYearly)}</strong>/thn
          </p>
        </div>
      </div>

      {/* Pricing Inputs */}
      <div className="grid gap-3 sm:grid-cols-3">
        <CurrencyInput label="Harga Bulanan" value={priceMonthly} onChange={setPriceMonthly} />
        <CurrencyInput label="Harga Tahunan" value={priceYearly} onChange={setPriceYearly} />
        <CurrencyInput
          label="Add-on Cabang / Bln"
          value={addonPrice}
          onChange={setAddonPrice}
          hint={addonPrice === 0 ? 'Rp 0 = tanpa add-on cabang' : undefined}
        />
      </div>

      {/* Quota Limits */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <QuotaLimitInput
          label="Maks. Cabang"
          value={limits.max_branches}
          fallbackPositive={plan.code === 'basic' ? 1 : 5}
          onChange={(v) => setLimits((prev) => ({ ...prev, max_branches: v }))}
        />
        <QuotaLimitInput
          label="Maks. User"
          value={limits.max_users}
          fallbackPositive={plan.code === 'basic' ? 3 : 25}
          onChange={(v) => setLimits((prev) => ({ ...prev, max_users: v }))}
        />
        <QuotaLimitInput
          label="Maks. Barber"
          value={limits.max_barbers}
          fallbackPositive={plan.code === 'basic' ? 5 : 30}
          onChange={(v) => setLimits((prev) => ({ ...prev, max_barbers: v }))}
        />

        <div className="space-y-1.5">
          <div className="flex min-h-[28px] items-center">
            <label htmlFor={retentionId} className="text-sm font-medium text-ink">
              Retensi Backup (Hari)
            </label>
          </div>
          <input
            id={retentionId}
            type="text"
            inputMode="numeric"
            value={retentionStr}
            placeholder="7"
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '');
              setRetentionStr(digits);
              if (digits !== '') {
                const parsed = Math.max(1, Number.parseInt(digits, 10) || 1);
                setLimits((prev) => ({ ...prev, backup_retention_days: parsed }));
              }
            }}
            onBlur={() => {
              const normalized = Math.max(1, Number.parseInt(retentionStr, 10) || 1);
              setRetentionStr(String(normalized));
              setLimits((prev) => ({ ...prev, backup_retention_days: normalized }));
            }}
            className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white px-3.5 text-base font-bold tabular-nums text-brand-900 transition focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30 sm:text-sm"
          />
        </div>
      </div>

      {/* Feature Flags */}
      <div>
        <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-muted">
          Feature Flags Paket
        </p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {featureKeys.map((key) => {
            const checked = Boolean(features[key]);
            return (
              <label
                key={key}
                className={`flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                  checked
                    ? 'border-brand-200 bg-brand-50/60 text-brand-900'
                    : 'border-stone-200 bg-canvas/50 text-ink hover:bg-stone-50'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) =>
                    setFeatures((prev) => ({ ...prev, [key]: e.target.checked }))
                  }
                  className="h-4 w-4 shrink-0 rounded border-stone-300 text-brand-600 focus:ring-brand-600"
                />
                <span className="leading-snug">{FEATURE_LABELS[key]}</span>
              </label>
            );
          })}
        </div>
      </div>

      {/* Bottom Save Action (Mobile-Friendly) */}
      <div className="border-t border-stone-100 pt-3.5">
        <Button
          fullWidth
          size="md"
          leftIcon={<Save className="h-4 w-4" />}
          loading={saveMutation.isPending}
          disabled={!isDirty}
          onClick={() => saveMutation.mutate()}
        >
          Simpan Perubahan Paket
        </Button>
      </div>
    </Card>
  );
}

export function SuperAdminPlansPage() {
  const query = useQuery({
    queryKey: ['superadmin', 'plans'],
    queryFn: () => superAdminFetch<{ plans: EditablePlan[] }>('/api/v1/superadmin/plans'),
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-brand-900">
          Pengaturan Paket, Kuota & Feature Flags
        </h1>
        <p className="text-sm text-muted">
          Perubahan harga, kuota, dan fitur langsung berlaku real-time tanpa ubah kode.
        </p>
      </div>

      {query.isLoading ? (
        <ListSkeleton rows={3} />
      ) : query.isError || !query.data ? (
        <ErrorState
          error={query.error}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      ) : query.data.plans.length === 0 ? (
        <EmptyState
          icon={<Sliders className="h-6 w-6" />}
          title="Data Paket Kosong"
          description="Belum ada konfigurasi paket langganan yang ditemukan di server."
        />
      ) : (
        <div className="space-y-5">
          {query.data.plans.map((plan) => (
            <PlanEditorCard key={plan.id} plan={plan} />
          ))}
        </div>
      )}
    </div>
  );
}
