import { NextResponse, type NextRequest } from "next/server";
import { requireAdminSession } from "@/lib/server/api";
import { exchangeOauthCode } from "@/lib/server/melhor-envio";
import { CALLBACK_PATH, publicOrigin, SETTINGS_PATH, STATE_COOKIE } from "../oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Retorno do Melhor Envio: confere o state, troca o code pelos tokens (guardados cifrados) e volta ao painel. */
export async function GET(req: NextRequest) {
  const unauthorized = await requireAdminSession();
  if (unauthorized) return unauthorized;
  const origin = publicOrigin(req);
  const back = (message: string, ok = false) => {
    const res = NextResponse.redirect(`${origin}${SETTINGS_PATH}?me=${encodeURIComponent(message)}${ok ? "&ok=1" : ""}`);
    res.cookies.delete({ name: STATE_COOKIE, path: "/api/admin/shipping" });
    return res;
  };

  const params = req.nextUrl.searchParams;
  if (params.get("error")) return back(`O Melhor Envio não autorizou: ${params.get("error_description") ?? params.get("error")}`.slice(0, 200));
  const state = params.get("state");
  if (!state || state !== req.cookies.get(STATE_COOKIE)?.value) return back("Autorização expirada ou inválida. Tente conectar de novo.");
  const code = params.get("code");
  if (!code) return back("O Melhor Envio não devolveu o código de autorização.");

  try {
    await exchangeOauthCode(code, `${origin}${CALLBACK_PATH}`);
    return back("Conta do Melhor Envio conectada. Faça um teste de conexão.", true);
  } catch (e) {
    console.error("[melhor-envio] troca do code falhou:", e instanceof Error ? e.message : e);
    return back(`Não foi possível concluir a conexão: ${e instanceof Error ? e.message : "erro"}`.slice(0, 200));
  }
}
