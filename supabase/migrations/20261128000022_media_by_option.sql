-- Fase 1 das variações por cor: galeria por cor.
--
-- products.image_option: código da opção que comanda as fotos. null = automático (a Cor, se existir);
--   '-' = nenhuma (galeria única). Qualquer outro código = aquela opção (ex.: 'edicao').
-- product_media.option_value: valor dessa opção ao qual a foto pertence ('Rosa'). null = foto compartilhada,
--   mostrada em qualquer valor, depois das fotos do valor escolhido.

alter table products add column if not exists image_option text;
alter table product_media add column if not exists option_value text;

do $$
declare
  d text;
begin
  select pg_get_functiondef('save_product(jsonb)'::regprocedure) into d;
  -- Buscas de uma linha só: o corpo pode ter CRLF (arquivo local) ou LF (produção).
  d := replace(d, $q$-- imagens (ordem do array = ordem da galeria; a primeira é a capa)$q$,
                  $q$if p ? 'imageOption' then update products set image_option = nullif(btrim(p ->> 'imageOption'), '') where id = v_id; end if;
  -- imagens (ordem do array = ordem da galeria; a primeira é a capa)$q$);
  d := replace(d, $q$insert into product_media (product_id, kind, url, alt, position, crop, width, height, bytes)$q$,
                  $q$insert into product_media (product_id, kind, url, alt, position, crop, width, height, bytes, option_value)$q$);
  d := replace(d, $q$nullif(x ->> 'bytes', '')::int$q$,
                  $q$nullif(x ->> 'bytes', '')::int, nullif(btrim(x ->> 'optionValue'), '')$q$);
  if d not like '%image_option = nullif(btrim(p ->> ''imageOption'')%' or d not like '%bytes, option_value)%' or d not like '%nullif(btrim(x ->> ''optionValue''), '''')%' then
    raise exception 'save_product não foi ajustada';
  end if;
  execute d;
end $$;

revoke all on function save_product(jsonb) from public, anon, authenticated;

-- Fotos que hoje estão presas a uma variação passam a ser fotos da cor daquela variação.
-- Só quando a foto aparece em uma cor só; se duas cores usam a mesma foto, ela fica compartilhada.
with color_opt as (
  select o.product_id, o.code
    from product_options o
   where o.code in ('cor', 'color') or lower(o.name) in ('cor', 'cores', 'color')
),
uses as (
  select v.product_id, v.image_url as url, min(v.option_values ->> c.code) as val, count(distinct v.option_values ->> c.code) as n
    from product_variants v
    join color_opt c on c.product_id = v.product_id
   where v.image_url is not null and v.image_url <> '' and v.option_values ? c.code
   group by v.product_id, v.image_url
)
update product_media m
   set option_value = u.val
  from uses u
 where m.product_id = u.product_id and m.url = u.url and u.n = 1 and m.option_value is null;
