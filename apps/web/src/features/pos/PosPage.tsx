import {
  type DiscountType,
  type PosPaymentMethod,
  type ThermalReceiptData,
  calculateDiscountAmount,
  formatPhoneDisplay,
  formatRupiah,
  getQuickCashAmounts,
} from '@barbersuite/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarClock,
  ChevronDown,
  Clock,
  CloudOff,
  Menu,
  Minus,
  Package,
  PlayCircle,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  ShoppingBag,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CurrencyInput } from '@/components/ui/CurrencyInput';
import { BottomSheet, Modal } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/StateViews';
import { ReceiptPrintModal } from '@/features/receipt/ReceiptPrintModal';
import { ApiRequestError, apiFetch } from '@/lib/apiClient';
import {
  enqueueOfflineCheckout,
  flushOfflineQueue,
  getOfflineQueue,
} from '@/lib/offlineQueue';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { type MeResponse, useAuthStore } from '@/stores/authStore';
import { useUiStore } from '@/stores/uiStore';

interface ServiceItem {
  id: string;
  name: string;
  effectivePrice: number;
  durationMinutes?: number | null;
  isActive: boolean;
}

interface ProductItem {
  id: string;
  name: string;
  sellPrice: number;
  isActive: boolean;
}

interface InventoryStockItem {
  id: string;
  trackStock?: boolean;
  qtyOnHand: number;
  minStockAlert: number;
  isLowStock: boolean;
}

interface BarberItem {
  id: string;
  name: string;
  isActive: boolean;
}

interface CustomerItem {
  id: string;
  name: string;
  phone: string | null;
  stampBalance?: number;
}

interface BranchDetail {
  id: string;
  name: string;
  qrisImagePath: string | null;
  showQrisOnPos: boolean;
}

interface CartLine {
  itemType: 'service' | 'product';
  itemId: string;
  name: string;
  unitPrice: number;
  qty: number;
}

interface CheckoutResponse {
  transaction: { id: string; trxNumber: string };
  receipt: ThermalReceiptData;
  branchLogoPath: string | null;
  whatsappReceiptText: string;
  whatsappReceiptUrl: string | null;
}

interface PosLocationState {
  prefillQueue?: {
    barberId?: string | null;
    customerName?: string;
    customerPhone?: string | null;
    serviceId?: string | null;
  };
}

const OPEN_SHIFT_PRESETS = [100_000, 200_000, 300_000] as const;

