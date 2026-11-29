import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { handle, json, readJson } from "@/lib/server/api";
import { authRequest, saveSession } from "@/lib/server/supabase-auth";

export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson(req);
    const email = String(body.email ?? "").trim().toLowerCase();
    const ip = clientIp(req);
    const limited = (await rateLimit("loginIp", [ip])) ?? (await rateLimit("login", [ip, email], "Muitas tentativas de login. Aguarde alguns minutos ou use \"Esqueci minha senha\"."));
    if (limited) return limited;
    let session;
    try {
      session = await authRequest("token?grant_type=password", { email, password: String(body.password ?? "") });
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (/not confirmed/i.test(message)) return json({ error: "Seu e-mail ainda não foi confirmado. Abra o link que enviamos no cadastro para ativar a conta (veja também o spam).", unconfirmed: true }, 403);
      if (/invalid login credentials/i.test(message)) return json({ error: "E-mail ou senha incorretos." }, 400);
      throw error;
    }
    // A conta só vale depois de confirmar o e-mail (mesmo se o Supabase aceitar o login sem confirmação).
    if (!(session.user as { email_confirmed_at?: string | null } | undefined)?.email_confirmed_at) {
      return json({ error: "Seu e-mail ainda não foi confirmado. Abra o link que enviamos no cadastro para ativar a conta (veja também o spam).", unconfirmed: true }, 403);
    }
    await saveSession(session);
    return json({ ok: true, user: session.user ? { id: session.user.id, email: session.user.email } : null });
  });
}
