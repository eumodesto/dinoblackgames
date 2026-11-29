/** Tipos trocados entre o navegador e as rotas /api/checkout (sem nada de servidor aqui). */

export type CartItemInput = {
  slug: string;
  color?: string;
  storage?: string;
  condition?: string;
  /** Demais opções escolhidas (Memória RAM, Edição…): o servidor acha a variação por todas elas. */
  options?: Record<string, string>;
  /** Adicionais marcados (múltipla escolha): { codigo: ["Valor A", "Valor B"] }. O servidor soma os acréscimos. */
  addons?: Record<string, string[]>;
  qty: number;
};

export type QuoteLine = {
  slug: string;
  name?: string;
  sku?: string;
  image?: string | null;
  options?: Record<string, string>;
  condition?: string;
  qty: number;
  unitPrice?: number;
  listPrice?: number;
  /** Adicionais aceitos pelo servidor (já incluídos no unitPrice) e a soma dos acréscimos. */
  addons?: { code: string; option: string; label: string; price: number }[];
  addonsTotal?: number;
  /** Preço no Pix desta linha (se houver) e se o servidor já o aplicou à cotação. */
  cashPrice?: number | null;
  cashApplied?: boolean;
  /** Preço antes do Pix (só quando o Pix foi aplicado). */
  cashListPrice?: number;
  available?: number;
  unique?: boolean;
  ok: boolean;
  reason?: string | null;
};

/** Formas de pagamento que o checkout oferece (boleto fica fora por enquanto). O débito é gravado como cartão no banco. */
export type CheckoutPaymentMethod = "pix" | "credit_card" | "debit_card";

export type CouponResult = {
  ok: boolean;
  message: string;
  code?: string;
  discount?: number;
  /** Nome do cupom (ex.: "10% no Pix"). */
  title?: string | null;
  /** true quando o desconto entrou sozinho, sem o cliente digitar código. */
  auto?: boolean;
  /** Motivo de o código digitado não ter servido (quando um desconto automático entrou no lugar). */
  rejected?: string;
};

export type ShippingChoice = {
  id: string;
  name: string;
  price: number;
  etaDays: number;
  time: string;
  /** Provedor da cotação (ausente em retirada na loja). */
  provider?: "superfrete" | "melhor_envio" | "pickup";
  serviceId?: number;
};

export type QuoteResponse = {
  lines: QuoteLine[];
  allOk: boolean;
  subtotal: number;
  discount: number;
  coupon: CouponResult | null;
  weightGrams: number;
  shipping: ShippingChoice[];
  /** Aviso de frete para o cliente (sem integração, transportadoras fora do ar ou embalagem padrão). */
  shippingNotice?: string | null;
};

export type AddressInput = {
  recipient: string;
  phone: string;
  cep: string;
  street: string;
  number: string;
  complement?: string;
  district: string;
  city: string;
  state: string;
};

export type CustomerInput = { name: string; email: string; phone: string };

export type OrderRequest = {
  items: CartItemInput[];
  customer: CustomerInput;
  address: AddressInput;
  shippingId: string;
  coupon?: string;
  /** Forma de pagamento escolhida; cupons por forma de pagamento dependem dela. */
  paymentMethod?: CheckoutPaymentMethod;
  acceptTerms: boolean;
  marketingOptIn?: boolean;
};

export type OrderCreated = { number: string; token: string; total: number; subtotal: number; discount: number; shipping: number; /** Teto de parcelas deste pedido (loja e cadastro de cada produto; 1 = só à vista). */ maxInstallments?: number; /** Até quantas parcelas a loja assume os juros neste pedido (0 = nenhuma). */ interestFree?: number };

export type PaymentDto = {
  status: "pending" | "authorized" | "paid" | "failed" | "expired" | "refunded";
  method: "pix" | "credit_card" | "boleto";
  statusDetail: string | null;
  installments: number;
  pix?: { qrCode: string; qrCodeBase64?: string; expiresAt?: string };
  boleto?: { url?: string; barcode?: string };
};

export type OrderStatusValue = "pending_payment" | "payment_failed" | "paid" | "preparing" | "shipped" | "delivered" | "exchange_requested" | "cancelled" | "returned" | "refunded";

export type OrderDto = {
  number: string;
  status: OrderStatusValue;
  total: number;
  subtotal: number;
  discount: number;
  shipping: number;
  shippingMethod: string;
  etaDays: number | null;
  placedAt: string;
  /** Prazo para pagar; depois disso o pedido é cancelado e o estoque volta. */
  expiresAt: string | null;
  customer: { name: string | null; email: string | null };
  address: Partial<AddressInput> | null;
  items: { slug?: string; name: string; image: string | null; options: Record<string, string>; addons?: { option: string; label: string; price: number }[]; qty: number; unitPrice: number; condition: string }[];
  payment: PaymentDto | null;
  /** Como o status aparece para o cliente (configurável no painel). */
  statusInfo?: { code: string; label: string; title: string; text: string; tone: "wait" | "ok" | "bad" | "info" };
  simulated: boolean;
};

export type PayResponse = { order: OrderDto; message?: string };

export const ORDER_PAY_WINDOW_MINUTES = 30;

export function brl(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}
