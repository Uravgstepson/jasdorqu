import type { PaymentIntent, PaymentProvider } from "../types";

export class DOKUPaymentProvider implements PaymentProvider {
  readonly id = "doku" as const;

  async createIntent(): Promise<PaymentIntent> {
    throw new Error(
      "DOKU belum diaktifkan. Integrasi memerlukan dokumentasi resmi, persetujuan akun, dan kredensial sandbox.",
    );
  }
}
