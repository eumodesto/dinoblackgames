import "server-only";
import { cache } from "react";
import { fold } from "@/lib/catalog-normalize";
import { getSql, type Sql } from "./sql";
import { decodeEntities } from "@/lib/html-entities";
import { isLegacySql } from "@/lib/legacy-orders";
import { EXTENDED_STATUSES, ORDER_TRANSITIONS, isOrderStatus, statusLabel } from "@/lib/order-status";
import { STATUS_EVENT } from "@/lib/store-events";
import { notifyLater, notifyStatusEmailLater } from "./notify";
import { customStatusSupported, extendedStatusesSupported } from "./status-support";
import { getStatusConfig } from "./order-status-config";
import { resolveStatus, statusChoices } from "@/lib/order-status-config";
import { mediaOptionSupported, optionTypesSupported, variantExtrasSupported } from "./variant-support";
import { getInstallmentPlan, maxInstallmentOption, maxInterestFreeOption, type InstallmentPlan } from "./installments";
import { isDisplay, resolveImageOption, type OptionDisplay } from "@/lib/variant-options";
import { catalogChanged } from "./catalog-cache";

// ---------------------------------------------------------------------------
// Types shared between storefront pages and the data layer
// ---------------------------------------------------------------------------

export type ProductListing = {
  id: string;
  slug: string;
  sku: string;
  name: string;
  categorySlug: string;
  categoryName: string;
  condition: string;
  badge: string | null;
  soldCount: number;
  rating: number | null;
  publishedAt: string | null;
  image: string;
  price: number;
  compareAt: number | null;
  discount: number | null;
  available: number;
  inStock: boolean;
  facets: Record<string, string[]>;
  /** Menor preço no Pix cadastrado (só quando é menor que o preço). */
  cashPrice: number | null;
  /** Parcela máxima possível (cadastro do produto, limite da loja e tabela do Mercado Pago). */
  maxInstallments: number;
  /** Valor de cada parcela na parcela máxima, já com os juros reais do gateway (null = só à vista). */
  installmentAmount: number | null;
  /** A parcela máxima sai sem juros para o cliente. */
  interestFree: boolean;
  /** Maior parcela sem juros (0 = nenhuma além do à vista) e o valor dela. */
  freeInstallments: number;
  freeAmount: number | null;
};

export type CategoryCard = {
  id: string;
  slug: string;
  name: string;
  image: string | null;
  href: string;
  parentId: string | null;
};

export type HeroSlide = {
  id: string;
  eyebrow: string;
  title: string;
  description: string;
  cta: string;
  href: string;
  image: string;
};

/** `optionValue`: valor da opção de fotos ao qual a foto pertence ("Rosa"); ausente = compartilhada. */
export type GalleryImage = { src: string; alt: string; position?: string; optionValue?: string | null };

export type OptionValue = { label: string; available: boolean; swatch?: string | null; price?: number };
export type ProductOption = { id: string; name: string; display?: OptionDisplay; values: OptionValue[] };
export type Highlight = { title: string; text: string };
export type SpecGroup = { group: string; rows: [string, string][] };
export type Faq = { q: string; a: string };

export type UnitReport = {
  id: string;
  grade: string;
  summary: string;
  included: string[];
  knownMarks: string[];
  tested: string[];
  warrantyDays: number;
};

export type VariantInfo = {
  options: Record<string, string>; price: number; compareAt: number | null; available: number;
  /** Preço quando o cliente paga no Pix (sempre menor que `price`). */
  cashPrice: number | null;
  /** Foto própria da variação (uma das imagens do produto). Escolher a variação troca a imagem principal. */
  image: string | null;
};

export type ProductDetail = {
  id: string;
  slug: string;
  sku: string;
  name: string;
  brand: string;
  condition: string;
  categorySlug: string;
  categoryName: string;
  tagline: string;
  description: string | null;
  badge: string | null;
  price: number;
  compareAt: number | null;
  discount: number | null;
  available: number;
  inStock: boolean;
  soldCount: number;
  rating: number | null;
  warrantyMonths: number;
  warrantyText: string | null;
  maxInstallments: number;
  /** Até quantas parcelas a loja assume os juros (cadastro do produto). */
  interestFreeInstallments: number;
  /** Tabela de juros do Mercado Pago para montar o parcelamento na página. */
  installmentPlan?: InstallmentPlan;
  gallery: GalleryImage[];
  /** Código da opção que comanda as fotos (ex.: "color"); null = galeria única. */
  imageOption: string | null;
  options: ProductOption[];
  highlights: Highlight[];
  specs: SpecGroup[];
  inBox: string[];
  faq: Faq[];
  unit: UnitReport | null;
  facets: Record<string, string[]>;
  videoUrl: string | null;
  variants: VariantInfo[];
};

// ---------------------------------------------------------------------------
// DB row types
// ---------------------------------------------------------------------------

type ListingRow = {
  id: string;
  slug: string;
  sku: string;
  name: string;
  category_slug: string;
  category_name: string;
  condition: string;
  badge: string | null;
  sold_count: number;
  rating: string | number | null;
  published_at: string | null;
  image_url: string | null;
  current_price: string | number;
  list_price: string | number;
  discount_percent: number | null;
  available: number;
  in_stock: boolean;
  facets: Record<string, string[]>;
};


function toListing(r: ListingRow): ProductListing {
  const price = Number(r.current_price);
  const listPrice = Number(r.list_price);
  return {
    id: r.id,
    slug: r.slug,
    sku: r.sku,
    name: decodeEntities(r.name),
    categorySlug: r.category_slug,
    categoryName: r.category_name,
    condition: r.condition,
    badge: r.badge,
    soldCount: r.sold_count,
    rating: r.rating != null ? Number(r.rating) : null,
    publishedAt: r.published_at,
    image: r.image_url ?? "",
    price,
    compareAt: listPrice > price ? listPrice : null,
    discount: r.discount_percent,
    available: Number(r.available),
    inStock: r.in_stock,
    facets: r.facets ?? {},
    cashPrice: null,
    maxInstallments: 10,
    installmentAmount: null,
    interestFree: true,
    freeInstallments: 0,
    freeAmount: null,
  };
}

/** Completa os itens da vitrine com o preço no Pix e as parcelas cadastrados nas variações (uma consulta para todos). */
export async function withPayment<T extends { id: string; price: number }>(items: T[]): Promise<(T & PaymentFields)[]> {
  if (items.length === 0) return items as (T & PaymentFields)[];
  const sql = await getSql();
  const extras = await variantExtrasSupported();
  const rows = await sql.query<{ product_id: string; cash: string | number | null; inst: number | string | null; free: number | string | null }>(
    `select v.product_id, ${extras ? "min(v.cash_price)" : "null::numeric"} as cash, max(v.max_installments) as inst,
            max(p.interest_free_installments) as free
       from product_variants v join products p on p.id = v.product_id
      where v.is_active and v.product_id = any($1::uuid[]) group by v.product_id`,
    [`{${items.map((i) => i.id).join(",")}}`],
  );
  const byId = new Map(rows.map((r) => [r.product_id, r]));
  const plan = await getInstallmentPlan();
  return items.map((item) => {
    const r = byId.get(item.id);
    const cash = r?.cash == null ? null : Number(r.cash);
    // 0 no cadastro = sem parcelamento (o card não mostra parcelas).
    const productMax = r?.inst == null ? 10 : Number(r.inst);
    const free = Number(r?.free ?? 0);
    const top = maxInstallmentOption(plan, item.price, productMax, free);
    const bestFree = maxInterestFreeOption(plan, item.price, productMax, free);
    if (plan.source !== "gateway") {
      return {
        ...item,
        cashPrice: cash != null && cash > 0 && cash < item.price ? cash : null,
        maxInstallments: 1,
        installmentAmount: null,
        interestFree: false,
        freeInstallments: 0,
        freeAmount: null,
      };
    }
    return {
      ...item,
      cashPrice: cash != null && cash > 0 && cash < item.price ? cash : null,
      maxInstallments: top?.installments ?? 1,
      installmentAmount: top?.amount ?? null,
      interestFree: top?.interestFree ?? true,
      freeInstallments: bestFree?.installments ?? 0,
      freeAmount: bestFree?.amount ?? null,
    };
  });
}

