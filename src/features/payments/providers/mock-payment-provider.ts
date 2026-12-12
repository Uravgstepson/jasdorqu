import type { PaymentIntent, PaymentIntentInput, PaymentProvider } from "../types";

/** Development adapter only. It never creates a QR code, VA number, or payable instruction. */
export const mockPaymentProvider: PaymentProvider = {
  id: "mock",
  async createIntent(input: PaymentIntentInput): Promise<PaymentIntent> {
    return {
      providerReference: `MOCK-${input.idempotencyKey}`,
    };
  },
};
