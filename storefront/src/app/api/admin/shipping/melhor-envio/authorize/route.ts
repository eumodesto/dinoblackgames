import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/server/api";
import { getMeStored, ME_BASE, ME_SCOPES } from "@/lib/server/melhor-envio";
import { CALLBACK_PATH, publicOrigin, SETTINGS_PATH, STATE_COOKIE } from "../oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Leva o administrador à tela de autorização do Melhor Envio (OAuth2, só escopos de cotação). */
export async function GET(req: Request) {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const origin = publicOrigin(req);
  const s = await getMeStored();
  if (!s.clientId || !s.clientSecret) {
    return NextResponse.redirect(`${origin}${SETTINGS_PATH}?me=${encodeURIComponent("Salve o Client ID e o Secret antes de conectar.")}`);
  }
  const state = randomBytes(16).toString("hex");
  const url = new URL(`${ME_BASE[s.environment]}/oauth/authorize`);
  url.searchParams.set("client_id", s.clientId);
  url.searchParams.set("redirect_uri", `${origin}${CALLBACK_PATH}`);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  url.searchParams.set("scope", ME_SCOPES);
  const res = NextResponse.redirect(url.toString());
  res.cookies.set(STATE_COOKIE, state, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/admin/shipping", maxAge: 600 });
  return res;
}
