-- Fecha a API de dados do Supabase (PostgREST) para visitante (anon) e cliente logado (authenticated).
--
-- Como o site funciona: o navegador nunca lê o banco direto. Tudo passa pelo servidor Next.js, que conecta
-- como postgres (ou service_role, na rota reserva via exec_sql) e aplica as regras de acesso no código
-- (login do painel com perfis, dono do pedido na área do cliente). A chave anon e o token do cliente
-- servem só para o Supabase Auth. Logo, anon e authenticated não precisam de permissão em nada do schema
-- public. A RLS continua ligada em todas as tabelas como segunda barreira.
--
-- Antes desta migration o fechamento das tabelas tinha sido feito fora das migrations: um banco recriado
-- voltaria aberto. Aqui ele fica registrado, junto com o que ainda sobrava:
--   - TRUNCATE, TRIGGER e REFERENCES de anon/authenticated em 56 tabelas (padrão do projeto);
--   - EXECUTE de authenticated em cancel_order e create_order_from_cart (o site usa o servidor para isso);
--   - SELECT nas views internas e na v_public_units, que ignorava a RLS.
-- O service_role não muda.

-- 1) Tabelas, views, sequências e funções que já existem.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- As funções que o servidor chama pela rota reserva (REST com service_role) continuam liberadas a ele.
do $$
declare f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
  loop
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- 2) O que for criado daqui em diante (migrations rodam como postgres) já nasce fechado.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
-- O EXECUTE para PUBLIC é um padrão global do Postgres: só sai sem o "in schema".
alter default privileges revoke execute on functions from public;
alter default privileges in schema public grant execute on functions to service_role;

-- 3) Views: passam a respeitar a RLS de quem consulta (hoje só o servidor, que ignora RLS).
alter view if exists v_public_units set (security_invoker = true);
alter view if exists v_product_listing set (security_invoker = true);

-- 4) Conferência: se sobrou qualquer permissão de anon/authenticated no schema public, a migration falha
--    e nada acima fica aplicado.
do $$
declare
  leftover text;
begin
  select string_agg(c.relname || ':' || r.rolname, ', ') into leftover
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    cross join (values ('anon'), ('authenticated')) as r(rolname)
   where n.nspname = 'public'
     and ((c.relkind in ('r', 'p', 'v', 'm') and has_table_privilege(r.rolname, c.oid, 'select,insert,update,delete,truncate,references,trigger'))
          or (c.relkind = 'S' and has_sequence_privilege(r.rolname, c.oid, 'usage,select,update')));
  if leftover is not null then
    raise exception 'Permissões que deveriam ter saído: %', leftover;
  end if;

  select string_agg(p.proname || ':' || r.rolname, ', ') into leftover
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    cross join (values ('anon'), ('authenticated')) as r(rolname)
   where n.nspname = 'public' and has_function_privilege(r.rolname, p.oid, 'execute');
  if leftover is not null then
    raise exception 'Funções ainda executáveis: %', leftover;
  end if;
end $$;
