import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { handle, json, readJson } from "@/lib/server/api";
import { getSql } from "@/lib/server/sql";
import { authRequest, saveSession } from "@/lib/server/supabase-auth";
import { sendTransactionalEmail } from "@/lib/server/email";
import { resendAuthReady, signupWithResend } from "@/lib/server/auth-emails";
import { env } from "@/lib/server/env";

async function saveProfile(userId: string, name: string, phone: string, email: string, marketing: boolean) {
  const sql = await getSql();
  await sql.query("update profiles set full_name = $1, phone = $2 where id = $3::uuid", [name, phone || null, userId]);
  if (marketing) await sql.query("insert into consents (user_id, email, channel, purpose, granted, source) values ($1::uuid, $2, 'email'::consent_channel, 'marketing'::consent_purpose, true, 'cadastro')", [userId, email]);
}

export async function POST(req: Request) {
  return handle(async () => {
    const limited = await rateLimit("signup", [clientIp(req)], "Muitos cadastros seguidos deste endereço. Aguarde e tente de novo.");
    if (limited) return limited;
    const body = await readJson(req);
    const email = String(body.email ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    const name = String(body.name ?? "").trim();
    const phone = String(body.phone ?? "").trim();
    if (!name || !email || password.length < 8) return json({ error: "Informe nome, e-mail e uma senha de pelo menos 8 caracteres." }, 400);
    if (name.split(/\s+/).length < 2) return json({ error: "Informe nome e sobrenome." }, 400);
    const phoneDigits = phone.replace(/\D/g, "");
    if (phoneDigits.length < 10 || phoneDigits.length > 11) return json({ error: "Informe um celular válido com DDD." }, 400);
    if (password !== String(body.confirm ?? "")) return json({ error: "As senhas não conferem." }, 400);
    // Depois de confirmar o e-mail, volta para o login com o aviso de conta ativa (e, se veio da compra, segue para o checkout).
    const next = body.next === "/checkout" ? "/checkout" : "";
    const redirectTo = `${env.siteUrl || "http://localhost:3110"}/minhaconta?confirmado=1${next ? `&next=${encodeURIComponent(next)}` : ""}`;

    // Confirmação pelo Resend (visual da loja). O Supabase só cria o usuário e gera o link.
    if (await resendAuthReady("confirm_signup")) {
      const result = await signupWithResend({ email, password, name, phone, redirectTo });
      if ("error" in result) return json({ error: result.error }, result.status);
      if (result.userId) await saveProfile(result.userId, name, phone, email, body.marketing === true);
      return json({ ok: true, needsConfirmation: true, email });
    }

    const session = await authRequest(`signup?redirect_to=${encodeURIComponent(redirectTo)}`, { email, password, data: { full_name: name, phone } });
    if (session.user?.id) {
      await saveProfile(session.user.id, name, phone, email, body.marketing === true);
      // O cadastro não deve falhar se o provedor de e-mail estiver pendente ou indisponível.
      void sendTransactionalEmail({ to: email, template: "account_created", variables: { name } }).catch((error) => {
        console.error("[account] cadastro criado, mas e-mail de boas-vindas não foi enviado:", error instanceof Error ? error.message : error);
      });
    }
    // Só entra logado se a conta já vier confirmada; senão espera o clique no link do e-mail.
    const confirmed = Boolean((session.user as { email_confirmed_at?: string | null } | undefined)?.email_confirmed_at);
    if (confirmed) await saveSession(session);
    return json({ ok: true, needsConfirmation: !confirmed || !session.access_token, email });
  });
}
