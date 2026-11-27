import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { handle, json, readJson } from "@/lib/server/api";
import { authRequest } from "@/lib/server/supabase-auth";
import { resendAuthReady, sendPasswordReset } from "@/lib/server/auth-emails";
import { env } from "@/lib/server/env";

export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson(req);
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!email) return json({ error: "Informe um e-mail válido." }, 400);
    const limited = (await rateLimit("recover", [clientIp(req)])) ?? (await rateLimit("recoverEmail", [email], "Já enviamos alguns links para este e-mail. Confira a caixa de entrada e o spam antes de pedir outro."));
    if (limited) return limited;
    const redirectTo = `${env.siteUrl || "http://localhost:3110"}/minhaconta?aba=recuperar`;
    // Pelo Resend, com o visual da loja; se não der, o Supabase envia o e-mail padrão dele.
    const viaResend = (await resendAuthReady("password_reset")) ? await sendPasswordReset(email, redirectTo).catch(() => "fallback" as const) : "fallback";
    if (viaResend === "fallback") await authRequest("recover", { email, redirect_to: redirectTo });
    // A resposta é a mesma exista ou não a conta.
    return json({ ok: true });
  });
}
