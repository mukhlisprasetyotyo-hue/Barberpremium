import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '@/lib/apiClient';
import { useAuthStore } from '@/stores/authStore';
import { confirmDialog } from '@/stores/dialogStore';
import { useUiStore } from '@/stores/uiStore';

/** Single logout flow (with confirmation) shared by sidebar, BottomNav and the More page. */
export function useLogout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const clearSession = useAuthStore((s) => s.clearSession);
  const showToast = useUiStore((s) => s.showToast);

  return async function logout({ skipConfirm = false }: { skipConfirm?: boolean } = {}) {
    if (!skipConfirm) {
      const ok = await confirmDialog({
        title: 'Keluar dari akun?',
        message: 'Anda perlu login kembali untuk mengakses BarberSuite di perangkat ini.',
        confirmLabel: 'Keluar',
        tone: 'warning',
      });
      if (!ok) return;
    }

    const session = useAuthStore.getState().session;
    if (session?.refreshToken && session.refreshToken !== 'impersonation-readonly') {
      await apiFetch('/api/v1/auth/logout', {
        method: 'POST',
        body: JSON.stringify({ refreshToken: session.refreshToken }),
      }).catch(() => undefined);
    }
    clearSession();
    queryClient.clear();
    showToast('Anda telah keluar dari sesi.', 'info');
    navigate('/login', { replace: true });
  };
}
