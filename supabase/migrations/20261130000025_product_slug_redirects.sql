-- Endereços antigos de produto continuam funcionando quando o slug muda: a página redireciona (308) para o novo
-- e o checkout aceita carrinhos guardados com o slug antigo. Toda troca de slug (migration ou painel) entra aqui
-- pelo gatilho, sem depender de quem fez a troca.

create table if not exists product_slug_redirects (
  old_slug text primary key,
  product_id uuid not null references products (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists product_slug_redirects_product_idx on product_slug_redirects (product_id);

-- Só o servidor lê e grava (conexão direta).
alter table product_slug_redirects enable row level security;
revoke all on table product_slug_redirects from anon, authenticated;

create or replace function _remember_product_slug() returns trigger language plpgsql as $$
begin
  if new.slug is distinct from old.slug then
    insert into product_slug_redirects (old_slug, product_id) values (old.slug, new.id)
      on conflict (old_slug) do update set product_id = excluded.product_id, created_at = now();
    -- O slug novo volta a ser um endereço ativo: não pode continuar redirecionando para outro produto.
    delete from product_slug_redirects where old_slug = new.slug;
  end if;
  return new;
end $$;

drop trigger if exists products_remember_slug on products;
create trigger products_remember_slug after update of slug on products
  for each row execute function _remember_product_slug();

-- Slugs que herdaram o código do ™ na importação (ex.: dualsense-x2122-cosmic-red -> dualsense-cosmic-red).
-- Só troca quando o slug limpo está livre; o gatilho acima guarda o antigo.
update products p set slug = clean.slug, updated_at = now()
  from (
    select id, trim(both '-' from regexp_replace(slug, '-x2122(?=-|$)', '', 'g')) as slug
      from products where slug ~ '-x2122(-|$)'
  ) clean
 where p.id = clean.id
   and clean.slug <> ''
   and not exists (select 1 from products o where o.slug = clean.slug and o.id <> clean.id);

-- Histórico de navegação aponta para o slug atual (painel de clientes e relatórios juntam por slug).
update analytics_events e set product_slug = p.slug
  from product_slug_redirects r join products p on p.id = r.product_id
 where e.product_slug = r.old_slug;
