export interface RealtimeEvent {
  type: 'approval_needed' | 'approval_result' | 'anti_fraud_alert' | 'queue_update' | 'ping';
  branchId?: string | null;
  payload: Record<string, unknown>;
  timestamp: string;
}

type Listener = (event: RealtimeEvent) => void;

const tenantListeners = new Map<string, Set<Listener>>();

export function subscribeTenantEvents(tenantId: string, listener: Listener): () => void {
  const set = tenantListeners.get(tenantId) ?? new Set<Listener>();
  set.add(listener);
  tenantListeners.set(tenantId, set);

  return () => {
    const current = tenantListeners.get(tenantId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) {
      tenantListeners.delete(tenantId);
    }
  };
}

export function publishTenantEvent(
  tenantId: string,
  event: Omit<RealtimeEvent, 'timestamp'>,
): void {
  const set = tenantListeners.get(tenantId);
  if (!set || set.size === 0) return;

  const fullEvent: RealtimeEvent = {
    ...event,
    timestamp: new Date().toISOString(),
  };

  for (const listener of set) {
    try {
      listener(fullEvent);
    } catch {
      // Ignore broken client stream listener
    }
  }
}
