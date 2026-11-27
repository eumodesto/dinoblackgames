/**
 * Textos vindos do WooCommerce (nomes, alt de imagens) chegam com entidades HTML, como `&#x2122;` no lugar de ™.
 * Os importadores decodificam antes de gravar; a listagem ainda decodifica na exibição por segurança.
 * `&amp;` fica por último para não decodificar duas vezes (`&amp;#x2122;` vira `&#x2122;`, não ™).
 */
const NAMED: Record<string, string> = { quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", reg: "®", trade: "™", copy: "©", ndash: "–", mdash: "—", hellip: "…" };

export function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (m, hex: string) => safeChar(parseInt(hex, 16), m))
    .replace(/&#(\d+);/g, (m, dec: string) => safeChar(Number(dec), m))
    .replace(/&([a-z]+);/gi, (m, n: string) => NAMED[n.toLowerCase()] ?? m)
    .replace(/&amp;/gi, "&");
}

function safeChar(code: number, original: string) {
  return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : original;
}
