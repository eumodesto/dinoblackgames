import "server-only";
import { NextResponse } from "next/server";
import { currentAdmin } from "./admin-users";
import { CheckoutError } from "./checkout";
import { DbNotConfiguredError } from "./sql";
import { catalogChanged } from "./catalog-cache";

export const noStore = { "Cache-Control": "no-store" };

export async function requireAdminSession(): Promise<Response | null> {
  // Acesso principal ou usuário cadastrado ativo (conferido no banco). O que cada perfil pode abrir é decidido no middleware.
  if (await currentAdmin()) return null;
  return json({ error: "Não autorizado." }, 401);
}

/** Só Super Admin (e o acesso principal): cadastro de usuários. */
export async function requireSuperAdmin(): Promise<{ response: Response } | { uid: string | null }> {
  const admin = await currentAdmin();
  if (!admin) return { response: json({ error: "Não autorizado." }, 401) };
  if (admin.access !== "all") return { response: json({ error: "Só o Super Admin gerencia usuários." }, 403) };
  return { uid: admin.uid };
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noStore });
}

/** Padroniza erros das rotas: mensagem segura para o cliente, detalhes só no log do servidor. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof CheckoutError) return json({ error: e.message }, e.status);
    if (e instanceof DbNotConfiguredError) {
      return json({ error: "O checkout ainda não está ativo neste ambiente.", code: "not_configured" }, 503);
    }
    console.error("[api] erro inesperado:", e instanceof Error ? e.stack ?? e.message : e);
    return json({ error: "Erro inesperado. Tente novamente em instantes." }, 500);
  }
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    throw new CheckoutError("Requisição inválida.");
  }
}

/**
 * `handle` para escritas do painel que mudam o que a loja mostra (produto, categoria, mídia, etiqueta, preferências de
 * pagamento...). Se a resposta for de sucesso, renova o cache da vitrine na hora.
 */
export async function handleCatalogWrite(fn: () => Promise<Response>): Promise<Response> {
  const response = await handle(fn);
  if (response.ok) catalogChanged();
  return response;
}
