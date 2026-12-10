import type { PaymentIntent, PaymentIntentInput, PaymentProvider } from "../types";

/** Development adapter only. It never creates a QR code, VA number, or payable instruction. */
export const mockPaymentProvider: PaymentProvider = {
  id: "mock",
  async createIntent(input: PaymentIntentInput): Promise<PaymentIntent> {
    return {
      providerReference: `MOCK-${input.orderId.slice(0, 8)}-${input.paymentId.slice(0, 8)}`,
    };
  },
};
