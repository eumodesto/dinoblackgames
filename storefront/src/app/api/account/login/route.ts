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
    const session = await authRequest("token?grant_type=password", { email, password: String(body.password ?? "") });
    await saveSession(session);
    return json({ ok: true, user: session.user ? { id: session.user.id, email: session.user.email } : null });
  });
}