/** Pix e parcelas (o mesmo cálculo da vitrine): usado também pelo Flash Drop da home. */
type PaymentFields = Pick<ProductListing, "cashPrice" | "maxInstallments" | "installmentAmount" | "interestFree" | "freeInstallments" | "freeAmount">;

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export async function getCategories(): Promise<CategoryCard[]> {
  const sql = await getSql();
  // Sem imagem própria, a categoria usa a foto do produto mais vendido (em estoque primeiro) dela ou das subcategorias.
  // Mesmos critérios da v_product_listing (publicado, não oculto, com variação ativa, foto na 1ª posição, estoque de
  // inventory_levels + unidades), mas cada produto é avaliado uma vez e sem calcular preço: 16 ms contra 209 ms.
  const rows = await sql.query<{ id: string; slug: string; name: string; image_url: string | null; parent_id: string | null; product_image: string | null }>(
    `with recursive tree as (
       select id as root, id from categories
       union all
       select t.root, c.id from categories c join tree t on c.parent_id = t.id
     ),
     prod as (
       select p.id, p.category_id, p.sold_count, p.published_at,
              (select m.url from product_media m where m.product_id = p.id order by m.position limit 1) as image_url,
              coalesce((select sum(il.on_hand - il.reserved) from inventory_levels il
                          join product_variants v on v.id = il.variant_id
                         where v.product_id = p.id and v.is_active), 0)
                + (select count(*) from inventory_units u where u.product_id = p.id and u.status = 'disponivel') > 0 as in_stock
         from products p
        where p.status = 'published' and p.visibility <> 'hidden'
          and exists (select 1 from product_variants v where v.product_id = p.id and v.is_active)
     ),
     pick as (
       select distinct on (t.root) t.root, pr.image_url
         from tree t join prod pr on pr.category_id = t.id
        where pr.image_url is not null
        order by t.root, pr.in_stock desc, pr.sold_count desc nulls last, pr.published_at desc nulls last
     )
     select c.id, c.slug, c.name, c.image_url, c.parent_id,
            case when c.image_url is null then pick.image_url end as product_image
       from categories c left join pick on pick.root = c.id
      where c.is_active order by c.position, c.name`,
  );
  // Categoria cuja mãe está oculta no admin também some (a árvore inteira abaixo dela).
  const active = new Set(rows.map((r) => r.id));
  return rows
    .filter((r) => !r.parent_id || active.has(r.parent_id))
    .map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      image: r.image_url,
      productImage: r.product_image,
      href: `/loja?categoria=${r.slug}`,
      parentId: r.parent_id,
    }));
}

// ---------------------------------------------------------------------------
// Banners (hero slides)
// ---------------------------------------------------------------------------

export async function getBanners(placement = "home_hero"): Promise<HeroSlide[]> {
  const sql = await getSql();
  const rows = await sql.query<{
    id: string; eyebrow: string | null; title: string; description: string | null;
    cta_label: string | null; href: string | null; image_url: string;
  }>(
    `select id, eyebrow, title, description, cta_label, href, image_url
     from banners
     where placement = $1 and status = 'published'
       and (starts_at is null or starts_at <= now())
       and (ends_at is null or ends_at >= now())
     order by position`,
    [placement],
  );
  return rows.map((r) => ({
    id: r.id,
    eyebrow: r.eyebrow ?? "",
    title: r.title,
    description: r.description ?? "",
    cta: r.cta_label ?? "Explorar agora",
    href: r.href ?? "/loja",
    image: r.image_url,
  }));
}

// ---------------------------------------------------------------------------
// Product listings (storefront listing + shop page)
// ---------------------------------------------------------------------------

export type ShopFilters = {
  q?: string;
  categoria?: string;
  condicao?: string[];
  plataforma?: string[];
  tipo?: string[];
  precoMin?: number;
  precoMax?: number;
  promocao?: boolean;
  ordem?: string;
  limit?: number;
  offset?: number;
  collectionSlug?: string;
};

const SEARCH_STOPWORDS = new Set(["a", "as", "o", "os", "e", "de", "da", "do", "das", "dos", "em", "no", "na", "nos", "nas", "com", "para", "por", "um", "uma"]);
const SEARCH_ALIASES: Record<string, string[]> = {
  ps1: ["ps1", "playstation 1"], ps2: ["ps2", "playstation 2"], ps3: ["ps3", "playstation 3"],
  ps4: ["ps4", "playstation 4"], ps5: ["ps5", "playstation 5"],
  xbox: ["xbox", "microsoft"], x360: ["x360", "xbox 360"],
  switch: ["switch", "nintendo switch"], nintendo: ["nintendo", "switch"],
  pc: ["pc", "computador"], notebook: ["notebook", "laptop"],
  controle: ["controle", "controller", "gamepad"], headset: ["headset", "fone gamer"],
  gpu: ["gpu", "placa de video"], ssd: ["ssd", "solid state"],
};

// O banco não depende da extensão unaccent: esta tradução cobre os acentos usados
// no catálogo e faz "acessorios" encontrar "acessórios".
const FOLD_SQL = (expression: string) => `translate(lower(coalesce(${expression}, '')), 'áàãâäéèêëíìîïóòõôöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')`;

/** Categorias ocultas no admin (is_active = false): o nome não aparece em cartões nem na página do produto. */
// Categorias desativadas mudam raramente e eram lidas em toda listagem: cache curto por instância.
const HIDDEN_TTL_MS = 30_000;
const hiddenMemo = globalThis as unknown as { __dinoHiddenCategories?: { at: number; value: Promise<Set<string>> } };

async function hiddenCategorySlugs(): Promise<Set<string>> {
  const cached = hiddenMemo.__dinoHiddenCategories;
  if (cached && Date.now() - cached.at < HIDDEN_TTL_MS) return cached.value;
  const value = getSql()
    .then((sql) => sql.query<{ slug: string }>("select slug from categories where not is_active"))
    .then((rows) => new Set(rows.map((r) => r.slug)));
  hiddenMemo.__dinoHiddenCategories = { at: Date.now(), value };
  // Falhou: não guarda o erro, a próxima chamada tenta de novo.
  value.catch(() => { if (hiddenMemo.__dinoHiddenCategories?.value === value) hiddenMemo.__dinoHiddenCategories = undefined; });
  return value;
}

function maskHiddenCategory(items: ProductListing[], hidden: Set<string>): ProductListing[] {
  return hidden.size === 0 ? items : items.map((item) => (hidden.has(item.categorySlug) ? { ...item, categoryName: "" } : item));
}

export async function getProductListings(filters: ShopFilters = {}): Promise<ProductListing[]> {
  return (await queryListings(filters, false)).items;
}

/** Sugestões rápidas para o autocomplete do cabeçalho, sem carregar os dados de pagamento. */
export async function getProductSearchSuggestions(q: string, limit = 8): Promise<ProductListing[]> {
  return (await queryListings({ q: q.trim().slice(0, 80), limit }, false, false)).items;
}

