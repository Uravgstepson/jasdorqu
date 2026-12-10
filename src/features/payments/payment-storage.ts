import type {
  PaymentLoadResult,
  PaymentMethod,
  PaymentProviderId,
  PaymentRecord,
  PaymentRepository,
  PaymentStatus,
  PaymentTransactionRecord,
} from "./types";

const STORAGE_KEY = "jasdorqu.payments";
const STORAGE_VERSION = 1;

function getStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try { return window.localStorage; } catch { return null; }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPaymentStatus(value: unknown): value is PaymentStatus {
  return ["pending", "paid", "failed", "expired", "refunded", "partially_refunded"].includes(String(value));
}

function isPaymentMethod(value: unknown): value is PaymentMethod {
  return ["qris", "virtual_account", "ewallet"].includes(String(value));
}

function isProvider(value: unknown): value is PaymentProviderId {
  return ["mock", "midtrans", "xendit"].includes(String(value));
}

function isPayment(value: unknown): value is PaymentRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" && typeof value.orderId === "string" &&
    isProvider(value.provider) &&
    (typeof value.providerReference === "string" || value.providerReference === null) &&
    Number.isInteger(value.amountIdr) && (value.amountIdr as number) > 0 &&
    value.currency === "IDR" && isPaymentMethod(value.method) && isPaymentStatus(value.status) &&
    typeof value.createdAt === "string" && !Number.isNaN(Date.parse(value.createdAt)) &&
    typeof value.expiresAt === "string" && !Number.isNaN(Date.parse(value.expiresAt)) &&
    (typeof value.paidAt === "string" || value.paidAt === null) &&
    typeof value.updatedAt === "string" && !Number.isNaN(Date.parse(value.updatedAt)) &&
    Number.isInteger(value.refundedAmountIdr) && (value.refundedAmountIdr as number) >= 0
  );
}

function isTransactionType(value: unknown): value is PaymentTransactionRecord["type"] {
  return ["payment_initiated", "payment_succeeded", "payment_failed", "payment_expired", "refund", "partial_refund", "webhook_rejected"].includes(String(value));
}

function isTransaction(value: unknown): value is PaymentTransactionRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" && typeof value.paymentId === "string" &&
    typeof value.orderId === "string" && isProvider(value.provider) &&
    (typeof value.providerReference === "string" || value.providerReference === null) &&
    (typeof value.providerEventReference === "string" || value.providerEventReference === null) &&
    isTransactionType(value.type) && isPaymentStatus(value.status) &&
    Number.isInteger(value.amountIdr) && (value.amountIdr as number) >= 0 &&
    value.currency === "IDR" && typeof value.createdAt === "string" &&
    !Number.isNaN(Date.parse(value.createdAt)) && typeof value.note === "string"
  );
}

function loadFromStorage(storage: Storage): PaymentLoadResult {
  let raw: string | null;
  try { raw = storage.getItem(STORAGE_KEY); } catch {
    return { payments: [], transactions: [], available: false, recoveredInvalidData: false };
  }
  if (raw === null) return { payments: [], transactions: [], available: true, recoveredInvalidData: false };

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== STORAGE_VERSION || !Array.isArray(parsed.payments) || !Array.isArray(parsed.transactions)) {
      storage.removeItem(STORAGE_KEY);
      return { payments: [], transactions: [], available: true, recoveredInvalidData: true };
    }
    const paymentIds = new Set<string>();
    const payments = parsed.payments.filter((item): item is PaymentRecord => {
      if (!isPayment(item) || paymentIds.has(item.id)) return false;
      paymentIds.add(item.id);
      return true;
    });
    const transactionIds = new Set<string>();
    const transactions = parsed.transactions.filter((item): item is PaymentTransactionRecord => {
      if (!isTransaction(item) || transactionIds.has(item.id)) return false;
      transactionIds.add(item.id);
      return true;
    });
    const recoveredInvalidData = payments.length !== parsed.payments.length || transactions.length !== parsed.transactions.length;
    if (recoveredInvalidData) {
      storage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, payments, transactions }));
    }
    return { payments, transactions, available: true, recoveredInvalidData };
  } catch {
    try { storage.removeItem(STORAGE_KEY); } catch { /* Best-effort cleanup. */ }
    return { payments: [], transactions: [], available: true, recoveredInvalidData: true };
  }
}

export const localPaymentRepository: PaymentRepository = {
  load() {
    const storage = getStorage();
    return Promise.resolve(storage
      ? loadFromStorage(storage)
      : { payments: [], transactions: [], available: false, recoveredInvalidData: false });
  },

  addAttempt(payment, transaction) {
    const storage = getStorage();
    if (!storage) return Promise.resolve(false);
    const current = loadFromStorage(storage);
    if (!current.available || current.payments.some((item) => item.id === payment.id || item.orderId === payment.orderId)) {
      return Promise.resolve(false);
    }
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify({
        version: STORAGE_VERSION,
        payments: [payment, ...current.payments],
        transactions: [transaction, ...current.transactions],
      }));
      return Promise.resolve(true);
    } catch {
      return Promise.resolve(false);
    }
  },
};
