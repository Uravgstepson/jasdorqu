import "server-only";
import type { PaymentProvider } from "../types";
import { DOKUPaymentProvider } from "../providers/doku-payment-provider";
import { mockPaymentProvider } from "../providers/mock-payment-provider";

export function getPaymentProvider(): PaymentProvider {
  const providerId = process.env.PAYMENT_PROVIDER ?? "mock";
  if (providerId === "mock") {
    if (process.env.NODE_ENV === "production") throw new Error("Mock payment provider tidak aktif di production.");
    return mockPaymentProvider;
  }
  if (providerId === "doku") return new DOKUPaymentProvider();
  throw new Error("PAYMENT_PROVIDER hanya dapat bernilai mock atau doku.");
}
