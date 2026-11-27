-- Variações v2
--   * Tipo de campo por opção: botões (padrão), lista (select), opção única (radio) ou adicionais (múltipla escolha).
--     Botões/lista/radio escolhem a variação (preço e estoque por combinação). Adicionais NÃO geram combinações:
--     o cliente marca quantos quiser e cada valor pode somar um acréscimo ao preço.
--   * Cor exata (hex) por valor, escolhida no seletor de cor do admin.
--   * Opções salvas pelo admin (valores e tipos novos) ficam em store_settings.variant_presets.
-- Só acrescenta colunas com padrão: produtos e pedidos existentes continuam iguais.

alter table product_options
  add column if not exists display text not null default 'buttons';
alter table product_options drop constraint if exists product_options_display_check;
alter table product_options
  add constraint product_options_display_check check (display in ('buttons', 'select', 'radio', 'multiselect'));

alter table product_option_values add column if not exists swatch text;
alter table product_option_values add column if not exists price_delta numeric(12, 2) not null default 0;
alter table product_option_values drop constraint if exists product_option_values_swatch_check;
alter table product_option_values
  add constraint product_option_values_swatch_check check (swatch is null or swatch ~* '^#[0-9a-f]{6}$');
alter table product_option_values drop constraint if exists product_option_values_price_delta_check;
alter table product_option_values
  add constraint product_option_values_price_delta_check check (price_delta >= 0);

insert into store_settings (key, value, is_public)
values ('variant_presets', '{"values": {}, "types": []}'::jsonb, false)
on conflict (key) do nothing;

-- Adicionais escolhidos de um item: valida contra o cadastro e soma os acréscimos.
-- p_sel = {"codigo_da_opcao": ["Valor A", "Valor B"]}. Valor desconhecido é ignorado.
create or replace function _resolve_addons(p_product uuid, p_sel jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'items', coalesce(jsonb_agg(jsonb_build_object('code', o.code, 'option', o.name, 'label', ov.label, 'price', ov.price_delta)
                                order by o.position, ov.position), '[]'::jsonb),
    'total', coalesce(sum(ov.price_delta), 0))
  from product_options o
  join product_option_values ov on ov.option_id = o.id
  where o.product_id = p_product and o.display = 'multiselect'
    and jsonb_typeof(p_sel) = 'object'
    and jsonb_typeof(p_sel -> o.code) = 'array'
    and (p_sel -> o.code) ? ov.label
$$;
revoke all on function _resolve_addons(uuid, jsonb) from public, anon, authenticated;

