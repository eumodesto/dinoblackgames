import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { handle, json, readJson } from "@/lib/server/api";
import { CheckoutError, parseItems, quote } from "@/lib/server/checkout";
import { quoteShipping } from "@/lib/server/shipping-quote";
import { isValidCep, onlyDigits } from "@/lib/shipping";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cotação avulsa (página do produto / carrinho).
 * Body: { cep, items: [{ slug, color?, storage?, condition?, options?, qty }] } — o servidor acha a variação
 * e usa o peso e as medidas dela. Formato antigo ainda aceito: { cep, items?: [{ qty, weightGrams?, unitPrice? }] }.
 * Resposta: { shipping, notice, provider }.
 */
export function POST(req: Request) {
  return handle(async () => {
    const limited = await rateLimit("shippingQuote", [clientIp(req)], "Muitas cotações seguidas. Aguarde um instante.");
    if (limited) return limited;
    const body = await readJson(req);
    const cep = onlyDigits(typeof body.cep === "string" ? body.cep : "");
    if (!isValidCep(cep)) throw new CheckoutError("Digite um CEP com 8 números.");

    const itemsRaw = Array.isArray(body.items) ? body.items : null;
    const bySlug = itemsRaw?.length && itemsRaw.every((i) => i && typeof (i as { slug?: unknown }).slug === "string");

    let shipping;
    let notice: string | null;
    if (bySlug) {
      const q = await quote(parseItems(itemsRaw), cep, null, null);
      shipping = q.shipping;
      notice = q.shippingNotice ?? null;
    } else {
      const lines =
        itemsRaw?.map((raw) => {
          const o = (raw ?? {}) as Record<string, unknown>;
          return {
            qty: Math.max(1, Math.min(20, Number(o.qty) || 1)),
            weightGrams: Number(o.weightGrams) || undefined,
            unitPrice: Number(o.unitPrice) || undefined,
          };
        }) ?? [{ qty: 1, weightGrams: Number(body.weightGrams) || 800, unitPrice: Number(body.unitPrice) || 0 }];
      const r = await quoteShipping(cep, lines);
      shipping = r.options;
      notice = r.notice;
    }

    if (!shipping.length) {
      throw new CheckoutError(notice ?? "Não encontramos frete para este CEP no momento. Tente outro CEP ou fale conosco no WhatsApp.");
    }
    return json({ shipping, notice, provider: shipping.find((s) => s.provider && s.provider !== "pickup")?.provider ?? null });
  });
}
