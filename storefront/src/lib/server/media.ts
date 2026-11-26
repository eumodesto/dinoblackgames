import "server-only";
import { env } from "./env";
import { getSql } from "./sql";

export const MEDIA_ORIGINS = ["produto", "categoria", "destaque", "banner", "galeria", "outro"] as const;
export type MediaOrigin = (typeof MEDIA_ORIGINS)[number];
export const isMediaOrigin = (v: unknown): v is MediaOrigin => typeof v === "string" && (MEDIA_ORIGINS as readonly string[]).includes(v);

export type MediaAsset = {
  id: string; url: string; path: string; name: string; alt: string; origin: MediaOrigin;
  width: number | null; height: number | null; bytes: number | null; createdAt: string; inUse: boolean;
};

export const publicMediaUrl = (bucket: string, path: string) => `${env.supabaseUrl}/storage/v1/object/public/${bucket}/${path}`;

/**
 * Onde uma imagem pode estar em uso: tabelas com link de imagem e as configurações (destaques, banners salvos em JSON).
 * Arquivo do Storage casa pelo fim do endereço (bucket/caminho); link externo casa pelo endereço inteiro.
 */
const MATCH = "(case when m.external_url is not null then m.external_url else '%/' || m.bucket || '/' || m.path end)";
const USAGE_SQL = `(
  exists (select 1 from product_media pm where pm.url like ${MATCH})
  or exists (select 1 from product_variants pv where pv.image_url like ${MATCH})
  or exists (select 1 from categories c where c.image_url like ${MATCH})
  or exists (select 1 from product_highlights h where h.image_url like ${MATCH})
  or exists (select 1 from banners b where b.image_url like ${MATCH} or b.image_mobile_url like ${MATCH})
  or exists (select 1 from store_settings s where s.value::text like ${MATCH} || '%')
)`;

/** Sincroniza com o que o site usa hoje (no máximo a cada 5 min por instância). Nunca apaga nada. */
let lastSync = 0;
export async function syncMedia(force = false): Promise<number> {
  if (!force && Date.now() - lastSync < 5 * 60_000) return 0;
  lastSync = Date.now();
  try {
    const sql = await getSql();
    const [row] = await sql.query<{ added: number }>("select sync_media_assets() as added");
    return Number(row?.added ?? 0);
  } catch (e) {
    lastSync = 0;
    console.error("[media] sincronização:", e instanceof Error ? e.message : e);
    return 0;
  }
}

/** Registra uma imagem enviada pelo painel. Falha aqui não derruba o upload (o arquivo já está salvo). */
export async function recordMedia(input: { bucket: string; path: string; name: string; alt: string; origin: MediaOrigin; mimeType: string; width: number; height: number; bytes: number; uploadedBy?: string | null }) {
  try {
    const sql = await getSql();
    await sql.query(
      `insert into media_assets (bucket, path, name, alt, origin, mime_type, width, height, bytes, uploaded_by)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::uuid) on conflict (bucket, path) do nothing`,
      [input.bucket, input.path, input.name, input.alt, input.origin, input.mimeType, input.width, input.height, input.bytes, input.uploadedBy ?? null],
    );
  } catch (e) {
    console.error("[media] não registrou na galeria:", e instanceof Error ? e.message : e);
  }
}

type Row = { id: string; bucket: string | null; path: string | null; external_url: string | null; name: string; alt: string; origin: MediaOrigin; width: number | null; height: number | null; bytes: string | number | null; created_at: string | Date; in_use: boolean };

const toAsset = (r: Row): MediaAsset => ({
  id: r.id, url: r.external_url ?? publicMediaUrl(r.bucket ?? "", r.path ?? ""), path: r.path ?? r.external_url ?? "", name: r.name, alt: r.alt, origin: r.origin,
  width: r.width, height: r.height, bytes: r.bytes == null ? null : Number(r.bytes), createdAt: new Date(r.created_at).toISOString(), inUse: r.in_use,
});

export async function listMedia(opts: { q?: string; origin?: MediaOrigin | null; usage?: "all" | "used" | "unused"; page?: number; perPage?: number }) {
  const perPage = Math.min(Math.max(opts.perPage ?? 48, 12), 96);
  const page = Math.max(opts.page ?? 1, 1);
  const sql = await getSql();
  const params: unknown[] = [];
  const where: string[] = [];
  if (opts.q?.trim()) { params.push(`%${opts.q.trim().toLowerCase()}%`); where.push(`(lower(m.name) like $${params.length} or lower(coalesce(m.path, m.external_url)) like $${params.length} or lower(m.alt) like $${params.length})`); }
  if (opts.origin) { params.push(opts.origin); where.push(`m.origin = $${params.length}`); }
  const usage = USAGE_SQL;
  if (opts.usage === "used") where.push(usage);
  if (opts.usage === "unused") where.push(`not ${usage}`);
  const filter = where.length ? `where ${where.join(" and ")}` : "";
  const [{ total }] = await sql.query<{ total: string | number }>(`select count(*) as total from media_assets m ${filter}`, params);
  const rows = await sql.query<Row>(
    `select m.id, m.bucket, m.path, m.external_url, m.name, m.alt, m.origin, m.width, m.height, m.bytes, m.created_at, ${usage} as in_use
     from media_assets m ${filter} order by m.created_at desc, m.id limit ${perPage} offset ${(page - 1) * perPage}`,
    params,
  );
  return { items: rows.map(toAsset), total: Number(total), page, perPage };
}

export async function updateMediaAlt(id: string, alt: string) {
  const sql = await getSql();
  const rows = await sql.query<{ id: string }>("update media_assets set alt = $2 where id = $1::uuid returning id", [id, alt.slice(0, 300)]);
  return rows.length > 0;
}

/** Exclui da galeria e do Storage, mas só se a imagem não estiver em uso em nenhum lugar do site. */
export async function deleteMedia(id: string): Promise<"deleted" | "in_use" | "not_found" | "storage_error"> {
  const sql = await getSql();
  const [row] = await sql.query<{ bucket: string | null; path: string | null; in_use: boolean }>(
    `select m.bucket, m.path, ${USAGE_SQL} as in_use from media_assets m where m.id = $1::uuid`,
    [id],
  );
  if (!row) return "not_found";
  if (row.in_use) return "in_use";
  // Link externo: só sai da galeria (o arquivo não é nosso).
  if (!row.bucket || !row.path) {
    await sql.query("delete from media_assets where id = $1::uuid", [id]);
    return "deleted";
  }
  const res = await fetch(`${env.supabaseUrl}/storage/v1/object/${row.bucket}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${env.supabaseServiceKey}`, apikey: env.supabaseServiceKey, "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: [row.path] }),
  });
  if (!res.ok) {
    console.error("[media] storage delete:", res.status, (await res.text()).slice(0, 200));
    return "storage_error";
  }
  await sql.query("delete from media_assets where id = $1::uuid", [id]);
  return "deleted";
}
