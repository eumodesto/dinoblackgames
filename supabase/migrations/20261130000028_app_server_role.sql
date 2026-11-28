-- Papel de banco do servidor do site (app_server), com o mínimo que ele usa. Substitui o postgres na DATABASE_URL.
--
-- O que ele PODE: ler e gravar as tabelas do schema public, usar as sequências, executar as funções do site
-- (create_checkout_order, confirm_payment...) e ler alguns campos do login dos clientes por uma view.
-- O que ele NÃO PODE (o postgres podia): criar, alterar ou apagar tabelas e funções (sem DDL), criar papéis,
-- ler senhas e tokens do Supabase Auth, mexer no Storage, no Vault, no pg_cron ou nas migrations,
-- e executar SQL arbitrário (exec_sql). Uma falha no código (ex.: injeção de SQL) fica restrita aos dados da loja.
--
-- BYPASSRLS: as regras de acesso do site ficam no servidor (painel com perfis, dono do pedido na área do cliente);
-- a RLS segue valendo para a API pública (anon/authenticated), fechada pela migration 26.
-- A senha NÃO fica aqui: o LOGIN e a senha são definidos fora do Git, direto no banco e na Vercel.

-- 1) Campos do login dos clientes que o painel mostra (bloqueio, confirmação, último acesso), sem senha nem token.
create schema if not exists app_private;
revoke all on schema app_private from public;
do $$
begin
  execute 'revoke all on schema app_private from anon, authenticated';
exception when undefined_object then null;  -- banco local sem esses papéis
end $$;

create or replace view app_private.auth_users as
  select id, email, email_confirmed_at, banned_until, last_sign_in_at, created_at from auth.users;
revoke all on app_private.auth_users from public;

-- 2) O papel.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_server') then
    create role app_server nologin bypassrls;
  end if;
end $$;
alter role app_server set statement_timeout = '20s';
alter role app_server set idle_in_transaction_session_timeout = '30s';

grant usage on schema public, app_private to app_server;
grant select on app_private.auth_users to app_server;
grant select, insert, update, delete on all tables in schema public to app_server;
grant usage, select, update on all sequences in schema public to app_server;
grant execute on all functions in schema public to app_server;
revoke execute on function public.exec_sql(text, jsonb) from app_server;

-- Tabelas, sequências e funções criadas pelas próximas migrations já nascem liberadas para ele.
alter default privileges in schema public grant select, insert, update, delete on tables to app_server;
alter default privileges in schema public grant usage, select, update on sequences to app_server;
alter default privileges in schema public grant execute on functions to app_server;
