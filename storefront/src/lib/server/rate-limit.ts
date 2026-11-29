import "server-only";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getSql } from "./sql";

/**
 * Limite de requisições por chave (IP, e-mail, cliente) e janela de tempo.
 * Conta no banco (tabela rate_limits, migration 27) para valer entre as instâncias da Vercel; se o banco
 * não responder ou a tabela ainda não existir, conta na memória da instância (melhor que nada).
 */
export type Limit = { limit: number; windowSec: number };

/** Limites por ação. Generosos para o cliente real, curtos para robô. */
export const LIMITS = {
  login: { limit: 10, windowSec: 15 * 60 },
  loginIp: { limit: 30, windowSec: 15 * 60 },
  adminLogin: { limit: 6, windowSec: 10 * 60 },
  signup: { limit: 5, windowSec: 60 * 60 },
  recover: { limit: 5, windowSec: 60 * 60 },
  recoverEmail: { limit: 3, windowSec: 60 * 60 },
  confirmResend: { limit: 5, windowSec: 60 * 60 },
  confirmResendEmail: { limit: 3, windowSec: 60 * 60 },
  order: { limit: 15, windowSec: 10 * 60 },
  pay: { limit: 15, windowSec: 10 * 60 },
  quote: { limit: 60, windowSec: 60 },
  shippingQuote: { limit: 40, windowSec: 60 },
  stockAlert: { limit: 8, windowSec: 10 * 60 },
  accountRequest: { limit: 10, windowSec: 60 * 60 },
  accountUpdate: { limit: 20, windowSec: 60 * 60 },
} satisfies Record<string, Limit>;

/** IP do visitante. Na Vercel, x-real-ip e o primeiro x-forwarded-for vêm da própria plataforma. */
export function clientIp(req: Request): string {
  return req.headers.get("x-real-ip")?.trim() || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

function keyOf(action: string, parts: string[]) {
  return createHash("sha256").update(`${action}|${parts.map((p) => p.toLowerCase()).join("|")}`).digest("hex").slice(0, 40);
}

const memory = new Map<string, { n: number; until: number }>();

function countInMemory(key: string, { limit, windowSec }: Limit) {
  const now = Date.now();
  const h = memory.get(key);
  const next = h && h.until > now ? { n: h.n + 1, until: h.until } : { n: 1, until: now + windowSec * 1000 };
  memory.set(key, next);
  if (memory.size > 5000) for (const [k, v] of memory) if (v.until <= now) memory.delete(k);
  return { count: next.n, resetAt: next.until, limit };
}

async function count(key: string, rule: Limit) {
  try {
    const sql = await getSql();
    const [row] = await sql.query<{ count: number; window_start: string | Date }>(
      `insert into rate_limits (key, window_start, count) values ($1, now(), 1)
       on conflict (key) do update set
         count = case when rate_limits.window_start < now() - make_interval(secs => $2) then 1 else rate_limits.count + 1 end,
         window_start = case when rate_limits.window_start < now() - make_interval(secs => $2) then now() else rate_limits.window_start end
       returning count, window_start`,
      [key, rule.windowSec],
    );
    // Faxina ocasional dos contadores vencidos.
    if (Math.random() < 0.01) void sql.query("delete from rate_limits where window_start < now() - interval '1 day'").catch(() => undefined);
    return { count: Number(row.count), resetAt: new Date(row.window_start).getTime() + rule.windowSec * 1000, limit: rule.limit };
  } catch {
    return countInMemory(key, rule);
  }
}

/**
 * Conta uma tentativa. Passou do limite: devolve a resposta 429 pronta (com Retry-After); senão, null.
 * `parts` identifica quem (ex.: IP, e-mail); vira hash, nada é guardado em texto.
 */
export async function rateLimit(action: keyof typeof LIMITS, parts: string[], message = "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo."): Promise<Response | null> {
  const rule = LIMITS[action];
  const key = keyOf(action, parts);
  const r = await count(key, rule);
  if (r.count <= r.limit) return null;
  const retry = Math.max(1, Math.ceil((r.resetAt - Date.now()) / 1000));
  return NextResponse.json({ error: message, code: "rate_limited" }, { status: 429, headers: { "Retry-After": String(retry), "Cache-Control": "no-store" } });
}

/** Só confere se já passou do limite, sem contar (para o login do painel, que conta só as falhas). */
export async function isLimited(action: keyof typeof LIMITS, parts: string[]): Promise<boolean> {
  const rule = LIMITS[action];
  const key = keyOf(action, parts);
  try {
    const sql = await getSql();
    const [row] = await sql.query<{ count: number }>(
      "select count from rate_limits where key = $1 and window_start >= now() - make_interval(secs => $2)",
      [key, rule.windowSec],
    );
    return Number(row?.count ?? 0) >= rule.limit;
  } catch {
    const h = memory.get(key);
    return Boolean(h && h.until > Date.now() && h.n >= rule.limit);
  }
}

/** Conta uma falha (login do painel). */
export async function hit(action: keyof typeof LIMITS, parts: string[]): Promise<void> {
  const rule = LIMITS[action];
  const key = keyOf(action, parts);
  await count(key, rule);
}

/** Zera depois de um login certo. */
export async function clearLimit(action: keyof typeof LIMITS, parts: string[]): Promise<void> {
  const key = keyOf(action, parts);
  memory.delete(key);
  try {
    const sql = await getSql();
    await sql.query("delete from rate_limits where key = $1", [key]);
  } catch {
    // sem banco: a memória já foi limpa
  }
}
