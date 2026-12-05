import { formatRupiah } from '@barbersuite/shared';

export type LoyaltyRewardType = 'discount_percent' | 'discount_amount';

export interface LoyaltySettings {
  enabled: boolean;
  targetStamps: number;
  rewardType: LoyaltyRewardType;
  rewardValue: number;
  minTransaction: number;
  followupTemplate: string;
}

export const DEFAULT_LOYALTY_SETTINGS_CLIENT: LoyaltySettings = {
  enabled: true,
  targetStamps: 5,
  rewardType: 'discount_percent',
  rewardValue: 100,
  minTransaction: 0,
  followupTemplate:
    'Halo Kak {nama}, sudah lama nih belum mampir ke {toko}! Yuk rapikan rambut lagi minggu ini, kami tunggu ya.',
};

export function formatLoyaltyRewardLabel(
  rewardType: LoyaltyRewardType,
  rewardValue: number,
): string {
  if (rewardType === 'discount_percent') {
    return rewardValue >= 100 ? 'Gratis 1× (Diskon 100%)' : `Diskon ${rewardValue}%`;
  }
  return `Potongan ${formatRupiah(rewardValue)}`;
}

export function getDaysSince(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const ts = new Date(isoDate).getTime();
  if (!Number.isFinite(ts)) return null;
  const diffDays = Math.floor((Date.now() - ts) / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

export function buildCustomerFollowUpMessage(params: {
  template: string;
  customerName: string;
  lastVisitAt: string | null;
  shopName: string;
  includeLoyalty: boolean;
  stampBalance: number;
  loyalty: LoyaltySettings;
}): string {
  const { template, customerName, lastVisitAt, shopName, includeLoyalty, stampBalance, loyalty } =
    params;
  const days = getDaysSince(lastVisitAt);
  const weeks = days !== null ? Math.max(1, Math.round(days / 7)) : 1;
  const remaining = Math.max(0, loyalty.targetStamps - stampBalance);
  const rewardLabel = formatLoyaltyRewardLabel(loyalty.rewardType, loyalty.rewardValue);

  let msg = (template || DEFAULT_LOYALTY_SETTINGS_CLIENT.followupTemplate)
    .replace(/\{nama\}/gi, customerName)
    .replace(/\{toko\}/gi, shopName)
    .replace(/\{minggu\}/gi, String(weeks))
    .replace(/\{poin\}/gi, String(stampBalance))
    .replace(/\{target\}/gi, String(loyalty.targetStamps))
    .replace(/\{sisa\}/gi, String(remaining))
    .replace(/\{hadiah\}/gi, rewardLabel);

  if (includeLoyalty) {
    const alreadyMentionsPoints =
      template.includes('{poin}') || template.includes('{sisa}') || template.includes('{hadiah}');
    if (!alreadyMentionsPoints) {
      const loyaltyLine =
        stampBalance >= loyalty.targetStamps
          ? `\n\n🎁 Kabar baik! Stempel member Kakak sudah penuh (${stampBalance}/${loyalty.targetStamps}) dan siap ditukar dengan ${rewardLabel} pada kunjungan berikutnya!`
          : `\n\n⭐ Info Kartu Member: Poin Kakak saat ini ${stampBalance}/${loyalty.targetStamps} stempel (${remaining}× kunjungan lagi untuk mendapatkan ${rewardLabel}).`;
      msg = `${msg}${loyaltyLine}`;
    }
  }

  return msg;
}
