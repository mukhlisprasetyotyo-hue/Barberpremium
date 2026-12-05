import { buildWhatsAppUrl } from '@barbersuite/shared';
import { KeyRound, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { CopyButton } from '@/components/ui/CopyButton';
import { Modal } from '@/components/ui/Modal';

interface TempPasswordDialogProps {
  open: boolean;
  onClose: () => void;
  email: string;
  password: string;
  /** Person's name used in the WA message. */
  recipientName?: string;
  /** If provided, shows a manual wa.me share button. */
  phone?: string | null;
  loginUrl?: string;
}

/**
 * Shows a generated temporary password in a copyable, mobile-friendly dialog
 * (replaces window.alert, whose text cannot be copied on iOS/Android).
 */
export function TempPasswordDialog({
  open,
  onClose,
  email,
  password,
  recipientName,
  phone,
  loginUrl = typeof window !== 'undefined' ? `${window.location.origin}/login` : '/login',
}: TempPasswordDialogProps) {
  const message = [
    `Halo${recipientName ? ` ${recipientName}` : ''}, berikut akses login BarberSuite Anda:`,
    '',
    `Email: ${email}`,
    `Password sementara: ${password}`,
    `Login: ${loginUrl}`,
    '',
    'Segera ganti password setelah berhasil masuk.',
  ].join('\n');

  let waUrl: string | null = null;
  if (phone) {
    try {
      waUrl = buildWhatsAppUrl(phone, message);
    } catch {
      waUrl = null;
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Password Sementara" elevated>
      <div className="space-y-4">
        <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
          <KeyRound className="h-4 w-4 shrink-0 text-amber-700" />
          <span>Password hanya ditampilkan sekali. Salin dan kirimkan sekarang.</span>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold text-muted">Email Login</p>
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 truncate rounded-xl bg-stone-50 px-3 py-2.5 text-sm font-semibold text-brand-900">
              {email}
            </p>
            <CopyButton text={email} iconOnly ariaLabel="Salin email" />
          </div>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold text-muted">Password Sementara</p>
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 select-all break-all rounded-xl bg-brand-900 px-3 py-3 font-mono text-lg font-bold tracking-wide text-amber-300">
              {password}
            </p>
            <CopyButton text={password} variant="solid" label="Salin" />
          </div>
        </div>

        <div className="grid gap-2">
          <CopyButton
            text={message}
            label="Salin Pesan Lengkap"
            successMessage="Pesan login disalin."
            className="w-full"
          />
          {waUrl && (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-success px-4 text-sm font-semibold text-white hover:bg-green-700"
            >
              <MessageCircle className="h-4 w-4" />
              Kirim via WhatsApp
            </a>
          )}
          <Button variant="ghost" fullWidth onClick={onClose}>
            Selesai
          </Button>
        </div>
      </div>
    </Modal>
  );
}
