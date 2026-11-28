import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { handle, json, readJson } from "@/lib/server/api";
import { createStockAlert, LEAD_COOKIE, LEAD_COOKIE_MAX_AGE, LEAD_FLAG_COOKIE } from "@/lib/server/stock-alerts";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f-]{36}$/i;

/** Cadastro público do "Avise-me quando chegar" (popup da página do produto ou caixa de compra). */
export const POST = (req: Request) => handle(async () => {
  const limited = await rateLimit("stockAlert", [clientIp(req)], "Muitos pedidos seguidos. Tente de novo em alguns minutos.");
  if (limited) return limited;

  const body = await readJson(req);
  const productId = typeof body.productId === "string" ? body.productId : "";
  const email = typeof body.email === "string" ? body.email : "";
  const name = typeof body.name === "string" ? body.name : "";
  const source = body.source === "popup" ? "popup" : "buybox";
  if (!UUID.test(productId)) return json({ error: "Produto inválido." }, 400);
  const result = await createStockAlert({ productId, email, name, source });
  if (result.status === "invalid_email") return json({ error: "Informe um e-mail válido." }, 400);
  if (result.status === "not_found") return json({ error: "Produto não encontrado." }, 404);
  if (result.status === "in_stock" || !("token" in result)) return json({ error: "Este produto já está disponível. Atualize a página." }, 409);
  const res = json({ ok: true, message: "Pronto! Avisamos por e-mail quando voltar ao estoque." });
  // Identifica o navegador do lead para contar as visitas de volta (o cookie leva só o token, nunca o e-mail).
  const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
  res.headers.append("Set-Cookie", `${LEAD_COOKIE}=${result.token}; Path=/; Max-Age=${LEAD_COOKIE_MAX_AGE}; HttpOnly; SameSite=Lax${secure}`);
  // Sinal legível pela página (sem o token): só quem é lead avisa as visitas, os demais não fazem chamada nenhuma.
  res.headers.append("Set-Cookie", `${LEAD_FLAG_COOKIE}=1; Path=/; Max-Age=${LEAD_COOKIE_MAX_AGE}; SameSite=Lax${secure}`);
  return res;
});
