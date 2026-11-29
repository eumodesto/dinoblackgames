import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { handle, json, readJson } from "@/lib/server/api";
import { createOrder } from "@/lib/server/checkout";
import { getCustomer } from "@/lib/server/customer-area";
import type { OrderRequest } from "@/lib/checkout-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(req: Request) {
  return handle(async () => {
    const limited = await rateLimit("order", [clientIp(req)], "Muitos pedidos seguidos. Aguarde alguns minutos ou fale com a loja.");
    if (limited) return limited;
    // A compra exige conta com e-mail confirmado; o pedido fica ligado a ela e usa o e-mail da conta.
    const customer = await getCustomer();
    if (!customer) return json({ error: "Entre na sua conta para finalizar a compra." }, 401);
    if (!customer.confirmed) return json({ error: "Confirme seu e-mail para finalizar a compra. Enviamos o link no cadastro." }, 403);
    const body = (await readJson(req)) as unknown as OrderRequest;
    return json(await createOrder(body, { id: customer.id, email: customer.email }), 201);
  });
}
