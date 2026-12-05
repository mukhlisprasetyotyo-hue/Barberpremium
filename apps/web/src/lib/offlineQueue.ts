import { apiFetch } from '@/lib/apiClient';

const QUEUE_STORAGE_KEY = 'barbersuite_pos_offline_queue_v1';

export interface OfflineQueuedCheckout {
  clientOfflineId: string;
  queuedAt: string;
  payload: Record<string, unknown>;
  summaryLabel: string;
}

export function getOfflineQueue(): OfflineQueuedCheckout[] {
  try {
    const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineQueuedCheckout[]) : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(items: OfflineQueuedCheckout[]) {
  localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(items));
}

export function enqueueOfflineCheckout(
  payload: Record<string, unknown>,
  summaryLabel: string,
): OfflineQueuedCheckout {
  const clientOfflineId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `off-${crypto.randomUUID()}`
      : `off-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const entry: OfflineQueuedCheckout = {
    clientOfflineId,
    queuedAt: new Date().toISOString(),
    payload: { ...payload, clientOfflineId },
    summaryLabel,
  };

  const next = [...getOfflineQueue(), entry];
  saveOfflineQueue(next);
  return entry;
}

export async function flushOfflineQueue(): Promise<{ synced: number; remaining: number }> {
  const queue = getOfflineQueue();
  if (queue.length === 0) return { synced: 0, remaining: 0 };

  const remaining: OfflineQueuedCheckout[] = [];
  let synced = 0;

  for (const item of queue) {
    try {
      await apiFetch('/api/v1/pos/checkout', {
        method: 'POST',
        body: JSON.stringify(item.payload),
      });
      synced += 1;
    } catch {
      remaining.push(item);
    }
  }

  saveOfflineQueue(remaining);
  return { synced, remaining: remaining.length };
}