/** Uma página do catálogo (limit/offset) junto com o total de itens que combinam com os filtros. */
export async function getProductListingsPage(filters: ShopFilters): Promise<{ items: ProductListing[]; total: number }> {
  return queryListings(filters, true);
}

async function queryListings(filters: ShopFilters, withTotal: boolean, includePayment = true): Promise<{ items: ProductListing[]; total: number }> {
  const sql = await getSql();
  const conditions: string[] = [];
  const params: unknown[] = [];
  let n = 0;

  if (filters.q) {
    const folded = fold(filters.q);
    const rawTerms = folded.split(/\s+/).filter((term) => term && !SEARCH_STOPWORDS.has(term));
    const terms = rawTerms.length > 0 ? rawTerms : [folded];
    const listingFields = ["name", "sku", "slug", "category_name", "badge"];
    const productFields = ["p.brand", "p.tagline", "p.description", "p.seo_title", "p.seo_description"];
    terms.forEach((term) => {
      const variants = SEARCH_ALIASES[term] ?? [term];
      const placeholders = variants.map((variant) => {
        n++;
        params.push(variant);
        return `$${n}`;
      });
      const like = (expression: string) => placeholders.map((placeholder) => `${FOLD_SQL(expression)} like '%' || ${placeholder} || '%'`).join(" or ");
      conditions.push(`(${[
        ...listingFields.map(like),
        `id in (select p.id from products p where ${productFields.map(like).join(" or ")})`,
        `id in (select pt.product_id from product_tags pt join tags t on t.id = pt.tag_id where t.is_active and (${like("t.name")}))`,
        `id in (select pf.product_id from product_facets pf where ${like("pf.facet_value")})`,
      ].join(" or ")})`);
    });
    // Cada termo precisa aparecer em algum campo; assim "ps5 slim" encontra
    // produtos com as palavras separadas, sem exigir a frase inteira exata.
  }
  if (filters.categoria) {
    n++;
    conditions.push(`category_slug in (with recursive branch as (select id, slug from categories where slug = $${n} union all select c.id, c.slug from categories c join branch b on c.parent_id = b.id) select slug from branch)`);
    params.push(filters.categoria);
  }
  if (filters.condicao?.length) {
    n++;
    conditions.push(`condition::text = any($${n}::text[])`);
    params.push(filters.condicao);
  }
  if (filters.plataforma?.length) {
    n++;
    conditions.push(`facets->>'platform' is not null and exists (
      select 1 from jsonb_array_elements_text(facets->'platform') v where lower(v) = any(select lower(unnest($${n}::text[])))
    )`);
    params.push(filters.plataforma);
  }
  if (filters.tipo?.length) {
    n++;
    conditions.push(`facets->>'type' is not null and exists (
      select 1 from jsonb_array_elements_text(facets->'type') v where lower(v) = any(select lower(unnest($${n}::text[])))
    )`);
    params.push(filters.tipo);
  }
  if (filters.precoMin != null) {
    n++;
    conditions.push(`current_price >= $${n}`);
    params.push(filters.precoMin);
  }
  if (filters.precoMax != null && filters.precoMax < Infinity) {
    n++;
    conditions.push(`current_price < $${n}`);
    params.push(filters.precoMax);
  }
  if (filters.promocao) {
    conditions.push("discount_percent is not null and discount_percent > 0");
  }
  if (filters.collectionSlug) {
    n++;
    conditions.push(`id in (select cp.product_id from collection_products cp join collections c on c.id = cp.collection_id where c.slug = $${n})`);
    params.push(filters.collectionSlug);
  }

  conditions.push("visibility <> 'hidden'"); // produto oculto só abre pelo link direto
  const where = `where ${conditions.join(" and ")}`;

  let orderBy: string;
  switch (filters.ordem) {
    case "menor-preco": orderBy = "current_price asc"; break;
    case "maior-preco": orderBy = "current_price desc"; break;
    case "maior-desconto": orderBy = "coalesce(discount_percent, 0) desc"; break;
    case "mais-vendidos": orderBy = "sold_count desc"; break;
    default: orderBy = "published_at desc nulls last, name asc";
  }

  const limit = filters.limit ? `limit ${Math.min(Math.max(Math.floor(filters.limit), 1), 200)}` : "";
  const offset = filters.offset ? `offset ${Math.max(Math.floor(filters.offset), 0)}` : "";

  // O total vem na mesma consulta (count over()), sem uma segunda passada pela view. Só se a página vier vazia
  // (offset além do fim) é que ele precisa de uma contagem à parte.
  const rows = await sql.query<ListingRow & { total_count?: number }>(
    `select *${withTotal ? ", count(*) over()::int as total_count" : ""} from v_product_listing ${where} order by ${orderBy}, id ${limit} ${offset}`,
    params,
  );
  let total = rows.length;
  if (withTotal) {
    if (rows.length > 0) total = Number(rows[0].total_count ?? rows.length);
    else {
      const [row] = await sql.query<{ n: number }>(`select count(*)::int as n from v_product_listing ${where}`, params);
      total = Number(row?.n ?? 0);
    }
  }
  const rawListings = rows.map(toListing);
  // O autocomplete já filtra visibilidade no SQL e não precisa da consulta
  // extra para mascarar categorias desativadas; isso deixa a resposta rápida.
  const listings = includePayment ? maskHiddenCategory(rawListings, await hiddenCategorySlugs()) : rawListings;
  return { items: includePayment ? await withPayment(listings) : listings, total };
}

export async function getProductCount(): Promise<number> {
  const sql = await getSql();
  const [row] = await sql.query<{ n: number }>("select count(*)::int as n from v_product_listing");
  return row?.n ?? 0;
}

// ---------------------------------------------------------------------------
// Facet values for the filter panel
// ---------------------------------------------------------------------------

export type FacetValues = {
  platforms: string[];
  types: string[];
  conditions: string[];
};

export async function getFacetValues(): Promise<FacetValues> {
  const sql = await getSql();
  const rows = await sql.query<{ facet_key: string; facet_value: string }>(
    `select distinct pf.facet_key, pf.facet_value
     from product_facets pf
     join products p on p.id = pf.product_id
     where p.status = 'published' and pf.facet_key in ('platform', 'type')
     order by pf.facet_value`,
  );
  const platforms: string[] = [];
  const types: string[] = [];
  for (const r of rows) {
    if (r.facet_key === "platform" && !platforms.includes(r.facet_value)) platforms.push(r.facet_value);
    if (r.facet_key === "type" && !types.includes(r.facet_value)) types.push(r.facet_value);
  }
  const condRows = await sql.query<{ condition: string }>(
    "select distinct condition::text from products where status = 'published' order by condition",
  );
  return { platforms, types, conditions: condRows.map((r) => r.condition) };
}

// ---------------------------------------------------------------------------
// Single product detail
// ---------------------------------------------------------------------------

/** `preview: true` (só para quem está no painel) mostra também rascunhos e arquivados, exatamente como a página do cliente. */
/**
 * Slug atual de um endereço antigo (o slug mudou e o antigo ficou em product_slug_redirects).
 * Antes da migration 25 a tabela não existe: sem redirecionamento.
 */
export async function currentProductSlug(oldSlug: string): Promise<string | null> {
  try {
    const sql = await getSql();
    const [row] = await sql.query<{ slug: string }>(
      "select p.slug from product_slug_redirects r join products p on p.id = r.product_id where r.old_slug = $1 limit 1", [oldSlug]);
    return row?.slug ?? null;
  } catch {
    return null;
  }
}

