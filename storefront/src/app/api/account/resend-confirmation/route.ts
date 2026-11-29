import { clientIp, rateLimit } from "@/lib/server/rate-limit";
import { handle, json, readJson } from "@/lib/server/api";
import { authRequest } from "@/lib/server/supabase-auth";
import { resendAuthReady, resendSignupConfirmation } from "@/lib/server/auth-emails";
import { getSql } from "@/lib/server/sql";
import { env } from "@/lib/server/env";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** "Reenviar link de confirmação": manda de novo o e-mail que ativa a conta. A resposta é a mesma exista ou não a conta. */
export async function POST(req: Request) {
  return handle(async () => {
    const body = await readJson(req);
    const email = String(body.email ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 200) return json({ error: "Informe um e-mail válido." }, 400);
    const limited =
      (await rateLimit("confirmResend", [clientIp(req)])) ??
      (await rateLimit("confirmResendEmail", [email], "Já enviamos alguns links para este e-mail. Confira a caixa de entrada e o spam antes de pedir outro."));
    if (limited) return limited;

    // Só conta existente e ainda não confirmada recebe o link.
    const sql = await getSql();
    const [user] = await sql.query<{ name: string | null }>(
      "select coalesce(p.full_name, u.raw_user_meta_data ->> 'full_name') as name from auth.users u left join profiles p on p.id = u.id where lower(u.email) = $1 and u.email_confirmed_at is null and u.deleted_at is null limit 1",
      [email],
    );
    if (user) {
      const next = body.next === "/checkout" ? "/checkout" : "";
      const redirectTo = `${env.siteUrl || "http://localhost:3110"}/minhaconta?confirmado=1${next ? `&next=${encodeURIComponent(next)}` : ""}`;
      // Pelo Resend, com o visual da loja; se não der, o Supabase reenvia o e-mail padrão dele.
      const sent = (await resendAuthReady("confirm_signup")) ? await resendSignupConfirmation({ email, name: user.name?.split(" ")[0] || "cliente", redirectTo }).catch(() => false) : false;
      if (!sent) await authRequest(`resend?redirect_to=${encodeURIComponent(redirectTo)}`, { type: "signup", email }).catch((e: unknown) => console.error("[resend-confirmation]", e instanceof Error ? e.message : e));
    }
    return json({ ok: true });
  });
}
