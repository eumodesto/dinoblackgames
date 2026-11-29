import "server-only";
import { cookies } from "next/headers";
import { CUSTOMER_ACCESS_COOKIE as ACCESS, CUSTOMER_COOKIE_MAX_AGE, CUSTOMER_REFRESH_COOKIE as REFRESH } from "@/lib/customer-cookies";
import { env } from "./env";

type AuthSession = { access_token?: string; refresh_token?: string; user?: { id: string; email?: string; user_metadata?: Record<string, unknown> } };

function headers() { return { apikey: env.supabaseAnonKey, "Content-Type": "application/json" }; }

export async function authRequest(path: string, body: Record<string, unknown>) {
  if (!env.supabaseUrl || !env.supabaseAnonKey) throw new Error("Autenticação Supabase não configurada.");
  const response = await fetch(`${env.supabaseUrl}/auth/v1/${path}`, { method: "POST", headers: headers(), body: JSON.stringify(body), cache: "no-store" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof data.msg === "string" ? data.msg : typeof data.error_description === "string" ? data.error_description : "Não foi possível concluir a operação.";
    throw Object.assign(new Error(message), { status: response.status });
  }
  return data as AuthSession & Record<string, unknown>;
}

export async function saveSession(session: AuthSession) {
  const jar = await cookies();
  const options = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", maxAge: CUSTOMER_COOKIE_MAX_AGE };
  if (session.access_token) jar.set(ACCESS, session.access_token, options);
  if (session.refresh_token) jar.set(REFRESH, session.refresh_token, options);
}

export async function clearSession() { const jar = await cookies(); jar.delete(ACCESS); jar.delete(REFRESH); }
export async function currentAccessToken() { return (await cookies()).get(ACCESS)?.value ?? ""; }

export async function currentUser() {
  const token = await currentAccessToken();
  if (!token || !env.supabaseUrl || !env.supabaseAnonKey) return null;
  const response = await fetch(`${env.supabaseUrl}/auth/v1/user`, { headers: { ...headers(), Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!response.ok) return null;
  return response.json() as Promise<{ id: string; email?: string; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> }>;
}

/**
 * Usuário da sessão, renovando o token vencido com o refresh token (o acesso dura 1 hora; o refresh, 30 dias).
 * Usado fora da área do cliente (cabeçalho), onde o middleware não renova a sessão.
 */
export async function currentUserRefreshing() {
  const user = await currentUser();
  if (user) return user;
  const refresh = (await cookies()).get(REFRESH)?.value;
  if (!refresh) return null;
  try {
    const session = await authRequest("token?grant_type=refresh_token", { refresh_token: refresh });
    if (!session.access_token) return null;
    await saveSession(session);
    const response = await fetch(`${env.supabaseUrl}/auth/v1/user`, { headers: { ...headers(), Authorization: `Bearer ${session.access_token}` }, cache: "no-store" });
    if (!response.ok) return null;
    return response.json() as Promise<{ id: string; email?: string; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> }>;
  } catch {
    // Refresh vencido ou revogado: limpa para não tentar de novo a cada página.
    await clearSession();
    return null;
  }
}