/** Troca slugs antigos pelos atuais numa lista (ex.: carrinho salvo no navegador antes da troca). */
export async function currentProductSlugs(slugs: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!slugs.length) return out;
  try {
    const sql = await getSql();
    const rows = await sql.query<{ old_slug: string; slug: string }>(
      "select r.old_slug, p.slug from product_slug_redirects r join products p on p.id = r.product_id where r.old_slug = any($1::text[])", [slugs]);
    for (const r of rows) out.set(r.old_slug, r.slug);
  } catch {
    // tabela ainda não criada: nada a trocar
  }
  return out;
}

/**
 * Produto da página /produto/[slug]. Memorizado por requisição (React cache): o generateMetadata e a página pedem o
 * mesmo produto e o banco é consultado uma vez só.
 */
export function getProductBySlug(slug: string, opts: { preview?: boolean } = {}): Promise<ProductDetail | null> {
  return loadProductBySlug(slug, Boolean(opts.preview));
}

const loadProductBySlug = cache(async (slug: string, preview: boolean): Promise<ProductDetail | null> => {
  const sql = await getSql();
  const opts = { preview };

  const [product] = await sql.query<{
    id: string; slug: string; sku: string; name: string; brand: string | null;
    condition: string; tagline: string | null; description: string | null;
    badge: string | null; sold_count: number; rating: string | number | null;
    warranty_months: number; warranty_text: string | null;
    highlights: Highlight[]; specs: SpecGroup[]; in_box: string[]; faq: Faq[];
    category_id: string; video_url: string | null; image_option?: string | null; interest_free_installments?: number | null;
  }>(
    opts.preview ? "select * from products where slug = $1" : "select * from products where slug = $1 and status = 'published'",
    [slug],
  );
  if (!product) return null;

  // Depois do produto, as leituras são independentes: vão em paralelo (cada uma numa conexão do pool).
  const [mediaOptions, extras] = await Promise.all([mediaOptionSupported(), variantExtrasSupported()]);
  const unitPromise = product.condition === "seminovo" || product.condition === "raridade"
    ? sql.query<{
        id: string; grade: string; report: { summary?: string; tested?: string[]; included?: string[]; knownMarks?: string[] };
        warranty_days: number;
      }>("select id, grade, report, warranty_days from v_public_units where product_id = $1 limit 1", [product.id])
    : Promise.resolve([]);
  const [[category], media, listing, options, variantRows, maxInstallments, [u], installmentPlan] = await Promise.all([
    sql.query<{ slug: string; name: string }>(
      "select slug, case when is_active then name else '' end as name from categories where id = $1",
      [product.category_id],
    ),
    sql.query<{ url: string; alt: string; crop: string | null; option_value?: string | null }>(
      `select url, alt, crop${mediaOptions ? ", option_value" : ""} from product_media where product_id = $1 order by position`,
      [product.id],
    ),
    sql.query<ListingRow>("select * from v_product_listing where id = $1", [product.id]),
    loadOptions(sql, product.id),
    sql.query<{ option_values: Record<string, string>; price: string | number; compare_at: string | number | null; avail: string | number; cash: string | number | null; image: string | null }>(
      `select v.option_values, effective_price(v.id) as price, greatest(coalesce(v.compare_at, v.price), v.price) as compare_at,
         ${extras ? "case when v.cash_price is not null and v.cash_price < effective_price(v.id) then v.cash_price end as cash, v.image_url as image," : "null::numeric as cash, null::text as image,"}
         coalesce((select sum(il.on_hand - il.reserved) from inventory_levels il where il.variant_id = v.id), 0)
         + (select count(*) from inventory_units u where u.variant_id = v.id and u.status = 'disponivel')::int as avail
       from product_variants v where v.product_id = $1 and v.is_active order by v.price`,
      [product.id],
    ),
    sql.query<{ m: number }>(
      "select coalesce(max(max_installments), 10) as m from product_variants where product_id = $1 and is_active",
      [product.id],
    ),
    unitPromise,
    getInstallmentPlan(),
  ]);

  const price = listing[0] ? Number(listing[0].current_price) : 0;
  const listPrice = listing[0] ? Number(listing[0].list_price) : 0;
  const available = Number(listing[0]?.available ?? 0);
  const discount = listing[0]?.discount_percent ?? null;
  const facets = listing[0]?.facets ?? {};

  const variants: VariantInfo[] = variantRows.map((v) => ({
    options: v.option_values ?? {},
    price: Number(v.price),
    compareAt: Number(v.compare_at) > Number(v.price) ? Number(v.compare_at) : null,
    available: Number(v.avail),
    cashPrice: v.cash == null ? null : Number(v.cash),
    image: v.image,
  }));

  const unit: UnitReport | null = u
    ? {
        id: u.id,
        grade: u.grade,
        summary: u.report.summary ?? "",
        tested: u.report.tested ?? [],
        included: u.report.included ?? [],
        knownMarks: u.report.knownMarks ?? [],
        warrantyDays: u.warranty_days,
      }
    : null;

  return {
    id: product.id,
    slug: product.slug,
    sku: product.sku,
    name: product.name,
    brand: product.brand ?? "DinoBlack",
    condition: product.condition,
    categorySlug: category?.slug ?? "",
    categoryName: category?.name ?? "",
    tagline: product.tagline ?? "",
    description: product.description,
    badge: product.badge,
    price,
    compareAt: listPrice > price ? listPrice : null,
    discount,
    available,
    inStock: available > 0,
    soldCount: product.sold_count,
    rating: product.rating != null ? Number(product.rating) : null,
    warrantyMonths: product.warranty_months,
    warrantyText: product.warranty_text,
    maxInstallments: maxInstallments[0]?.m ?? 10,
    interestFreeInstallments: Number(product.interest_free_installments ?? 0),
    installmentPlan,
    gallery: media.map((m) => ({ src: m.url, alt: m.alt, position: m.crop ?? undefined, ...(m.option_value ? { optionValue: m.option_value } : {}) })),
    imageOption: mediaOptions ? resolveImageOption(product.image_option ?? null, options) : null,
    options,
    highlights: product.highlights ?? [],
    specs: product.specs ?? [],
    inBox: product.in_box ?? [],
    faq: product.faq ?? [],
    unit,
    facets,
    videoUrl: product.video_url ?? null,
    variants,
  };
});

async function loadOptions(sql: Sql, productId: string): Promise<ProductOption[]> {
  const typed = await optionTypesSupported();
  const opts = await sql.query<{ id: string; code: string; name: string; display: string }>(
    `select id, code, name, ${typed ? "display" : "'buttons' as display"} from product_options where product_id = $1 order by position`,
    [productId],
  );
  if (opts.length === 0) return [];
  const [vals, variantAvail] = await Promise.all([
    sql.query<{ option_id: string; label: string; swatch: string | null; price: string | number }>(
      `select option_id, label, ${typed ? "swatch, price_delta as price" : "null as swatch, 0 as price"}
       from product_option_values where option_id = any($1::uuid[]) order by position`,
      [opts.map((o) => o.id)],
    ),
    sql.query<{ option_values: Record<string, string>; avail: number }>(
      `select v.option_values, coalesce(
         (select sum(il.on_hand - il.reserved) from inventory_levels il where il.variant_id = v.id), 0
       ) + (select count(*) from inventory_units u where u.variant_id = v.id and u.status = 'disponivel')::int as avail
       from product_variants v where v.product_id = $1 and v.is_active`,
      [productId],
    ),
  ]);
  return opts.map((o) => {
    const display: OptionDisplay = isDisplay(o.display) ? o.display : "buttons";
    return {
      id: o.code,
      name: o.name,
      display,
      values: vals.filter((v) => v.option_id === o.id).map((v) => ({
        label: v.label,
        swatch: v.swatch,
        price: Number(v.price) || 0,
        // Adicional não depende de combinação: fica disponível enquanto o produto tiver estoque.
        available: display === "multiselect"
          ? variantAvail.some((va) => Number(va.avail) > 0)
          : variantAvail.some((va) => va.option_values[o.code] === v.label && Number(va.avail) > 0),
      })),
    };
  });
}

