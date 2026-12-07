/**
 * Link curto do produto: https://dinoblackgames.com.br/p/<código>, onde o código são os 10 primeiros caracteres
 * do id (uuid sem hífens). Não depende do slug nem do SKU, que podem mudar: o link divulgado continua valendo.
 * Sempre no domínio da loja (também no ambiente local), para poder ser divulgado em qualquer lugar.
 */
export const SHORT_LINK_MAX = 75;
export const SHORT_CODE_LENGTH = 10;
export const STORE_ORIGIN = "https://dinoblackgames.com.br";

export function shortCodeOf(productId: string): string {
  return productId.replace(/-/g, "").toLowerCase().slice(0, SHORT_CODE_LENGTH);
}

export function isShortCode(code: string): boolean {
  return /^[0-9a-f]{6,32}$/.test(code);
}

export function shortLink(productId: string): string {
  return `${STORE_ORIGIN}/p/${shortCodeOf(productId)}`;
}
