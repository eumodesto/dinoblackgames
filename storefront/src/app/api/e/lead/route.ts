import { NextResponse } from "next/server";
import { env } from "@/lib/server/env";
import { LEAD_COOKIE, LEAD_COOKIE_MAX_AGE, LEAD_FLAG_COOKIE, isLeadToken, recordLeadClick } from "@/lib/server/stock-alerts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Clique no botão do e-mail "Produto disponível novamente": conta o clique e leva o lead ao produto.
 * O destino é montado aqui a partir do token (o produto do aviso), nunca vem da URL.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = (url.searchParams.get("t") ?? "").slice(0, 64);
  const base = env.siteUrl || url.origin;
  let target: string | null = null;
  try {
    target = await recordLeadClick(token);
  } catch (e) {
    console.error("[lead-click]", e instanceof Error ? e.message : e);
  }
  const res = NextResponse.redirect(target ?? `${base}/loja`, 302);
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Referrer-Policy", "no-referrer");
  if (target && isLeadToken(token)) {
    res.cookies.set(LEAD_COOKIE, token, { path: "/", maxAge: LEAD_COOKIE_MAX_AGE, httpOnly: true, sameSite: "lax", secure: url.protocol === "https:" });
    res.cookies.set(LEAD_FLAG_COOKIE, "1", { path: "/", maxAge: LEAD_COOKIE_MAX_AGE, sameSite: "lax", secure: url.protocol === "https:" });
  }
  return res;
}