// ---------------------------------------------------------------------------
// Related products
// ---------------------------------------------------------------------------

export async function getRelatedProducts(productId: string, categorySlug: string, limit = 6): Promise<ProductListing[]> {
  const sql = await getSql();
  const rows = await sql.query<ListingRow>(
    `(select * from v_product_listing where category_slug = $1 and id != $2 and visibility <> 'hidden' order by sold_count desc limit $3)
     union all
     (select * from v_product_listing where category_slug != $1 and id != $2 and visibility <> 'hidden' order by sold_count desc limit $3)`,
    [categorySlug, productId, limit],
  );
  return withPayment(maskHiddenCategory(rows.slice(0, limit).map(toListing), await hiddenCategorySlugs()));
}

// ---------------------------------------------------------------------------
// All published slugs (for generateStaticParams)
// ---------------------------------------------------------------------------

export async function getAllProductSlugs(): Promise<string[]> {
  const sql = await getSql();
  const rows = await sql.query<{ slug: string }>(
    "select slug from products where status = 'published' and visibility <> 'hidden' order by slug",
  );
  return rows.map((r) => r.slug);
}

// ---------------------------------------------------------------------------
// Admin: orders overview
// ---------------------------------------------------------------------------

export type OrderSummary = {
  id: string;
  number: string;
  status: string;
  total: number;
  customerName: string | null;
  customerEmail: string | null;
  placedAt: string;
  itemCount: number;
  /** Status personalizado (Configurações → Status do pedido), dentro da etapa `status`. */
  customStatus: string | null;
  /** Fotos dos produtos do pedido (até 4, na ordem dos itens). */
  images: string[];
};

export type OrderFilters = {
  query?: string;
  status?: string;
  paymentStatus?: string;
  carrier?: string;
  from?: string;
  to?: string;
  /** "antigo" = importados do site antigo (WP-); "site" = feitos no site novo. */
  origin?: string;
  /** Aba da lista: limita a estes status do sistema (somados ao filtro de status, se houver). */
  statuses?: readonly string[];
  /** Na aba de trocas: inclui pedidos com solicitação do cliente ainda aberta. */
  withOpenRequests?: boolean;
  limit?: number;
  offset?: number;
};

/** Abas da lista de pedidos: cada uma junta status do sistema (os personalizados seguem o status em que se apoiam). */
export const ORDER_TABS = {
  pagamento: ["pending_payment", "payment_failed"],
  enviar: ["paid", "preparing"],
  enviados: ["shipped"],
  entregues: ["delivered"],
  trocas: ["exchange_requested", "returned", "refunded"],
  cancelados: ["cancelled"],
} as const;
export type OrderTab = keyof typeof ORDER_TABS;
export const isOrderTab = (v: string): v is OrderTab => Object.hasOwn(ORDER_TABS, v);

/** Quantos pedidos cada aba tem (sem os filtros da busca). */
export async function getOrderTabCounts(): Promise<Record<OrderTab | "todos", number>> {
  const sql = await getSql();
  const extended = await extendedStatusesSupported();
  const rows = await sql.query<{ status: string; n: number; open_requests: number }>(
    `select o.status::text as status, count(*)::int as n,
            ${extended ? "count(*) filter (where exists (select 1 from order_requests r where r.order_id = o.id and r.status = 'open'))::int" : "0"} as open_requests
       from orders o group by 1`,
  );
  const counts: Record<OrderTab | "todos", number> = { todos: 0, pagamento: 0, enviar: 0, enviados: 0, entregues: 0, trocas: 0, cancelados: 0 };
  for (const r of rows) {
    counts.todos += r.n;
    const tab = (Object.keys(ORDER_TABS) as OrderTab[]).find((t) => (ORDER_TABS[t] as readonly string[]).includes(r.status));
    if (tab) counts[tab] += r.n;
    // Solicitação aberta em pedido que ainda não está num status de troca também aparece na aba de trocas.
    if (tab !== "trocas") counts.trocas += r.open_requests;
  }
  return counts;
}

export async function getOrders(filters: OrderFilters = {}): Promise<OrderSummary[]> {
  const sql = await getSql();
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sqlFragment: string, value: unknown) => {
    params.push(value);
    where.push(sqlFragment.replace("?", `$${params.length}`));
  };

  // Filtro por status: do sistema (etapa) ou personalizado ("c_...").
  const customOk = await customStatusSupported();
  if (filters.status?.startsWith("c_")) { if (customOk) add("o.custom_status = ?", filters.status); }
  else if (filters.status) add("o.status = ?::order_status", filters.status);
  if (filters.statuses?.length) {
    // Comparação como texto: o banco antigo não conhece todos os valores do enum.
    params.push(filters.statuses);
    const inStatus = `o.status::text = any($${params.length}::text[])`;
    where.push(filters.withOpenRequests && (await extendedStatusesSupported())
      ? `(${inStatus} or exists (select 1 from order_requests rq where rq.order_id = o.id and rq.status = 'open'))`
      : inStatus);
  }
  if (filters.paymentStatus) {
    add("exists (select 1 from payments pf where pf.order_id = o.id and pf.status = ?::payment_status)", filters.paymentStatus);
  }
  if (filters.carrier) {
    add("exists (select 1 from shipments sf where sf.order_id = o.id and sf.carrier ilike ?)", `%${filters.carrier}%`);
  }
  if (filters.from) add("o.placed_at >= ?::date", filters.from);
  if (filters.to) add("o.placed_at < (?::date + interval '1 day')", filters.to);
  if (filters.origin === "antigo") where.push(isLegacySql("o"));
  if (filters.origin === "site") where.push(`not ${isLegacySql("o")}`);
  if (filters.query) {
    const query = `%${filters.query}%`;
    params.push(query, query, query, query);
    const p1 = params.length - 3;
    const p2 = params.length - 2;
    const p3 = params.length - 1;
    const p4 = params.length;
    where.push(`(o.number ilike $${p1} or o.customer_name ilike $${p2} or coalesce(o.customer_email, o.guest_email) ilike $${p3} or exists (select 1 from order_items oq join product_variants vq on vq.id = oq.variant_id where oq.order_id = o.id and vq.sku ilike $${p4}))`);
  }
  const limit = Math.min(Math.max(filters.limit ?? 25, 1), 100);
  const offset = Math.max(filters.offset ?? 0, 0);
  const cond = where.length ? `where ${where.join(" and ")}` : "";
  const rows = await sql.query<{
    id: string; number: string; status: string; total: string | number;
    customer_name: string | null; customer_email: string | null; placed_at: string;
    item_count: number; custom_status: string | null; images: string[] | null;
  }>(
    `select o.id, o.number, o.status::text, o.total, o.customer_name, coalesce(o.customer_email, o.guest_email) as customer_email,
            o.placed_at::text, (select count(*)::int from order_items oi where oi.order_id = o.id) as item_count,
            ${customOk ? "o.custom_status" : "null::text as custom_status"},
            (select array_agg(x.img order by x.ord) from (
               select coalesce(nullif(oi.snapshot ->> 'image', ''), (select m.url from product_media m where m.product_id = oi.product_id and m.kind = 'image' order by m.position limit 1)) as img,
                      row_number() over (order by oi.id) as ord
                 from order_items oi where oi.order_id = o.id order by oi.id limit 4) x where x.img is not null) as images
     from orders o ${cond}
     order by o.placed_at desc limit ${limit} offset ${offset}`,
    params,
  );
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    status: r.status,
    total: Number(r.total),
    customerName: r.customer_name,
    customerEmail: r.customer_email,
    placedAt: r.placed_at,
    itemCount: r.item_count,
    customStatus: r.custom_status,
    images: r.images ?? [],
  }));
}

