import { useAuthStore } from '@/stores/authStore';

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface ApiFetchOptions extends RequestInit {
  skipAuth?: boolean;
}

async function tryRefreshAccessToken(): Promise<string | null> {
  const session = useAuthStore.getState().session;
  if (!session?.refreshToken) return null;

  const res = await fetch('/api/v1/auth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: session.refreshToken }),
  });

  if (!res.ok) {
    useAuthStore.getState().clearSession();
    return null;
  }

  const data = (await res.json()) as {
    tokens: { accessToken: string; refreshToken: string };
  };
  useAuthStore.getState().setTokens(data.tokens.accessToken, data.tokens.refreshToken);
  return data.tokens.accessToken;
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { skipAuth = false, headers, ...rest } = options;
  const session = useAuthStore.getState().session;

  const buildHeaders = (token?: string | null) => {
    const h = new Headers(headers);
    if (!h.has('Content-Type') && rest.body) {
      h.set('Content-Type', 'application/json');
    }
    if (!skipAuth && token) {
      h.set('Authorization', `Bearer ${token}`);
    }
    if (!skipAuth && session?.activeBranchId && !h.has('X-Branch-Id')) {
      h.set('X-Branch-Id', session.activeBranchId);
    }
    return h;
  };

  let res = await fetch(path, {
    ...rest,
    headers: buildHeaders(session?.accessToken),
  });

  if (res.status === 401 && !skipAuth && session?.refreshToken) {
    const newAccess = await tryRefreshAccessToken();
    if (newAccess) {
      res = await fetch(path, {
        ...rest,
        headers: buildHeaders(newAccess),
      });
    }
  }

  const contentType = res.headers.get('content-type') ?? '';
  const body = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const err = body?.error;
    throw new ApiRequestError(
      res.status,
      err?.code ?? 'REQUEST_FAILED',
      err?.message ?? 'Permintaan ke server gagal diproses.',
      err?.details,
    );
  }

  return body as T;
}
