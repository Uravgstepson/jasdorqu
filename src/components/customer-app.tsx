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
import { simulatedDeals } from "../features/catalog/data/mock-deals";
import type {
  CatalogFilter,
  SimulatedDeal,
} from "../features/catalog/types";
import { CheckoutPanel, type CheckoutStep } from "../features/orders/components/checkout-panel";
import { OrderHistoryPanel } from "../features/orders/components/order-history-panel";
import { localOrderRepository } from "../features/orders/order-storage";
import { createOrderFromCart } from "../features/orders/order-service";
import { validateOrderInput } from "../features/orders/order-validation";
import type { Order } from "../features/orders/types";
import { createPaymentAttempt } from "../features/payments/payment-service";
import { localPaymentRepository } from "../features/payments/payment-storage";
import { mockPaymentProvider } from "../features/payments/providers/mock-payment-provider";
import type { PaymentMethod, PaymentRecord, PaymentTransactionRecord } from "../features/payments/types";

const navItems = [
  { id: "Beranda", icon: "⌂" },
  { id: "Menu", icon: "▦" },
  { id: "Pesanan", icon: "□" },
] as const;

const allNavItems = [...navItems, { id: "Riwayat", icon: "◷" }] as const;

type MainTab = (typeof allNavItems)[number]["id"];

interface PendingOutletChange {
  deal: SimulatedDeal;
  selection: CartSelection;
}

