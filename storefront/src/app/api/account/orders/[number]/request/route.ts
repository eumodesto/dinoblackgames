import { rateLimit } from "@/lib/server/rate-limit";
import { handle, json, readJson } from "@/lib/server/api";
import { CheckoutError, cancelPendingOrder } from "@/lib/server/checkout";
import { getCustomer, getMyOrder } from "@/lib/server/customer-area";
import { createOrderRequest } from "@/lib/server/order-requests";
import type { CustomerAction } from "@/lib/order-policy";

export const dynamic = "force-dynamic";

const PREFIX: Record<Exclude<CustomerAction, "cancel_now">, { kind: "refund" | "exchange"; text: string }> = {
  cancel_request: { kind: "refund", text: "Cancelamento antes do envio" },
  return: { kind: "refund", text: "Devolução por arrependimento (7 dias)" },
  exchange: { kind: "exchange", text: "Troca" },
};

/** Área do cliente: cancelar, devolver ou trocar um pedido da própria conta, dentro da política (lib/order-policy). */
export async function POST(req: Request, { params }: { params: Promise<{ number: string }> }) {
  return handle(async () => {
    const customer = await getCustomer();
    if (!customer) return json({ error: "Entre na sua conta para continuar." }, 401);
    const limited = await rateLimit("accountRequest", [customer.id], "Muitas solicitações seguidas. Fale com a loja pelo WhatsApp.");
    if (limited) return limited;
    const { number } = await params;
    const order = await getMyOrder(customer, decodeURIComponent(number));
    if (!order) throw new CheckoutError("Pedido não encontrado.", 404);

    const body = await readJson(req);
    const action = String(body.action ?? "") as CustomerAction;
    if (!order.policy.actions.includes(action)) throw new CheckoutError("Essa solicitação não está disponível para este pedido agora. Veja as opções na página do pedido ou fale com a loja.", 409);

    if (action === "cancel_now") {
      await cancelPendingOrder(order.number, order.token);
      return json({ ok: true, message: "Pedido cancelado. Nada foi cobrado." });
    }

    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    if (reason.length < 3) throw new CheckoutError("Conte em poucas palavras o motivo.");
    const { kind, text } = PREFIX[action];
    await createOrderRequest(order.number, order.token, kind, `${text}: ${reason.slice(0, 900)}`);
    return json({ ok: true, message: "Solicitação enviada. A loja responde pelo e-mail e você acompanha aqui." });
  });
}
