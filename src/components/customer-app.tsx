"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CategoryNavigation,
  CatalogHeader,
  FeaturedDeals,
  ProductDetailDialog,
  ProductGrid,
  SimulationNotice,
} from "../features/catalog/components/catalog-components";
import { CartPanel, type CartPanelView } from "../features/catalog/components/cart-panel";
import { filterDeals } from "../features/catalog/catalog-utils";
import {
  clearCart,
  MAX_CART_LINE_QUANTITY,
  removeCartLine,
  setCartLineQuantity,
  summarizeCart,
  validateCartForCheckout,
} from "../features/cart/cart-service";
import { localCartRepository } from "../features/cart/cart-repository";
import type { CartLine, CartSelection } from "../features/cart/types";
import type { CartSummary } from "../features/cart/types";
import type {
  CatalogFilter,
  SimulatedDeal,
} from "../features/catalog/types";
import { CheckoutPanel, type CheckoutStep } from "../features/orders/components/checkout-panel";
import { OrderHistoryPanel } from "../features/orders/components/order-history-panel";
import { validateOrderInput } from "../features/orders/order-validation";
import type { Order } from "../features/orders/types";
import { createPaymentAttempt } from "../features/payments/payment-service";
import { localPaymentRepository } from "../features/payments/payment-storage";
import { mockPaymentProvider } from "../features/payments/providers/mock-payment-provider";
import type { PaymentMethod, PaymentRecord, PaymentTransactionRecord } from "../features/payments/types";
import { OutletSelectionPanel } from "../features/outlets/components/outlet-selection-panel";
import { cartNeedsOutletSwitchConfirmation, filterDealsByOutlet, isOutletOrderable } from "../features/outlets/outlet-utils";
import type { CustomerOutlet } from "../features/outlets/types";

const navItems = [
  { id: "Beranda", icon: "⌂" },
  { id: "Menu", icon: "▦" },
  { id: "Pesanan", icon: "□" },
] as const;

const allNavItems = [...navItems, { id: "Riwayat", icon: "◷" }] as const;

type MainTab = (typeof allNavItems)[number]["id"];
const IDEMPOTENCY_STORAGE_KEY = "jasdorqu.checkout-request.v1";

async function checkoutFingerprint(items: unknown, customerName: string, customerPhone: string) {
  const serialized = JSON.stringify({ items, customerName: customerName.trim(), customerPhone: customerPhone.trim() });
  if (!globalThis.crypto?.subtle) return serialized;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(serialized));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function getOrCreateIdempotencyKey(fingerprint: string) {
  try {
    const stored = sessionStorage.getItem(IDEMPOTENCY_STORAGE_KEY);
    if (stored) {
      const parsed: unknown = JSON.parse(stored);
      if (typeof parsed === "object" && parsed !== null &&
        (parsed as Record<string, unknown>).fingerprint === fingerprint &&
        typeof (parsed as Record<string, unknown>).key === "string") {
        return (parsed as { key: string }).key;
      }
    }
    const key = crypto.randomUUID();
    sessionStorage.setItem(IDEMPOTENCY_STORAGE_KEY, JSON.stringify({ fingerprint, key }));
    return key;
  } catch {
    return crypto.randomUUID();
  }
}

interface PendingOutletSelection {
  outlet: CustomerOutlet;
}

