import { ApiRequestError } from '@/lib/apiClient';

const SA_TOKEN_KEY = 'barbersuite_superadmin_token';

export function getSuperAdminToken(): string | null {
  return localStorage.getItem(SA_TOKEN_KEY);
}

export function setSuperAdminToken(token: string) {
  localStorage.setItem(SA_TOKEN_KEY, token);
}

export function clearSuperAdminToken() {
  localStorage.removeItem(SA_TOKEN_KEY);
}

export async function superAdminFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getSuperAdminToken();
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(path, { ...options, headers });
  const contentType = res.headers.get('content-type') ?? '';
  const body = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    if (res.status === 401) {
      clearSuperAdminToken();
    }
    const err = body?.error;
    throw new ApiRequestError(
      res.status,
      err?.code ?? 'REQUEST_FAILED',
      err?.message ?? 'Permintaan Super Admin gagal.',
      err?.details,
    );
  }

  return body as T;
}
