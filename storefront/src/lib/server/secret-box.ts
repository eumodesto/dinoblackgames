import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

/**
 * Cofre para segredos digitados no painel (ex.: chave do Resend). O valor vai para o banco cifrado com AES-256-GCM;
 * a chave de cifra fica fora do banco: SETTINGS_ENCRYPTION_KEY, ou derivada da SUPABASE_SERVICE_ROLE_KEY.
 * Se a chave de cifra mudar, o segredo salvo deixa de abrir e precisa ser digitado de novo no painel.
 */
const cipherBase = () => process.env.SETTINGS_ENCRYPTION_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";

/** O servidor tem como cifrar segredos? (sem isso o painel não aceita salvar chaves) */
export const canSealSecrets = () => Boolean(cipherBase());

function cipherKey(): Buffer {
  const base = cipherBase();
  if (!base) throw new Error("Sem chave de cifra: defina SETTINGS_ENCRYPTION_KEY ou SUPABASE_SERVICE_ROLE_KEY.");
  return Buffer.from(hkdfSync("sha256", base, "dinoblack-settings", "secret-box-v1", 32));
}

export function sealSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", cipherKey(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), data.toString("base64")].join(":");
}

/** Abre o segredo; devolve null se estiver corrompido ou cifrado com outra chave. */
export function openSecret(sealed: string): string | null {
  try {
    const [version, iv, tag, data] = sealed.split(":");
    if (version !== "v1" || !iv || !tag || !data) return null;
    const decipher = createDecipheriv("aes-256-gcm", cipherKey(), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** Mostra só o começo e o fim, para o painel saber qual chave está salva. */
export const hintSecret = (value: string) => (value.length > 10 ? `${value.slice(0, 3)}…${value.slice(-4)}` : "…");
