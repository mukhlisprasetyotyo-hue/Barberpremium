import {
  type ThermalPaperWidth,
  type ThermalReceiptData,
  formatRupiah,
} from '@barbersuite/shared';
import { Bluetooth, CheckCircle2, Copy, MessageCircle, Printer, Smartphone, Usb } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Modal';
import { copyText } from '@/lib/clipboard';
import { formatDateTimeId } from '@/lib/date';
import { paymentMethodLabel } from '@/lib/labels';
import {
  printViaBrowserCss,
  printViaRawBt,
  printViaWebBluetooth,
  printViaWebSerial,
} from '@/lib/thermalAdapters';
import { useUiStore } from '@/stores/uiStore';

interface ReceiptPrintModalProps {
  receipt: ThermalReceiptData;
  branchLogoPath?: string | null;
  whatsappReceiptUrl?: string | null;
  whatsappReceiptText: string;
  onClose: () => void;
}

export function ReceiptPrintModal({
  receipt,
  branchLogoPath,
  whatsappReceiptUrl,
  whatsappReceiptText,
  onClose,
}: ReceiptPrintModalProps) {
  const showToast = useUiStore((s) => s.showToast);
  const [paperWidth, setPaperWidth] = useState<ThermalPaperWidth>('58mm');
  const [busy, setBusy] = useState(false);

  const isAndroid =
    typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
  const methodLabel = paymentMethodLabel(receipt.paymentMethod).label;

  async function runPrint(fn: () => void | Promise<void>) {
    setBusy(true);
    try {
      await fn();
      showToast('Perintah cetak dikirim ke printer.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mencetak struk.', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyWa() {
    const ok = await copyText(whatsappReceiptText);
    if (ok) {
      showToast('Teks struk disalin ke clipboard.', 'success');
    } else {
      showToast('Gagal menyalin teks struk. Coba tekan lama teks struk.', 'error');
    }
  }

  return (
    <BottomSheet
      open
      onClose={onClose}
      title="Struk Transaksi"
      description={receipt.trxNumber}
      elevated
      footer={
        <Button
          variant="secondary"
          size="md"
          fullWidth
          leftIcon={<CheckCircle2 className="h-4 w-4" />}
          onClick={onClose}
        >
          Selesai / Tutup
        </Button>
      }
    >
      <div className="space-y-4">
        {/* Visual Thermal Preview */}
        <div className="mx-auto max-w-[290px] rounded-xl border border-dashed border-stone-300 bg-stone-50 p-4 font-mono text-[11px] leading-relaxed text-stone-900">
          <div className="text-center">
            {branchLogoPath && (
              <img
                src={branchLogoPath}
                alt="Logo"
                className="mx-auto mb-1.5 max-h-12 max-w-[90px] object-contain"
              />
            )}
            <p className="text-xs font-bold">{receipt.shopHeader || receipt.branchName}</p>
            {receipt.branchAddress && <p>{receipt.branchAddress}</p>}
            {receipt.branchPhone && <p>{receipt.branchPhone}</p>}
          </div>

          <div className="my-2 border-t border-dashed border-stone-400" />
          <div className="flex justify-between gap-2">
            <span>No</span>
            <span className="truncate">{receipt.trxNumber}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Waktu</span>
            <span>{formatDateTimeId(receipt.createdAtIso)}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Kasir</span>
            <span className="truncate">{receipt.cashierName}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Barber</span>
            <span className="truncate">{receipt.barberName}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Pelanggan</span>
            <span className="truncate">{receipt.customerName}</span>
          </div>
          <div className="my-2 border-t border-dashed border-stone-400" />

          <div className="space-y-1">
            {receipt.items.map((item, idx) => (
              <div key={`${item.name}-${idx}`}>
                <p className="font-semibold">{item.name}</p>
                <div className="flex justify-between">
                  <span>
                    {item.qty} x {formatRupiah(item.unitPrice)}
                  </span>
                  <span>{formatRupiah(item.lineTotal)}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="my-2 border-t border-dashed border-stone-400" />
          <div className="flex justify-between">
            <span>Subtotal</span>
            <span>{formatRupiah(receipt.subtotal)}</span>
          </div>
          {receipt.discountAmount > 0 && (
            <div className="flex justify-between">
              <span>Diskon</span>
              <span>-{formatRupiah(receipt.discountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between text-xs font-bold">
            <span>TOTAL</span>
            <span>{formatRupiah(receipt.total)}</span>
          </div>
          <div className="flex justify-between">
            <span>Metode</span>
            <span>{methodLabel}</span>
          </div>
          {receipt.paymentMethod === 'cash' && receipt.cashReceived != null && (
            <>
              <div className="flex justify-between">
                <span>Tunai</span>
                <span>{formatRupiah(receipt.cashReceived)}</span>
              </div>
              <div className="flex justify-between">
                <span>Kembali</span>
                <span>{formatRupiah(receipt.cashChange ?? 0)}</span>
              </div>
            </>
          )}
          <div className="my-2 border-t border-dashed border-stone-400" />
          <p className="text-center">{receipt.footer || 'Terima kasih telah berkunjung!'}</p>
        </div>

        {/* Paper Size Toggle */}
        <div className="flex items-center justify-between rounded-xl border border-stone-200 bg-canvas px-3 py-2 text-xs">
          <span className="font-semibold text-ink">Ukuran Kertas Thermal</span>
          <div className="inline-flex gap-1">
            {(['58mm', '80mm'] as const).map((w) => (
              <button
                key={w}
                type="button"
                aria-pressed={paperWidth === w}
                onClick={() => setPaperWidth(w)}
                className={`min-h-[40px] min-w-[56px] rounded-xl px-3 font-bold transition ${
                  paperWidth === w
                    ? 'bg-brand-900 text-white shadow-sm'
                    : 'border border-stone-200 bg-white text-muted hover:text-ink'
                }`}
              >
                {w}
              </button>
            ))}
          </div>
        </div>

        {isAndroid && (
          <p className="rounded-xl border border-brand-200 bg-brand-50/70 px-3 py-2 text-xs font-medium text-brand-900">
            Perangkat Android terdeteksi — disarankan menggunakan <strong>RawBT Android</strong>{' '}
            untuk printer thermal Bluetooth.
          </p>
        )}

        {/* 4 Thermal Printer Drivers */}
        <div className="grid grid-cols-2 gap-2">
          {isAndroid ? (
            <>
              <Button
                size="md"
                variant="primary"
                disabled={busy}
                leftIcon={<Smartphone className="h-4 w-4" />}
                onClick={() => runPrint(() => printViaRawBt(receipt, paperWidth))}
              >
                RawBT Android
              </Button>
              <Button
                size="md"
                variant="secondary"
                disabled={busy}
                leftIcon={<Printer className="h-4 w-4" />}
                onClick={() =>
                  runPrint(() => printViaBrowserCss(receipt, paperWidth, branchLogoPath))
                }
              >
                Print Browser
              </Button>
            </>
          ) : (
            <>
              <Button
                size="md"
                variant="primary"
                disabled={busy}
                leftIcon={<Printer className="h-4 w-4" />}
                onClick={() =>
                  runPrint(() => printViaBrowserCss(receipt, paperWidth, branchLogoPath))
                }
              >
                Print PC / iOS
              </Button>
              <Button
                size="md"
                variant="secondary"
                disabled={busy}
                leftIcon={<Smartphone className="h-4 w-4" />}
                onClick={() => runPrint(() => printViaRawBt(receipt, paperWidth))}
              >
                RawBT Android
              </Button>
            </>
          )}
          <Button
            size="md"
            variant="outline"
            disabled={busy}
            leftIcon={<Usb className="h-4 w-4" />}
            onClick={() => runPrint(() => printViaWebSerial(receipt, paperWidth))}
          >
            USB Serial
          </Button>
          <Button
            size="md"
            variant="outline"
            disabled={busy}
            leftIcon={<Bluetooth className="h-4 w-4" />}
            onClick={() => runPrint(() => printViaWebBluetooth(receipt, paperWidth))}
          >
            Bluetooth BLE
          </Button>
        </div>

        {/* Manual WhatsApp Receipt */}
        <div className="flex gap-2 border-t border-stone-100 pt-3">
          {whatsappReceiptUrl ? (
            <a
              href={whatsappReceiptUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-success px-3 text-sm font-semibold text-white transition hover:bg-green-700 active:scale-[0.98]"
            >
              <MessageCircle className="h-4 w-4" />
              Kirim Struk WA Manual
            </a>
          ) : (
            <Button
              size="md"
              variant="outline"
              fullWidth
              leftIcon={<Copy className="h-4 w-4" />}
              onClick={() => void handleCopyWa()}
            >
              Salin Struk (Walk-In)
            </Button>
          )}
          {whatsappReceiptUrl && (
            <Button
              size="md"
              variant="outline"
              className="min-w-[44px] px-3"
              onClick={() => void handleCopyWa()}
              aria-label="Salin teks struk"
            >
              <Copy className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </BottomSheet>
  );
}
