-- Modelos de variação
--   Variações configuradas uma vez (ex.: "Play3": Cor, Armazenamento, preços por combinação) e usadas em
--   vários produtos. O produto herda as opções e os preços do modelo; o admin pode personalizar o preço de
--   uma variação, e essa variação deixa de receber as atualizações do modelo.
--   * variant_templates: o modelo. options = [{code, name, display, values: [{label, swatch, price}]}];
--     variants = [{options: {code: label}, price, compareAt, cashPrice, active}] (preço padrão por combinação).
--   * product_options.template_id: de qual modelo a opção veio (null = configurada só no produto).
--   * product_variants.price_custom: o preço foi alterado no produto; aplicar o modelo não o sobrescreve.
-- Só acrescenta uma tabela e duas colunas com padrão: produtos e pedidos existentes continuam iguais.
-- A save_product não muda: o upsert das opções preserva template_id e o update das variações não toca em
-- price_custom. O servidor grava os dois em seguida, na mesma transação.

create table if not exists variant_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  options jsonb not null default '[]'::jsonb,
  variants jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint variant_templates_name_check check (btrim(name) <> '' and char_length(name) <= 80),
  constraint variant_templates_options_check check (jsonb_typeof(options) = 'array'),
  constraint variant_templates_variants_check check (jsonb_typeof(variants) = 'array')
);

create unique index if not exists variant_templates_name_key on variant_templates (lower(btrim(name)));

alter table variant_templates enable row level security;
revoke all on variant_templates from anon, authenticated;
grant select, insert, update, delete on variant_templates to app_server;

alter table product_options
  add column if not exists template_id uuid references variant_templates (id) on delete set null;
create index if not exists product_options_template_idx on product_options (template_id) where template_id is not null;

alter table product_variants
  add column if not exists price_custom boolean not null default false;