export type AdminOrderDetail = {
  order: Record<string, unknown>;
  items: Record<string, unknown>[];
  payments: Record<string, unknown>[];
  shipments: Record<string, unknown>[];
  events: Record<string, unknown>[];
  returns: Record<string, unknown>[];
};

/** Detalhe operacional do pedido para a equipe autorizada. */
export async function getAdminOrderDetail(orderId: string): Promise<AdminOrderDetail | null> {
  const sql = await getSql();
  const [order] = await sql.query<Record<string, unknown>>(
    `select o.*, c.code as coupon_code
     from orders o left join coupons c on c.id = o.coupon_id
     where o.id = $1::uuid limit 1`,
    [orderId],
  );
  if (!order) return null;
  const [items, payments, shipments, events, returns] = await Promise.all([
    sql.query<Record<string, unknown>>(
      `select oi.*, p.name as product_name, p.slug as product_slug, v.sku as variant_sku,
              u.serial as serial_number, u.status as unit_status,
              (select m.url from product_media m where m.product_id = oi.product_id and m.kind = 'image' order by m.position limit 1) as product_image
       from order_items oi
       left join products p on p.id = oi.product_id
       left join product_variants v on v.id = oi.variant_id
       left join inventory_units u on u.id = oi.unit_id
       where oi.order_id = $1::uuid order by oi.id`,
      [orderId],
    ),
    sql.query<Record<string, unknown>>(
      "select id, method, status, amount, installments, provider, provider_ref, status_detail, provider_data ->> 'methodId' as method_id, pix_expires_at, paid_at, created_at, updated_at from payments where order_id = $1::uuid order by created_at desc",
      [orderId],
    ),
    sql.query<Record<string, unknown>>(
      "select id, status, carrier, service, tracking_code, label_url, shipped_at, delivered_at, events, created_at from shipments where order_id = $1::uuid order by created_at desc",
      [orderId],
    ),
    sql.query<Record<string, unknown>>(
      `select oe.id, oe.type, oe.from_status, oe.to_status, oe.message, oe.created_at,
              p.full_name as actor_name
       from order_events oe left join profiles p on p.id = oe.actor_id
       where oe.order_id = $1::uuid order by oe.created_at asc, oe.id asc`,
      [orderId],
    ),
    sql.query<Record<string, unknown>>(
      "select id, order_item_id, kind, status, reason, resolution, created_at, updated_at from return_requests where order_id = $1::uuid order by created_at desc",
      [orderId],
    ),
  ]);
  return { order, items, payments, shipments, events, returns };
}

// ---------------------------------------------------------------------------
// Admin: dashboard KPIs
// ---------------------------------------------------------------------------

export type DashboardKpis = {
  totalProducts: number;
  publishedProducts: number;
  totalOrders: number;
  pendingOrders: number;
  paidOrders: number;
  revenue: number;
  inventoryAlerts: number;
};

export async function getDashboardKpis(): Promise<DashboardKpis> {
  const sql = await getSql();
  const [products] = await sql.query<{ total: number; published: number }>(
    "select count(*)::int as total, count(*) filter (where status = 'published')::int as published from products",
  );
  const [orders] = await sql.query<{ total: number; pending: number; paid: number; revenue: string | number }>(
    `select count(*)::int as total,
            count(*) filter (where status = 'pending_payment')::int as pending,
            count(*) filter (where status = 'paid')::int as paid,
            coalesce(sum(total) filter (where paid_at is not null and status != 'cancelled'), 0) as revenue
     from orders`,
  );
  const [alerts] = await sql.query<{ n: number }>(
    "select count(*)::int as n from v_inventory_alerts",
  );
  return {
    totalProducts: products?.total ?? 0,
    publishedProducts: products?.published ?? 0,
    totalOrders: orders?.total ?? 0,
    pendingOrders: orders?.pending ?? 0,
    paidOrders: orders?.paid ?? 0,
    revenue: Number(orders?.revenue ?? 0),
    inventoryAlerts: alerts?.n ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Admin: update order status
// ---------------------------------------------------------------------------

export class OrderStatusError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OrderStatusError";
  }
}

/**
 * Muda o status do pedido. `target` é um status do sistema (etapa) ou um personalizado ("c_..."), configurados em
 * Configurações → Status do pedido. Mudar de etapa usa as rotinas do banco (pagamento, estoque); trocar só o personalizado
 * dentro da mesma etapa não mexe em nada além do status exibido.
 */
async function updateOrderStatusImpl(orderId: string, target: string, actorId?: string, opts: { reason?: string } = {}): Promise<void> {
  const [config, extended, customOk] = await Promise.all([getStatusConfig(), extendedStatusesSupported(), customStatusSupported()]);
  const sql = await getSql();
  const [order] = await sql.query<{ id: string; status: string; number: string; custom_status: string | null }>(
    `select id, status::text, number, ${customOk ? "custom_status" : "null::text as custom_status"} from orders where id = $1::uuid`, [orderId]);
  if (!order) throw new OrderStatusError("Pedido não encontrado.");
  const current = resolveStatus(config, order.status, order.custom_status);
  const def = config.statuses.find((d) => d.code === target);
  if (!def) throw new OrderStatusError("Status de pedido inválido.");
  if (EXTENDED_STATUSES.includes(def.base) && !extended) {
    throw new OrderStatusError("Este status ainda não existe no banco de dados: aplique a migração 20261123000016 do Supabase.");
  }
  if (!def.system && !customOk) throw new OrderStatusError("Status personalizados precisam da migração 20261129000023 do Supabase.");
  if (!statusChoices(config, order.status, order.custom_status, { extended, customSupported: customOk }).some((d) => d.code === def.code)) {
    throw new OrderStatusError(`Transição não permitida: ${current.label} → ${def.label}.`);
  }
  const from = order.status;
  const newStatus = def.base;
  const reason = opts.reason?.trim().slice(0, 300) || undefined;
  const changesStage = newStatus !== from;

  if (changesStage) {
    if (!isOrderStatus(from) || !ORDER_TRANSITIONS[from].includes(newStatus)) {
      throw new OrderStatusError(`Transição não permitida: ${statusLabel(from)} → ${statusLabel(newStatus)}.`);
    }
    if (newStatus === "cancelled") {
      await sql.query("select cancel_order($1::uuid, $2)", [orderId, reason ?? "Cancelado pela equipe"]);
    } else if (newStatus === "paid") {
      // Cancelado que foi pago por fora: reserva o estoque de novo e volta a "Pagamento pendente", que é o que a rotina aceita.
      if (from === "cancelled") await reopenCancelledOrder(orderId, order.number, actorId);
      // Pagamento confirmado à mão (ex.: Pix conferido no banco): usa a rotina do banco, que baixa o estoque e cria a remessa.
      await sql.query("select confirm_payment($1::uuid, 'manual', null)", [orderId]);
    } else {
      await sql.query("update orders set status = $1::order_status where id = $2::uuid", [newStatus, orderId]);
      if (newStatus === "refunded") await sql.query("update payments set status = 'refunded' where order_id = $1::uuid and status = 'paid'", [orderId]);
    }
  }
  // O personalizado vem depois da etapa: o gatilho do banco limpa o antigo quando a etapa muda.
  if (customOk && (!def.system || order.custom_status)) {
    await sql.query("update orders set custom_status = $1 where id = $2::uuid", [def.system ? null : def.code, orderId]);
  }
  // As rotinas de pagamento e cancelamento já registram o próprio evento; os demais casos registram aqui.
  if (!changesStage || !["cancelled", "paid"].includes(newStatus)) {
    await sql.query(
      "insert into order_events (order_id, type, from_status, to_status, message, actor_id) values ($1::uuid, 'status_changed', $2, $3, $4, $5::uuid)",
      [orderId, current.code, def.code, `${def.label}${reason ? `: ${reason}` : ""}`, actorId ?? null],
    );
  }
  await sql.query(
    "insert into audit_log (actor_id, action, entity, entity_id, changes) values ($1::uuid, 'order_status_changed', 'orders', $2, $3::jsonb)",
    [actorId ?? null, orderId, JSON.stringify({ from: current.code, to: def.code, reason: reason ?? null })],
  );

  // Toda mudança de status avisa o cliente por e-mail: o template da etapa (status do sistema) ou o "Atualização do pedido"
  // (personalizado, ou etapa sem template próprio). Se a etapa mudou, a equipe e os webhooks recebem o evento, sem repetir o e-mail.
  const event = changesStage ? STATUS_EVENT[newStatus] : undefined;
  if (event) notifyLater(event, order.number, { reason, skipCustomerEmail: true });
  notifyStatusEmailLater(order.number, def.code, { reason });
}

