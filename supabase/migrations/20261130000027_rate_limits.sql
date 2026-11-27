-- Contadores do limite de requisições (login, cadastro, recuperação de senha, checkout, área do cliente).
-- Ficam no banco para valer entre todas as instâncias do servidor na Vercel; antes cada instância tinha o seu.
-- A chave é um hash (rota + IP ou e-mail): nenhum IP ou e-mail é guardado em texto.
-- UNLOGGED: mais rápida; perder os contadores numa queda do banco não tem problema.
create unlogged table if not exists rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  count int not null default 1
);
create index if not exists rate_limits_window_idx on rate_limits (window_start);

-- Só o servidor usa (conexão direta). Sem permissão para anon/authenticated (migration 26).
alter table rate_limits enable row level security;
revoke all on table rate_limits from anon, authenticated;
