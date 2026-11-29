import "server-only";
import { getEmailTemplates, resendConfigured, sendTransactionalEmail } from "./email";
import { env } from "./env";

/**
 * E-mails de conta (confirmar cadastro e redefinir senha) pelo Resend, com o visual da loja.
 * O Supabase só gera o link (admin/generate_link não envia nada); quem envia é a loja.
 * Sem Resend, chave de serviço ou com o template desligado, quem chama usa o envio padrão do Supabase.
 */
export async function resendAuthReady(template: "confirm_signup" | "password_reset") {
  if (!env.supabaseUrl || !env.supabaseServiceKey) return false;
  if (!(await resendConfigured())) return false;
  return (await getEmailTemplates())[template]?.enabled === true;
}

type LinkResult = { ok: true; actionUrl: string; userId: string | null } | { ok: false; status: number };

async function generateLink(body: Record<string, unknown>): Promise<LinkResult> {
  const response = await fetch(`${env.supabaseUrl}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: { apikey: env.supabaseServiceKey, Authorization: `Bearer ${env.supabaseServiceKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as { action_link?: string; id?: string; properties?: { action_link?: string }; user?: { id?: string } };
  // O link carrega o token: nunca vai para log.
  const actionUrl = data.properties?.action_link ?? data.action_link;
  if (!response.ok || !actionUrl) return { ok: false, status: response.status };
  return { ok: true, actionUrl, userId: data.user?.id ?? data.id ?? null };
}

/** Recuperação de senha. "fallback" = não deu para enviar pelo Resend (quem chama usa o envio do Supabase). */
export async function sendPasswordReset(email: string, redirectTo: string): Promise<"sent" | "no_user" | "fallback"> {
  const link = await generateLink({ type: "recovery", email, redirect_to: redirectTo });
  if (!link.ok) return link.status === 404 || link.status === 422 ? "no_user" : "fallback";
  const result = await sendTransactionalEmail({ to: email, template: "password_reset", variables: { action_url: link.actionUrl } });
  return result.sent ? "sent" : "fallback";
}

/**
 * Cadastro com confirmação pelo Resend: cria o usuário (ainda não confirmado) e envia o link.
 * E-mail já cadastrado responde como sucesso, para não revelar quem tem conta.
 */
export async function signupWithResend(input: { email: string; password: string; name: string; phone: string; redirectTo: string }): Promise<{ userId: string | null; sent: boolean } | { error: string; status: number }> {
  const link = await generateLink({ type: "signup", email: input.email, password: input.password, data: { full_name: input.name, phone: input.phone }, redirect_to: input.redirectTo });
  if (!link.ok) {
    if (link.status === 422) return { userId: null, sent: false }; // já cadastrado
    return { error: "Não foi possível criar a conta agora. Tente novamente em instantes.", status: 502 };
  }
  const result = await sendTransactionalEmail({ to: input.email, template: "confirm_signup", variables: { name: input.name, action_url: link.actionUrl } });
  return { userId: link.userId, sent: result.sent };
}

/**
 * Reenvio do link de confirmação para uma conta que ainda não confirmou o e-mail.
 * Usa um link de acesso (magiclink): abrir o link também confirma o e-mail. Só é chamado para conta existente e
 * não confirmada (o generate_link de magiclink criaria a conta se o e-mail não existisse).
 */
export async function resendSignupConfirmation(input: { email: string; name: string; redirectTo: string }): Promise<boolean> {
  const link = await generateLink({ type: "magiclink", email: input.email, redirect_to: input.redirectTo });
  if (!link.ok) return false;
  const result = await sendTransactionalEmail({ to: input.email, template: "confirm_signup", variables: { name: input.name, action_url: link.actionUrl } });
  return result.sent;
}