export default function CustomerApp() {
  const [activeTab, setActiveTab] = useState<MainTab>("Beranda");
  const [selectedCategory, setSelectedCategory] = useState<CatalogFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedDeal, setSelectedDeal] = useState<SimulatedDeal | null>(null);
  const [outlets, setOutlets] = useState<CustomerOutlet[]>([]);
  const [selectedOutletId, setSelectedOutletId] = useState<string | null>(null);
  const [isOutletListReady, setIsOutletListReady] = useState(false);
  const [outletError, setOutletError] = useState("");
  const [catalogError, setCatalogError] = useState("");
  const [isChoosingOutlet, setIsChoosingOutlet] = useState(true);
  const [publishedDeals, setPublishedDeals] = useState<SimulatedDeal[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [quoteSummary, setQuoteSummary] = useState<CartSummary | null>(null);
  const [quoteToken, setQuoteToken] = useState("");
  const [orderIdempotencyKey, setOrderIdempotencyKey] = useState("");
  const [isCartReady, setIsCartReady] = useState(false);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [cartView, setCartView] = useState<CartPanelView | CheckoutStep>("cart");
  const [pendingOutletSelection, setPendingOutletSelection] =
    useState<PendingOutletSelection | null>(null);
  const [notice, setNotice] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [orderErrors, setOrderErrors] = useState<string[]>([]);
  const [isOrderSaving, setIsOrderSaving] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [isOrdersReady, setIsOrdersReady] = useState(false);
  const [orderStorageAvailable, setOrderStorageAvailable] = useState(true);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [orderSuccessNotice, setOrderSuccessNotice] = useState("");
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [paymentTransactions, setPaymentTransactions] = useState<PaymentTransactionRecord[]>([]);
  const [isPaymentsReady, setIsPaymentsReady] = useState(false);
  const [paymentStorageAvailable, setPaymentStorageAvailable] = useState(true);
  const [isCreatingPayment, setIsCreatingPayment] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState("");

  const cartCount = cart.reduce((total, line) => total + line.quantity, 0);
  const selectedOutlet = outlets.find((outlet) => outlet.id === selectedOutletId && isOutletOrderable(outlet)) ?? null;
  const catalogDeals = useMemo(() => filterDealsByOutlet(publishedDeals, selectedOutletId), [publishedDeals, selectedOutletId]);
  const cartSummary = useMemo(() => summarizeCart(cart, catalogDeals), [cart, catalogDeals]);
  const cartValidation = useMemo(() => validateCartForCheckout(cart, catalogDeals), [cart, catalogDeals]);
  const clearQuote = () => {
    setQuoteSummary(null);
    setQuoteToken("");
    setOrderIdempotencyKey("");
  };

  const applyOutletSelection = (outlet: CustomerOutlet, clearExistingCart: boolean) => {
    if (clearExistingCart) {
      setCart([]);
      void localCartRepository.save([]);
      setNotice("Outlet diganti. Keranjang lama dikosongkan setelah persetujuanmu.");
    } else {
      setNotice(`${outlet.name} dipilih. Menu dan harga sekarang mengikuti outlet ini.`);
    }
    setSelectedOutletId(outlet.id);
    try { localStorage.setItem("jasdorqu.selected-outlet.v1", outlet.id); } catch { /* Selection remains active until this tab closes. */ }
    setIsChoosingOutlet(false);
    setActiveTab("Beranda");
    setSelectedDeal(null);
    setSelectedCategory("all");
    setSearch("");
    setCartView("cart");
    clearQuote();
  };

  const handleSelectOutlet = (outlet: CustomerOutlet) => {
    if (!isOutletOrderable(outlet)) return;
    if (outlet.id === selectedOutletId) {
      setIsChoosingOutlet(false);
      return;
    }
    const requiresConfirmation = cartNeedsOutletSwitchConfirmation(
      cartCount,
      selectedOutletId ?? cart[0]?.outletId ?? null,
      outlet.id,
      cart.map((line) => line.outletId),
    );
    if (requiresConfirmation) {
      setPendingOutletSelection({ outlet });
      return;
    }
    applyOutletSelection(outlet, false);
  };

  const confirmOutletSelection = () => {
    if (!pendingOutletSelection) return;
    applyOutletSelection(pendingOutletSelection.outlet, true);
    setPendingOutletSelection(null);
  };

  useEffect(() => {
    let active = true;
    void fetch("/api/outlets", { cache: "no-store" })
      .then(async (response) => ({ response, result: await response.json() as { outlets?: Array<Record<string, unknown>>; error?: string } }))
      .then(({ response, result }) => {
        if (!active) return;
        if (!response.ok || !Array.isArray(result.outlets)) {
          setOutletError(result.error ?? "Daftar outlet belum dapat dimuat.");
          setIsOutletListReady(true);
          return;
        }
        const loadedOutlets = result.outlets.flatMap((row): CustomerOutlet[] => {
          if (typeof row.id !== "string" || typeof row.name !== "string" || typeof row.merchantName !== "string" ||
            typeof row.address !== "string" || typeof row.city !== "string" || typeof row.province !== "string" ||
            !["active", "temporarily_closed", "permanently_closed", "pending_verification"].includes(String(row.status))) return [];
          return [{
            id: row.id, name: row.name, merchantName: row.merchantName, address: row.address,
            city: row.city, province: row.province, status: row.status as CustomerOutlet["status"],
            acceptsOrders: row.acceptsOrders === true, availableDealCount: Number(row.availableDealCount) || 0,
          }];
        });
        setOutlets(loadedOutlets);
        setOutletError("");
        let savedOutletId: string | null = null;
        try { savedOutletId = localStorage.getItem("jasdorqu.selected-outlet.v1"); } catch { /* Selection can still happen in memory. */ }
        const savedOutlet = loadedOutlets.find((outlet) => outlet.id === savedOutletId && isOutletOrderable(outlet));
        setSelectedOutletId(savedOutlet?.id ?? null);
        setIsChoosingOutlet(!savedOutlet);
        setIsOutletListReady(true);
      })
      .catch(() => {
        if (!active) return;
        setOutletError("Koneksi daftar outlet gagal. Coba muat ulang.");
        setIsOutletListReady(true);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!isOutletListReady || !selectedOutletId) return;
    const current = outlets.find((outlet) => outlet.id === selectedOutletId);
    if (current && isOutletOrderable(current)) return;
    try { localStorage.removeItem("jasdorqu.selected-outlet.v1"); } catch { /* Best effort. */ }
  }, [isOutletListReady, outlets, selectedOutletId]);

  useEffect(() => {
    let active = true;
    if (!selectedOutlet) {
      return () => { active = false; };
    }

    void fetch(`/api/catalog?outletId=${encodeURIComponent(selectedOutlet.id)}`, { cache: "no-store" })
      .then(async (response) => ({ response, result: await response.json() as { deals?: Array<Record<string, unknown>>; error?: string } }))
      .then(({ response, result }) => {
        if (!active) return;
        if (!response.ok || !Array.isArray(result.deals)) {
          setPublishedDeals([]);
          setCatalogError(result.error ?? "Menu outlet belum dapat dimuat.");
          return;
        }
        const live = result.deals.flatMap((row): SimulatedDeal[] => {
          if (typeof row.deal_id !== "string" || typeof row.product_id !== "string" || typeof row.name !== "string" || typeof row.outlet_id !== "string" || typeof row.outlet_name !== "string" || typeof row.merchant_name !== "string") return [];
          const reference = Number(row.reference_price_idr), selling = Number(row.selling_price_idr);
          if (!Number.isSafeInteger(reference) || !Number.isSafeInteger(selling) || reference < 0 || selling < 0 || row.availability !== "available") return [];
          const variants = Array.isArray(row.variants) ? row.variants.flatMap((v): SimulatedDeal["variants"][number][] => {
            if (typeof v !== "object" || v === null || typeof (v as Record<string, unknown>).id !== "string" || typeof (v as Record<string, unknown>).label !== "string") return [];
            const item = v as { id: string; label: string; referencePriceIdr: number };
            return [{ id: item.id, label: item.label, priceAdjustmentIdr: Number(item.referencePriceIdr) - reference }];
          }) : [];
          return [{
            id: row.deal_id, name: row.name, merchantName: String(row.merchant_name), outletId: String(row.outlet_id), outletName: String(row.outlet_name),
            category: String(row.category || "food") as SimulatedDeal["category"], description: String(row.description || ""), imageTone: "bg-jq-mint", imageLabel: "•",
            referencePriceIdr: reference, dealPriceIdr: selling, availability: "available", featured: false, simulation: false, variants,
          }];
        });
        setPublishedDeals(live);
        setCatalogError("");
      })
      .catch(() => {
        if (!active) return;
        setPublishedDeals([]);
        setCatalogError("Koneksi menu outlet gagal. Coba muat ulang.");
      });
    return () => { active = false; };
  }, [selectedOutlet]);

  useEffect(() => {
    let active = true;

    void localCartRepository.load().then((result) => {
      if (!active) return;

      setCart(result.lines);
      setStorageAvailable(result.available);
      if (result.recoveredInvalidData) {
        setNotice("Data keranjang lama tidak valid, jadi keranjang dibersihkan.");
      }
      setIsCartReady(true);
    });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    void localPaymentRepository.load().then((result) => {
      if (!active) return;
      setPayments(result.payments);
      setPaymentTransactions(result.transactions);
      setPaymentStorageAvailable(result.available);
      if (result.recoveredInvalidData) {
        setPaymentNotice("Sebagian catatan payment lokal tidak valid dan telah dibersihkan.");
      }
      setIsPaymentsReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isCartReady || !storageAvailable) return;

    let active = true;
    void localCartRepository.save(cart).then((saved) => {
      if (!active || saved) return;

      setStorageAvailable(false);
      setNotice("Keranjang hanya tersimpan selama tab ini terbuka.");
    });

    return () => {
      active = false;
    };
  }, [cart, isCartReady, storageAvailable]);

  useEffect(() => {
    let active = true;
    void fetch("/api/orders", { cache: "no-store" })
      .then(async (response) => ({ response, body: await response.json() as { orders?: Order[]; available?: boolean } }))
      .then(({ response, body }) => {
        if (!active) return;
        setOrders(response.ok && Array.isArray(body.orders) ? body.orders : []);
        setOrderStorageAvailable(response.ok && body.available === true);
        setIsOrdersReady(true);
      })
      .catch(() => {
        if (!active) return;
        setOrders([]);
        setOrderStorageAvailable(false);
        setIsOrdersReady(true);
      });
    return () => {
      active = false;
    };
  }, []);
  const handleAddToCart = (selection: CartSelection): boolean => {
    const deal = catalogDeals.find((item) => item.id === selection.productId);
    if (
      !deal ||
      deal.simulation ||
      deal.availability !== "available" ||
      !Number.isInteger(selection.quantity) ||
      selection.quantity < 1 ||
      selection.quantity > 99 ||
      !selectedOutletId ||
      selection.outletId !== selectedOutletId ||
      (selection.variantId !== null &&
        !deal.variants.some((variant) => variant.id === selection.variantId)) ||
      selection.outletId !== deal.outletId
    ) {
      return false;
    }

    const matchingLine = cart.find(
      (line) =>
        line.productId === selection.productId &&
        line.variantId === selection.variantId,
    );

    if (matchingLine && matchingLine.quantity + selection.quantity > 99) {
      setNotice("Jumlah tiap produk di keranjang maksimal 99 item.");
      return false;
    }

    if (cart.some((line) => line.outletId !== selectedOutletId)) {
      setSelectedDeal(null);
      setIsChoosingOutlet(true);
      setNotice("Keranjang berisi outlet lain. Pilih outlet yang sama atau ganti outlet dengan persetujuan untuk mengosongkannya.");
      return false;
    }

    setCart((currentCart) => {
      const existingLine = currentCart.find(
        (line) =>
          line.productId === selection.productId &&
          line.variantId === selection.variantId,
      );

      if (!existingLine) return [...currentCart, selection];

      return currentCart.map((line) =>
        line === existingLine
          ? { ...line, quantity: line.quantity + selection.quantity }
          : line,
      );
    });
    clearQuote();
    setCartView("cart");
    setNotice(`${deal.name} ditambahkan ke keranjang.`);
    return true;
  };

  const handleIncrease = (line: CartLine) => {
    if (line.quantity >= MAX_CART_LINE_QUANTITY) {
      setNotice(`Jumlah tiap produk maksimal ${MAX_CART_LINE_QUANTITY} item.`);
      return;
    }
    setCart((current) =>
      setCartLineQuantity(current, `${line.productId}:${line.variantId ?? "default"}`, line.quantity + 1),
    );
    clearQuote();
    setCartView("cart");
    setNotice("Jumlah item diperbarui di keranjang.");
  };

  const handleDecrease = (line: CartLine) => {
    if (line.quantity <= 1) return;
    setCart((current) =>
      setCartLineQuantity(current, `${line.productId}:${line.variantId ?? "default"}`, line.quantity - 1),
    );
    clearQuote();
    setCartView("cart");
    setNotice("Jumlah item diperbarui di keranjang.");
  };

  const handleRemove = (line: CartLine) => {
    setCart((current) =>
      removeCartLine(current, `${line.productId}:${line.variantId ?? "default"}`),
    );
    clearQuote();
    setCartView("cart");
    setNotice("Item dihapus dari keranjang.");
  };

  const handleClearCart = () => {
    setCart(clearCart());
    clearQuote();
    setCartView("cart");
    setNotice("Keranjang dikosongkan.");
  };

  const handleContinueToCheckoutPreparation = () => {
    const validation = validateCartForCheckout(cart, catalogDeals);
    if (!validation.canPrepareCheckout) {
      setNotice(validation.message);
      return;
    }
    if (!cart.every((line) => publishedDeals.some((deal) => deal.id === line.productId))) {
      setNotice("Item simulasi lama tidak dapat menjadi order. Hapus item tersebut dan pilih penawaran merchant dari database.");
      return;
    }
    if (!summarizeCart(cart, catalogDeals)) {
      setNotice("Ringkasan keranjang tidak valid. Periksa kembali item.");
      return;
    }
    setNotice("");
    setCartView("checkout-summary");
  };

  const handleIdentitySubmit = async () => {
    if (!selectedOutletId) {
      setIsChoosingOutlet(true);
      setOrderErrors(["Pilih outlet sebelum checkout."]);
      return;
    }
    const validation = validateOrderInput(cart, customerName, customerPhone, catalogDeals);
    setOrderErrors(validation.errors);
    if (!validation.isValid || !validation.customer) return;
    setIsOrderSaving(true);
    setOrderErrors([]);
    const items = cart.map((line) => ({ dealId: line.productId, variantId: line.variantId, quantity: line.quantity }));
    try {
      const response = await fetch("/api/orders/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outletId: selectedOutletId, items, customerName: validation.customer.name, customerPhone: validation.customer.phone }),
      });
      const body = await response.json() as { error?: string; quote?: { token?: string; summary?: CartSummary } };
      if (!response.ok || !body.quote || typeof body.quote.token !== "string" || !body.quote.summary || !Array.isArray(body.quote.summary.lines)) {
        setOrderErrors([body.error ?? "Harga server belum dapat diperiksa. Coba lagi."]);
        return;
      }
      const fingerprint = await checkoutFingerprint(items, validation.customer.name, validation.customer.phone ?? "");
      const idempotencyKey = await getOrCreateIdempotencyKey(fingerprint);
      setCustomerName(validation.customer.name);
      setCustomerPhone(validation.customer.phone ?? "");
      setQuoteSummary(body.quote.summary);
      setQuoteToken(body.quote.token);
      setOrderIdempotencyKey(idempotencyKey);
      setCartView("review");
    } catch {
      setOrderErrors(["Koneksi checkout gagal. Periksa jaringan dan coba lagi."]);
    } finally {
      setIsOrderSaving(false);
    }
  };

  const handleCreateOrder = async (): Promise<boolean> => {
    if (!quoteToken || !orderIdempotencyKey) {
      setOrderErrors(["Kutipan checkout belum siap. Kembali dan periksa harga terbaru."]);
      return false;
    }
    setIsOrderSaving(true);
    setOrderErrors([]);
    try {
      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quoteToken, idempotencyKey: orderIdempotencyKey }),
      });
      const body = await response.json() as {
        code?: string; error?: string; replayed?: boolean; order?: Order;
        quote?: { token?: string; summary?: CartSummary };
      };
      if (response.status === 409 && body.code === "PRICE_CHANGED" && body.quote?.token && body.quote.summary) {
        setQuoteToken(body.quote.token);
        setQuoteSummary(body.quote.summary);
        setOrderErrors(["Harga berubah. Periksa total terbaru di bawah, lalu konfirmasi lagi."]);
        return false;
      }
      if (response.status === 409 && body.code === "QUOTE_STALE") {
        setQuoteToken("");
        setQuoteSummary(null);
        setCartView("identity");
        setOrderErrors(["Deal atau ketersediaan berubah. Minta kutipan baru dan periksa ulang sebelum konfirmasi."]);
        return false;
      }
      if (!response.ok || !body.order || typeof body.order.id !== "string") {
        if (response.status === 422 && body.error?.includes("tidak tersedia atau berubah")) {
          setQuoteToken("");
          setQuoteSummary(null);
          setCartView("identity");
          setOrderErrors(["Deal berubah atau tidak tersedia. Minta kutipan baru dan periksa ulang sebelum konfirmasi."]);
          return false;
        }
        if (response.status === 409 && body.error?.includes("kedaluwarsa")) {
          setQuoteToken("");
          setQuoteSummary(null);
          setCartView("identity");
          setOrderErrors(["Kutipan habis. Kirim ulang identitas untuk mengambil harga terbaru sebelum konfirmasi."]);
        } else {
          setOrderErrors([body.error ?? "Order belum dapat disimpan. Permintaan aman dicoba ulang."]);
        }
        return false;
      }

      try { sessionStorage.removeItem(IDEMPOTENCY_STORAGE_KEY); } catch { /* Best effort. */ }
      setOrders((current) => [body.order!, ...current.filter((order) => order.id !== body.order!.id)]);
      setOrderStorageAvailable(true);
      setSelectedOrderId(body.order.id);
      setOrderSuccessNotice(body.replayed ? "Order yang sama berhasil dimuat kembali." : "Order berhasil dibuat dan tersimpan di server.");
      setActiveTab("Riwayat");
      setCartView("cart");
      setCart([]);
      clearQuote();
      const cartSaved = await localCartRepository.save([]);
      if (!cartSaved) setStorageAvailable(false);
      return true;
    } catch {
      setOrderErrors(["Koneksi terputus. Coba ulang dengan tombol yang sama; server akan mencegah order duplikat."]);
      return false;
    } finally {
      setIsOrderSaving(false);
    }
  };

  const handleCreatePayment = async (orderId: string, method: PaymentMethod) => {
    setIsCreatingPayment(true);
    setPaymentNotice("");
    const storedPayments = await localPaymentRepository.load();
    setPaymentStorageAvailable(storedPayments.available);
    if (!storedPayments.available) {
      setPaymentNotice("Penyimpanan lokal tidak tersedia. Payment simulasi tidak dibuat.");
      setIsCreatingPayment(false);
      return;
    }

    const order = orders.find((item) => item.id === orderId);
    if (!order) {
      setPaymentNotice("Order tidak ditemukan pada sesi ini.");
      setIsCreatingPayment(false);
      return;
    }

    const result = await createPaymentAttempt(order, method, storedPayments.payments, mockPaymentProvider);
    if (!result.payment || !result.transaction) {
      if (result.payment && result.reused) {
        setPayments(storedPayments.payments);
        setPaymentTransactions(storedPayments.transactions);
        setPaymentNotice("Payment pending yang masih aktif digunakan kembali; tidak ada attempt baru.");
      } else {
        setPaymentNotice(result.errors.join(" "));
      }
      setIsCreatingPayment(false);
      return;
    }

    const saved = await localPaymentRepository.addAttempt(result.payment, result.transaction);
    if (!saved) {
      setPaymentNotice("Payment simulasi gagal disimpan. Tidak ada status order atau pembayaran yang diubah.");
      setPaymentStorageAvailable(false);
      setIsCreatingPayment(false);
      return;
    }

    setPayments([result.payment, ...storedPayments.payments]);
    setPaymentTransactions([result.transaction, ...storedPayments.transactions]);
    setPaymentNotice("Payment attempt simulasi dibuat dalam status pending. Tidak ada instruksi pembayaran sungguhan.");
    setIsCreatingPayment(false);
  };

  const filteredDeals = filterDeals(catalogDeals, selectedCategory, search);
  const featuredDeals = filterDeals(
    catalogDeals.filter((deal) => deal.featured),
    selectedCategory,
    search,
  );

  return (
    <main className="min-h-screen bg-jq-cream text-jq-ink">
      <div className="mx-auto min-h-screen w-full max-w-[960px] overflow-hidden bg-jq-cream pb-28 shadow-sm">
        {activeTab === "Pesanan" ? (
          cartSummary && (cartView === "identity" || cartView === "review") ? (
          <CheckoutPanel
            step={cartView}
            summary={quoteSummary ?? cartSummary}
            customerName={customerName}
            customerPhone={customerPhone}
            customer={validateOrderInput(cart, customerName, customerPhone, catalogDeals).customer}
            errors={orderErrors}
            isSaving={isOrderSaving}
            onNameChange={(value) => { setCustomerName(value); clearQuote(); }}
            onPhoneChange={(value) => { setCustomerPhone(value); clearQuote(); }}
            onIdentitySubmit={handleIdentitySubmit}
            onConfirm={handleCreateOrder}
            onBack={() => {
              setOrderErrors([]);
              if (cartView === "review") clearQuote();
              setCartView(cartView === "review" ? "identity" : "checkout-summary");
            }}
          />
          ) : (
          <CartPanel
            lines={cart}
            summary={cartSummary}
            validation={cartValidation}
            isReady={isCartReady}
            storageAvailable={storageAvailable}
            view={cartView === "checkout-summary" ? "checkout-summary" : "cart"}
            notice={notice}
            onBrowse={() => setActiveTab("Menu")}
            onIncrease={handleIncrease}
            onDecrease={handleDecrease}
            onRemove={handleRemove}
            onClear={handleClearCart}
            onContinue={handleContinueToCheckoutPreparation}
            onIdentify={() => {
              setOrderErrors([]);
              setCartView("identity");
            }}
            onBack={() => setCartView("cart")}
          />
          )
        ) : activeTab === "Riwayat" ? (
          <OrderHistoryPanel
            orders={orders}
            isReady={isOrdersReady}
            storageAvailable={orderStorageAvailable}
            selectedOrderId={selectedOrderId}
            onSelectOrder={setSelectedOrderId}
            onBackToHistory={() => {
              setSelectedOrderId(null);
              setOrderSuccessNotice("");
            }}
            onBrowse={() => setActiveTab("Menu")}
            successNotice={orderSuccessNotice}
            payments={payments}
            paymentTransactions={paymentTransactions}
            paymentsReady={isPaymentsReady}
            paymentStorageAvailable={paymentStorageAvailable}
            isCreatingPayment={isCreatingPayment}
            paymentNotice={paymentNotice}
            onCreatePayment={handleCreatePayment}
            onStartNewCheckout={() => {
              setSelectedOrderId(null);
              setPaymentNotice("");
              setActiveTab("Menu");
            }}
          />
        ) : !isOutletListReady || isChoosingOutlet || !selectedOutlet ? (
          <OutletSelectionPanel
            outlets={outlets}
            isLoading={!isOutletListReady || !isCartReady}
            error={outletError || (isOutletListReady && selectedOutletId && !selectedOutlet ? "Outlet sebelumnya tidak lagi menerima pesanan. Keranjang tetap tersimpan; pilih outlet baru untuk melanjutkan." : "")}
            currentOutletId={selectedOutletId}
            onSelect={handleSelectOutlet}
            onBack={() => {
              if (selectedOutlet && isOutletOrderable(selectedOutlet)) setIsChoosingOutlet(false);
            }}
          />
        ) : (
          <>
            <CatalogHeader
              search={search}
              onSearchChange={(value) => {
                setSearch(value);
                setNotice("");
              }}
              onClearSearch={() => setSearch("")}
            />
            <SimulationNotice />

            <div className="mx-jq-page mt-4 flex flex-wrap items-center justify-between gap-3 rounded-jq-card border border-jq-border bg-jq-white p-4">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-jq-ink-muted">Outlet terpilih · {selectedOutlet.merchantName}</p>
                <p className="mt-1 truncate font-black">{selectedOutlet.name}</p>
                <p className="mt-1 truncate text-xs text-jq-ink-muted">{selectedOutlet.address}, {selectedOutlet.city}</p>
              </div>
              <button type="button" onClick={() => { setIsChoosingOutlet(true); setNotice(""); }} className="min-h-11 shrink-0 rounded-jq-capsule border border-jq-border px-4 text-sm font-bold">Ganti outlet</button>
            </div>

            <div className="space-y-7 px-jq-page pt-6">
              {catalogError && <p role="alert" className="rounded-jq-card border border-[#e8c5bd] bg-[#f7dfd9] p-4 text-sm text-[#8a3227]">{catalogError}</p>}
              {activeTab === "Beranda" && !search && selectedCategory === "all" && (
                <FeaturedDeals
                  deals={featuredDeals}
                  onSelect={setSelectedDeal}
                />
              )}

              <section aria-labelledby="catalog-title">
                <div className="mb-3">
                  <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-ink-muted">
                    {activeTab === "Beranda" ? "Penawaran outlet" : "Menu outlet"}
                  </p>
                  <h2 id="catalog-title" className="mt-1 text-xl font-black tracking-tight">
                    {search
                      ? `Hasil pencarian (${filteredDeals.length})`
                      : "Menu dekat kamu"}
                  </h2>
                </div>

                <CategoryNavigation
                  selected={selectedCategory}
                  onSelect={setSelectedCategory}
                />

                <div className="mb-3 mt-4 flex items-center justify-between gap-3">
                  <p className="text-sm font-bold">
                    {filteredDeals.length} penawaran
                  </p>
                  <p className="text-right text-[10px] text-jq-ink-muted">
                    Harga dan ketersediaan outlet ini
                  </p>
                </div>
                <ProductGrid deals={filteredDeals} onSelect={setSelectedDeal} />
              </section>

              <aside className="rounded-jq-card border border-jq-border bg-jq-white p-4 text-sm leading-6 text-jq-ink-muted">
                JasdorQU memfasilitasi pesanan pickup sebagai pihak ketiga. Harga
                dan ketersediaan akan diperiksa ulang server saat meminta quote.
              </aside>
            </div>
          </>
        )}
      </div>

      {notice && (
        <p
          role="status"
          className="fixed left-1/2 top-4 z-30 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-jq-card border border-jq-brand-outline bg-jq-white px-4 py-3 text-center text-sm font-semibold text-jq-brand-dark shadow-lg"
        >
          {notice}
        </p>
      )}

      <nav
        className="fixed bottom-4 left-1/2 z-20 flex w-[calc(100%-2rem)] max-w-[440px] -translate-x-1/2 items-center justify-around rounded-jq-capsule border border-white/90 bg-jq-surface/95 px-2 py-2.5 shadow-[0_14px_36px_rgba(20,55,43,0.2)] backdrop-blur-xl"
        aria-label="Navigasi utama"
      >
        {allNavItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              if ((item.id === "Menu" || item.id === "Beranda") && !selectedOutlet) {
                setIsChoosingOutlet(true);
                setActiveTab(item.id);
                setNotice("Pilih outlet sebelum membuka menu.");
                return;
              }
              setActiveTab(item.id);
              setNotice("");
            }}
            aria-current={activeTab === item.id ? "page" : undefined}
            className={`relative flex min-h-11 min-w-[72px] flex-col items-center justify-center gap-1 rounded-jq-capsule px-3 py-2 text-[10px] font-bold transition ${
              activeTab === item.id
                ? "jq-nav-item-active"
                : "jq-nav-item-idle"
            }`}
          >
            <span className="text-sm" aria-hidden="true">
              {item.icon}
            </span>
            {item.id}
            {item.id === "Pesanan" && isCartReady && cartCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 rounded-jq-capsule bg-jq-danger px-1.5 py-0.5 text-[9px] text-jq-white">
                {cartCount}
              </span>
            )}
          </button>
        ))}
      </nav>

      {selectedDeal && (
        <ProductDetailDialog
          key={selectedDeal.id}
          deal={selectedDeal}
          onClose={() => setSelectedDeal(null)}
          onAddToCart={handleAddToCart}
        />
      )}

      {pendingOutletSelection && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-jq-ink/60 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="outlet-conflict-title"
            className="w-full max-w-sm rounded-jq-card-large bg-jq-white p-5 shadow-2xl"
          >
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-brand-soft">
              Ganti outlet keranjang?
            </p>
            <h2 id="outlet-conflict-title" className="mt-2 text-xl font-black">
              Keranjang hanya untuk satu outlet
            </h2>
            <p className="mt-2 text-sm leading-6 text-jq-ink-muted">
              Menu beralih ke {pendingOutletSelection.outlet.name}. Keranjang saat ini berisi item dari outlet sebelumnya dan akan dikosongkan hanya jika kamu menyetujui.
            </p>
            <div className="mt-5 grid gap-2">
              <button
                type="button"
                onClick={confirmOutletSelection}
                className="jq-button-primary w-full"
              >
                Ganti outlet dan kosongkan keranjang
              </button>
              <button
                type="button"
                onClick={() => setPendingOutletSelection(null)}
                className="min-h-11 rounded-jq-capsule border border-jq-border px-4 text-sm font-bold text-jq-ink hover:bg-jq-cream focus-visible:outline-2 focus-visible:outline-jq-brand"
              >
                Batalkan
              </button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