export default function CustomerApp() {
  const [activeTab, setActiveTab] = useState<MainTab>("Beranda");
  const [selectedCategory, setSelectedCategory] = useState<CatalogFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedDeal, setSelectedDeal] = useState<SimulatedDeal | null>(null);
  const [publishedDeals, setPublishedDeals] = useState<SimulatedDeal[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [isCartReady, setIsCartReady] = useState(false);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const [cartView, setCartView] = useState<CartPanelView | CheckoutStep>("cart");
  const [pendingOutletChange, setPendingOutletChange] =
    useState<PendingOutletChange | null>(null);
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
  const cartSummary = useMemo(() => summarizeCart(cart), [cart]);
  const cartValidation = useMemo(() => validateCartForCheckout(cart), [cart]);

  useEffect(() => {
    let active = true;

    void fetch("/api/catalog", { cache: "no-store" })
      .then((response) => response.json())
      .then((result: { deals?: Array<Record<string, unknown>> }) => {
        if (!active || !Array.isArray(result.deals)) return;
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
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;

    void localCartRepository.load().then((result) => {
      if (!active) return;

      setCart(result.lines);
      setStorageAvailable(result.available);
      if (result.recoveredInvalidData) {
        setNotice("Data keranjang lama tidak valid, jadi keranjang simulasi dibersihkan.");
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
    void localOrderRepository.load().then((result) => {
      if (!active) return;
      setOrders(result.orders);
      setOrderStorageAvailable(result.available);
      if (result.recoveredInvalidData) {
        setOrderSuccessNotice("Sebagian data riwayat order lokal tidak valid dan telah dibersihkan.");
      }
      setIsOrdersReady(true);
    });
    return () => {
      active = false;
    };
  }, []);
  const handleAddToCart = (selection: CartSelection): boolean => {
    const deal = [...publishedDeals, ...simulatedDeals].find((item) => item.id === selection.productId);
    if (
      !deal ||
      !deal.simulation ||
      deal.availability !== "available" ||
      !Number.isInteger(selection.quantity) ||
      selection.quantity < 1 ||
      selection.quantity > 99 ||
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
      setNotice("Jumlah tiap produk di keranjang simulasi maksimal 99 item.");
      return false;
    }

    const currentOutletId = cart[0]?.outletId;

    if (currentOutletId && currentOutletId !== deal.outletId) {
      setSelectedDeal(null);
      setPendingOutletChange({ deal, selection });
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
    setCartView("cart");
    setNotice(`${deal.name} ditambahkan ke keranjang simulasi.`);
    return true;
  };

  const confirmOutletChange = () => {
    if (!pendingOutletChange) return;

    setCart([pendingOutletChange.selection]);
    setCartView("cart");
    setNotice(
      `Keranjang simulasi kini memakai ${pendingOutletChange.deal.outletName}. Item dari outlet sebelumnya diganti sesuai pilihanmu.`,
    );
    setPendingOutletChange(null);
  };

  const handleIncrease = (line: CartLine) => {
    if (line.quantity >= MAX_CART_LINE_QUANTITY) {
      setNotice(`Jumlah tiap produk maksimal ${MAX_CART_LINE_QUANTITY} item.`);
      return;
    }
    setCart((current) =>
      setCartLineQuantity(current, `${line.productId}:${line.variantId ?? "default"}`, line.quantity + 1),
    );
    setCartView("cart");
    setNotice("Jumlah item diperbarui di keranjang simulasi.");
  };

  const handleDecrease = (line: CartLine) => {
    if (line.quantity <= 1) return;
    setCart((current) =>
      setCartLineQuantity(current, `${line.productId}:${line.variantId ?? "default"}`, line.quantity - 1),
    );
    setCartView("cart");
    setNotice("Jumlah item diperbarui di keranjang simulasi.");
  };

  const handleRemove = (line: CartLine) => {
    setCart((current) =>
      removeCartLine(current, `${line.productId}:${line.variantId ?? "default"}`),
    );
    setCartView("cart");
    setNotice("Item dihapus dari keranjang simulasi.");
  };

  const handleClearCart = () => {
    setCart(clearCart());
    setCartView("cart");
    setNotice("Keranjang simulasi dikosongkan.");
  };

  const handleContinueToCheckoutPreparation = () => {
    const validation = validateCartForCheckout(cart);
    if (!validation.canPrepareCheckout) {
      setNotice(validation.message);
      return;
    }
    if (!summarizeCart(cart)) {
      setNotice("Ringkasan keranjang tidak valid. Periksa kembali item contoh.");
      return;
    }
    setNotice("");
    setCartView("checkout-summary");
  };

  const handleIdentitySubmit = () => {
    const validation = validateOrderInput(cart, customerName, customerPhone);
    setOrderErrors(validation.errors);
    if (!validation.isValid || !validation.customer) return;
    setCustomerName(validation.customer.name);
    setCustomerPhone(validation.customer.phone ?? "");
    setCartView("review");
  };

  const handleCreateOrder = async (): Promise<boolean> => {
    setIsOrderSaving(true);
    setOrderErrors([]);

    const result = createOrderFromCart({ lines: cart, customerName, customerPhone });
    if (!result.order) {
      setOrderErrors(result.errors);
      setIsOrderSaving(false);
      return false;
    }

    const saved = await localOrderRepository.add(result.order);
    if (!saved) {
      setOrderErrors(["Order belum tersimpan. Periksa penyimpanan browser lalu coba lagi."]);
      setOrderStorageAvailable(false);
      setIsOrderSaving(false);
      return false;
    }

    setOrders((current) => [result.order!, ...current]);
    setSelectedOrderId(result.order.id);
    setOrderSuccessNotice("Order simulasi berhasil dibuat dan tersimpan pada perangkat ini.");
    setActiveTab("Riwayat");
    setCartView("cart");
    setCart([]);
    const cartSaved = await localCartRepository.save([]);
    if (!cartSaved) setStorageAvailable(false);
    setIsOrderSaving(false);
    return true;
  };

  const handleCreatePayment = async (orderId: string, method: PaymentMethod) => {
    setIsCreatingPayment(true);
    setPaymentNotice("");
    const [storedOrders, storedPayments] = await Promise.all([
      localOrderRepository.load(),
      localPaymentRepository.load(),
    ]);
    setPaymentStorageAvailable(storedPayments.available);
    if (!storedOrders.available || !storedPayments.available) {
      setPaymentNotice("Penyimpanan lokal tidak tersedia. Payment simulasi tidak dibuat.");
      setIsCreatingPayment(false);
      return;
    }

    const order = storedOrders.orders.find((item) => item.id === orderId);
    if (!order) {
      setPaymentNotice("Order tidak ditemukan di penyimpanan lokal.");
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

  const catalogDeals = [...publishedDeals, ...simulatedDeals];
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
            summary={cartSummary}
            customerName={customerName}
            customerPhone={customerPhone}
            customer={validateOrderInput(cart, customerName, customerPhone).customer}
            errors={orderErrors}
            isSaving={isOrderSaving}
            onNameChange={setCustomerName}
            onPhoneChange={setCustomerPhone}
            onIdentitySubmit={handleIdentitySubmit}
            onConfirm={handleCreateOrder}
            onBack={() => {
              setOrderErrors([]);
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

            <div className="space-y-7 px-jq-page pt-6">
              {activeTab === "Beranda" && !search && selectedCategory === "all" && (
                <FeaturedDeals
                  deals={featuredDeals}
                  onSelect={setSelectedDeal}
                />
              )}

              <section aria-labelledby="catalog-title">
                <div className="mb-3">
                  <p className="text-xs font-bold uppercase tracking-[0.12em] text-jq-ink-muted">
                    {activeTab === "Beranda" ? "Jelajahi contoh deal" : "Katalog contoh"}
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
                    {filteredDeals.length} deal contoh
                  </p>
                  <p className="text-right text-[10px] text-jq-ink-muted">
                    Tidak terhubung ke stok merchant
                  </p>
                </div>
                <ProductGrid deals={filteredDeals} onSelect={setSelectedDeal} />
              </section>

              <aside className="rounded-jq-card border border-jq-border bg-jq-white p-4 text-sm leading-6 text-jq-ink-muted">
                JasdorQU membantu pemesanan pickup sebagai pihak ketiga. Deal
                komersial dan ketersediaan outlet harus diverifikasi sebelum
                ditayangkan secara nyata.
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

      {pendingOutletChange && (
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
              Item saat ini berasal dari outlet contoh lain. Jika lanjut, isinya
              akan diganti dengan pilihan dari {pendingOutletChange.deal.outletName}.
            </p>
            <div className="mt-5 grid gap-2">
              <button
                type="button"
                onClick={confirmOutletChange}
                className="jq-button-primary w-full"
              >
                Ganti isi keranjang simulasi
              </button>
              <button
                type="button"
                onClick={() => setPendingOutletChange(null)}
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