/**
 * Reabre um pedido cancelado para receber o pagamento: confere se os itens ainda estão livres, reserva o estoque de novo
 * e volta o pedido (e o último pagamento vencido) para pendente. Tudo num comando só, para não ficar pela metade.
 */
async function reopenCancelledOrder(orderId: string, number: string, actorId?: string) {
  const sql = await getSql();
  const items = await sql.query<{ name: string; quantity: number; unit_id: string | null; unit_status: string | null; key: string | null; available: number | null }>(
    `select coalesce(oi.snapshot->>'name', 'Item') as name, oi.quantity, oi.unit_id, u.status::text as unit_status,
            case when oi.unit_id is null then oi.variant_id::text || ':' || coalesce(oi.snapshot->>'locationId', '') end as key,
            (l.on_hand - l.reserved)::int as available
       from order_items oi
       left join inventory_units u on u.id = oi.unit_id
       left join inventory_levels l on oi.unit_id is null and l.variant_id = oi.variant_id
                                    and l.location_id = nullif(oi.snapshot->>'locationId', '')::uuid
      where oi.order_id = $1::uuid`, [orderId]);
  const wanted = new Map<string, number>();
  for (const it of items) {
    if (it.unit_id) {
      if (it.unit_status !== "disponivel") throw new OrderStatusError(`“${it.name}” não está mais disponível (a unidade já foi vendida ou reservada). Ajuste o estoque antes de marcar como pago.`);
      continue;
    }
    if (it.key === null || it.available === null) throw new OrderStatusError(`Não achei o estoque de “${it.name}”. Ajuste o estoque antes de marcar como pago.`);
    const need = (wanted.get(it.key) ?? 0) + Number(it.quantity);
    wanted.set(it.key, need);
    if (need > Number(it.available)) throw new OrderStatusError(`Estoque insuficiente de “${it.name}” para reabrir o pedido (${it.available} livre). Ajuste o estoque antes de marcar como pago.`);
  }
  await sql.query(
    `with items as (select * from order_items where order_id = $1::uuid),
     units as (update inventory_units u set status = 'reservado' from items i where u.id = i.unit_id and u.status = 'disponivel' returning u.id),
     wanted as (select variant_id, nullif(snapshot->>'locationId', '')::uuid as loc, sum(quantity)::int as qty from items where unit_id is null group by 1, 2),
     levels as (update inventory_levels l set reserved = l.reserved + w.qty, updated_at = now() from wanted w
                where l.variant_id = w.variant_id and l.location_id = w.loc returning l.variant_id),
     moves as (insert into inventory_movements (unit_id, variant_id, location_id, type, quantity, reason, order_id, actor_id)
               select i.unit_id, case when i.unit_id is null then i.variant_id end, case when i.unit_id is null then nullif(i.snapshot->>'locationId', '')::uuid end,
                      'reserva', i.quantity, 'reabertura ' || $2, $1::uuid, $3::uuid from items i returning 1),
     pay as (update payments set status = 'pending'
             where id = (select id from payments where order_id = $1::uuid and status in ('expired', 'failed') order by created_at desc limit 1)
               and not exists (select 1 from payments where order_id = $1::uuid and status in ('pending', 'authorized', 'paid')) returning 1),
     ev as (insert into order_events (order_id, type, from_status, to_status, message, actor_id)
            values ($1::uuid, 'status_changed', 'cancelled', 'pending_payment', 'Pedido reaberto pela equipe para registrar o pagamento', $3::uuid) returning 1)
     update orders set status = 'pending_payment', cancelled_at = null, cancel_reason = null where id = $1::uuid and status = 'cancelled'`,
    [orderId, number, actorId ?? null],
  );
}

export type AdminShipmentInput = {
  status: "pending" | "ready" | "shipped" | "delivered" | "failed";
  carrier?: string;
  service?: string;
  trackingCode?: string;
};

export async function upsertAdminShipment(orderId: string, input: AdminShipmentInput, actorId?: string) {
  const sql = await getSql();
  const [order] = await sql.query<{ id: string; status: string }>("select id, status::text from orders where id = $1::uuid", [orderId]);
  if (!order) throw new OrderStatusError("Pedido não encontrado.");
  if (["pending_payment", "payment_failed", "cancelled", "returned", "refunded"].includes(order.status)) {
    throw new OrderStatusError("Este pedido não pode receber uma remessa neste status.");
  }
  const status = input.status;
  const [shipment] = await sql.query<{ id: string }>("select id from shipments where order_id = $1::uuid order by created_at desc limit 1", [orderId]);
  const values = [status, input.carrier?.trim() || null, input.service?.trim() || null, input.trackingCode?.trim() || null, orderId, actorId ?? null];
  if (shipment) {
    await sql.query(
      `update shipments set status = $1::shipment_status, carrier = $2, service = $3, tracking_code = $4,
       shipped_at = case when $1::shipment_status in ('shipped', 'delivered') then coalesce(shipped_at, now()) else shipped_at end,
       delivered_at = case when $1::shipment_status = 'delivered' then coalesce(delivered_at, now()) else delivered_at end
       where id = $5::uuid`,
      values.slice(0, 5),
    );
  } else {
    await sql.query(
      `insert into shipments (order_id, status, carrier, service, tracking_code, shipped_at, delivered_at)
       values ($5::uuid, $1::shipment_status, $2, $3, $4,
         case when $1::shipment_status in ('shipped', 'delivered') then now() end,
         case when $1::shipment_status = 'delivered' then now() end)`,
      values,
    );
  }
  await sql.query(
    "insert into order_events (order_id, type, message, actor_id) values ($1::uuid, 'shipment', $2, $3::uuid)",
    [orderId, `Remessa atualizada: ${status}${input.trackingCode ? ` · ${input.trackingCode.trim()}` : ""}`, actorId ?? null],
  );
  await sql.query(
    "insert into audit_log (actor_id, action, entity, entity_id, changes) values ($1::uuid, 'shipment_updated', 'orders', $2, $3::jsonb)",
    [actorId ?? null, orderId, JSON.stringify({ status, carrier: input.carrier?.trim() || null, service: input.service?.trim() || null, tracking_code: input.trackingCode?.trim() || null })],
  );
}

// ---------------------------------------------------------------------------
// Admin: products list (includes drafts and archived)
// ---------------------------------------------------------------------------

