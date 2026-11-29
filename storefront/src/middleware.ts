import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, accessOf, readSession } from "@/lib/admin-auth";
import { canAccess } from "@/lib/admin-permissions";
import { CUSTOMER_ACCESS_COOKIE, CUSTOMER_COOKIE_MAX_AGE, CUSTOMER_REFRESH_COOKIE } from "@/lib/customer-cookies";

/** Segundos até o token do cliente vencer (lê o "exp" do JWT sem validar; quem valida é o Supabase). */
function secondsLeft(token: string | undefined): number {
  if (!token) return -1;
  try {
    const part = token.split(".")[1] ?? "";
    const payload = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=")));
    return typeof payload.exp === "number" ? payload.exp - Date.now() / 1000 : -1;
  } catch {
    return -1;
  }
}

/**
 * Área do cliente (/conta): o token do Supabase dura 1 hora. Aqui ele é renovado com o refresh token antes de vencer,
 * e os cookies novos valem já nesta requisição. Sem sessão, a página vai para o login e a API responde 401.
 */
async function customerArea(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const isApi = path.startsWith("/api/");
  const access = req.cookies.get(CUSTOMER_ACCESS_COOKIE)?.value;
  const refresh = req.cookies.get(CUSTOMER_REFRESH_COOKIE)?.value;
  const noStore = (res: NextResponse) => { res.headers.set("Cache-Control", "no-store"); res.headers.set("X-Robots-Tag", "noindex, nofollow"); return res; };

  if (secondsLeft(access) > 60) return noStore(NextResponse.next());

  const url = process.env.SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (refresh && url && key) {
    try {
      const r = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: { apikey: key, "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refresh }),
        cache: "no-store",
      });
      const data = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string };
      if (r.ok && data.access_token && data.refresh_token) {
        req.cookies.set(CUSTOMER_ACCESS_COOKIE, data.access_token);
        req.cookies.set(CUSTOMER_REFRESH_COOKIE, data.refresh_token);
        const res = NextResponse.next({ request: { headers: req.headers } });
        const options = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: CUSTOMER_COOKIE_MAX_AGE };
        res.cookies.set(CUSTOMER_ACCESS_COOKIE, data.access_token, options);
        res.cookies.set(CUSTOMER_REFRESH_COOKIE, data.refresh_token, options);
        return noStore(res);
      }
    } catch {
      // Supabase fora do ar: segue para o login abaixo
    }
  }

  if (isApi) return NextResponse.json({ error: "Entre na sua conta para continuar." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const login = req.nextUrl.clone();
  login.pathname = "/minhaconta";
  login.search = `?next=${encodeURIComponent(path + req.nextUrl.search)}`;
  const res = NextResponse.redirect(login);
  res.cookies.delete(CUSTOMER_ACCESS_COOKIE);
  res.cookies.delete(CUSTOMER_REFRESH_COOKIE);
  return res;
}

// Protege /admin e /api/admin: sem sessão válida vai para o login; com sessão, só entra no que o perfil permite.
const OPEN = new Set(["/api/admin/login", "/api/admin/logout"]);

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  // Área do cliente e checkout (a compra exige conta): renova a sessão ou leva ao login, voltando depois para cá.
  if (path === "/conta" || path.startsWith("/conta/") || path.startsWith("/api/account/orders") || path === "/checkout" || path === "/api/checkout/order") return customerArea(req);
  if (OPEN.has(path)) return NextResponse.next();
  const isApi = path.startsWith("/api/");
  const session = await readSession(req.cookies.get(ADMIN_COOKIE)?.value);

  const deny = (status: 401 | 403, message: string, redirect: string) => {
    if (isApi) return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
    const url = req.nextUrl.clone();
    url.pathname = redirect;
    url.search = redirect === "/admin-login" ? `?next=${encodeURIComponent(path)}` : redirect === "/admin" ? "?negado=1" : "";
    return NextResponse.redirect(url);
  };

  if (!session) return deny(401, "Não autorizado.", "/admin-login");
  // Primeiro acesso com senha provisória: só a troca de senha está liberada.
  if (session.kind === "staff" && session.mc && path !== "/admin/minha-conta" && path !== "/api/admin/password") {
    return deny(403, "Troque a senha provisória para continuar.", "/admin/minha-conta");
  }
  if (!canAccess(accessOf(session), path)) return deny(403, "Seu perfil não tem acesso a esta área.", "/admin");

  const res = NextResponse.next();
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("X-Robots-Tag", "noindex, nofollow");
  return res;
}

export const config = {
  matcher: ["/admin", "/admin/:path*", "/api/admin/:path*", "/conta", "/conta/:path*", "/api/account/orders/:path*", "/checkout", "/api/checkout/order"],
};