export function PosPage({ me }: { me: MeResponse }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const showToast = useUiStore((s) => s.showToast);
  const activeBranchId = useAuthStore((s) => s.session?.activeBranchId) ?? me.branches[0]?.id ?? '';
  const setActiveBranchId = useAuthStore((s) => s.setActiveBranchId);
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const isCashier = me.user.baseRole === 'cashier';

  const [catalogTab, setCatalogTab] = useState<'service' | 'product'>('service');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [barberId, setBarberId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false);
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [discountType, setDiscountType] = useState<DiscountType>('amount');
  const [discountValue, setDiscountValue] = useState(0);
  const [showExtras, setShowExtras] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PosPaymentMethod>('cash');
  const [splitCashAmount, setSplitCashAmount] = useState<number>(0);
  const [splitSecondMethod, setSplitSecondMethod] = useState<'qris' | 'transfer'>('qris');
  const [cashReceived, setCashReceived] = useState<number>(0);
  const [showQrisChecked, setShowQrisChecked] = useState(false);
  const [qrisModalOpen, setQrisModalOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [completedReceipt, setCompletedReceipt] = useState<CheckoutResponse | null>(null);
  const [openShiftSheet, setOpenShiftSheet] = useState(false);
  const [openingCashInput, setOpeningCashInput] = useState(200_000);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [offlineCount, setOfflineCount] = useState(() => getOfflineQueue().length);
  const [syncingOffline, setSyncingOffline] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const prevBranchIdRef = useRef(activeBranchId);
  const prefillAppliedRef = useRef(false);

  const canOfflineQueue = me.subscription.features.offline_queue;
  const canInventory = me.subscription.features.inventory_management;

  // Clear cart & branch-scoped selections whenever activeBranchId changes after mount
  useEffect(() => {
    if (prevBranchIdRef.current && prevBranchIdRef.current !== activeBranchId) {
      setCart([]);
      setCustomerId('');
      setCustomerSearch('');
      setDiscountValue(0);
      setCheckoutOpen(false);
    }
    prevBranchIdRef.current = activeBranchId;
  }, [activeBranchId]);

  useEffect(() => {
    const onOnline = async () => {
      setIsOffline(false);
      if (canOfflineQueue && getOfflineQueue().length > 0) {
        const res = await flushOfflineQueue();
        setOfflineCount(res.remaining);
        if (res.synced > 0) {
          queryClient.invalidateQueries({ queryKey: ['transactions'] });
          queryClient.invalidateQueries({ queryKey: ['shifts'] });
          showToast(`${res.synced} transaksi offline berhasil disinkronkan!`, 'success');
        }
      }
    };
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [canOfflineQueue, queryClient, showToast]);

  const branchesQuery = useQuery({
    queryKey: ['branches'],
    queryFn: () => apiFetch<{ branches: BranchDetail[] }>('/api/v1/branches'),
  });
  const activeBranch =
    branchesQuery.data?.branches.find((b) => b.id === activeBranchId) ??
    me.branches.find((b) => b.id === activeBranchId);

  useEffect(() => {
    const b = branchesQuery.data?.branches.find((br) => br.id === activeBranchId);
    if (b) {
      setShowQrisChecked(Boolean(b.showQrisOnPos));
    }
  }, [branchesQuery.data, activeBranchId]);

  const shiftQuery = useQuery({
    queryKey: ['shifts', 'current', activeBranchId],
    queryFn: () =>
      apiFetch<{ shift: { id: string; openingCash: number } | null }>(
        `/api/v1/shifts/current?branchId=${activeBranchId}`,
      ),
    enabled: Boolean(activeBranchId),
  });

  const servicesQuery = useQuery({
    queryKey: ['services', activeBranchId],
    queryFn: () =>
      apiFetch<{ services: ServiceItem[] }>(`/api/v1/services?branchId=${activeBranchId}`),
    enabled: Boolean(activeBranchId),
  });

  const productsQuery = useQuery({
    queryKey: ['products'],
    queryFn: () => apiFetch<{ products: ProductItem[] }>('/api/v1/products'),
  });

  const inventoryQuery = useQuery({
    queryKey: ['inventory', activeBranchId],
    queryFn: async () => {
      try {
        return await apiFetch<{ items: InventoryStockItem[] }>(
          `/api/v1/inventory?branchId=${activeBranchId}`,
        );
      } catch {
        return null;
      }
    },
    enabled: canInventory && Boolean(activeBranchId),
    retry: false,
  });

  const barbersQuery = useQuery({
    queryKey: ['barbers', activeBranchId],
    queryFn: () =>
      apiFetch<{ barbers: BarberItem[] }>(`/api/v1/barbers?branchId=${activeBranchId}`),
    enabled: Boolean(activeBranchId),
  });

  const customersQuery = useQuery({
    queryKey: ['customers', activeBranchId],
    queryFn: () =>
      apiFetch<{
        customers: CustomerItem[];
        loyaltySettings?: { enabled: boolean; targetStamps: number };
      }>(`/api/v1/customers?branchId=${activeBranchId}`),
    enabled: Boolean(activeBranchId),
  });
  const loyaltyTarget = customersQuery.data?.loyaltySettings?.targetStamps ?? 5;
  const loyaltyEnabled = customersQuery.data?.loyaltySettings?.enabled ?? true;

  const activeBarbers = useMemo(
    () => (barbersQuery.data?.barbers ?? []).filter((b) => b.isActive),
    [barbersQuery.data],
  );

  useEffect(() => {
    if (activeBarbers.length === 0) {
      setBarberId('');
      return;
    }
    if (!activeBarbers.some((b) => b.id === barberId)) {
      setBarberId(activeBarbers[0].id);
    }
  }, [activeBarbers, activeBranchId, barberId]);

  // Queue -> POS Handoff prefill
  const prefillQueue = (location.state as PosLocationState | null)?.prefillQueue;
  useEffect(() => {
    if (!prefillQueue) {
      prefillAppliedRef.current = false;
      return;
    }
    if (prefillAppliedRef.current) return;
    if (servicesQuery.isLoading || barbersQuery.isLoading || customersQuery.isLoading) return;

    prefillAppliedRef.current = true;

    if (prefillQueue.barberId && activeBarbers.some((b) => b.id === prefillQueue.barberId)) {
      setBarberId(prefillQueue.barberId);
    }

    const customers = customersQuery.data?.customers ?? [];
    const cleanPhone = (prefillQueue.customerPhone ?? '').replace(/\D/g, '');
    const matchedCustomer = cleanPhone
      ? customers.find((c) => (c.phone ?? '').replace(/\D/g, '') === cleanPhone)
      : undefined;

    if (matchedCustomer) {
      setCustomerId(matchedCustomer.id);
      setWalkInName('');
      setWalkInPhone('');
    } else {
      setCustomerId('');
      setWalkInName(prefillQueue.customerName ?? '');
      setWalkInPhone(prefillQueue.customerPhone ?? '');
    }

    if (prefillQueue.serviceId) {
      const svc = (servicesQuery.data?.services ?? []).find(
        (s) => s.id === prefillQueue.serviceId && s.isActive,
      );
      if (svc) {
        setCart((prev) => {
          if (prev.some((c) => c.itemType === 'service' && c.itemId === svc.id)) return prev;
          return [
            ...prev,
            {
              itemType: 'service',
              itemId: svc.id,
              name: svc.name,
              unitPrice: svc.effectivePrice,
              qty: 1,
            },
          ];
        });
      }
    }

    navigate('/pos', { replace: true, state: null });
    showToast('Data pelanggan dari antrean dimuat ke kasir.', 'info');
  }, [
    prefillQueue,
    servicesQuery.isLoading,
    servicesQuery.data,
    barbersQuery.isLoading,
    activeBarbers,
    customersQuery.isLoading,
    customersQuery.data,
    navigate,
    showToast,
  ]);

  const stockByProductId = useMemo(() => {
    const map = new Map<string, InventoryStockItem>();
    for (const item of inventoryQuery.data?.items ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [inventoryQuery.data]);

  const activeServices = useMemo(() => {
    const list = (servicesQuery.data?.services ?? []).filter((s) => s.isActive);
    const q = search.trim().toLowerCase();
    return q ? list.filter((s) => s.name.toLowerCase().includes(q)) : list;
  }, [servicesQuery.data, search]);

  const activeProducts = useMemo(() => {
    const list = (productsQuery.data?.products ?? []).filter((p) => p.isActive);
    const q = search.trim().toLowerCase();
    return q ? list.filter((p) => p.name.toLowerCase().includes(q)) : list;
  }, [productsQuery.data, search]);

  const allCustomers = customersQuery.data?.customers ?? [];
  const selectedCustomer = useMemo(
    () => allCustomers.find((c) => c.id === customerId) ?? null,
    [allCustomers, customerId],
  );
  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return allCustomers.slice(0, 15);
    return allCustomers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (c.phone ?? '').toLowerCase().includes(q),
      )
      .slice(0, 15);
  }, [allCustomers, customerSearch]);

  const itemCount = cart.reduce((acc, c) => acc + c.qty, 0);
  const subtotal = cart.reduce((s, item) => s + item.unitPrice * item.qty, 0);
  const discountAmount = calculateDiscountAmount(subtotal, discountType, discountValue);
  const total = Math.max(0, subtotal - discountAmount);
  const quickCashOptions = getQuickCashAmounts(total);
  const cashChange = paymentMethod === 'cash' ? cashReceived - total : 0;

  useEffect(() => {
    if (itemCount === 0) setCheckoutOpen(false);
  }, [itemCount]);

  useEffect(() => {
    if (paymentMethod === 'cash' && cashReceived < total) {
      setCashReceived(total);
    }
  }, [total, paymentMethod, cashReceived]);

  function getQty(itemType: 'service' | 'product', itemId: string): number {
    return cart.find((c) => c.itemType === itemType && c.itemId === itemId)?.qty ?? 0;
  }

  function addToCart(line: Omit<CartLine, 'qty'>) {
    if (line.itemType === 'product' && canInventory) {
      const st = stockByProductId.get(line.itemId);
      if (st && st.trackStock !== false) {
        const currentQty = getQty('product', line.itemId);
        if (st.qtyOnHand <= 0) {
          showToast(`Stok "${line.name}" sedang habis.`, 'error');
          return;
        }
        if (currentQty >= st.qtyOnHand) {
          showToast(`Sisa stok "${line.name}" hanya ${st.qtyOnHand}.`, 'info');
          return;
        }
      }
    }
    setCart((prev) => {
      const idx = prev.findIndex(
        (c) => c.itemType === line.itemType && c.itemId === line.itemId,
      );
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { ...line, qty: 1 }];
    });
  }

  function updateQty(itemType: 'service' | 'product', itemId: string, delta: number) {
    if (delta > 0 && itemType === 'product' && canInventory) {
      const st = stockByProductId.get(itemId);
      if (st && st.trackStock !== false && getQty('product', itemId) >= st.qtyOnHand) {
        showToast(`Maksimal sesuai sisa stok (${st.qtyOnHand}).`, 'info');
        return;
      }
    }
    setCart((prev) =>
      prev
        .map((c) =>
          c.itemType === itemType && c.itemId === itemId ? { ...c, qty: c.qty + delta } : c,
        )
        .filter((c) => c.qty > 0),
    );
  }

  function resetAll() {
    setCart([]);
    setDiscountValue(0);
    setCustomerId('');
    setCustomerSearch('');
    setCustomerDropdownOpen(false);
    setWalkInName('');
    setWalkInPhone('');
    setShowExtras(false);
    setCheckoutOpen(false);
  }

  const openShiftMutation = useMutation({
    mutationFn: () =>
      apiFetch('/api/v1/shifts/open', {
        method: 'POST',
        body: JSON.stringify({
          branchId: activeBranchId,
          openingCash: openingCashInput,
        }),
      }),
    onSuccess: () => {
      setOpenShiftSheet(false);
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      showToast('Shift kasir berhasil dibuka!', 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Gagal membuka shift.', 'error');
    },
  });

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      const payload = {
        branchId: activeBranchId,
        barberId,
        customerId: customerId || null,
        customerName: !customerId && walkInName.trim() ? walkInName.trim() : null,
        customerPhone: !customerId && walkInPhone.trim() ? walkInPhone.trim() : null,
        items: cart.map((c) => ({ itemType: c.itemType, itemId: c.itemId, qty: c.qty })),
        discountType: discountValue > 0 ? discountType : null,
        discountValue,
        paymentMethod,
        payments:
          paymentMethod === 'split'
            ? [
                { method: 'cash' as const, amount: splitCashAmount },
                { method: splitSecondMethod, amount: Math.max(0, total - splitCashAmount) },
              ]
            : undefined,
        cashReceived: paymentMethod === 'cash' ? cashReceived : undefined,
      };

      if (!navigator.onLine && canOfflineQueue) {
        enqueueOfflineCheckout(payload, `${formatRupiah(total)} (${cart.length} item)`);
        setOfflineCount(getOfflineQueue().length);
        return null;
      }

      try {
        return await apiFetch<CheckoutResponse>('/api/v1/pos/checkout', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      } catch (err) {
        if (!(err instanceof ApiRequestError) && canOfflineQueue) {
          enqueueOfflineCheckout(payload, `${formatRupiah(total)} (${cart.length} item)`);
          setOfflineCount(getOfflineQueue().length);
          return null;
        }
        throw err;
      }
    },
    onSuccess: (data) => {
      resetAll();
      setQrisModalOpen(false);
      if (!data) {
        showToast(
          'Koneksi terputus — transaksi disimpan di Antrean Offline dan akan sinkron saat online.',
          'info',
        );
        return;
      }
      setCompletedReceipt(data);
      queryClient.invalidateQueries({ queryKey: ['shifts'] });
      queryClient.invalidateQueries({ queryKey: ['transactions'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      queryClient.invalidateQueries({ queryKey: ['inventory'] });
      showToast(`Transaksi ${data.transaction.trxNumber} berhasil!`, 'success');
    },
    onError: (err) => {
      showToast(err instanceof ApiRequestError ? err.message : 'Checkout gagal.', 'error');
    },
  });

  async function handleManualOfflineSync() {
    setSyncingOffline(true);
    try {
      const res = await flushOfflineQueue();
      setOfflineCount(res.remaining);
      if (res.synced > 0) {
        queryClient.invalidateQueries({ queryKey: ['transactions'] });
        queryClient.invalidateQueries({ queryKey: ['shifts'] });
        showToast(`${res.synced} transaksi offline berhasil disinkronkan!`, 'success');
      }
    } finally {
      setSyncingOffline(false);
    }
  }

  const activeBranchDetail = branchesQuery.data?.branches.find((b) => b.id === activeBranchId);
  const splitInvalid =
    paymentMethod === 'split' && (splitCashAmount <= 0 || splitCashAmount >= total);
  const cashInvalid = paymentMethod === 'cash' && cashReceived < total;
  const canSubmit = cart.length > 0 && Boolean(barberId) && !splitInvalid && !cashInvalid;

  const paymentMethods = (
    [
      { key: 'cash', label: 'Tunai', allowed: true },
      { key: 'qris', label: 'QRIS', allowed: true },
      { key: 'transfer', label: 'Transfer', allowed: true },
      { key: 'split', label: 'Split', allowed: me.subscription.features.split_payment },
    ] as const
  ).filter((m) => m.allowed);

  // Shared Cart & Checkout Form (used inside Desktop Aside AND Mobile BottomSheet)
  const cartPanel = (
    <div className="space-y-4">
      {/* Cart Items */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-brand-900">
            Pesanan · {itemCount} item
          </h3>
          {cart.length > 0 && (
            <button
              type="button"
              onClick={resetAll}
              className="min-h-[36px] px-1 text-xs font-semibold text-danger hover:underline"
            >
              Kosongkan
            </button>
          )}
        </div>
        {cart.length === 0 ? (
          <div className="flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-stone-300 py-6 text-center">
            <ShoppingBag className="h-5 w-5 text-stone-400" />
            <p className="text-xs text-muted">Ketuk layanan atau produk untuk menambahkan</p>
          </div>
        ) : (
          <ul className="divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white">
            {cart.map((line) => (
              <li
                key={`${line.itemType}-${line.itemId}`}
                className="flex items-center gap-2 px-3 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{line.name}</p>
                  <p className="tabular-nums text-xs text-muted">
                    {formatRupiah(line.unitPrice)}
                    {line.qty > 1 ? ` × ${line.qty}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    aria-label={line.qty > 1 ? `Kurangi ${line.name}` : `Hapus ${line.name}`}
                    onClick={() => updateQty(line.itemType, line.itemId, -1)}
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-muted hover:bg-stone-100 hover:text-ink"
                  >
                    {line.qty > 1 ? (
                      <Minus className="h-4 w-4" />
                    ) : (
                      <Trash2 className="h-4 w-4 text-danger" />
                    )}
                  </button>
                  <span className="tabular-nums w-6 text-center text-sm font-bold text-brand-900">
                    {line.qty}
                  </span>
                  <button
                    type="button"
                    aria-label={`Tambah ${line.name}`}
                    onClick={() => updateQty(line.itemType, line.itemId, 1)}
                    className="flex h-10 w-10 items-center justify-center rounded-xl text-muted hover:bg-stone-100 hover:text-ink"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                <span className="tabular-nums w-[82px] shrink-0 text-right text-sm font-semibold text-brand-900">
                  {formatRupiah(line.unitPrice * line.qty)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Searchable Customer Picker */}
      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-semibold text-muted">Pelanggan</label>
          {!customerId && !walkInName.trim() && (
            <button
              type="button"
              onClick={() => {
                setWalkInName('Tamu');
                setCustomerDropdownOpen(false);
              }}
              className="min-h-[32px] rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-900 transition hover:bg-amber-100 active:scale-95"
            >
              + Tamu
            </button>
          )}
        </div>

        {selectedCustomer ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-brand-300 bg-brand-50/70 px-3 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <UserCheck className="h-4 w-4 shrink-0 text-brand-700" />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-brand-900">{selectedCustomer.name}</p>
                <p className="truncate text-xs text-muted">
                  {formatPhoneDisplay(selectedCustomer.phone)}
                  {loyaltyEnabled && (
                    <>
                      {' '}· Stempel: {selectedCustomer.stampBalance ?? 0}/{loyaltyTarget}
                      {(selectedCustomer.stampBalance ?? 0) >= loyaltyTarget ? ' (Siap Tukar!)' : ''}
                    </>
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Ganti pelanggan"
              onClick={() => {
                setCustomerId('');
                setCustomerSearch('');
              }}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-white hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="text"
                role="combobox"
                aria-expanded={customerDropdownOpen}
                aria-label="Cari member pelanggan"
                placeholder="Cari member (nama / no. HP)…"
                value={customerSearch}
                onFocus={() => setCustomerDropdownOpen(true)}
                onBlur={() => {
                  setTimeout(() => setCustomerDropdownOpen(false), 150);
                }}
                onChange={(e) => {
                  setCustomerSearch(e.target.value);
                  setCustomerDropdownOpen(true);
                }}
                className="min-h-[44px] w-full rounded-xl border border-stone-300 bg-white pl-9 pr-9 text-base text-ink placeholder:text-stone-400 focus:border-brand-600 focus:outline-none sm:text-sm"
              />
              {customerSearch && (
                <button
                  type="button"
                  aria-label="Bersihkan pencarian member"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setCustomerSearch('')}
                  className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:bg-stone-100"
                >
                  <X className="h-4 w-4" />
                </button>
              )}

              {customerDropdownOpen && allCustomers.length > 0 && (
                <div className="absolute z-30 mt-1 max-h-52 w-full divide-y divide-stone-100 overflow-y-auto rounded-xl border border-stone-200 bg-white shadow-lg">
                  {filteredCustomers.length === 0 ? (
                    <p className="px-3 py-3 text-xs text-muted">
                      Member tidak ditemukan — gunakan input Walk-In di bawah.
                    </p>
                  ) : (
                    filteredCustomers.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          setCustomerId(c.id);
                          setCustomerSearch('');
                          setCustomerDropdownOpen(false);
                        }}
                        className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-stone-50"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-brand-900">{c.name}</p>
                          {c.phone && (
                            <p className="truncate text-xs text-muted">
                              {formatPhoneDisplay(c.phone)}
                            </p>
                          )}
                        </div>
                        {loyaltyEnabled && c.stampBalance !== undefined && (
                          <Badge
                            tone={c.stampBalance >= loyaltyTarget ? 'success' : 'brand'}
                            className="shrink-0"
                          >
                            {c.stampBalance}/{loyaltyTarget} stempel
                          </Badge>
                        )}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                placeholder="Nama walk-in (opsional)"
                value={walkInName}
                onChange={(e) => setWalkInName(e.target.value)}
                className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-base text-ink placeholder:text-stone-400 focus:border-brand-600 focus:outline-none sm:text-sm"
              />
              <input
                type="tel"
                inputMode="tel"
                placeholder="No. WA struk"
                value={walkInPhone}
                onChange={(e) => setWalkInPhone(e.target.value)}
                className="min-h-[44px] rounded-xl border border-stone-300 bg-white px-3 text-base text-ink placeholder:text-stone-400 focus:border-brand-600 focus:outline-none sm:text-sm"
              />
            </div>
          </div>
        )}
      </section>

      {/* Payment Method Segmented Control */}
      <section className="space-y-2">
        <span className="block text-xs font-semibold text-muted">Pembayaran</span>
        <div
          className={`grid gap-1 rounded-xl bg-stone-100 p-1 ${
            paymentMethods.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
          }`}
        >
          {paymentMethods.map((opt) => {
            const active = paymentMethod === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setPaymentMethod(opt.key);
                  if (opt.key === 'split') {
                    setSplitCashAmount(Math.floor(total / 2));
                  }
                }}
                className={`min-h-[40px] rounded-lg text-xs font-bold transition ${
                  active ? 'bg-brand-900 text-white shadow-sm' : 'text-ink hover:bg-white/70'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Cash Quick Amounts & Instant Change */}
        {paymentMethod === 'cash' && total > 0 && (
          <div className="space-y-2.5 rounded-2xl border border-stone-200 bg-stone-50/80 p-3">
            <span className="block text-xs font-bold text-brand-900">Uang Diterima (Tunai)</span>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {quickCashOptions.map((amt, idx) => {
                const isSelected = cashReceived === amt;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setCashReceived(amt)}
                    className={`min-h-[42px] rounded-xl border px-2 text-xs font-bold tabular-nums transition active:scale-[0.98] ${
                      isSelected
                        ? 'border-brand-900 bg-brand-900 text-white shadow-sm'
                        : 'border-stone-200 bg-white text-brand-900 hover:border-brand-400'
                    }`}
                  >
                    {idx === 0 ? 'Uang Pas' : formatRupiah(amt)}
                  </button>
                );
              })}
            </div>
            <CurrencyInput
              value={cashReceived}
              onChange={setCashReceived}
              size="lg"
              aria-label="Nominal uang tunai diterima"
            />
            <div
              className={`flex items-center justify-between rounded-xl border px-3 py-2 text-sm font-extrabold ${
                cashChange >= 0
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-red-200 bg-red-50 text-danger'
              }`}
            >
              <span>{cashChange >= 0 ? 'Kembalian' : 'Uang Kurang'}</span>
              <span className="tabular-nums text-base">
                {cashChange === 0 ? 'Rp 0 (Pas)' : formatRupiah(Math.abs(cashChange))}
              </span>
            </div>
          </div>
        )}

        {/* Split Payment */}
        {paymentMethod === 'split' && total > 0 && (
          <div className="space-y-2.5 rounded-2xl border border-stone-200 bg-stone-50/80 p-3 text-xs">
            <CurrencyInput
              label="Bagian Tunai"
              value={splitCashAmount}
              onChange={setSplitCashAmount}
              max={Math.max(1, total - 1)}
            />
            <div className="flex items-center justify-between gap-2">
              <select
                value={splitSecondMethod}
                onChange={(e) => setSplitSecondMethod(e.target.value as 'qris' | 'transfer')}
                className="min-h-[42px] rounded-xl border border-stone-300 bg-white px-3 text-xs font-semibold text-ink"
              >
                <option value="qris">Sisa via QRIS</option>
                <option value="transfer">Sisa via Transfer</option>
              </select>
              <strong className="tabular-nums text-sm text-brand-900">
                {formatRupiah(Math.max(0, total - splitCashAmount))}
              </strong>
            </div>
            {splitInvalid && (
              <p className="text-[11px] font-semibold text-danger">
                Nominal tunai harus lebih dari Rp 0 dan kurang dari {formatRupiah(total)}.
              </p>
            )}
          </div>
        )}

        {/* Optional Static QRIS Display via Checkbox */}
        {paymentMethod === 'qris' && (
          <div className="space-y-2 rounded-2xl border border-brand-200 bg-brand-50/70 p-3">
            <label className="flex min-h-[36px] cursor-pointer items-center gap-2 text-xs font-semibold text-brand-900">
              <input
                type="checkbox"
                checked={showQrisChecked}
                onChange={(e) => setShowQrisChecked(e.target.checked)}
                className="h-4 w-4 rounded border-stone-300 text-brand-600"
              />
              Tampilkan QRIS Statis Cabang di layar (opsional)
            </label>
            {showQrisChecked &&
              (activeBranchDetail?.qrisImagePath ? (
                <Button
                  size="sm"
                  variant="secondary"
                  fullWidth
                  leftIcon={<QrCode className="h-4 w-4 text-amber-400" />}
                  onClick={() => setQrisModalOpen(true)}
                >
                  Buka Layar Scan QRIS
                </Button>
              ) : (
                <p className="text-[11px] text-amber-800">
                  QRIS belum diunggah. Unggah di menu{' '}
                  <Link to="/branches" className="font-bold underline">
                    Cabang
                  </Link>
                  .
                </p>
              ))}
          </div>
        )}
      </section>

      {/* Collapsible Discount */}
      <section>
        <button
          type="button"
          onClick={() => setShowExtras((v) => !v)}
          className="flex min-h-[40px] w-full items-center justify-between py-1 text-xs font-semibold text-brand-700"
          aria-expanded={showExtras}
        >
          <span>
            Diskon {discountAmount > 0 ? `(-${formatRupiah(discountAmount)})` : '(opsional)'}
          </span>
          <ChevronDown className={`h-4 w-4 transition ${showExtras ? 'rotate-180' : ''}`} />
        </button>
        {showExtras && (
          <div className="mt-2 flex items-start gap-2">
            <div className="inline-flex shrink-0 rounded-xl bg-stone-100 p-1">
              {(['amount', 'percent'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setDiscountType(t);
                    if (t === 'percent' && discountValue > 100) {
                      setDiscountValue(100);
                    }
                  }}
                  className={`min-h-[36px] min-w-[40px] rounded-lg px-2.5 text-xs font-bold transition ${
                    discountType === t ? 'bg-white text-brand-900 shadow-sm' : 'text-muted'
                  }`}
                >
                  {t === 'amount' ? 'Rp' : '%'}
                </button>
              ))}
            </div>
            {discountType === 'percent' ? (
              <CurrencyInput
                value={discountValue}
                onChange={setDiscountValue}
                noPrefix
                suffix="%"
                max={100}
                placeholder="0 – 100"
                className="min-w-0 flex-1"
              />
            ) : (
              <CurrencyInput
                value={discountValue}
                onChange={setDiscountValue}
                max={subtotal > 0 ? subtotal : undefined}
                placeholder="Nominal diskon"
                className="min-w-0 flex-1"
              />
            )}
          </div>
        )}
      </section>

      {/* Totals */}
      <section className="space-y-1 border-t border-dashed border-stone-300 pt-3 text-sm">
        <div className="flex justify-between text-muted">
          <span>Subtotal</span>
          <span className="tabular-nums">{formatRupiah(subtotal)}</span>
        </div>
        {discountAmount > 0 && (
          <div className="flex justify-between text-danger">
            <span>Diskon</span>
            <span className="tabular-nums">-{formatRupiah(discountAmount)}</span>
          </div>
        )}
        <div className="flex items-baseline justify-between pt-1">
          <span className="text-sm font-bold text-brand-900">Total</span>
          <span className="tabular-nums text-2xl font-extrabold text-brand-900">
            {formatRupiah(total)}
          </span>
        </div>
      </section>

      {activeBarbers.length === 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          Belum ada barber aktif di cabang ini. Aktifkan minimal 1 barber untuk menyimpan
          transaksi.
        </p>
      )}

      <Button
        fullWidth
        size="lg"
        disabled={!canSubmit}
        loading={checkoutMutation.isPending}
        onClick={() => checkoutMutation.mutate()}
      >
        SIMPAN TRANSAKSI
      </Button>
    </div>
  );

  const isLoading = servicesQuery.isLoading || barbersQuery.isLoading;
  const hasLoadError = servicesQuery.isError || barbersQuery.isError;

  return (
    <div>
      {/* Sticky Mobile-First Header */}
      <PageHeader
        title="Kasir"
        subtitle={activeBranch ? activeBranch.name : me.tenant.name}
        backTo={isCashier ? undefined : '/'}
        rightSlot={
          <div className="flex items-center gap-1.5">
            {itemCount > 0 && (
              <button
                type="button"
                onClick={resetAll}
                aria-label="Reset pesanan"
                className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1 rounded-xl px-2.5 text-xs font-semibold text-muted hover:bg-stone-200/60 hover:text-ink"
              >
                <RotateCcw className="h-4 w-4" />
                <span className="hidden sm:inline">Reset</span>
              </button>
            )}
            {me.branches.length > 1 && !isCashier && (
              <select
                value={activeBranchId}
                onChange={(e) => setActiveBranchId(e.target.value)}
                aria-label="Cabang aktif"
                className="min-h-[40px] max-w-[130px] truncate rounded-xl border border-stone-200 bg-white px-2.5 text-xs font-semibold text-brand-900 lg:hidden"
              >
                {me.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
            {isCashier && (
              <>
                <Link
                  to="/queue"
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-2.5 text-xs font-semibold text-brand-900 hover:bg-stone-50"
                >
                  <CalendarClock className="h-4 w-4 text-brand-600" />
                  <span>Antrean</span>
                </Link>
                <Link
                  to="/more"
                  aria-label="Menu lainnya"
                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-stone-200 bg-white px-2.5 text-brand-900 hover:bg-stone-50"
                >
                  <Menu className="h-4 w-4" />
                </Link>
              </>
            )}
          </div>
        }
      />

      {isLoading ? (
        <div className="mx-auto max-w-6xl space-y-3 px-4 py-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-11 w-full" />
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-[88px] rounded-2xl" />
            ))}
          </div>
        </div>
      ) : hasLoadError ? (
        <div className="mx-auto max-w-xl px-4 py-8">
          <ErrorState
            error={servicesQuery.error ?? barbersQuery.error}
            onRetry={() => {
              void servicesQuery.refetch();
              void barbersQuery.refetch();
            }}
            retrying={servicesQuery.isFetching || barbersQuery.isFetching}
          />
        </div>
      ) : (
        <div className="mx-auto max-w-6xl px-4 lg:grid lg:grid-cols-[minmax(0,1fr)_390px] lg:gap-6">
          {/* Left: BarberChips + Search + Service/Product Grid */}
          <section className="min-w-0 pb-28 pt-3 lg:pb-8">
            {/* Quick Open Shift Banner OR Compact Status Strip */}
            {!shiftQuery.isLoading && !shiftQuery.data?.shift ? (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-300 bg-amber-50/90 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Clock className="h-4 w-4 shrink-0 text-amber-700" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-amber-950">Shift kasir belum dibuka</p>
                    <p className="truncate text-[11px] text-amber-800">
                      Buka shift agar kas laci tercatat rapi tanpa keluar dari kasir.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setOpenShiftSheet(true)}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-brand-900 px-3 text-xs font-semibold text-white transition hover:bg-stone-800 active:scale-95"
                >
                  <PlayCircle className="h-3.5 w-3.5 text-amber-400" />
                  Buka Shift Kasir
                </button>
              </div>
            ) : (
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {shiftQuery.data?.shift && (
                  <Link to="/shifts">
                    <Badge tone="success">
                      <Clock className="h-3 w-3" /> Shift Aktif
                    </Badge>
                  </Link>
                )}
                {isOffline && (
                  <Badge tone="warning">
                    <CloudOff className="h-3 w-3" /> Mode Offline
                  </Badge>
                )}
                {offlineCount > 0 && (
                  <button
                    type="button"
                    disabled={syncingOffline}
                    onClick={() => void handleManualOfflineSync()}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-[11px] font-bold text-brand-800"
                  >
                    <RefreshCw className={`h-3 w-3 ${syncingOffline ? 'animate-spin' : ''}`} />
                    Sync ({offlineCount})
                  </button>
                )}
              </div>
            )}

            {/* Offline badges when shift banner is visible */}
            {!shiftQuery.isLoading && !shiftQuery.data?.shift && (isOffline || offlineCount > 0) && (
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {isOffline && (
                  <Badge tone="warning">
                    <CloudOff className="h-3 w-3" /> Mode Offline
                  </Badge>
                )}
                {offlineCount > 0 && (
                  <button
                    type="button"
                    disabled={syncingOffline}
                    onClick={() => void handleManualOfflineSync()}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-[11px] font-bold text-brand-800"
                  >
                    <RefreshCw className={`h-3 w-3 ${syncingOffline ? 'animate-spin' : ''}`} />
                    Sync ({offlineCount})
                  </button>
                )}
              </div>
            )}

            {/* Horizontal Scrollable BarberChips */}
            <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1">
              <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-muted">
                Barber
              </span>
              {activeBarbers.length === 0 ? (
                <span className="text-xs font-medium text-amber-800">
                  Belum ada barber aktif di cabang ini
                </span>
              ) : (
                activeBarbers.map((barber) => {
                  const active = barber.id === barberId;
                  return (
                    <button
                      key={barber.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setBarberId(barber.id)}
                      className={`flex min-h-[42px] shrink-0 items-center gap-2 rounded-full border py-1 pl-1.5 pr-4 text-sm font-semibold transition active:scale-95 ${
                        active
                          ? 'border-brand-900 bg-brand-900 text-white'
                          : 'border-stone-200 bg-white text-ink hover:border-stone-300'
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                          active ? 'bg-brand-600 text-white' : 'bg-stone-100 text-brand-900'
                        }`}
                      >
                        {barber.name.charAt(0).toUpperCase()}
                      </span>
                      {barber.name}
                    </button>
                  );
                })
              )}
            </div>

            {/* Sticky Search + Layanan/Produk Toggle */}
            <div
              style={{
                top: 'calc(56px + var(--app-top-offset, 0px) + var(--header-safe-pad, 0px))',
              }}
              className="sticky z-20 -mx-4 mt-2.5 space-y-2 bg-canvas/95 px-4 pb-2 pt-1 backdrop-blur"
            >
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <input
                    ref={searchRef}
                    type="search"
                    aria-label="Cari layanan atau produk"
                    placeholder="Cari layanan atau produk…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-stone-200 bg-white pl-10 pr-10 text-base placeholder:text-stone-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20 sm:text-sm"
                  />
                  {search && (
                    <button
                      type="button"
                      aria-label="Hapus pencarian"
                      onClick={() => {
                        setSearch('');
                        searchRef.current?.focus();
                      }}
                      className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:bg-stone-100"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="inline-flex shrink-0 rounded-xl bg-stone-200/70 p-0.5">
                  <button
                    type="button"
                    onClick={() => setCatalogTab('service')}
                    className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold transition ${
                      catalogTab === 'service'
                        ? 'bg-white text-brand-900 shadow-sm'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    <Scissors className="h-3.5 w-3.5" />
                    Layanan
                  </button>
                  <button
                    type="button"
                    onClick={() => setCatalogTab('product')}
                    className={`inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2.5 text-xs font-bold transition ${
                      catalogTab === 'product'
                        ? 'bg-white text-brand-900 shadow-sm'
                        : 'text-muted hover:text-ink'
                    }`}
                  >
                    <Package className="h-3.5 w-3.5" />
                    Produk
                  </button>
                </div>
              </div>
            </div>

            {/* 2-Column Mobile Service / Product Grid */}
            {catalogTab === 'service' ? (
              activeServices.length === 0 ? (
                <div className="mt-4 rounded-2xl border border-dashed border-stone-300 bg-white py-10 text-center">
                  <p className="text-sm font-semibold text-brand-900">Layanan tidak ditemukan</p>
                </div>
              ) : (
                <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {activeServices.map((svc) => {
                    const qty = getQty('service', svc.id);
                    const selected = qty > 0;
                    return (
                      <div
                        key={svc.id}
                        className={`relative rounded-2xl border transition ${
                          selected
                            ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600'
                            : 'border-stone-200 bg-white hover:border-stone-300'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            addToCart({
                              itemType: 'service',
                              itemId: svc.id,
                              name: svc.name,
                              unitPrice: svc.effectivePrice,
                            })
                          }
                          className="flex h-full min-h-[88px] w-full select-none flex-col justify-between rounded-2xl p-3 text-left transition active:scale-[0.97]"
                        >
                          <span className="line-clamp-2 pr-7 text-sm font-semibold leading-snug text-brand-900">
                            {svc.name}
                          </span>
                          <span className="mt-2 flex flex-wrap items-center gap-x-1.5">
                            <span className="tabular-nums whitespace-nowrap text-sm font-bold text-brand-700">
                              {formatRupiah(svc.effectivePrice)}
                            </span>
                            {!selected && svc.durationMinutes ? (
                              <span className="text-[11px] text-muted">· {svc.durationMinutes}m</span>
                            ) : null}
                          </span>
                        </button>

                        {selected && (
                          <>
                            <span className="pointer-events-none absolute right-2 top-2 flex h-6 min-w-[24px] items-center justify-center rounded-full bg-brand-900 px-1.5 text-xs font-bold text-white">
                              {qty}
                            </span>
                            <button
                              type="button"
                              aria-label={`Kurangi ${svc.name}`}
                              onClick={() => updateQty('service', svc.id, -1)}
                              className="absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-xl border border-brand-200 bg-white text-brand-900 transition hover:bg-brand-100 active:scale-90"
                            >
                              <Minus className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )
            ) : activeProducts.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-stone-300 bg-white py-10 text-center">
                <p className="text-sm font-semibold text-brand-900">Produk tidak ditemukan</p>
              </div>
            ) : (
              <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {activeProducts.map((prod) => {
                  const qty = getQty('product', prod.id);
                  const selected = qty > 0;
                  const stockInfo = canInventory ? stockByProductId.get(prod.id) : undefined;
                  const isTracked = stockInfo ? stockInfo.trackStock !== false : false;
                  const outOfStock = isTracked && (stockInfo?.qtyOnHand ?? 0) <= 0;

                  return (
                    <div
                      key={prod.id}
                      className={`relative rounded-2xl border transition ${
                        outOfStock
                          ? 'border-stone-200 bg-stone-100/80 opacity-75'
                          : selected
                            ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600'
                            : 'border-stone-200 bg-white hover:border-stone-300'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={outOfStock}
                        onClick={() =>
                          addToCart({
                            itemType: 'product',
                            itemId: prod.id,
                            name: prod.name,
                            unitPrice: prod.sellPrice,
                          })
                        }
                        className="flex h-full min-h-[92px] w-full select-none flex-col justify-between rounded-2xl p-3 text-left transition active:scale-[0.97] disabled:cursor-not-allowed disabled:active:scale-100"
                      >
                        <span className="line-clamp-2 pr-7 text-sm font-semibold leading-snug text-brand-900">
                          {prod.name}
                        </span>
                        <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 pr-8">
                          <span className="tabular-nums text-sm font-bold text-brand-700">
                            {formatRupiah(prod.sellPrice)}
                          </span>
                          {isTracked && stockInfo && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                                outOfStock
                                  ? 'bg-red-100 text-danger'
                                  : stockInfo.isLowStock
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-stone-100 text-muted'
                              }`}
                            >
                              {outOfStock ? 'Stok Habis' : `Stok ${stockInfo.qtyOnHand}`}
                            </span>
                          )}
                        </div>
                      </button>

                      {selected && (
                        <>
                          <span className="pointer-events-none absolute right-2 top-2 flex h-6 min-w-[24px] items-center justify-center rounded-full bg-brand-900 px-1.5 text-xs font-bold text-white">
                            {qty}
                          </span>
                          <button
                            type="button"
                            aria-label={`Kurangi ${prod.name}`}
                            onClick={() => updateQty('product', prod.id, -1)}
                            className="absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-xl border border-brand-200 bg-white text-brand-900 transition hover:bg-brand-100 active:scale-90"
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Desktop: persistent right Cart Panel */}
          {isDesktop && (
            <aside className="pt-3">
              <Card
                style={{
                  top: 'calc(72px + var(--app-top-offset, 0px))',
                  maxHeight: 'calc(100vh - 88px - var(--app-top-offset, 0px))',
                }}
                className="sticky overflow-y-auto"
              >
                {cartPanel}
              </Card>
            </aside>
          )}
        </div>
      )}

      {/* Mobile: Sticky Bottom Checkout Bar */}
      {!isLoading && !hasLoadError && !isDesktop && (
        <div className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-stone-200 bg-canvas/95 backdrop-blur-md">
          <div className="mx-auto max-w-3xl px-4 py-2.5">
            <button
              type="button"
              aria-label="Lanjut Bayar"
              disabled={itemCount === 0}
              onClick={() => setCheckoutOpen(true)}
              className="flex min-h-[54px] w-full items-center justify-between gap-3 rounded-2xl bg-brand-900 px-3 text-white shadow-lg shadow-black/10 transition active:scale-[0.98] disabled:bg-stone-300 disabled:shadow-none"
            >
              <span className="flex items-center gap-2.5">
                <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-brand-600">
                  <ShoppingBag className="h-4 w-4" />
                  {itemCount > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-white px-1 text-[11px] font-bold text-brand-900">
                      {itemCount}
                    </span>
                  )}
                </span>
                <span className="text-sm font-semibold">
                  {itemCount > 0 ? 'Lanjut Bayar' : 'Pilih layanan'}
                </span>
              </span>
              <span className="tabular-nums text-lg font-extrabold">{formatRupiah(total)}</span>
            </button>
          </div>
        </div>
      )}

      {/* Mobile Checkout BottomSheet */}
      {!isDesktop && (
        <BottomSheet open={checkoutOpen} onClose={() => setCheckoutOpen(false)} title="Checkout">
          {cartPanel}
        </BottomSheet>
      )}

      {/* Quick Open Shift Sheet */}
      <BottomSheet
        open={openShiftSheet}
        onClose={() => setOpenShiftSheet(false)}
        title="Buka Shift Kasir"
        description={activeBranch ? activeBranch.name : me.tenant.name}
        elevated
        footer={
          <Button
            fullWidth
            size="lg"
            leftIcon={<PlayCircle className="h-4 w-4" />}
            loading={openShiftMutation.isPending}
            onClick={() => openShiftMutation.mutate()}
          >
            Buka Shift Sekarang
          </Button>
        }
      >
        <div className="space-y-4">
          <CurrencyInput
            label="Modal Awal Kas di Laci"
            value={openingCashInput}
            onChange={setOpeningCashInput}
            size="lg"
            hint="Masukkan uang kembalian awal di laci kas sebelum mulai transaksi."
          />
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-muted">Pilih Cepat Nominal</span>
            <div className="grid grid-cols-3 gap-2">
              {OPEN_SHIFT_PRESETS.map((preset) => {
                const selected = openingCashInput === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setOpeningCashInput(preset)}
                    className={`min-h-[42px] rounded-xl border px-2 text-xs font-bold tabular-nums transition active:scale-95 ${
                      selected
                        ? 'border-brand-900 bg-brand-900 text-white shadow-sm'
                        : 'border-stone-200 bg-white text-brand-900 hover:border-brand-400'
                    }`}
                  >
                    {formatRupiah(preset)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </BottomSheet>

      {/* Static QRIS Customer Scan Modal */}
      <Modal
        open={Boolean(qrisModalOpen && activeBranchDetail?.qrisImagePath)}
        onClose={() => setQrisModalOpen(false)}
        title={`Scan QRIS — ${activeBranchDetail?.name ?? ''}`}
        elevated
      >
        {activeBranchDetail?.qrisImagePath && (
          <div className="space-y-4 text-center">
            <img
              src={activeBranchDetail.qrisImagePath}
              alt="QRIS Statis"
              className="mx-auto max-h-72 w-full rounded-xl border object-contain p-2"
            />
            <p className="tabular-nums text-xl font-extrabold text-brand-900">
              {formatRupiah(total)}
            </p>
            <Button
              fullWidth
              size="lg"
              disabled={!canSubmit}
              loading={checkoutMutation.isPending}
              onClick={() => checkoutMutation.mutate()}
            >
              Pembayaran QRIS Diterima · Selesaikan
            </Button>
          </div>
        )}
      </Modal>

      {/* Receipt Preview & Thermal Print Modal */}
      {completedReceipt && (
        <ReceiptPrintModal
          receipt={completedReceipt.receipt}
          branchLogoPath={completedReceipt.branchLogoPath}
          whatsappReceiptUrl={completedReceipt.whatsappReceiptUrl}
          whatsappReceiptText={completedReceipt.whatsappReceiptText}
          onClose={() => setCompletedReceipt(null)}
        />
      )}
    </div>
  );
}
