/**
 * Optional online-payment adapter.
 *
 * The financial domain never depends on a specific provider: a payment is only recorded through
 * recordPayment() (src/server/invoices.ts), which enforces the balance check, invoice locking and
 * idempotency. A provider integration (Stripe, PayPal, a local gateway such as Tranzila or PayPlus, …)
 * implements this interface and calls recordPayment() ONLY after it has verified the provider's signed
 * webhook — never from a browser redirect. Card details are never sent to or stored by this app.
 *
 * No provider is configured in this installation; payments are recorded manually.
 */
export interface PaymentProvider {
  /** Stable id, e.g. "stripe". Stored as the payment method/reference prefix. */
  readonly id: string;
  /** Creates a hosted checkout link for an invoice balance. The customer pays on the provider's page. */
  createCheckout(input: {
    businessId: string;
    invoiceId: string;
    invoiceNumber: string;
    amountMinor: number;
    currency: string;
    customerEmail: string | null;
    returnUrl: string;
  }): Promise<{ url: string; providerReference: string }>;
  /**
   * Verifies a webhook request signature and returns the confirmed payment, or null if the event is not a
   * successful payment. Must throw on an invalid signature.
   */
  verifyWebhook(request: Request): Promise<null | {
    businessId: string;
    invoiceId: string;
    amountMinor: number;
    currency: string;
    providerReference: string; // used as the idempotency key, so a repeated webhook records nothing twice
    paidOn: string; // YYYY-MM-DD
  }>;
}

const providers: Record<string, PaymentProvider> = {};

export function registerPaymentProvider(p: PaymentProvider) {
  providers[p.id] = p;
}

export function getPaymentProvider(id: string): PaymentProvider | null {
  return providers[id] ?? null;
}

export function paymentProviderConfigured(): boolean {
  return Object.keys(providers).length > 0;
}