do $$
declare d text;
begin
  -- Cotação: soma os adicionais ao preço (normal, Pix e original) e devolve a lista escolhida.
  select pg_get_functiondef('checkout_resolve_items(jsonb)'::regprocedure) into d;
  d := replace(d, '  v_reason text;', '  v_reason text;
  v_addons jsonb;
  v_add numeric(12, 2);');
  d := replace(d, '    v_unique := exists (select 1 from inventory_units where product_id = p.id);',
                  '    v_addons := _resolve_addons(p.id, it -> ''addons'');
    v_add := coalesce((v_addons ->> ''total'')::numeric, 0);
    v_unique := exists (select 1 from inventory_units where product_id = p.id);');
  d := replace(d, $q$'unitPrice', effective_price(v.id), 'cashPrice', case when v.cash_price is not null and v.cash_price < effective_price(v.id) then v.cash_price end, 'listPrice', greatest(coalesce(v.compare_at, v.price), v.price),$q$,
                  $q$'unitPrice', effective_price(v.id) + v_add, 'cashPrice', case when v.cash_price is not null and v.cash_price < effective_price(v.id) then v.cash_price + v_add end, 'listPrice', greatest(coalesce(v.compare_at, v.price), v.price) + v_add,
      'addons', v_addons -> 'items', 'addonsTotal', v_add,$q$);
  if d not like '%_resolve_addons%' or d not like '%effective_price(v.id) + v_add%' or d not like '%''addonsTotal'', v_add%' then
    raise exception 'checkout_resolve_items não foi ajustada';
  end if;
  execute d;

  -- Pedido: cobra os adicionais (as linhas já vêm resolvidas pelo banco) e grava a escolha no item.
  select pg_get_functiondef('_create_order(uuid, text, text, text, jsonb, jsonb, text, numeric, int, text, boolean, text)'::regprocedure) into d;
  d := replace(d, $q$then v.cash_price else effective_price(v.id) end;$q$,
                  $q$then v.cash_price else effective_price(v.id) end;
    v_price := v_price + coalesce(nullif(l ->> 'addonsTotal', '')::numeric, 0);$q$);
  d := replace(d, $q$'warrantyMonths', p.warranty_months,$q$,
                  $q$'warrantyMonths', p.warranty_months, 'addons', coalesce(l -> 'addons', '[]'::jsonb),$q$);
  if d not like '%addonsTotal%' or d not like '%''addons'', coalesce(l -> ''addons''%' then
    raise exception '_create_order não foi ajustada';
  end if;
  execute d;

  -- Checkout: repassa ao pedido os adicionais já resolvidos de cada linha.
  select pg_get_functiondef('create_checkout_order(jsonb, jsonb, jsonb, text, numeric, int, text, boolean, uuid, text)'::regprocedure) into d;
  d := replace(d, $q$'qty', (l ->> 'qty')::int))$q$,
                  $q$'qty', (l ->> 'qty')::int, 'addons', l -> 'addons', 'addonsTotal', l -> 'addonsTotal'))$q$);
  if d not like '%''addonsTotal'', l -> ''addonsTotal''%' then
    raise exception 'create_checkout_order não foi ajustada';
  end if;
  execute d;

  -- save_product: grava o tipo de campo da opção e, por valor, a cor exata e o acréscimo.
  -- Cada valor pode vir como texto ("Azul") ou objeto {"label": "Azul", "swatch": "#2563eb", "price": 0}.
  select pg_get_functiondef('save_product(jsonb)'::regprocedure) into d;
  -- Buscas de uma linha só: o corpo da função pode ter CRLF (arquivo local) ou LF (produção).
  d := replace(d, $q$insert into product_options (product_id, code, name, position)$q$,
                  $q$insert into product_options (product_id, code, name, position, display)$q$);
  d := replace(d, $q$coalesce((o ->> 'position')::int, cardinality(v_codes) - 1))$q$,
                  $q$coalesce((o ->> 'position')::int, cardinality(v_codes) - 1), case when o ->> 'display' in ('buttons', 'select', 'radio', 'multiselect') then o ->> 'display' else 'buttons' end)$q$);
  d := replace(d, $q$on conflict (product_id, code) do update set name = excluded.name, position = excluded.position$q$,
                  $q$on conflict (product_id, code) do update set name = excluded.name, position = excluded.position, display = excluded.display$q$);
  d := replace(d, $q$insert into product_option_values (option_id, label, position)$q$,
                  $q$insert into product_option_values (option_id, label, position, swatch, price_delta)$q$);
  d := replace(d, $q$values (v_opt, val #>> '{}', (select count(*) from product_option_values where option_id = v_opt)::int)$q$,
                  $q$values (v_opt,
                case when jsonb_typeof(val) = 'object' then btrim(val ->> 'label') else val #>> '{}' end,
                (select count(*) from product_option_values where option_id = v_opt)::int,
                case when jsonb_typeof(val) = 'object' and val ->> 'swatch' ~* '^#[0-9a-f]{6}$' then lower(val ->> 'swatch') end,
                case when jsonb_typeof(val) = 'object' and nullif(val ->> 'price', '') is not null then greatest(0, round((val ->> 'price')::numeric, 2)) else 0 end)$q$);
  if d not like '%position, display)%' or d not like '%display = excluded.display%' or d not like '%swatch, price_delta)%' or d not like '%greatest(0, round((val ->> ''price'')%' then
    raise exception 'save_product não foi ajustada';
  end if;
  execute d;
end $$;

revoke all on function save_product(jsonb) from public, anon, authenticated;
revoke all on function checkout_resolve_items(jsonb) from public, anon, authenticated;
revoke all on function _create_order(uuid, text, text, text, jsonb, jsonb, text, numeric, int, text, boolean, text) from public, anon, authenticated;
revoke all on function create_checkout_order(jsonb, jsonb, jsonb, text, numeric, int, text, boolean, uuid, text) from public, anon, authenticated;
