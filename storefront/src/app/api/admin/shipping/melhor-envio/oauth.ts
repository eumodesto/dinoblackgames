import "server-only";

export const STATE_COOKIE = "me_oauth_state";
export const CALLBACK_PATH = "/api/admin/shipping/melhor-envio/callback";
export const SETTINGS_PATH = "/admin/configuracoes/integracoes/frete";

/** Origem do painel que iniciou a conexão (o callback cadastrado no app do Melhor Envio precisa ser este endereço). */
export function publicOrigin(req: Request) {
  return new URL(req.url).origin;
}
