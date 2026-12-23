import "server-only";

/**
 * Payment gateway boundary. Phase 2 records payments manually; a live gateway
 * (Stripe, Razorpay, ...) is added by implementing PaymentProvider and
 * registering it here. Billing code only talks to this interface, so the
 * invoice/payment relationships and audit trail stay the same.
 *
 * Gateway implementations must:
 *  - never pass card numbers or secrets through this app (use hosted checkout
 *    or tokens; store only `providerReference` and a display `methodLabel`);
 *  - verify webhook signatures before calling `recordPayment`;
 *  - be idempotent on `providerReference` (payments has a unique partial index on it).
 */
export interface PaymentIntentResult {
  provider: string;
  providerReference: string | null;
  status: "succeeded" | "pending" | "failed";
  methodLabel: string | null;
}

export interface PaymentProvider {
  readonly id: string;
  readonly live: boolean;
  /** Records or collects a payment for an invoice. */
  collect(input: { invoiceNumber: string; amount: number; currency: string; method: string; reference: string | null; status: "succeeded" | "pending" | "failed" }): Promise<PaymentIntentResult>;
}

const METHOD_LABELS: Record<string, string> = {
  bank_transfer: "Bank transfer",
  card: "Card (recorded manually)",
  cash: "Cash",
  cheque: "Cheque",
  upi: "UPI",
  other: "Other",
};

/** Manual entry by a Super Admin: nothing is charged; the admin confirms money was received. */
export const manualProvider: PaymentProvider = {
  id: "manual",
  live: false,
  async collect(input) {
    return {
      provider: "manual",
      providerReference: input.reference ? `manual:${input.reference}` : null,
      status: input.status,
      methodLabel: METHOD_LABELS[input.method] ?? "Manual",
    };
  },
};

export function getPaymentProvider(): PaymentProvider {
  return manualProvider;
}
