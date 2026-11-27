import { handle, json, readJson } from "@/lib/server/api";
import { createStockAlert } from "@/lib/server/stock-alerts";

export const dynamic = "force-dynamic";

// Freio simples contra abuso (por IP). Vale por instância do servidor.
const hits = new Map<string, { n: number; until: number }>();
const LIMIT = 8;
const WINDOW_MS = 10 * 60_000;

const UUID = /^[0-9a-f-]{36}$/i;

/** Cadastro público do "Avise-me quando chegar". */
export const POST = (req: Request) => handle(async () => {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const now = Date.now();
  const h = hits.get(ip);
  if (h && h.until > now && h.n >= LIMIT) return json({ error: "Muitos pedidos seguidos. Tente de novo em alguns minutos." }, 429);
  hits.set(ip, h && h.until > now ? { n: h.n + 1, until: h.until } : { n: 1, until: now + WINDOW_MS });

  const body = await readJson(req);
  const productId = typeof body.productId === "string" ? body.productId : "";
  const email = typeof body.email === "string" ? body.email : "";
  if (!UUID.test(productId)) return json({ error: "Produto inválido." }, 400);
  const result = await createStockAlert({ productId, email });
  if (result === "invalid_email") return json({ error: "Informe um e-mail válido." }, 400);
  if (result === "not_found") return json({ error: "Produto não encontrado." }, 404);
  if (result === "in_stock") return json({ error: "Este produto já está disponível. Atualize a página." }, 409);
  return json({ ok: true, message: "Pronto! Avisamos por e-mail quando voltar ao estoque." });
});
