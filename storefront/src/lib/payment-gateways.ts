import type { IntegrationSlug } from "@/components/admin/IntegrationIcon";

/**
 * Catálogo de gateways de pagamento (sem dependências de servidor: menu, telas e servidor usam o mesmo arquivo).
 * Para incluir outro gateway: acrescente o id aqui, a função de status em src/lib/server/payment-providers.ts
 * e a tela em /admin/configuracoes/integracoes/<slug>. O checkout continua chamando o gateway ativo
 * (hoje só o Mercado Pago, em src/lib/server/mp.ts); ver docs/Mercado_Pago_Checkout_API_Estudo.md, seção 4.
 */
export const PAYMENT_GATEWAY_IDS = ["mercadopago"] as const;
export type PaymentGatewayId = (typeof PAYMENT_GATEWAY_IDS)[number];

export type PaymentGatewayInfo = {
  id: PaymentGatewayId;
  name: string;
  icon: IntegrationSlug;
  href: string;
  description: string;
  /** Meios que o gateway sabe processar nesta loja. */
  methods: ("pix" | "credit_card" | "debit_card")[];
};

export const PAYMENT_GATEWAYS: Record<PaymentGatewayId, PaymentGatewayInfo> = {
  mercadopago: {
    id: "mercadopago",
    name: "Mercado Pago",
    icon: "mercadopago",
    href: "/admin/configuracoes/integracoes/mercado-pago",
    description: "Checkout Transparente: Pix, cartão de crédito e débito no próprio site, com webhook assinado.",
    methods: ["pix", "credit_card", "debit_card"],
  },
};

export const PAYMENT_METHOD_LABEL = { pix: "Pix", credit_card: "Crédito", debit_card: "Débito" } as const;