export type AdminProduct = {
  id: string;
  slug: string;
  sku: string;
  name: string;
  condition: string;
  status: string;
  categoryName: string;
  price: number;
  image: string | null;
  available: number;
};

export const ADMIN_PAGE_SIZE = 25;

export type AdminProductFilters = {
  page?: number;
  q?: string;
  categoria?: string;
  status?: string;
  condicao?: string;
  estoque?: string; // com | sem | baixo
  visibilidade?: string;
  precoMin?: string;
  precoMax?: string;
  /** Aba da lista (soma-se aos filtros): ver PRODUCT_TABS. */
  aba?: string;
};

/** Abas da lista de produtos: status do cadastro, mais a de estoque em alerta (esgotado ou abaixo do mínimo). */
export const PRODUCT_TABS = ["publicados", "rascunhos", "agendados", "alerta", "arquivados"] as const;
export type ProductTab = (typeof PRODUCT_TABS)[number];
const PRODUCT_TAB_STATUS: Record<ProductTab, string> = { publicados: "published", rascunhos: "draft", agendados: "scheduled", arquivados: "archived", alerta: "" };
export const isProductTab = (v: string): v is ProductTab => (PRODUCT_TABS as readonly string[]).includes(v);
const ALERT_SQL = (id: string) => `exists (select 1 from v_inventory_alerts a join product_variants av on av.id = a.variant_id where av.product_id = ${id})`;

/** Quantos produtos cada aba tem (sem os filtros da busca). */
export async function getProductTabCounts(): Promise<Record<ProductTab | "todos", number>> {
  const sql = await getSql();
  const [r] = await sql.query<Record<ProductTab | "todos", number>>(
    `select count(*)::int as todos,
            count(*) filter (where status = 'published')::int as publicados,
            count(*) filter (where status = 'draft')::int as rascunhos,
            count(*) filter (where status = 'scheduled')::int as agendados,
            count(*) filter (where status = 'archived')::int as arquivados,
            count(*) filter (where status <> 'archived' and ${ALERT_SQL("p.id")})::int as alerta
       from products p`,
  );
  return r;
}

const ONE_OF = (value: string | undefined, allowed: string[]) => (value && allowed.includes(value) ? value : "");
const PRICE = (value: string | undefined) => { const n = Number(String(value ?? "").replace(",", ".")); return Number.isFinite(n) && n >= 0 && value !== "" ? String(n) : ""; };

/** Uma página do catálogo no admin, com busca (nome, SKU, categoria) e filtros combináveis. */
export async function getAdminProducts(opts: AdminProductFilters = {}): Promise<{ items: AdminProduct[]; total: number; page: number; pages: number }> {
  const sql = await getSql();
  const q = (opts.q ?? "").trim().slice(0, 80);
  const requested = Math.max(1, Math.trunc(opts.page ?? 1) || 1);
  const params = [
    q,
    (opts.categoria ?? "").slice(0, 80),
    ONE_OF(opts.status, ["draft", "scheduled", "published", "archived"]),
    ONE_OF(opts.condicao, ["novo", "seminovo", "raridade", "pre_venda"]),
    ONE_OF(opts.estoque, ["com", "sem", "baixo", "alerta"]),
    ONE_OF(opts.visibilidade, ["visible", "hidden"]),
    PRICE(opts.precoMin),
    PRICE(opts.precoMax),
  ];
  const tab = opts.aba && isProductTab(opts.aba) ? opts.aba : "";
  params.push(tab ? PRODUCT_TAB_STATUS[tab] : "");
  const base = `with base as (
      select p.id, p.slug, p.sku, p.name, p.condition::text as condition, p.status::text as status, p.visibility, p.updated_at,
             c.name as cat_name, c.slug as cat_slug,
             coalesce((select v.price from product_variants v where v.product_id = p.id and v.is_active order by v.price limit 1), 0) as price,
             (select m.url from product_media m where m.product_id = p.id order by m.position limit 1) as image,
             coalesce((select sum(il.on_hand - il.reserved) from inventory_levels il join product_variants v on v.id = il.variant_id where v.product_id = p.id), 0)::int
               + (select count(*) from inventory_units u where u.product_id = p.id and u.status = 'disponivel')::int as avail
      from products p join categories c on c.id = p.category_id
    ), filtered as (
      select * from base
      where ($1 = '' or name ilike '%' || $1 || '%' or sku ilike '%' || $1 || '%' or cat_name ilike '%' || $1 || '%')
        and ($2 = '' or cat_slug in (with recursive branch as (select id, slug from categories where slug = $2 union all select c2.id, c2.slug from categories c2 join branch b on c2.parent_id = b.id) select slug from branch))
        and ($3 = '' or status = $3)
        and ($4 = '' or condition = $4)
        and ($5 = '' or ($5 = 'com' and avail > 0) or ($5 = 'sem' and avail <= 0) or ($5 = 'baixo' and avail between 1 and 5) or ($5 = 'alerta' and exists (select 1 from v_inventory_alerts a join product_variants av on av.id = a.variant_id where av.product_id = base.id)))
        and ($6 = '' or visibility = $6)
        and price >= coalesce(nullif($7, '')::numeric, 0)
        and price <= coalesce(nullif($8, '')::numeric, 1000000000)
        and ($9 = '' or status = $9)
        ${tab === "alerta" ? `and status <> 'archived' and ${ALERT_SQL("base.id")}` : ""}
    )`;
  const rows = await sql.query<{
    total: number; id: string; slug: string; sku: string; name: string; condition: string; status: string;
    cat_name: string; price: string | number; image: string | null; avail: number;
  }>(
    `${base}
     select (select count(*) from filtered)::int as total, id, slug, sku, name, condition, status, cat_name, price, image, avail
     from filtered
     order by status = 'published' desc, updated_at desc, id
     limit ${ADMIN_PAGE_SIZE} offset ${(requested - 1) * ADMIN_PAGE_SIZE}`,
    params,
  );
  let total = rows[0]?.total ?? 0;
  if (rows.length === 0 && requested > 1) {
    [{ n: total }] = await sql.query<{ n: number }>(`${base} select count(*)::int as n from filtered`, params);
  }
  const pages = Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
  // página além do fim (ex.: link antigo ou filtro novo): volta para a última
  if (rows.length === 0 && requested > pages) return getAdminProducts({ ...opts, page: pages });
  const items = rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    sku: r.sku,
    name: r.name,
    condition: r.condition,
    status: r.status,
    categoryName: r.cat_name,
    price: Number(r.price),
    image: r.image,
    available: Number(r.avail),
  }));
  return { items, total, page: requested, pages };
}

/** Categorias em ordem de árvore, com o caminho "Principal › Sub › Item" (para filtros e formulários do admin). */
export async function getAdminCategoryOptions(): Promise<{ id: string; slug: string; label: string }[]> {
  const sql = await getSql();
  return sql.query<{ id: string; slug: string; label: string }>(
    `with recursive t as (
       select id, slug, name::text as label, lpad(position::text, 4, '0') || name as ord from categories where parent_id is null
       union all
       select c.id, c.slug, t.label || ' › ' || c.name, t.ord || '.' || lpad(c.position::text, 4, '0') || c.name from categories c join t on c.parent_id = t.id
     ) select id, slug, label from t order by ord`,
  );
}

/** updateOrderStatus + renova o cache da vitrine (estoque e disponibilidade podem ter mudado). */
export async function updateOrderStatus(orderId: string, target: string, actorId?: string, opts: { reason?: string } = {}): Promise<void> {
  const result = await updateOrderStatusImpl(orderId, target, actorId, opts);
  catalogChanged();
  return result;
}
