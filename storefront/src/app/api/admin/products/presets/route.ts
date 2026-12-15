import { handle, json, readJson, requireAdminSession, handleCatalogWrite } from "@/lib/server/api";
import { getSql } from "@/lib/server/sql";
import { optionTypesSupported } from "@/lib/server/variant-support";
import { emptyPresets, isDisplay, isHex, presetByCode, type OptionValueDef, type SavedPresets } from "@/lib/variant-options";

// Opções salvas pelo admin para reaproveitar em outros produtos (store_settings.variant_presets):
//   values: valores extras de um tipo pronto (ex.: "12 GB" em Memória RAM);
//   types:  tipos personalizados (ex.: "Desbloqueio" com HEN/CFW, exibido como radio).
const KEY = "variant_presets";
const text = (v: unknown, max = 80) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function cleanValues(raw: unknown): OptionValueDef[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((v) => {
    const obj = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
    const label = text(obj ? obj.label : v);
    if (!label || seen.has(label.toLowerCase())) return [];
    seen.add(label.toLowerCase());
    const out: OptionValueDef = { label };
    if (obj && isHex(obj.swatch)) out.swatch = String(obj.swatch).toLowerCase();
    if (obj && Number(obj.price) > 0) out.price = Math.round(Number(obj.price) * 100) / 100;
    return [out];
  }).slice(0, 60);
}

function normalize(raw: unknown): SavedPresets {
  const base = emptyPresets();
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;
  const values = r.values && typeof r.values === "object" ? (r.values as Record<string, unknown>) : {};
  for (const [code, list] of Object.entries(values)) base.values[code] = cleanValues(list);
  base.types = (Array.isArray(r.types) ? r.types : []).flatMap((t) => {
    const o = (t ?? {}) as Record<string, unknown>;
    const code = text(o.code, 60); const name = text(o.name, 60);
    if (!code || !name) return [];
    return [{ code, name, display: isDisplay(o.display) ? o.display : "buttons", values: cleanValues(o.values) }];
  }).slice(0, 60);
  return base;
}

async function load(): Promise<SavedPresets> {
  const sql = await getSql();
  const rows = await sql.query<{ value: unknown }>("select value from store_settings where key = $1 limit 1", [KEY]);
  return normalize(rows[0]?.value);
}

export async function GET() {
  return handle(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    if (!(await optionTypesSupported())) return json({ presets: emptyPresets(), supported: false });
    return json({ presets: await load(), supported: true });
  });
}

/**
 * Salva um tipo de variação para os próximos produtos. Tipo pronto (Cor, Memória RAM…): junta os valores novos aos
 * já salvos. Tipo personalizado: cria ou substitui pelo código. Corpo: { code, name, display, values, remove? }.
 */
export async function POST(req: Request) {
  return handleCatalogWrite(async () => {
    const unauthorized = await requireAdminSession();
    if (unauthorized) return unauthorized;
    if (!(await optionTypesSupported())) return json({ error: "Atualize o banco (migration 20261127000021) para salvar opções." }, 409);
    const body = await readJson(req);
    const code = text(body.code, 60);
    const name = text(body.name, 60);
    if (!code || !name) return json({ error: "Informe o nome da variação." }, 400);
    const values = cleanValues(body.values);
    const current = await load();

    if (presetByCode(code)) {
      const builtIn = new Set((presetByCode(code)?.suggestions ?? []).map((s) => s.toLowerCase()));
      const merged = new Map((current.values[code] ?? []).map((v) => [v.label.toLowerCase(), v]));
      for (const v of values) if (!builtIn.has(v.label.toLowerCase())) merged.set(v.label.toLowerCase(), v);
      if (Array.isArray(body.remove)) for (const r of body.remove) merged.delete(text(r).toLowerCase());
      current.values[code] = [...merged.values()];
    } else if (body.remove === true) {
      current.types = current.types.filter((t) => t.code !== code);
    } else {
      const entry = { code, name, display: isDisplay(body.display) ? body.display : "buttons", values };
      const i = current.types.findIndex((t) => t.code === code);
      if (i >= 0) current.types[i] = entry; else current.types.push(entry);
    }

    const sql = await getSql();
    await sql.query(
      "insert into store_settings (key, value, is_public) values ($1, $2::jsonb, false) on conflict (key) do update set value = excluded.value, updated_at = now()",
      [KEY, JSON.stringify(current)],
    );
    return json({ presets: current });
  });
}
