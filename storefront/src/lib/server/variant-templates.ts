import "server-only";
import { CheckoutError } from "./checkout";
import { getSql } from "./sql";
import { mediaOptionSupported, optionTypesSupported, variantExtrasSupported } from "./variant-support";
import { slugify } from "../catalog-normalize";
import { isDisplay, isHex } from "../variant-options";
import { computePrices, installmentsFor, normalizePricing, templateDefault, type TemplateOption, type TemplatePricing, type TemplateVariant, type VariantTemplate } from "../variant-templates";

/*
 * Modelos de variação (tabela variant_templates, migration 20261207000034).
 * O produto copia as opções do modelo (product_options.template_id guarda de onde vieram) e os preços padrão
 * de cada combinação. A variação com preço alterado no produto fica marcada (product_variants.price_custom) e
 * não recebe os preços do modelo quando ele é aplicado de novo.
 */

const g = globalThis as unknown as { __dinoTemplates?: { at: number; value: boolean } };

/** O banco já tem os modelos de variação? O "sim" fica em cache; o "não" é revisto a cada minuto. */
export async function templatesSupported(): Promise<boolean> {
  const cached = g.__dinoTemplates;
  if (cached && (cached.value || Date.now() - cached.at < 60_000)) return cached.value;
  let value = false;
  try {
    const sql = await getSql();
    const rows = await sql.query("select 1 as ok from information_schema.columns where table_schema = 'public' and table_name = 'product_variants' and column_name = 'price_custom' limit 1");
    value = rows.length > 0;
  } catch {
    value = false;
  }
  g.__dinoTemplates = { at: Date.now(), value };
  return value;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (v: unknown, max = 80) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const moneyOrNull = (v: unknown, label: string): number | null => {
  if (v === "" || v == null) return null;
  const n = Number(String(v).replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > 10_000_000) throw new CheckoutError(`${label} inválido.`);
  return Math.round(n * 100) / 100;
};
const sameCombo = (a: Record<string, string>, b: Record<string, string>, codes: string[]) => codes.every((c) => a[c] === b[c]);

/** Valida o modelo vindo do painel: nome, opções (código estável) e preços padrão por combinação. */
export function parseTemplate(body: Record<string, unknown>): { name: string; options: TemplateOption[]; variants: TemplateVariant[]; pricing: TemplatePricing } {
  const name = text(body.name);
  if (!name) throw new CheckoutError("Dê um nome ao modelo (ex.: Play3).");
  const rawOptions = Array.isArray(body.options) ? body.options : [];
  if (rawOptions.length > 30) throw new CheckoutError("Opções demais num modelo (acima de 30).");
  const codes = new Set<string>();
  const options: TemplateOption[] = rawOptions.flatMap((o) => {
    const entry = (o ?? {}) as Record<string, unknown>;
    const optName = text(entry.name, 60);
    if (!optName) return [];
    const code = text(entry.code, 60) || slugify(optName).replace(/-/g, "_");
    if (!code || codes.has(code)) throw new CheckoutError(`A opção "${optName}" aparece duas vezes no modelo.`);
    codes.add(code);
    const display = isDisplay(entry.display) ? entry.display : "buttons";
    const seen = new Set<string>();
    const values = (Array.isArray(entry.values) ? entry.values : []).flatMap((v) => {
      const obj = v && typeof v === "object" ? (v as Record<string, unknown>) : null;
      const label = text(obj ? obj.label : v);
      if (!label || seen.has(label)) return [];
      seen.add(label);
      const price = display === "multiselect" ? moneyOrNull(obj?.price, `Acréscimo de "${label}"`) ?? 0 : 0;
      return [{ label, swatch: obj && isHex(obj.swatch) ? String(obj.swatch).toLowerCase() : null, price }];
    });
    if (values.length === 0) return [];
    if (values.length > 500) throw new CheckoutError(`"${optName}" tem valores demais (acima de 500).`);
    return [{ code, name: optName, display, values }];
  });
  if (options.length === 0) throw new CheckoutError("Adicione pelo menos uma opção com valores ao modelo.");

  const pricing = normalizePricing(body.pricing);
  const combos = options.filter((o) => o.display !== "multiselect");
  const comboCodes = combos.map((o) => o.code);
  const rawVariants = Array.isArray(body.variants) ? body.variants : [];
  if (rawVariants.length > 5000) throw new CheckoutError("Combinações demais num modelo (acima de 5.000).");
  const variants: TemplateVariant[] = [];
  for (const [i, raw] of rawVariants.entries()) {
    const v = (raw ?? {}) as Record<string, unknown>;
    const opts = Object.fromEntries(comboCodes.map((c) => [c, text(((v.options ?? {}) as Record<string, unknown>)[c])]));
    // Só combinações que existem nas opções do modelo.
    if (!combos.every((o) => o.values.some((x) => x.label === opts[o.code]))) continue;
    if (variants.some((x) => sameCombo(x.options, opts, comboCodes))) continue;
    // O preço base é o que o admin digita; venda, riscado e Pix saem das regras (recalculados aqui).
    const base = moneyOrNull(v.base ?? v.compareAt ?? v.price, `Preço base da combinação ${i + 1}`);
    variants.push({ options: opts, base, ...computePrices(base, pricing) });
  }
  return { name, options, variants, pricing };
}

type Row = { id: string; name: string; options: TemplateOption[]; variants: TemplateVariant[]; pricing: unknown; updated_at: string; products: number };

const LIST_SQL = `
  select t.id, t.name, t.options, t.variants, t.pricing, t.updated_at,
    (select count(distinct o.product_id) from product_options o where o.template_id = t.id)::int as products
  from variant_templates t`;

const toTemplate = (r: Row): VariantTemplate => ({ id: r.id, name: r.name, options: r.options ?? [], variants: r.variants ?? [], pricing: normalizePricing(r.pricing), updatedAt: r.updated_at, products: r.products });

export async function listTemplates(): Promise<VariantTemplate[]> {
  const sql = await getSql();
  const rows = await sql.query<Row>(`${LIST_SQL} order by lower(t.name)`);
  return rows.map(toTemplate);
}

export async function getTemplate(id: string): Promise<VariantTemplate | null> {
  if (!UUID.test(id)) return null;
  const sql = await getSql();
  const [row] = await sql.query<Row>(`${LIST_SQL} where t.id = $1::uuid`, [id]);
  return row ? toTemplate(row) : null;
}

/** Produtos que usam o modelo, com quantas variações têm preço personalizado. */
export async function templateProducts(id: string) {
  const sql = await getSql();
  return sql.query<{ id: string; name: string; status: string; sku: string; custom: number; variants: number }>(`
    select p.id, p.name, p.status::text as status, p.sku,
      (select count(*) from product_variants v where v.product_id = p.id and v.is_active and v.price_custom)::int as custom,
      (select count(*) from product_variants v where v.product_id = p.id and v.is_active)::int as variants
    from products p
    where exists (select 1 from product_options o where o.product_id = p.id and o.template_id = $1::uuid)
    order by (p.status = 'published') desc, lower(p.name)`, [id]);
}

export async function createTemplate(body: Record<string, unknown>): Promise<VariantTemplate> {
  const t = parseTemplate(body);
  const sql = await getSql();
  try {
    const [row] = await sql.query<{ id: string }>(
      "insert into variant_templates (name, options, variants, pricing) values ($1, $2::jsonb, $3::jsonb, $4::jsonb) returning id",
      [t.name, JSON.stringify(t.options), JSON.stringify(t.variants), JSON.stringify(t.pricing)]);
    return (await getTemplate(row.id))!;
  } catch (error) {
    if (String((error as { code?: string }).code) === "23505") throw new CheckoutError("Já existe um modelo com esse nome.");
    throw error;
  }
}

export async function updateTemplate(id: string, body: Record<string, unknown>): Promise<VariantTemplate | null> {
  const t = parseTemplate(body);
  const sql = await getSql();
  try {
    const rows = await sql.query<{ id: string }>(
      "update variant_templates set name = $2, options = $3::jsonb, variants = $4::jsonb, pricing = $5::jsonb, updated_at = now() where id = $1::uuid returning id",
      [id, t.name, JSON.stringify(t.options), JSON.stringify(t.variants), JSON.stringify(t.pricing)]);
    if (!rows.length) return null;
  } catch (error) {
    if (String((error as { code?: string }).code) === "23505") throw new CheckoutError("Já existe um modelo com esse nome.");
    throw error;
  }
  return getTemplate(id);
}

/** Apaga o modelo. Os produtos ficam com as opções e preços como estão (o vínculo vira null). */
export async function deleteTemplate(id: string): Promise<boolean> {
  const sql = await getSql();
  const rows = await sql.query("delete from variant_templates where id = $1::uuid returning id", [id]);
  return rows.length > 0;
}

/**
 * Depois do save_product: grava de qual modelo veio cada opção e quais variações têm preço personalizado.
 * links = [{code, templateId}] (templateId vazio = opção do próprio produto); custom = combinações personalizadas.
 */
export async function linkProductTemplates(productId: string, links: { code: string; templateId: string | null }[], custom: Record<string, string>[]) {
  if (!(await templatesSupported())) return;
  const sql = await getSql();
  const clean = links.map((l) => ({ code: l.code, tid: l.templateId && UUID.test(l.templateId) ? l.templateId : null }));
  await sql.query(`
    update product_options o set template_id = x.tid
    from (select o2.id, (select nullif(e ->> 'tid', '')::uuid from jsonb_array_elements($2::jsonb) e where e ->> 'code' = o2.code limit 1) as tid
          from product_options o2 where o2.product_id = $1::uuid) x
    where o.id = x.id and o.template_id is distinct from x.tid
      and (x.tid is null or exists (select 1 from variant_templates t where t.id = x.tid))`,
    [productId, JSON.stringify(clean)]);
  await sql.query(`
    update product_variants v set price_custom = exists (select 1 from jsonb_array_elements($2::jsonb) e where e = v.option_values)
    where v.product_id = $1::uuid and v.is_active`,
    [productId, JSON.stringify(custom)]);
}

/** Vínculos do produto para o formulário: código da opção → modelo, e as combinações com preço personalizado. */
export async function productTemplateLinks(productId: string): Promise<{ options: Record<string, string>; custom: Record<string, string>[] }> {
  if (!(await templatesSupported())) return { options: {}, custom: [] };
  const sql = await getSql();
  const [opts, vars] = await Promise.all([
    sql.query<{ code: string; template_id: string }>("select code, template_id from product_options where product_id = $1::uuid and template_id is not null", [productId]),
    sql.query<{ options: Record<string, string> }>("select option_values as options from product_variants where product_id = $1::uuid and is_active and price_custom", [productId]),
  ]);
  return { options: Object.fromEntries(opts.map((o) => [o.code, o.template_id])), custom: vars.map((v) => v.options) };
}

type Renames = Record<string, Record<string, string>>;

/**
 * Leva o modelo aos produtos escolhidos. Em cada produto:
 *   - opções vindas do modelo: nome, tipo de campo, cor e acréscimo dos valores passam a ser os do modelo;
 *     valores renomeados no modelo são renomeados no produto (combinações, SKU e estoque seguem a linha);
 *   - os valores que o produto escolheu continuam os mesmos (valor novo no modelo não entra sozinho, e valor
 *     tirado do modelo não sai do produto);
 *   - variações sem preço personalizado recebem preço, preço original e preço no Pix do modelo;
 *   - as parcelas (máximo e sem juros) passam a ser as do modelo.
 * Estoque, fotos, textos e status não mudam.
 */
export async function applyTemplate(templateId: string, productIds: string[], renames: Renames = {}) {
  const template = await getTemplate(templateId);
  if (!template) throw new CheckoutError("Modelo não encontrado.");
  const [typed, extras, mediaOptions] = await Promise.all([optionTypesSupported(), variantExtrasSupported(), mediaOptionSupported()]);
  const sql = await getSql();
  const results: { id: string; name: string; ok: boolean; prices: number; error?: string }[] = [];
  for (const productId of productIds) {
    if (!UUID.test(productId)) continue;
    const [product] = await sql.query<{ name: string; image_option: string | null }>(
      `select name${mediaOptions ? ", image_option" : ", null::text as image_option"} from products where id = $1::uuid`, [productId]);
    if (!product) continue;
    try {
      const options = await sql.query<{ code: string; name: string; display: string; template_id: string | null; values: { label: string; swatch: string | null; price: number }[] }>(`
        select o.code, o.name, ${typed ? "o.display" : "'buttons'"} as display, o.template_id,
          coalesce((select jsonb_agg(jsonb_build_object('label', v.label${typed ? ", 'swatch', v.swatch, 'price', v.price_delta" : ""}) order by v.position) from product_option_values v where v.option_id = o.id), '[]'::jsonb) as values
        from product_options o where o.product_id = $1::uuid order by o.position`, [productId]);
      const linked = options.filter((o) => o.template_id === templateId);
      if (!linked.length) { results.push({ id: productId, name: product.name, ok: false, prices: 0, error: "Não usa este modelo." }); continue; }
      const variants = await sql.query<Record<string, unknown> & { id: string; sku: string; options: Record<string, string>; price: string; price_custom: boolean }>(`
        select v.id, v.sku, v.option_values as options, v.price, v.compare_at, ${extras ? "v.cash_price, " : ""}v.max_installments,
          v.weight_grams, v.width_mm, v.height_mm, v.length_mm, v.price_custom
        from product_variants v where v.product_id = $1::uuid and v.is_active order by v.created_at`, [productId]);

      const rename = (code: string, label: string) => renames[code]?.[label] ?? label;
      const nextOptions = options.map((o, position) => {
        const src = o.template_id === templateId ? template.options.find((t) => t.code === o.code) : undefined;
        const display = src ? src.display : o.display;
        const values = o.values.map((v) => {
          const label = src ? rename(o.code, v.label) : v.label;
          const tv = src?.values.find((x) => x.label === label);
          return typed
            ? { label, swatch: tv ? tv.swatch ?? null : v.swatch ?? null, price: display === "multiselect" ? Number(tv ? tv.price ?? 0 : v.price ?? 0) : 0 }
            : label;
        });
        return { code: o.code, name: src ? src.name : o.name, display, position, values };
      });
      const linkedCodes = new Set(linked.map((o) => o.code));
      const plan = installmentsFor(template.pricing);
      let prices = 0;
      const nextVariants = variants.map((v) => {
        const combo = Object.fromEntries(Object.entries(v.options ?? {}).map(([c, l]) => [c, linkedCodes.has(c) ? rename(c, l) : l]));
        const def = v.price_custom ? null : templateDefault(template, combo);
        if (def) prices++;
        const price = def?.price ?? Number(v.price);
        const cash = def ? def.cashPrice : v.cash_price == null ? null : Number(v.cash_price);
        return {
          id: v.id, sku: v.sku, options: combo, price,
          compareAt: def ? def.compareAt : v.compare_at == null ? null : Number(v.compare_at),
          maxInstallments: plan.maxInstallments, weightGrams: v.weight_grams ?? "", widthMm: v.width_mm ?? "", heightMm: v.height_mm ?? "", lengthMm: v.length_mm ?? "",
          active: true, ...(extras ? { cashPrice: cash != null && cash < price ? cash : null } : {}),
        };
      });
      await sql.query("select save_product($1::jsonb)", [JSON.stringify({ id: productId, options: nextOptions, variants: nextVariants })]);
      await sql.query("update products set interest_free_installments = $2 where id = $1::uuid", [productId, plan.interestFree]);
      // Fotos marcadas com um valor renomeado acompanham o nome novo (só na opção que comanda as fotos).
      if (mediaOptions) {
        const axis = product.image_option || "color";
        for (const [code, map] of Object.entries(renames)) {
          if (code !== axis || !linkedCodes.has(code)) continue;
          for (const [from, to] of Object.entries(map)) {
            if (from !== to) await sql.query("update product_media set option_value = $3 where product_id = $1::uuid and option_value = $2", [productId, from, to]);
          }
        }
      }
      results.push({ id: productId, name: product.name, ok: true, prices });
    } catch (error) {
      results.push({ id: productId, name: product.name, ok: false, prices: 0, error: error instanceof Error ? error.message : "Falha ao aplicar." });
    }
  }
  try {
    await sql.query(
      "insert into audit_log (actor_id, action, entity, entity_id, changes) values (null, 'variant_template_apply', 'variant_templates', $1, $2::jsonb)",
      [templateId, JSON.stringify({ template: template.name, results })]);
  } catch {
    // a auditoria nunca impede a aplicação
  }
  return results;
}
